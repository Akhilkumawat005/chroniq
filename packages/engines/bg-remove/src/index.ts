import {
  AiSessionManager,
  assertPackInstalled,
  resolveAiExecutionProvider,
  type AiExecutionProvider,
  type DisposableAiSession
} from '@workbench/engine-ai-shared';
import { z } from 'zod';

export const BEN2_PACK_META = {
  packId: 'ai-ben2-bg-remove',
  modelId: 'onnx-community/BEN2-ONNX',
  weightsFile: 'model_fp16.onnx',
  sizeBytes: 229_638_144, // ~219 MiB fp16 ONNX
  license: 'MIT',
  autoInstall: false
} as const;

export const ben2ConfigSchema = z.object({
  threshold: z.number().min(0).max(1).default(0.5),
  softFeather: z.boolean().default(true)
});

export interface Ben2Session extends DisposableAiSession {
  predictAlphaMask(rgba: Uint8ClampedArray, width: number, height: number): Promise<Uint8Array>;
}

/**
 * Applies a predicted grayscale alpha mask [0..255] onto an RGBA image buffer.
 * Strictly NO corner-pixel flood-fill background removal hacks.
 */
export function applyAlphaMask(
  rgba: Uint8ClampedArray,
  alphaMask: Uint8Array,
  threshold = 0.5,
  softFeather = true
): Uint8ClampedArray {
  const pixelCount = Math.floor(rgba.byteLength / 4);
  if (alphaMask.byteLength < pixelCount) {
    throw new Error(`Alpha mask length (${alphaMask.byteLength}) smaller than pixel count (${pixelCount}).`);
  }
  const out = new Uint8ClampedArray(rgba);
  const cutoff = Math.round(threshold * 255);
  for (let i = 0; i < pixelCount; i += 1) {
    const rawAlpha = alphaMask[i] ?? 0;
    out[i * 4 + 3] = softFeather ? rawAlpha : rawAlpha >= cutoff ? 255 : 0;
  }
  return out;
}

export interface Ben2RunResult {
  readonly rgba: Uint8ClampedArray;
  readonly providerUsed: AiExecutionProvider;
  readonly width: number;
  readonly height: number;
  readonly sessionDisposed: boolean;
}

/**
 * Runs BEN2 background removal strictly behind the Offline Pack Manager gate,
 * with automatic two-step WebGPU -> WASM CPU fallback and mandatory GPU disposal.
 */
export async function runBen2BackgroundRemoval(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  installedPackIds: readonly string[],
  createSession: (provider: AiExecutionProvider) => Promise<Ben2Session>,
  options: { threshold?: number; softFeather?: boolean } = {}
): Promise<Ben2RunResult> {
  assertPackInstalled(BEN2_PACK_META.packId, installedPackIds, 'BEN2 Background Removal (FP16)');

  const providerSelection = await resolveAiExecutionProvider();
  const manager = new AiSessionManager();
  const session = manager.register(await createSession(providerSelection.provider));
  try {
    const mask = await session.predictAlphaMask(rgba, width, height);
    const composited = applyAlphaMask(rgba, mask, options.threshold ?? 0.5, options.softFeather ?? true);
    return {
      rgba: composited,
      providerUsed: providerSelection.provider,
      width,
      height,
      sessionDisposed: true
    };
  } finally {
    await manager.disposeAll();
  }
}
