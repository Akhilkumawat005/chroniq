import { sha256Hex } from '@workbench/core';
import { encodeQrMatrix, type QrMatrixResult } from './ops/qr-barcode.ts';

export const OPTICAL_QR_PREFIX = 'WBQ1';

export interface OpticalQrFrame {
  readonly index: number;
  readonly total: number;
  readonly checksum8: string;
  readonly encoded: string;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i];
    if (b !== undefined) binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(input: string): Uint8Array {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(input.length / 4) * 4, '=');
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Splits small payloads into checksummed frames for animated optical air-gap handoff.
 */
export async function encodeOpticalQrFrames(
  payload: Uint8Array,
  chunkBytes = 128
): Promise<readonly OpticalQrFrame[]> {
  if (chunkBytes < 16 || chunkBytes > 1024) {
    throw new RangeError('chunkBytes must be between 16 and 1024.');
  }
  const digest = await sha256Hex(payload);
  const checksum8 = digest.slice(0, 8);
  const total = Math.max(1, Math.ceil(payload.byteLength / chunkBytes));
  const frames: OpticalQrFrame[] = [];
  for (let i = 0; i < total; i += 1) {
    const slice = payload.subarray(i * chunkBytes, (i + 1) * chunkBytes);
    const b64u = toBase64Url(slice);
    frames.push({
      index: i + 1,
      total,
      checksum8,
      encoded: `${OPTICAL_QR_PREFIX}:${i + 1}/${total}:${checksum8}:${b64u}`
    });
  }
  return frames;
}

/**
 * Reassembles and verifies SHA-256 prefix checksum across scanned optical frames.
 */
export async function decodeOpticalQrFrames(
  encodedFrames: readonly string[]
): Promise<Uint8Array> {
  if (encodedFrames.length === 0) throw new Error('No optical frames supplied.');
  const map = new Map<number, Uint8Array>();
  let expectedTotal = 0;
  let expectedChecksum = '';

  for (const raw of encodedFrames) {
    const parts = raw.split(':');
    if (parts.length !== 4 || parts[0] !== OPTICAL_QR_PREFIX) {
      throw new Error(`Invalid optical frame header: ${raw.slice(0, 24)}`);
    }
    const seqParts = (parts[1] ?? '').split('/');
    const idx = Number(seqParts[0]);
    const total = Number(seqParts[1]);
    const checksum = parts[2] ?? '';
    const data = parts[3] ?? '';
    if (!Number.isInteger(idx) || !Number.isInteger(total) || idx < 1 || idx > total) {
      throw new Error('Malformed optical frame sequence.');
    }
    if (expectedTotal === 0) {
      expectedTotal = total;
      expectedChecksum = checksum;
    } else if (expectedTotal !== total || expectedChecksum !== checksum) {
      throw new Error('Mixed or mismatched optical frame streams.');
    }
    map.set(idx, fromBase64Url(data));
  }

  if (map.size !== expectedTotal) {
    throw new Error(`Incomplete optical transfer: got ${map.size}/${expectedTotal} frames.`);
  }

  const chunks: Uint8Array[] = [];
  let len = 0;
  for (let i = 1; i <= expectedTotal; i += 1) {
    const c = map.get(i)!;
    chunks.push(c);
    len += c.byteLength;
  }
  const merged = new Uint8Array(len);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.byteLength;
  }

  const actualChecksum = (await sha256Hex(merged)).slice(0, 8);
  if (actualChecksum !== expectedChecksum) {
    throw new Error(`Optical transfer checksum mismatch (${actualChecksum} != ${expectedChecksum}).`);
  }
  return merged;
}

/**
 * Encodes a WBQ1 optical frame into a real scannable ISO/IEC 18004 QR code (ECC Level M, v1–v6).
 * Zero external QR CDN calls.
 */
export function buildScannableOpticalQr(frameText: string): QrMatrixResult {
  return encodeQrMatrix(frameText);
}

/**
 * Generates a deterministic 21x21 visual matrix preview for legacy callers (no external QR CDN).
 */
export function buildOpticalMatrix(frameText: string, size = 21): readonly boolean[] {
  const cells: boolean[] = new Array(size * size).fill(false);
  let h = 2166136261;
  for (let i = 0; i < frameText.length; i += 1) {
    h ^= frameText.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const inCorner =
        (r < 5 && c < 5) || (r < 5 && c >= size - 5) || (r >= size - 5 && c < 5);
      if (inCorner) {
        const edge =
          r === 0 || r === 4 || r === size - 1 || r === size - 5 ||
          c === 0 || c === 4 || c === size - 1 || c === size - 5;
        cells[r * size + c] = edge || (r === 2 && c === 2) || (r === 2 && c === size - 3) || (r === size - 3 && c === 2);
      } else {
        h ^= (r * 31 + c * 17) & 0xff;
        h = Math.imul(h, 16777619);
        cells[r * size + c] = (h & 1) === 1;
      }
    }
  }
  return cells;
}
