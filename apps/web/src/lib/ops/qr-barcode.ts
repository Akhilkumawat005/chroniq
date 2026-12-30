/**
 * Pure TypeScript ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–10)
 * plus EAN-13 & Code 39 barcode encoders.
 * Zero external CDN calls and zero npm dependencies.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255]!;
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a]! + GF_LOG[b]!]!;
}

function rsGeneratorPoly(ecLen: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecLen; i += 1) {
    const next = new Array<number>(poly.length + 1).fill(0);
    const root = GF_EXP[i]!;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = next[j]! ^ poly[j]!;
      next[j + 1] = next[j + 1]! ^ gfMul(poly[j]!, root);
    }
    poly = next;
  }
  return poly;
}

function rsEncodeBlock(data: readonly number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const msg = new Array<number>(data.length + ecLen).fill(0);
  for (let i = 0; i < data.length; i += 1) msg[i] = data[i]!;
  for (let i = 0; i < data.length; i += 1) {
    const coef = msg[i]!;
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        msg[i + j] = msg[i + j]! ^ gfMul(gen[j]!, coef);
      }
    }
  }
  return msg.slice(data.length);
}

interface QrVersionSpec {
  readonly ver: number;
  readonly size: number;
  readonly dataBytes: number;
  readonly ecPerBlock: number;
  readonly g1Blocks: number;
  readonly g1Data: number;
  readonly g2Blocks: number;
  readonly g2Data: number;
  readonly align: readonly number[];
}

// ISO/IEC 18004 Table 9 — ECC Level M (Versions 1–10, up to 213 UTF-8 bytes)
const QR_SPECS_M: readonly QrVersionSpec[] = [
  { ver: 1, size: 21, dataBytes: 16, ecPerBlock: 10, g1Blocks: 1, g1Data: 16, g2Blocks: 0, g2Data: 0, align: [] },
  { ver: 2, size: 25, dataBytes: 28, ecPerBlock: 16, g1Blocks: 1, g1Data: 28, g2Blocks: 0, g2Data: 0, align: [6, 18] },
  { ver: 3, size: 29, dataBytes: 44, ecPerBlock: 26, g1Blocks: 1, g1Data: 44, g2Blocks: 0, g2Data: 0, align: [6, 22] },
  { ver: 4, size: 33, dataBytes: 64, ecPerBlock: 18, g1Blocks: 2, g1Data: 32, g2Blocks: 0, g2Data: 0, align: [6, 26] },
  { ver: 5, size: 37, dataBytes: 86, ecPerBlock: 24, g1Blocks: 2, g1Data: 43, g2Blocks: 0, g2Data: 0, align: [6, 30] },
  { ver: 6, size: 41, dataBytes: 108, ecPerBlock: 16, g1Blocks: 4, g1Data: 27, g2Blocks: 0, g2Data: 0, align: [6, 34] },
  { ver: 7, size: 45, dataBytes: 124, ecPerBlock: 18, g1Blocks: 4, g1Data: 31, g2Blocks: 0, g2Data: 0, align: [6, 22, 38] },
  { ver: 8, size: 49, dataBytes: 154, ecPerBlock: 22, g1Blocks: 2, g1Data: 38, g2Blocks: 2, g2Data: 39, align: [6, 24, 42] },
  { ver: 9, size: 53, dataBytes: 182, ecPerBlock: 22, g1Blocks: 3, g1Data: 36, g2Blocks: 2, g2Data: 37, align: [6, 26, 46] },
  { ver: 10, size: 57, dataBytes: 216, ecPerBlock: 26, g1Blocks: 4, g1Data: 43, g2Blocks: 1, g2Data: 44, align: [6, 28, 50] }
];

function bchFormatBits(mask: number): number {
  // ECC Level M = 00
  const data = (0b00 << 3) | (mask & 7);
  let d = data << 10;
  const g = 0x537;
  for (let i = 14; i >= 10; i -= 1) {
    if ((d >>> i) & 1) d ^= g << (i - 10);
  }
  return ((data << 10) | d) ^ 0x5412;
}

function bchVersionBits(version: number): number {
  let d = version << 12;
  const g = 0x1f25;
  for (let i = 17; i >= 12; i -= 1) {
    if ((d >>> i) & 1) d ^= g << (i - 12);
  }
  return (version << 12) | d;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function scoreMaskPenalty(grid: readonly (readonly (boolean | null)[])[], n: number): number {
  const dark = (r: number, c: number): boolean => grid[r]?.[c] === true;
  let penalty = 0;

  // N1: consecutive modules in rows and columns
  for (let i = 0; i < n; i += 1) {
    let runR = 1;
    let runC = 1;
    for (let j = 1; j < n; j += 1) {
      if (dark(i, j) === dark(i, j - 1)) runR += 1;
      else {
        if (runR >= 5) penalty += runR - 2;
        runR = 1;
      }
      if (dark(j, i) === dark(j - 1, i)) runC += 1;
      else {
        if (runC >= 5) penalty += runC - 2;
        runC = 1;
      }
    }
    if (runR >= 5) penalty += runR - 2;
    if (runC >= 5) penalty += runC - 2;
  }

  // N2: 2x2 blocks of same color
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = dark(r, c);
      if (dark(r, c + 1) === v && dark(r + 1, c) === v && dark(r + 1, c + 1) === v) {
        penalty += 3;
      }
    }
  }

  // N3: finder-like 1:1:3:1:1 patterns preceded or followed by 4 light modules
  const isPat = (line: readonly boolean[], start: number): boolean => {
    const p1 = [true, false, true, true, true, false, true, false, false, false, false];
    const p2 = [false, false, false, false, true, false, true, true, true, false, true];
    let m1 = true;
    let m2 = true;
    for (let k = 0; k < 11; k += 1) {
      if (line[start + k] !== p1[k]) m1 = false;
      if (line[start + k] !== p2[k]) m2 = false;
      if (!m1 && !m2) return false;
    }
    return true;
  };
  for (let i = 0; i < n; i += 1) {
    const row: boolean[] = [];
    const col: boolean[] = [];
    for (let j = 0; j < n; j += 1) {
      row.push(dark(i, j));
      col.push(dark(j, i));
    }
    for (let j = 0; j <= n - 11; j += 1) {
      if (isPat(row, j)) penalty += 40;
      if (isPat(col, j)) penalty += 40;
    }
  }

  // N4: dark module balance around 50%
  let darkCount = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (dark(r, c)) darkCount += 1;
    }
  }
  const pct = (darkCount * 100) / (n * n);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export interface QrMatrixResult {
  readonly size: number;
  readonly version: number;
  readonly modules: readonly boolean[];
}

/**
 * Renders a QR matrix into a single merged SVG path with an ISO quiet zone (default 4 modules)
 * so mobile cameras never see anti-aliased hairline seams between adjacent dark modules.
 */
export function qrMatrixToSvgPath(qr: QrMatrixResult, quiet = 4): string {
  const { size, modules } = qr;
  const parts: string[] = [];
  for (let r = 0; r < size; r += 1) {
    let c = 0;
    while (c < size) {
      if (modules[r * size + c] === true) {
        const start = c;
        while (c < size && modules[r * size + c] === true) c += 1;
        parts.push(`M${start + quiet},${r + quiet}h${c - start}v1h-${c - start}z`);
      } else {
        c += 1;
      }
    }
  }
  return parts.join('');
}

/**
 * Encodes UTF-8 text into a scannable ISO/IEC 18004 QR code (ECC Level M, v1–v10, up to 213 UTF-8 bytes)
 * with automatic best-mask selection (penalty rules N1–N4).
 */
export function encodeQrMatrix(text: string): QrMatrixResult {
  const bytes = new TextEncoder().encode(text);
  const spec = QR_SPECS_M.find((s) => {
    const countBits = s.ver >= 10 ? 16 : 8;
    const headerBytes = Math.ceil((4 + countBits) / 8);
    return bytes.byteLength + headerBytes <= s.dataBytes;
  });
  if (!spec) {
    throw new Error(`Text is ${bytes.byteLength} bytes; offline QR v1–v10 (ECC M) supports up to 213 UTF-8 bytes.`);
  }

  // Build bitstream: mode 0100 + char count (8 bits v1-9, 16 bits v10+) + bytes + terminator + pad bytes
  const countBits = spec.ver >= 10 ? 16 : 8;
  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.byteLength, countBits);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = spec.dataBytes * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCodewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (bits[i + j] ?? 0);
    dataCodewords.push(byte);
  }
  const pads = [0xec, 0x11];
  let pIdx = 0;
  while (dataCodewords.length < spec.dataBytes) {
    dataCodewords.push(pads[pIdx % 2]!);
    pIdx += 1;
  }

  // Split into Group 1 & Group 2 RS blocks and interleave (ISO/IEC 18004 Section 7.6)
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  let cursor = 0;
  for (let b = 0; b < spec.g1Blocks; b += 1) {
    const slice = dataCodewords.slice(cursor, cursor + spec.g1Data);
    cursor += spec.g1Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsEncodeBlock(slice, spec.ecPerBlock));
  }
  for (let b = 0; b < spec.g2Blocks; b += 1) {
    const slice = dataCodewords.slice(cursor, cursor + spec.g2Data);
    cursor += spec.g2Data;
    dataBlocks.push(slice);
    ecBlocks.push(rsEncodeBlock(slice, spec.ecPerBlock));
  }

  const maxDataLen = Math.max(spec.g1Data, spec.g2Data);
  const stream: number[] = [];
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) stream.push(blk[i]!);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const blk of ecBlocks) stream.push(blk[i]!);
  }

  const n = spec.size;
  const baseGrid: (boolean | null)[][] = Array.from({ length: n }, () => Array<boolean | null>(n).fill(null));
  const reserved: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFixed = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    baseGrid[r]![c] = dark;
    reserved[r]![c] = true;
  };

  const placeFinder = (top: number, left: number): void => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark = inOuter && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFixed(rr, cc, dark);
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, n - 7);
  placeFinder(n - 7, 0);

  // Alignment patterns (skip the three finder corners)
  if (spec.align.length >= 2) {
    for (const ar of spec.align) {
      for (const ac of spec.align) {
        if ((ar === 6 && ac === 6) || (ar === 6 && ac === n - 7) || (ar === n - 7 && ac === 6)) continue;
        for (let dr = -2; dr <= 2; dr += 1) {
          for (let dc = -2; dc <= 2; dc += 1) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFixed(ar + dr, ac + dc, dark);
          }
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < n - 8; i += 1) {
    if (!reserved[6]![i]) setFixed(6, i, i % 2 === 0);
    if (!reserved[i]![6]) setFixed(i, 6, i % 2 === 0);
  }
  // Dark module
  setFixed(n - 8, 8, true);

  // Version information blocks (ISO/IEC 18004 Section 7.10, Versions 7+)
  if (spec.ver >= 7) {
    const vBits = bchVersionBits(spec.ver);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = n - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFixed(a, b, bit);
      setFixed(b, a, bit);
    }
  }

  // Reserve format info bits
  for (let i = 0; i < 9; i += 1) {
    if (!reserved[8]![i]) reserved[8]![i] = true;
    if (!reserved[i]![8]) reserved[i]![8] = true;
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8]![n - 1 - i] = true;
    if (i < 7) reserved[n - 1 - i]![8] = true;
  }

  // Place data bits in upward/downward zig-zag columns
  const allBits: number[] = [];
  for (const byte of stream) {
    for (let i = 7; i >= 0; i -= 1) allBits.push((byte >>> i) & 1);
  }
  let bitIdx = 0;
  let dirUp = true;
  for (let col = n - 1; col >= 1; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < n; step += 1) {
      const r = dirUp ? n - 1 - step : step;
      for (let d = 0; d < 2; d += 1) {
        const c = col - d;
        if (!reserved[r]![c]) {
          baseGrid[r]![c] = (allBits[bitIdx] ?? 0) === 1;
          bitIdx += 1;
        }
      }
    }
    dirUp = !dirUp;
  }

  const writeFormat = (grid: (boolean | null)[][], mask: number): void => {
    const fmt = bchFormatBits(mask);
    const fBit = (idx: number): boolean => ((fmt >>> idx) & 1) === 1;
    const topLeftCoords: [number, number][] = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
    ];
    topLeftCoords.forEach(([r, c], i) => { grid[r]![c] = fBit(14 - i); });
    for (let i = 0; i < 7; i += 1) grid[n - 1 - i]![8] = fBit(14 - i);
    for (let i = 0; i < 8; i += 1) grid[8]![n - 8 + i] = fBit(7 - i);
  };

  // Pick the lowest-penalty mask pattern (0..7) per ISO/IEC 18004 Section 7.8
  let bestMask = 0;
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid = baseGrid;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = baseGrid.map((row, r) =>
      row.map((val, c) => (!reserved[r]![c] && maskCondition(mask, r, c) ? !val : val))
    );
    writeFormat(candidate, mask);
    const penalty = scoreMaskPenalty(candidate, n);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestGrid = candidate;
    }
  }
  void bestMask;

  const modules: boolean[] = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) modules.push(bestGrid[r]![c] === true);
  }
  return { size: n, version: spec.ver, modules };
}

// EAN-13 digit encoding tables
const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const EAN_R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function computeEan13CheckDigit(twelveDigits: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const d = Number(twelveDigits[i] ?? 0);
    sum += i % 2 === 0 ? d : d * 3;
  }
  return (10 - (sum % 10)) % 10;
}

export function encodeEan13Bars(rawDigits: string): { code: string; bits: string } {
  const trimmed = rawDigits.trim();
  if (!/^\d{12,13}$/.test(trimmed)) {
    throw new Error('EAN-13 requires 12 or 13 numeric digits (e.g. 590123412345).');
  }
  const d12 = trimmed.slice(0, 12);
  const full = `${d12}${computeEan13CheckDigit(d12)}`;
  const parity = EAN_PARITY[Number(full[0])]!;
  let bits = '101';
  for (let i = 1; i <= 6; i += 1) {
    const d = Number(full[i]);
    bits += parity[i - 1] === 'L' ? EAN_L[d]! : EAN_G[d]!;
  }
  bits += '01010';
  for (let i = 7; i <= 12; i += 1) bits += EAN_R[Number(full[i])]!;
  bits += '101';
  return { code: full, bits };
}

// Code 39 simple universal barcode encoding for alphanumeric strings (zero external deps!)
const CODE39_MAP: Readonly<Record<string, string>> = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn', '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw', '8': 'wnnwnnwnn', '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn',
  F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn',
  P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '$': 'nwnwnwnnn',
  '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn', '*': 'nwnnwnwnn'
};

export function encodeCode39Bits(raw: string): string {
  const safe = `*${raw.toUpperCase().replace(/[^0-9A-Z\-. $/+%]/g, ' ')}*`;
  let bits = '';
  for (const ch of safe) {
    const pat = CODE39_MAP[ch] ?? CODE39_MAP[' ']!;
    for (let i = 0; i < pat.length; i += 1) {
      const wide = pat[i] === 'w';
      bits += (i % 2 === 0 ? '1' : '0').repeat(wide ? 3 : 1);
    }
    bits += '0';
  }
  return bits;
}
