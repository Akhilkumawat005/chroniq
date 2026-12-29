import { encode as encodeJpeg, decode as decodeJpeg } from '@jsquash/jpeg';
import { optimise as optimiseOxipng } from '@jsquash/oxipng';
import { encode as encodeWebp } from '@jsquash/webp';
import { computePsnrDb, enforceMonotonicNoBloat } from './guards.ts';
import type { GuardTrigger } from '@workbench/core';

export type ImageTargetFormat = 'jpeg' | 'oxipng' | 'webp' | 'avif';

export interface ImageEncodeOptions {
  readonly format: ImageTargetFormat;
  readonly quality: number; // 1..100
  readonly oxipngLevel?: 1 | 2 | 3 | 4;
}

export interface ImageEncodeOutput {
  readonly bytes: Uint8Array;
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif';
  readonly guardTriggered?: GuardTrigger | undefined;
  readonly psnrDb?: number | undefined;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

/**
 * Worker-side WASM codec router using permissive codecs only
 * (MozJPEG Apache-2.0, OxiPNG Apache-2.0/MIT, libwebp Apache-2.0, lazy AVIF Apache-2.0).
 * GPL-3.0 libimagequant is intentionally EXCLUDED from default builds.
 */
export async function compressImageWasm(
  inputBytes: Uint8Array,
  sourceMime: string,
  options: ImageEncodeOptions,
  rawPixels?: ImageData
): Promise<ImageEncodeOutput> {
  const quality = Math.max(1, Math.min(100, Math.round(options.quality)));

  if (options.format === 'oxipng') {
    const ab = toArrayBuffer(inputBytes);
    const outAb = await optimiseOxipng(ab, { level: options.oxipngLevel ?? 2 });
    const candidate = new Uint8Array(outAb);
    const guarded = enforceMonotonicNoBloat(inputBytes, candidate);
    return {
      bytes: guarded.bytes,
      mimeType: 'image/png',
      guardTriggered: guarded.guardTriggered,
      psnrDb: 99.99 // Pixel-lossless OxiPNG optimization
    };
  }

  let pixels: ImageData;
  if (rawPixels !== undefined) {
    pixels = rawPixels;
  } else if (sourceMime === 'image/jpeg') {
    pixels = await decodeJpeg(toArrayBuffer(inputBytes));
  } else {
    throw new Error('Decoded ImageData pixels must be provided by worker bitmap decoder for non-JPEG transcoding.');
  }

  let encodedAb: ArrayBuffer;
  let targetMime: 'image/jpeg' | 'image/webp' | 'image/avif';
  let psnrDb: number | undefined;

  if (options.format === 'jpeg') {
    encodedAb = await encodeJpeg(pixels, { quality });
    targetMime = 'image/jpeg';
    try {
      const roundTrip = await decodeJpeg(encodedAb);
      psnrDb = computePsnrDb(
        new Uint8Array(pixels.data.buffer, pixels.data.byteOffset, pixels.data.byteLength),
        new Uint8Array(roundTrip.data.buffer, roundTrip.data.byteOffset, roundTrip.data.byteLength)
      );
    } catch {
      psnrDb = undefined;
    }
  } else if (options.format === 'webp') {
    encodedAb = await encodeWebp(pixels, {
      quality,
      method: 6,
      use_sharp_yuv: 1
    });
    targetMime = 'image/webp';
  } else {
    // Lazy-load libaom AVIF encoder only when explicitly requested.
    const { encode: encodeAvif } = await import('@jsquash/avif');
    encodedAb = await encodeAvif(pixels, { quality, speed: 6 });
    targetMime = 'image/avif';
  }

  const candidate = new Uint8Array(encodedAb);
  const sameFormat = sourceMime === targetMime;
  if (sameFormat) {
    const guarded = enforceMonotonicNoBloat(inputBytes, candidate);
    return {
      bytes: guarded.bytes,
      mimeType: targetMime,
      guardTriggered: guarded.guardTriggered,
      psnrDb
    };
  }

  return { bytes: candidate, mimeType: targetMime, psnrDb };
}
