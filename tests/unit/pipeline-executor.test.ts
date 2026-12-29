import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  NodeRegistry,
  executeRecipe,
  probeRuntimeCapabilities,
  type ArtifactRef
} from '@workbench/core';

const dummyCaps = await probeRuntimeCapabilities({});

describe('executeRecipe', () => {
  it('chains steps sequentially and records intermediate stage snapshots', async () => {
    let disposed = false;
    const reg = new NodeRegistry();
    reg.register({
      id: 'step.double',
      label: 'Double Bytes',
      description: '',
      studio: 'Test',
      version: '1.0.0',
      tier: 0,
      requiresPacks: [],
      accepts: ['*/*'],
      produces: ['application/octet-stream'],
      configSchema: z.object({}),
      defaultConfig: {},
      canProcess: () => ({ ok: true }),
      execute: async (input) => {
        const src = new Uint8Array(input.buffer ?? new ArrayBuffer(0));
        const doubled = new Uint8Array(src.byteLength * 2);
        doubled.set(src, 0);
        doubled.set(src, src.byteLength);
        return {
          output: {
            ...input,
            mimeType: 'application/octet-stream',
            byteLength: doubled.byteLength,
            buffer: doubled.buffer
          },
          metrics: { inputBytes: src.byteLength, outputBytes: doubled.byteLength, durationMs: 2 },
          warnings: []
        };
      },
      dispose: async () => {
        disposed = true;
      }
    });

    const input: ArtifactRef = {
      id: 'in-1',
      mimeType: 'application/octet-stream',
      byteLength: 4,
      filename: 'data.bin',
      buffer: new Uint8Array([1, 2, 3, 4]).buffer,
      volatile: true,
      metadata: {}
    };

    const report = await executeRecipe({
      recipe: {
        schemaVersion: 1,
        title: 'Double Twice',
        steps: [
          { id: 's1', nodeId: 'step.double', config: {} },
          { id: 's2', nodeId: 'step.double', config: {} }
        ]
      },
      input,
      registry: reg,
      capabilities: dummyCaps,
      volatileRamOnly: true
    });

    expect(report.stages).toHaveLength(2);
    expect(report.stages[0]?.outputBytes).toBe(8);
    expect(report.finalOutput.byteLength).toBe(16);
    expect(report.aborted).toBe(false);
    expect(disposed).toBe(true);
  });

  it('refuses disk-backed OPFS artifacts when volatileRamOnly is true', async () => {
    const reg = new NodeRegistry();
    await expect(
      executeRecipe({
        recipe: { schemaVersion: 1, title: 'Empty', steps: [] },
        input: {
          id: 'disk-1',
          mimeType: 'application/octet-stream',
          byteLength: 10,
          filename: 'secret.pdf',
          opfsPath: 'wb-tmp/s-1/secret.pdf',
          volatile: false,
          metadata: {}
        },
        registry: reg,
        capabilities: dummyCaps,
        volatileRamOnly: true
      })
    ).rejects.toThrow(/Volatile RAM-Only Mode/);
  });

  it('honors AbortController cancellation cleanly', async () => {
    const controller = new AbortController();
    controller.abort();
    const report = await executeRecipe({
      recipe: { schemaVersion: 1, title: 'Abortable', steps: [{ id: 's1', nodeId: 'missing', config: {} }] },
      input: {
        id: 'a1',
        mimeType: 'application/octet-stream',
        byteLength: 0,
        filename: 'empty.bin',
        buffer: new ArrayBuffer(0),
        volatile: true,
        metadata: {}
      },
      registry: new NodeRegistry(),
      capabilities: dummyCaps,
      volatileRamOnly: true,
      signal: controller.signal
    });
    expect(report.aborted).toBe(true);
    expect(report.stages).toHaveLength(0);
  });
});
