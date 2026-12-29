import { deflateSync, inflateSync } from 'fflate';
import { z } from 'zod';
import type { NodeRegistry } from './registry.ts';
import type { RecipeAST } from './types.ts';

export const RECIPE_HASH_PREFIX = '#recipe=';
export const MAX_RECIPE_ENCODED_CHARS = 16_384;
export const MAX_RECIPE_DECOMPRESSED_BYTES = 64 * 1024;
export const MAX_RECIPE_STEPS = 24;

export const recipeStepSchema = z.object({
  id: z.string().min(1).max(64),
  nodeId: z.string().min(1).max(128),
  config: z.record(z.string(), z.unknown())
});

export const recipeAstSchema = z.object({
  schemaVersion: z.literal(1),
  title: z.string().min(1).max(120),
  steps: z.array(recipeStepSchema).max(MAX_RECIPE_STEPS)
});

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte !== undefined) {
      binary += String.fromCharCode(byte);
    }
  }
  const base64 = btoa(binary);
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  if (!/^[A-Za-z0-9\-_]+$/.test(input)) {
    throw new Error('Recipe fragment contains invalid base64url characters');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/').padEnd(
    Math.ceil(input.length / 4) * 4,
    '='
  );
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Encodes a validated RecipeAST into a URL fragment (#recipe=...) so recipes
 * share purely client-side and are never transmitted in HTTP requests.
 */
export function encodeRecipeFragment(recipe: RecipeAST): string {
  const validated = recipeAstSchema.parse(recipe);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(validated));
  if (jsonBytes.byteLength > MAX_RECIPE_DECOMPRESSED_BYTES) {
    throw new Error(`Recipe JSON exceeds ${MAX_RECIPE_DECOMPRESSED_BYTES} byte limit`);
  }
  const compressed = deflateSync(jsonBytes, { level: 9 });
  const encoded = bytesToBase64Url(compressed);
  if (encoded.length > MAX_RECIPE_ENCODED_CHARS) {
    throw new Error(`Encoded recipe exceeds ${MAX_RECIPE_ENCODED_CHARS} character limit`);
  }
  return `${RECIPE_HASH_PREFIX}${encoded}`;
}

/**
 * Decodes and validates a #recipe= URL fragment with a strict 64 KB inflate cap
 * and per-step Zod validation against the registered PipelineNodes.
 */
export function decodeRecipeFragment(hashOrEncoded: string, registry?: NodeRegistry): RecipeAST {
  const payload = hashOrEncoded.startsWith(RECIPE_HASH_PREFIX)
    ? hashOrEncoded.slice(RECIPE_HASH_PREFIX.length)
    : hashOrEncoded;

  if (payload.length === 0) {
    throw new Error('Recipe fragment is empty');
  }
  if (payload.length > MAX_RECIPE_ENCODED_CHARS) {
    throw new Error(`Encoded recipe exceeds ${MAX_RECIPE_ENCODED_CHARS} character limit`);
  }

  const compressed = base64UrlToBytes(payload);
  // Pre-allocate bounded buffer + 1 byte sentinel to reject deflate bombs without trusting header size.
  const sentinelBuf = new Uint8Array(MAX_RECIPE_DECOMPRESSED_BYTES + 1);
  let inflated: Uint8Array;
  try {
    inflated = inflateSync(compressed, { out: sentinelBuf });
  } catch {
    throw new Error('Failed to inflate recipe fragment (corrupt or exceeds 64 KB limit)');
  }
  if (inflated.byteLength > MAX_RECIPE_DECOMPRESSED_BYTES) {
    throw new Error(`Inflated recipe exceeds ${MAX_RECIPE_DECOMPRESSED_BYTES} byte cap`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(inflated));
  } catch {
    throw new Error('Recipe fragment does not contain valid UTF-8 JSON');
  }

  const ast = recipeAstSchema.parse(parsedJson);

  if (registry !== undefined) {
    const normalizedSteps = ast.steps.map((step) => {
      const node = registry.get(step.nodeId);
      if (node === undefined) {
        throw new Error(`Unknown recipe nodeId: ${step.nodeId}`);
      }
      const configParsed = node.configSchema.parse(step.config);
      return {
        id: step.id,
        nodeId: step.nodeId,
        config: configParsed as Record<string, unknown>
      };
    });
    return {
      schemaVersion: ast.schemaVersion,
      title: ast.title,
      steps: normalizedSteps
    };
  }

  return ast;
}

export function formatRecipeCliPreview(recipe: RecipeAST): string {
  return JSON.stringify(
    {
      command: 'workbench run',
      offline: true,
      recipe: recipeAstSchema.parse(recipe)
    },
    null,
    2
  );
}
