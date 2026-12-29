import { z } from 'zod';

export * from './scrubber.ts';
export * from './pdf-encrypt.ts';
export * from './pdf-decrypt.ts';
export * from './pdf-render.ts';
export * from './office-convert.ts';
export * from './pdf-sign.ts';
export * from './pdf-reconstruct.ts';

export const encryptPdfConfigSchema = z.object({
  allowPrinting: z.boolean().default(true),
  allowCopying: z.boolean().default(false),
  allowModifying: z.boolean().default(false)
});

export const signPdfConfigSchema = z.object({
  commonName: z.string().min(1).max(80).default('Chroniq User'),
  reason: z.string().max(160).default('Offline cryptographic signature'),
  location: z.string().max(80).default('Local Browser')
});

export const redactReconstructConfigSchema = z.object({
  dpi: z.number().int().min(150).max(300).default(200),
  format: z.enum(['png', 'jpeg']).default('png')
});
