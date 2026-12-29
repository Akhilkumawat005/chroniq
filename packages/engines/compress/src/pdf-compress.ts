import { PDFDocument, PDFName, PDFRawStream, PDFNumber } from 'pdf-lib';
import { enforceMonotonicNoBloat } from './guards.ts';
import type { GuardTrigger } from '@workbench/core';

export type JpegRecompressor = (jpegBytes: Uint8Array, quality: number) => Promise<Uint8Array>;

export interface PdfCompressOptions {
  /** Target ceiling in bytes (enables binary search across JPEG quality 25..92). */
  readonly targetBytes?: number | undefined;
  /** Fixed JPEG quality (20..95) when targetBytes is unset. */
  readonly quality?: number | undefined;
  /** Optional MozJPEG XObject recompressor; when omitted, only structural object-stream compaction runs. */
  readonly recompressJpeg?: JpegRecompressor | undefined;
}

export interface PdfCompressResult {
  readonly bytes: Uint8Array;
  readonly guardTriggered?: GuardTrigger | undefined;
  readonly pageCount: number;
  readonly imagesFound: number;
  readonly imagesRecompressed: number;
  readonly qualityUsed: number;
  readonly metTarget: boolean;
  readonly warnings: readonly string[];
}

async function reencodePdfPass(
  sourceBytes: Uint8Array,
  quality: number,
  recompressJpeg?: JpegRecompressor
): Promise<{ bytes: Uint8Array; pageCount: number; imagesFound: number; imagesRecompressed: number }> {
  const doc = await PDFDocument.load(sourceBytes, { updateMetadata: false, ignoreEncryption: false });
  let imagesFound = 0;
  let imagesRecompressed = 0;

  if (recompressJpeg !== undefined) {
    const indirectObjects = doc.context.enumerateIndirectObjects();
    for (const [, obj] of indirectObjects) {
      if (!(obj instanceof PDFRawStream)) continue;
      const subtype = obj.dict.get(PDFName.of('Subtype'));
      const filter = obj.dict.get(PDFName.of('Filter'));
      if (subtype !== PDFName.of('Image')) continue;
      imagesFound += 1;
      if (filter !== PDFName.of('DCTDecode')) continue;

      const raw = obj.contents;
      if (raw.byteLength < 1024) continue;
      try {
        const candidate = await recompressJpeg(raw, quality);
        if (candidate.byteLength > 0 && candidate.byteLength < raw.byteLength) {
          // Mutate stream bytes in place, leaving all page content streams & vector text selectable!
          const mutableObj = obj as unknown as { contents: Uint8Array };
          mutableObj.contents = candidate;
          obj.dict.set(PDFName.of('Length'), PDFNumber.of(candidate.byteLength));
          imagesRecompressed += 1;
        }
      } catch {
        // Keep original XObject untouched on unexpected codec errors.
      }
    }
  }

  // Save with compressed object streams while keeping vector text operators verbatim.
  const out = await doc.save({ useObjectStreams: true, addDefaultPage: false });
  return {
    bytes: out,
    pageCount: doc.getPageCount(),
    imagesFound,
    imagesRecompressed
  };
}

/**
 * Text-preserving PDF compressor supporting binary-search Target Size mode
 * (e.g., "Under 2 MB") and mandatory monotonic no-bloat protection.
 */
export async function compressPdfPreservingText(
  inputBytes: Uint8Array,
  options: PdfCompressOptions = {}
): Promise<PdfCompressResult> {
  const warnings: string[] = [];
  const fixedQuality = Math.max(20, Math.min(95, Math.round(options.quality ?? 72)));

  if (options.targetBytes === undefined || options.recompressJpeg === undefined) {
    const pass = await reencodePdfPass(inputBytes, fixedQuality, options.recompressJpeg);
    const guard = enforceMonotonicNoBloat(inputBytes, pass.bytes);
    return {
      bytes: guard.bytes,
      guardTriggered: guard.guardTriggered,
      pageCount: pass.pageCount,
      imagesFound: pass.imagesFound,
      imagesRecompressed: pass.imagesRecompressed,
      qualityUsed: fixedQuality,
      metTarget: options.targetBytes === undefined || guard.bytes.byteLength <= options.targetBytes,
      warnings
    };
  }

  const target = options.targetBytes;
  let low = 25;
  let high = 92;
  let best = await reencodePdfPass(inputBytes, low, options.recompressJpeg);
  let bestQuality = low;

  if (best.bytes.byteLength <= target) {
    // Binary search for the highest quality that still fits under targetBytes.
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      const attempt = await reencodePdfPass(inputBytes, mid, options.recompressJpeg);
      if (attempt.bytes.byteLength <= target) {
        best = attempt;
        bestQuality = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
  } else {
    warnings.push(
      `Minimum quality (25) yielded ${best.bytes.byteLength} B, above target ${target} B.`
    );
  }

  const guard = enforceMonotonicNoBloat(inputBytes, best.bytes);
  return {
    bytes: guard.bytes,
    guardTriggered: guard.guardTriggered,
    pageCount: best.pageCount,
    imagesFound: best.imagesFound,
    imagesRecompressed: best.imagesRecompressed,
    qualityUsed: bestQuality,
    metTarget: guard.bytes.byteLength <= target,
    warnings
  };
}
