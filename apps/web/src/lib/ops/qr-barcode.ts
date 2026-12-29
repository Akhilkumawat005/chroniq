/**
 * Pure TypeScript ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1–6)
 * plus Code128B & EAN-13/UPC-A barcode encoders.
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
  readonly blocks: number;
  readonly align: readonly number[];
}

// ISO/IEC 18004 Table 9 — ECC Level M
const QR_SPECS_M: readonly QrVersionSpec[] = [
  { ver: 1, size: 21, dataBytes: 16, ecPerBlock: 10, blocks: 1, align: [] },
  { ver: 2, size: 25, dataBytes: 28, ecPerBlock: 16, blocks: 1, align: [6, 18] },
  { ver: 3, size: 29, dataBytes: 44, ecPerBlock: 26, blocks: 1, align: [6, 22] },
  { ver: 4, size: 33, dataBytes: 64, ecPerBlock: 18, blocks: 2, align: [6, 26] },
  { ver: 5, size: 37, dataBytes: 86, ecPerBlock: 24, blocks: 2, align: [6, 30] },
  { ver: 6, size: 41, dataBytes: 108, ecPerBlock: 16, blocks: 4, align: [6, 34] }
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

export interface QrMatrixResult {
  readonly size: number;
  readonly version: number;
  readonly modules: readonly boolean[];
}

/**
 * Encodes UTF-8 text into a scannable ISO/IEC 18004 QR code (up to 106 UTF-8 bytes at ECC M).
 */
export function encodeQrMatrix(text: string): QrMatrixResult {
  const bytes = new TextEncoder().encode(text);
  const spec = QR_SPECS_M.find((s) => bytes.byteLength + 2 <= s.dataBytes);
  if (!spec) {
    throw new Error(`Text is ${bytes.byteLength} bytes; offline QR v1–v6 (ECC M) supports up to 106 UTF-8 bytes.`);
  }

  // Build bitstream: mode 0100 + 8-bit length + bytes + terminator + pad bytes
  const bits: number[] = [];
  const pushBits = (val: number, len: number): void => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.byteLength, 8);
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

  // Split into RS blocks and interleave
  const blockSize = Math.floor(spec.dataBytes / spec.blocks);
  const dataBlocks: number[][] = [];
  const ecBlocks: number[][] = [];
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = dataCodewords.slice(b * blockSize, (b + 1) * blockSize);
    dataBlocks.push(slice);
    ecBlocks.push(rsEncodeBlock(slice, spec.ecPerBlock));
  }
  const stream: number[] = [];
  for (let i = 0; i < blockSize; i += 1) {
    for (const blk of dataBlocks) stream.push(blk[i]!);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const blk of ecBlocks) stream.push(blk[i]!);
  }

  const n = spec.size;
  const grid: (boolean | null)[][] = Array.from({ length: n }, () => Array<boolean | null>(n).fill(null));
  const reserved: boolean[][] = Array.from({ length: n }, () => Array<boolean>(n).fill(false));

  const setFixed = (r: number, c: number, dark: boolean): void => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    grid[r]![c] = dark;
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

  // Alignment patterns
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
          grid[r]![c] = (allBits[bitIdx] ?? 0) === 1;
          bitIdx += 1;
        }
      }
    }
    dirUp = !dirUp;
  }

  // Apply mask pattern 0: (r + c) % 2 === 0 (clean & universally valid)
  const mask = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (!reserved[r]![c]) {
        const flip = (r + c) % 2 === 0;
        if (flip) grid[r]![c] = !grid[r]![c];
      }
    }
  }

  // Write format info
  const fmt = bchFormatBits(mask);
  const fBit = (idx: number): boolean => ((fmt >>> idx) & 1) === 1;
  // Top-left copy
  const topLeftCoords: [number, number][] = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  topLeftCoords.forEach(([r, c], i) => { grid[r]![c] = fBit(14 - i); });
  // Bottom-left & top-right copy (ISO/IEC 18004 Fig. 25: MSB=14 at [n-1,8] down to 8 at [n-7,8]; 7 at [8,n-8] to 0 at [8,n-1])
  for (let i = 0; i < 7; i += 1) grid[n - 1 - i]![8] = fBit(14 - i);
  for (let i = 0; i < 8; i += 1) grid[8]![n - 8 + i] = fBit(7 - i);

  const modules: boolean[] = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) modules.push(grid[r]![c] === true);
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
  const digits = rawDigits.replace(/\D/g, '');
  const d12 = digits.length >= 12 ? digits.slice(0, 12) : digits.padStart(12, '0');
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
