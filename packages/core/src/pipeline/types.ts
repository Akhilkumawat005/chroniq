import type { ZodType } from 'zod';

export type MediaPortType =
  | '*/*'
  | 'image/*'
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/avif'
  | 'image/gif'
  | 'image/bmp'
  | 'application/pdf'
  | 'application/zip'
  | 'application/gzip'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'text/csv'
  | 'text/plain'
  | 'application/json'
  | 'application/x-parquet'
  | 'application/x-sqlite3'
  | 'video/*'
  | 'video/mp4'
  | 'video/quicktime'
  | 'video/webm'
  | 'audio/*'
  | 'audio/wav'
  | 'audio/mpeg'
  | 'audio/flac'
  | 'application/octet-stream';

export type PackTier = 0 | 1 | 2;

export type ErrorCode =
  | 'CORRUPT_INPUT'
  | 'INCOMPATIBLE_MIME'
  | 'ZIP_BOMB_LIMIT'
  | 'RECIPE_LIMIT_EXCEEDED'
  | 'RECIPE_INVALID'
  | 'VOLATILE_WRITE_DENIED'
  | 'CAPABILITY_MISSING'
  | 'OUT_OF_QUOTA'
  | 'PACK_NOT_INSTALLED'
  | 'ABORTED'
  | 'INTERNAL';

export interface ArtifactRef {
  readonly id: string;
  readonly mimeType: MediaPortType;
  readonly byteLength: number;
  readonly filename: string;
  /** Disk-backed OPFS path relative to /wb-tmp/. Undefined in volatile RAM-only mode. */
  readonly opfsPath?: string | undefined;
  /** In-memory payload used in volatile RAM-only mode or for small artifacts. */
  readonly buffer?: ArrayBuffer | undefined;
  /** Optional readable chunk stream for streaming producers. */
  readonly stream?: ReadableStream<Uint8Array> | undefined;
  readonly volatile: boolean;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
}

export interface ProgressEvent {
  readonly jobId: string;
  readonly phase: string;
  readonly percent: number;
  readonly bytesProcessed: number;
  readonly bytesTotal: number;
  readonly message: string;
}

export interface RuntimeCapabilities {
  readonly webgpu: {
    readonly apiPresent: boolean;
    readonly adapterAvailable: boolean;
  };
  readonly webcodecs: {
    readonly apiPresent: boolean;
    readonly videoEncodeH264: boolean;
    readonly videoDecodeH264: boolean;
    readonly videoEncodeVp9: boolean;
    readonly audioEncodeAac: boolean;
  };
  readonly opfs: {
    readonly supported: boolean;
    readonly syncAccessHandle: boolean;
  };
  readonly fileSystemAccess: {
    readonly openPicker: boolean;
    readonly savePicker: boolean;
    readonly directoryPicker: boolean;
  };
  readonly wasmMemory64: boolean;
  readonly serviceWorker: {
    readonly supported: boolean;
    readonly staticRoutingSupported: boolean;
  };
  readonly fileHandlersSupported: boolean;
  readonly storage: {
    readonly estimateSupported: boolean;
    readonly persistSupported: boolean;
    readonly persisted: boolean;
    readonly isStandalone: boolean;
    readonly deviceMemoryGb?: number | undefined;
  };
}

export interface ExecutionContext {
  readonly jobId: string;
  readonly signal: AbortSignal;
  readonly volatileRamOnly: boolean;
  readonly onProgress: (event: ProgressEvent) => void;
  readonly capabilities: RuntimeCapabilities;
}

export interface CompatibilityResult {
  readonly ok: boolean;
  readonly reason?: string | undefined;
}

export type GuardTrigger =
  | 'monotonic-no-bloat'
  | 'zip-bomb-cap'
  | 'signature-skip'
  | 'ole2-skip';

export interface NodeMetrics {
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly durationMs: number;
  readonly guardTriggered?: GuardTrigger | undefined;
  readonly psnrDb?: number | undefined;
  readonly findingsCount?: number | undefined;
}

export interface NodeResult {
  readonly output: ArtifactRef;
  readonly metrics: NodeMetrics;
  readonly warnings: readonly string[];
}

export interface PipelineNode<TConfig = unknown> {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly studio: string;
  readonly version: string;
  readonly tier: PackTier;
  readonly requiresPacks: readonly string[];
  readonly accepts: readonly MediaPortType[];
  readonly produces: readonly MediaPortType[];
  readonly configSchema: ZodType<TConfig>;
  readonly defaultConfig: TConfig;
  canProcess(input: ArtifactRef, capabilities: RuntimeCapabilities): CompatibilityResult;
  execute(input: ArtifactRef, config: TConfig, ctx: ExecutionContext): Promise<NodeResult>;
  dispose?(): Promise<void>;
}

export interface RecipeStep {
  readonly id: string;
  readonly nodeId: string;
  readonly config: Record<string, unknown>;
}

export interface RecipeAST {
  readonly schemaVersion: 1;
  readonly title: string;
  readonly steps: readonly RecipeStep[];
}

export interface StageSnapshot {
  readonly stepId: string;
  readonly nodeId: string;
  readonly nodeLabel: string;
  readonly inputBytes: number;
  readonly outputBytes: number;
  readonly durationMs: number;
  readonly outputMimeType: MediaPortType;
  readonly outputFilename: string;
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
  readonly warnings: readonly string[];
  readonly guardTriggered?: GuardTrigger | undefined;
  readonly artifact: ArtifactRef;
}

export interface RecipeExecutionReport {
  readonly recipeTitle: string;
  readonly jobId: string;
  readonly volatileRamOnly: boolean;
  readonly totalDurationMs: number;
  readonly stages: readonly StageSnapshot[];
  readonly finalOutput: ArtifactRef;
  readonly aborted: boolean;
}
