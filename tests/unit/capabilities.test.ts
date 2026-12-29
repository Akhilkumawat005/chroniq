import { describe, expect, it } from 'vitest';
import { probeRuntimeCapabilities } from '@workbench/core';

describe('probeRuntimeCapabilities', () => {
  it('enforces two-step WebGPU probe (returns false when requestAdapter returns null)', async () => {
    const resNull = await probeRuntimeCapabilities({
      navigator: {
        gpu: {
          requestAdapter: async () => null
        }
      }
    });
    expect(resNull.webgpu.apiPresent).toBe(true);
    expect(resNull.webgpu.adapterAvailable).toBe(false);

    const resOk = await probeRuntimeCapabilities({
      navigator: {
        gpu: {
          requestAdapter: async () => ({ limits: {} })
        }
      }
    });
    expect(resOk.webgpu.apiPresent).toBe(true);
    expect(resOk.webgpu.adapterAvailable).toBe(true);
  });

  it('reports Memory64 fallback cleanly when WebAssembly.validate returns false', async () => {
    const res = await probeRuntimeCapabilities({
      WebAssembly: { validate: () => false }
    });
    expect(res.wasmMemory64).toBe(false);
  });

  it('detects SW InstallEvent.addRoutes and File System Access API without UA sniffing', async () => {
    const res = await probeRuntimeCapabilities({
      navigator: {
        serviceWorker: {},
        storage: {
          getDirectory: async () => ({}),
          estimate: async () => ({ usage: 100, quota: 1000 }),
          persist: async () => true,
          persisted: async () => true
        }
      },
      window: {
        InstallEvent: { prototype: { addRoutes: () => {} } },
        showOpenFilePicker: () => {},
        matchMedia: () => ({ matches: true })
      }
    });
    expect(res.serviceWorker.staticRoutingSupported).toBe(true);
    expect(res.fileSystemAccess.openPicker).toBe(true);
    expect(res.storage.isStandalone).toBe(true);
    expect(res.storage.persisted).toBe(true);
  });
});
