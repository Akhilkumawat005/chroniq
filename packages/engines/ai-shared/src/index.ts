import {
  WorkbenchError,
  probeRuntimeCapabilities,
  type CapabilityProbeEnv,
  type RuntimeCapabilities
} from '@workbench/core';

export type AiExecutionProvider = 'webgpu' | 'wasm';

export interface ProviderSelectionResult {
  readonly provider: AiExecutionProvider;
  readonly webgpuApiPresent: boolean;
  readonly webgpuAdapterAvailable: boolean;
  readonly fallbackReason?: string | undefined;
}

/**
 * Selects WebGPU ONLY when BOTH navigator.gpu exists AND requestAdapter() !== null.
 * Otherwise deterministically falls back to WASM CPU backend.
 * Never sniffs User-Agent and never gates on crossOriginIsolated.
 */
export async function resolveAiExecutionProvider(
  envOverride?: CapabilityProbeEnv
): Promise<ProviderSelectionResult> {
  const caps: RuntimeCapabilities = await probeRuntimeCapabilities(envOverride);
  if (caps.webgpu.apiPresent && caps.webgpu.adapterAvailable) {
    return {
      provider: 'webgpu',
      webgpuApiPresent: true,
      webgpuAdapterAvailable: true
    };
  }
  return {
    provider: 'wasm',
    webgpuApiPresent: caps.webgpu.apiPresent,
    webgpuAdapterAvailable: false,
    fallbackReason: caps.webgpu.apiPresent
      ? 'navigator.gpu present but requestAdapter() returned null; fell back to WASM CPU.'
      : 'navigator.gpu unavailable; fell back to WASM CPU.'
  };
}

export interface TransformersEnvLike {
  allowRemoteModels: boolean;
  allowLocalModels: boolean;
  localModelPath: string;
}

/**
 * Hard-locks Transformers.js v4 to self-hosted local model pack paths only.
 * Remote Hugging Face Hub downloads are strictly forbidden at runtime.
 */
export function configureLocalOnlyTransformers(
  env: TransformersEnvLike,
  localModelBasePath = '/packs/models/'
): void {
  if (/^https?:\/\//i.test(localModelBasePath)) {
    throw new WorkbenchError(
      'INTERNAL',
      'Remote model base paths are forbidden; use self-hosted same-origin pack path.'
    );
  }
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = localModelBasePath.endsWith('/')
    ? localModelBasePath
    : `${localModelBasePath}/`;
}

export interface DisposableAiSession {
  readonly id: string;
  readonly provider: AiExecutionProvider;
  unload?: () => Promise<void> | void;
  dispose?: () => Promise<void> | void;
}

/**
 * Tracks live WebGPU / ONNX / Transformers sessions and guarantees explicit
 * unload() / dispose() invocation on unmount, abort, or tab lock to prevent VRAM leaks.
 */
export class AiSessionManager {
  private readonly sessions = new Map<string, DisposableAiSession>();
  private disposedCount = 0;

  register<T extends DisposableAiSession>(session: T): T {
    this.sessions.set(session.id, session);
    return session;
  }

  get activeCount(): number {
    return this.sessions.size;
  }

  get totalDisposedCount(): number {
    return this.disposedCount;
  }

  async release(sessionId: string): Promise<void> {
    const session = this.sessions.get(sessionId);
    if (session === undefined) return;
    this.sessions.delete(sessionId);
    try {
      if (typeof session.unload === 'function') {
        await session.unload();
      }
      if (typeof session.dispose === 'function') {
        await session.dispose();
      }
    } finally {
      this.disposedCount += 1;
    }
  }

  async disposeAll(): Promise<number> {
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.release(id);
    }
    return ids.length;
  }
}

export function assertPackInstalled(
  packId: string,
  installedPackIds: readonly string[],
  displayLabel: string
): void {
  if (!installedPackIds.includes(packId)) {
    throw new WorkbenchError(
      'PACK_NOT_INSTALLED',
      `Tier 2 pack "${displayLabel}" (${packId}) is not installed locally. Install it explicitly in the Offline Pack Manager (zero auto-download).`,
      true
    );
  }
}
