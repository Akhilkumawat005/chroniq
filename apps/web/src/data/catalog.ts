import { z } from 'zod';
import {
  NodeRegistry,
  type ArtifactRef,
  type ExecutionContext,
  type NodeResult,
  type PipelineNode,
  type RecipeAST
} from '@workbench/core';
import { isolateBridge } from '../lib/isolate-bridge.ts';

export const inspectConfigSchema = z.object({
  includeEntropy: z.boolean().default(true)
});

export const reportConfigSchema = z.object({
  format: z.enum(['hex-manifest', 'base64-preview']).default('hex-manifest'),
  maxPreviewBytes: z.number().int().min(16).max(4096).default(128)
});

export const inspectMagicHashNode: PipelineNode<z.infer<typeof inspectConfigSchema>> = {
  id: 'core.inspect.magic_hash',
  label: 'Magic-Byte & SHA-256 Inspector',
  description: 'Detects true file signatures by header bytes, flags spoofed extensions, computes Web Crypto SHA-256 & Shannon entropy inside Zone B.',
  studio: 'Core Tier 0',
  version: '1.0.0',
  tier: 0,
  requiresPacks: ['core-shell'],
  accepts: ['*/*'],
  produces: ['*/*'],
  configSchema: inspectConfigSchema,
  defaultConfig: { includeEntropy: true },
  canProcess: (input: ArtifactRef) =>
    input.buffer !== undefined
      ? { ok: true }
      : { ok: false, reason: 'Load a file buffer into the workbench first.' },
  execute: (
    input: ArtifactRef,
    config: z.infer<typeof inspectConfigSchema>,
    ctx: ExecutionContext
  ): Promise<NodeResult> =>
    isolateBridge.runWorker(
      'inspect',
      'core.inspect.magic_hash',
      input,
      config,
      ctx.volatileRamOnly,
      ctx.jobId,
      ctx.onProgress
    )
};

export const byteReportNode: PipelineNode<z.infer<typeof reportConfigSchema>> = {
  id: 'core.encode.bytes_report',
  label: 'Forensic JSON Manifest Exporter',
  description: 'Exports a structured JSON manifest with metadata from prior recipe stages plus a bounded hex or base64 sample.',
  studio: 'Core Tier 0',
  version: '1.0.0',
  tier: 0,
  requiresPacks: ['core-shell'],
  accepts: ['*/*'],
  produces: ['application/json'],
  configSchema: reportConfigSchema,
  defaultConfig: { format: 'hex-manifest', maxPreviewBytes: 128 },
  canProcess: (input: ArtifactRef) =>
    input.buffer !== undefined
      ? { ok: true }
      : { ok: false, reason: 'Load a file buffer into the workbench first.' },
  execute: (
    input: ArtifactRef,
    config: z.infer<typeof reportConfigSchema>,
    ctx: ExecutionContext
  ): Promise<NodeResult> =>
    isolateBridge.runWorker(
      'transform',
      'core.encode.bytes_report',
      input,
      config,
      ctx.volatileRamOnly,
      ctx.jobId,
      ctx.onProgress
    )
};

export function createPhase1Registry(): NodeRegistry {
  const registry = new NodeRegistry();
  registry.register(inspectMagicHashNode);
  registry.register(byteReportNode);
  return registry;
}

export const DEFAULT_RECIPE: RecipeAST = {
  schemaVersion: 1,
  title: 'Inspect & Forensic Manifest',
  steps: [
    {
      id: 'step-inspect',
      nodeId: 'core.inspect.magic_hash',
      config: { includeEntropy: true }
    },
    {
      id: 'step-report',
      nodeId: 'core.encode.bytes_report',
      config: { format: 'hex-manifest', maxPreviewBytes: 128 }
    }
  ]
};

export interface StudioRoadmapItem {
  readonly id: string;
  readonly name: string;
  readonly phase: 1 | 2 | 3 | 4;
  readonly tier: 0 | 1 | 2;
  readonly status: 'ready' | 'planned';
  readonly summary: string;
}

export const STUDIO_CATALOG: readonly StudioRoadmapItem[] = [
  {
    id: 'core-tier0',
    name: 'Recipe Builder & Core Inspectors',
    phase: 1,
    tier: 0,
    status: 'ready',
    summary: 'Magic-byte detector, SHA-256 digest, Shannon entropy & JSON manifest exporter inside Zone B (connect-src none).'
  },
  {
    id: 'compress-ooxml',
    name: 'Compression & Native OOXML Studio',
    phase: 2,
    tier: 1,
    status: 'ready',
    summary: 'MozJPEG, OxiPNG, WebP, AVIF, binary-search PDF target-size & DOCX/PPTX/XLSX in-place media optimizer.'
  },
  {
    id: 'pdf-compliance',
    name: 'Compliance PDF & Deep Scrubber',
    phase: 2,
    tier: 1,
    status: 'ready',
    summary: 'AES-256 PDF 2.0 locking, qpdf-wasm unlock/repair, PAdES incremental signing, 200 DPI Sanitize-by-Reconstruction & forensic scrubber.'
  },
  {
    id: 'media-webcodecs',
    name: 'WebCodecs & Audio DSP Studio',
    phase: 2,
    tier: 1,
    status: 'ready',
    summary: 'Native WebCodecs capability probe, Web Audio DSP (WAV export), DTMF/synth generators & local frame inspection.'
  },
  {
    id: 'data-forensics',
    name: 'Parquet, HAR & Dev Forensics Studio',
    phase: 2,
    tier: 1,
    status: 'ready',
    summary: 'Hyparquet preview, HAR secret sanitizer with visual diff, Protobuf wire decoder, MessagePack/CBOR & @noble crypto recipes.'
  },
  {
    id: 'ai-tier2',
    name: 'Local Privacy & Subtitles',
    phase: 3,
    tier: 2,
    status: 'ready',
    summary: 'Reversible Pre-LLM PII Firewall with AES-256-GCM vault & SRT/WebVTT Subtitle Editor.'
  },
  {
    id: 'ecosystem-phase4',
    name: 'P2P Drop, Plugin SDK & MCP CLI',
    phase: 4,
    tier: 1,
    status: 'ready',
    summary: 'PWA file_handlers, WebRTC/QR drop, QuickJS-WASM sandbox, local stdio MCP CLI & air-gap Docker CI.'
  }
];
