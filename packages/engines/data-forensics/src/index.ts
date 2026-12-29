import { z } from 'zod';

export * from './har-sanitizer.ts';
export * from './protobuf-wire.ts';
export * from './x509-inspector.ts';
export * from './crypto-recipes.ts';
export * from './parquet-preview.ts';

export const harSanitizeConfigSchema = z.object({
  stripCookies: z.boolean().default(true),
  stripAuthHeaders: z.boolean().default(true),
  stripPostBodies: z.boolean().default(true),
  stripUrlCredentials: z.boolean().default(true),
  stripJwtAndApiKeys: z.boolean().default(true),
  customKeys: z.array(z.string()).default([])
});

export const sqlQueryConfigSchema = z.object({
  query: z.string().min(1).max(16_384).default('SELECT * FROM input_table LIMIT 50;')
});
