import { describe, expect, it } from 'vitest';
import { deflateSync } from 'fflate';
import { z } from 'zod';
import {
  MAX_RECIPE_DECOMPRESSED_BYTES,
  NodeRegistry,
  decodeRecipeFragment,
  encodeRecipeFragment,
  type RecipeAST
} from '@workbench/core';

function makeRegistry(): NodeRegistry {
  const reg = new NodeRegistry();
  reg.register({
    id: 'test.inspect',
    label: 'Test Inspect',
    description: '',
    studio: 'Test',
    version: '1.0.0',
    tier: 0,
    requiresPacks: [],
    accepts: ['*/*'],
    produces: ['*/*'],
    configSchema: z.object({ includeEntropy: z.boolean() }),
    defaultConfig: { includeEntropy: true },
    canProcess: () => ({ ok: true }),
    execute: async (input) => ({
      output: input,
      metrics: { inputBytes: input.byteLength, outputBytes: input.byteLength, durationMs: 1 },
      warnings: []
    })
  });
  return reg;
}

describe('#recipe= URL fragment codec', () => {
  it('round-trips a valid recipe through deflate + base64url', () => {
    const registry = makeRegistry();
    const recipe: RecipeAST = {
      schemaVersion: 1,
      title: 'Inspect File',
      steps: [{ id: 's1', nodeId: 'test.inspect', config: { includeEntropy: false } }]
    };
    const hash = encodeRecipeFragment(recipe);
    expect(hash.startsWith('#recipe=')).toBe(true);
    const decoded = decodeRecipeFragment(hash, registry);
    expect(decoded).toEqual(recipe);
  });

  it('rejects unknown nodeIds and invalid config schemas', () => {
    const registry = makeRegistry();
    const badHash = encodeRecipeFragment({
      schemaVersion: 1,
      title: 'Bad Node',
      steps: [{ id: 's1', nodeId: 'evil.remote.exec', config: {} }]
    });
    expect(() => decodeRecipeFragment(badHash, registry)).toThrow(/Unknown recipe nodeId/);

    const badConfigHash = encodeRecipeFragment({
      schemaVersion: 1,
      title: 'Bad Config',
      steps: [{ id: 's1', nodeId: 'test.inspect', config: { includeEntropy: 'yes' } }]
    });
    expect(() => decodeRecipeFragment(badConfigHash, registry)).toThrow();
  });

  it('rejects deflate bomb fragments exceeding 64 KB inflated', () => {
    const bomb = new Uint8Array(MAX_RECIPE_DECOMPRESSED_BYTES + 2048);
    bomb.fill(0x41);
    const deflated = deflateSync(bomb, { level: 9 });
    const b64u = Buffer.from(deflated)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    expect(() => decodeRecipeFragment(`#recipe=${b64u}`)).toThrow(/inflate|64 KB/i);
  });

  it('rejects invalid base64url characters and empty fragments', () => {
    expect(() => decodeRecipeFragment('#recipe=')).toThrow(/empty/i);
    expect(() => decodeRecipeFragment('#recipe=abc$def!')).toThrow(/invalid base64url/i);
  });
});
