import type { RuntimeCapabilities } from '../pipeline/types.ts';

/**
 * Minimal valid WebAssembly module declaring a 64-bit memory (Memory64 proposal).
 * Header + memory section (id=5, count=1, flags=0x04 memory64, min=0).
 */
const WASM_MEMORY64_PROBE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d,
  0x01, 0x00, 0x00, 0x00,
  0x05, 0x03, 0x01, 0x04, 0x00
]);

export interface CapabilityProbeEnv {
  readonly navigator?: {
    readonly gpu?: { requestAdapter: () => Promise<unknown> } | undefined;
    readonly storage?: {
      readonly getDirectory?: (() => Promise<unknown>) | undefined;
      readonly estimate?: (() => Promise<{ usage?: number; quota?: number }>) | undefined;
      readonly persist?: (() => Promise<boolean>) | undefined;
      readonly persisted?: (() => Promise<boolean>) | undefined;
    } | undefined;
    readonly serviceWorker?: unknown;
    readonly deviceMemory?: number | undefined;
  } | undefined;
  readonly window?: {
    readonly showOpenFilePicker?: unknown;
    readonly showSaveFilePicker?: unknown;
    readonly showDirectoryPicker?: unknown;
    readonly launchQueue?: unknown;
    readonly matchMedia?: ((query: string) => { matches: boolean }) | undefined;
    readonly InstallEvent?: { prototype?: object } | undefined;
  } | undefined;
  readonly VideoEncoder?: {
    isConfigSupported?: ((config: { codec: string; width: number; height: number }) => Promise<{ supported?: boolean }>) | undefined;
  } | undefined;
  readonly VideoDecoder?: {
    isConfigSupported?: ((config: { codec: string }) => Promise<{ supported?: boolean }>) | undefined;
  } | undefined;
  readonly AudioEncoder?: {
    isConfigSupported?: ((config: { codec: string; sampleRate: number; numberOfChannels: number }) => Promise<{ supported?: boolean }>) | undefined;
  } | undefined;
  readonly WebAssembly?: {
    validate?: ((bytes: BufferSource) => boolean) | undefined;
  } | undefined;
  readonly opfsSyncHandleOverride?: boolean | undefined;
}

function defaultEnv(): CapabilityProbeEnv {
  const g = globalThis as Record<string, unknown>;
  return {
    navigator: g.navigator as CapabilityProbeEnv['navigator'],
    window: g.window as CapabilityProbeEnv['window'],
    VideoEncoder: g.VideoEncoder as CapabilityProbeEnv['VideoEncoder'],
    VideoDecoder: g.VideoDecoder as CapabilityProbeEnv['VideoDecoder'],
    AudioEncoder: g.AudioEncoder as CapabilityProbeEnv['AudioEncoder'],
    WebAssembly: g.WebAssembly as CapabilityProbeEnv['WebAssembly']
  };
}

/**
 * Pure runtime capability detection (ZERO User-Agent sniffing and NEVER gated on crossOriginIsolated).
 */
export async function probeRuntimeCapabilities(
  envOverride?: CapabilityProbeEnv
): Promise<RuntimeCapabilities> {
  const env = envOverride ?? defaultEnv();
  const nav = env.navigator;
  const win = env.window;

  // Two-step WebGPU probe: navigator.gpu presence AND requestAdapter() !== null.
  const gpuApiPresent = nav?.gpu !== undefined && typeof nav.gpu.requestAdapter === 'function';
  let adapterAvailable = false;
  if (gpuApiPresent && nav?.gpu !== undefined) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      adapterAvailable = adapter !== null && adapter !== undefined;
    } catch {
      adapterAvailable = false;
    }
  }

  // WebCodecs codec probes (never gated on crossOriginIsolated).
  const webcodecsPresent =
    typeof env.VideoEncoder?.isConfigSupported === 'function' ||
    typeof env.VideoDecoder?.isConfigSupported === 'function';

  let videoEncodeH264 = false;
  let videoDecodeH264 = false;
  let videoEncodeVp9 = false;
  let audioEncodeAac = false;

  if (typeof env.VideoEncoder?.isConfigSupported === 'function') {
    try {
      const h264 = await env.VideoEncoder.isConfigSupported({
        codec: 'avc1.42001f',
        width: 640,
        height: 360
      });
      videoEncodeH264 = h264.supported === true;
    } catch {
      videoEncodeH264 = false;
    }
    try {
      const vp9 = await env.VideoEncoder.isConfigSupported({
        codec: 'vp09.00.10.08',
        width: 640,
        height: 360
      });
      videoEncodeVp9 = vp9.supported === true;
    } catch {
      videoEncodeVp9 = false;
    }
  }
  if (typeof env.VideoDecoder?.isConfigSupported === 'function') {
    try {
      const dec = await env.VideoDecoder.isConfigSupported({ codec: 'avc1.42001f' });
      videoDecodeH264 = dec.supported === true;
    } catch {
      videoDecodeH264 = false;
    }
  }
  if (typeof env.AudioEncoder?.isConfigSupported === 'function') {
    try {
      const aac = await env.AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: 48_000,
        numberOfChannels: 2
      });
      audioEncodeAac = aac.supported === true;
    } catch {
      audioEncodeAac = false;
    }
  }

  const opfsSupported = typeof nav?.storage?.getDirectory === 'function';
  const syncAccessHandle =
    env.opfsSyncHandleOverride !== undefined
      ? env.opfsSyncHandleOverride
      : opfsSupported;

  let wasmMemory64 = false;
  if (typeof env.WebAssembly?.validate === 'function') {
    try {
      wasmMemory64 = env.WebAssembly.validate(WASM_MEMORY64_PROBE);
    } catch {
      wasmMemory64 = false;
    }
  }

  const swSupported = nav?.serviceWorker !== undefined;
  const staticRoutingSupported =
    swSupported &&
    win?.InstallEvent?.prototype !== undefined &&
    'addRoutes' in win.InstallEvent.prototype;

  let persisted = false;
  const persistSupported = typeof nav?.storage?.persist === 'function';
  if (typeof nav?.storage?.persisted === 'function') {
    try {
      persisted = await nav.storage.persisted();
    } catch {
      persisted = false;
    }
  }

  let isStandalone = false;
  if (typeof win?.matchMedia === 'function') {
    try {
      isStandalone = win.matchMedia('(display-mode: standalone)').matches;
    } catch {
      isStandalone = false;
    }
  }

  return {
    webgpu: {
      apiPresent: gpuApiPresent,
      adapterAvailable
    },
    webcodecs: {
      apiPresent: webcodecsPresent,
      videoEncodeH264,
      videoDecodeH264,
      videoEncodeVp9,
      audioEncodeAac
    },
    opfs: {
      supported: opfsSupported,
      syncAccessHandle
    },
    fileSystemAccess: {
      openPicker: typeof win?.showOpenFilePicker === 'function',
      savePicker: typeof win?.showSaveFilePicker === 'function',
      directoryPicker: typeof win?.showDirectoryPicker === 'function'
    },
    wasmMemory64,
    serviceWorker: {
      supported: swSupported,
      staticRoutingSupported
    },
    fileHandlersSupported: win !== undefined && 'launchQueue' in win,
    storage: {
      estimateSupported: typeof nav?.storage?.estimate === 'function',
      persistSupported,
      persisted,
      isStandalone,
      deviceMemoryGb: nav?.deviceMemory
    }
  };
}
