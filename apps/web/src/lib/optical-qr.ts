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
  if (chunkBytes < 16 || chunkBytes > 140) {
    throw new RangeError('chunkBytes must be between 16 and 140 to fit ISO/IEC 18004 QR v10 (ECC M).');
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
 * Encodes a WBQ1 optical frame into a real scannable ISO/IEC 18004 QR code (ECC Level M, v1–v10).
 * Zero external QR CDN calls.
 */
export function buildScannableOpticalQr(frameText: string): QrMatrixResult {
  return encodeQrMatrix(frameText);
}
