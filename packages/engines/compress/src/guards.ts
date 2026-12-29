import { unzipSync, type Unzipped } from 'fflate';
import { MAX_DECOMPRESSED_BYTES, type GuardTrigger } from '@workbench/core';

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

export function isOle2Encrypted(bytes: Uint8Array): boolean {
  if (bytes.byteLength < OLE2_MAGIC.length) return false;
  for (let i = 0; i < OLE2_MAGIC.length; i += 1) {
    if (bytes[i] !== OLE2_MAGIC[i]) return false;
  }
  return true;
}

export function hasOoxmlSignatures(entries: Unzipped): boolean {
  return Object.keys(entries).some((name) => name.toLowerCase().startsWith('_xmlsignatures/'));
}

export interface MonotonicGuardResult {
  readonly bytes: Uint8Array;
  readonly guardTriggered?: GuardTrigger | undefined;
  readonly savedBytes: number;
  readonly ratio: number;
}

/**
 * Mandatory monotonic no-bloat guard: NEVER return a re-encoded output larger than
 * or equal to the original input bytes.
 */
export function enforceMonotonicNoBloat(
  original: Uint8Array,
  candidate: Uint8Array
): MonotonicGuardResult {
  if (candidate.byteLength === 0 || candidate.byteLength >= original.byteLength) {
    return {
      bytes: original,
      guardTriggered: 'monotonic-no-bloat',
      savedBytes: 0,
      ratio: 1
    };
  }
  return {
    bytes: candidate,
    savedBytes: original.byteLength - candidate.byteLength,
    ratio: Number((candidate.byteLength / Math.max(1, original.byteLength)).toFixed(4))
  };
}

/**
 * Computes PSNR in dB between two equal-length RGBA/RGB pixel buffers.
 * Identical buffers return 99.99 dB.
 */
export function computePsnrDb(original: Uint8Array, processed: Uint8Array): number {
  const len = Math.min(original.byteLength, processed.byteLength);
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const diff = (original[i] ?? 0) - (processed[i] ?? 0);
    sumSq += diff * diff;
  }
  const mse = sumSq / len;
  if (mse === 0) return 99.99;
  return Number((20 * Math.log10(255 / Math.sqrt(mse))).toFixed(2));
}

export class ZipBombLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipBombLimitError';
  }
}

/**
 * Inflates a ZIP/OOXML container while enforcing the mandatory 250 MB decompressed RAM guard
 * and per-entry compression-ratio protection.
 */
export function safeUnzip(
  archiveBytes: Uint8Array,
  maxTotalBytes = MAX_DECOMPRESSED_BYTES,
  maxEntries = 10_000
): Unzipped {
  let cumulativeBytes = 0;
  let entryCount = 0;
  const maxRatio = 250;

  return unzipSync(archiveBytes, {
    filter(file) {
      entryCount += 1;
      if (entryCount > maxEntries) {
        throw new ZipBombLimitError(`Archive exceeded maximum entry limit (${maxEntries}).`);
      }
      const declared = file.originalSize ?? 0;
      if (declared < 0 || declared > maxTotalBytes) {
        throw new ZipBombLimitError(
          `Archive entry "${file.name}" exceeds ${Math.round(maxTotalBytes / (1024 * 1024))} MB limit.`
        );
      }
      if (declared > 1024 * 1024 && archiveBytes.byteLength > 0 && declared / archiveBytes.byteLength > maxRatio) {
        throw new ZipBombLimitError(
          `Archive entry "${file.name}" triggered ZIP-bomb expansion ratio guard (>${maxRatio}x).`
        );
      }
      cumulativeBytes += declared;
      if (cumulativeBytes > maxTotalBytes) {
        throw new ZipBombLimitError(
          `Archive decompressed payload exceeds ${Math.round(maxTotalBytes / (1024 * 1024))} MB RAM guard.`
        );
      }
      return true;
    }
  });
}

/**
 * Post-inflate verification in case ZIP headers lied about originalSize (0 or truncated).
 */
export function assertUnzippedTotalBytes(entries: Unzipped, maxTotalBytes = MAX_DECOMPRESSED_BYTES): number {
  let total = 0;
  for (const [name, data] of Object.entries(entries)) {
    total += data.byteLength;
    if (total > maxTotalBytes) {
      throw new ZipBombLimitError(
        `Archive inflated payload exceeded ${Math.round(maxTotalBytes / (1024 * 1024))} MB RAM guard at "${name}".`
      );
    }
  }
  return total;
}
