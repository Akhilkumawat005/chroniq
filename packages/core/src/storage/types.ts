export const OPFS_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunked streaming
export const MAX_DECOMPRESSED_BYTES = 250 * 1024 * 1024; // 250 MB ZIP-bomb RAM guard
export const OPFS_TEMP_ROOT = 'wb-tmp';

export type StorageMode = 'opfs' | 'volatile-ram';

export interface QuotaSnapshot {
  readonly usageBytes: number;
  readonly quotaBytes: number;
  readonly availableBytes: number;
  readonly persisted: boolean;
  readonly supported: boolean;
}

export interface PresetRecord {
  readonly id: string;
  readonly title: string;
  readonly recipeFragment: string;
  readonly updatedAt: number;
}

export interface HistoryRecord {
  readonly id: string;
  readonly nodeId: string;
  readonly filename: string;
  readonly byteLength: number;
  readonly timestamp: number;
}

export interface PackInstallRecord {
  readonly packId: string;
  readonly version: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly installedAt: number;
}

export interface OpfsWorkerRequest {
  readonly requestId: string;
  readonly op: 'write-chunked' | 'read-bytes' | 'delete-file' | 'sweep-stale' | 'sweep-session';
  readonly sessionId: string;
  readonly path?: string | undefined;
  readonly data?: ArrayBuffer | undefined;
  readonly offset?: number | undefined;
  readonly length?: number | undefined;
  readonly volatileRamOnly: boolean;
}

export interface OpfsWorkerResponse {
  readonly requestId: string;
  readonly ok: boolean;
  readonly opfsPath?: string | undefined;
  readonly bytesWritten?: number | undefined;
  readonly data?: ArrayBuffer | undefined;
  readonly sweptCount?: number | undefined;
  readonly errorCode?: string | undefined;
  readonly errorMessage?: string | undefined;
}
