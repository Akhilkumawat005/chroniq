import { z } from 'zod';

export * from './guards.ts';
export * from './ooxml.ts';
export * from './pdf-compress.ts';
export * from './image-codecs.ts';

export const compressImageConfigSchema = z.object({
  format: z.enum(['jpeg', 'oxipng', 'webp', 'avif']).default('webp'),
  quality: z.number().int().min(10).max(100).default(78),
  oxipngLevel: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(2)
});

export const compressPdfConfigSchema = z.object({
  quality: z.number().int().min(20).max(95).default(72),
  targetBytes: z.number().int().min(10_240).max(500 * 1024 * 1024).optional()
});

export const compressOoxmlConfigSchema = z.object({
  jpegQuality: z.number().int().min(25).max(95).default(74),
  zipLevel: z.union([z.literal(0), z.literal(1), z.literal(3), z.literal(6), z.literal(9)]).default(6)
});
