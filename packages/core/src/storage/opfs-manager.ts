import { VolatileArena } from '../crypto/hygiene.ts';
import { WorkbenchError } from '../worker-rpc/protocol.ts';
import { LocalMetadataStore } from './idb-store.ts';
import { OPFS_CHUNK_BYTES } from './types.ts';
import type { OpfsWorkerRequest, OpfsWorkerResponse, QuotaSnapshot, StorageMode } from './types.ts';

export interface OpfsWorkerBridge {
  postMessage(message: OpfsWorkerRequest, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (ev: MessageEvent<OpfsWorkerResponse>) => void): void;
  removeEventListener(type: 'message', listener: (ev: MessageEvent<OpfsWorkerResponse>) => void): void;
  terminate(): void;
}

export interface StorageManagerOptions {
  readonly volatileRamOnly?: boolean | undefined;
  readonly sessionId?: string | undefined;
  readonly createOpfsWorker?: (() => OpfsWorkerBridge) | undefined;
}

/**
 * Dual-Mode Storage Manager:
 * - Default ('opfs'): 2 MB chunked streaming via Dedicated Worker createSyncAccessHandle() + sweeper.
 * - Volatile ('volatile-ram'): REFUSES ALL OPFS, IndexedDB, localStorage, and Cache writes,
 *   and tracks sensitive RAM buffers in VolatileArena for explicit .fill(0) wiping.
 */
export class DualModeStorageManager {
  readonly sessionId: string;
  readonly metadata: LocalMetadataStore;
  readonly volatileArena = new VolatileArena();
  private volatileRamOnly: boolean;
  private readonly createOpfsWorker: (() => OpfsWorkerBridge) | undefined;
  private opfsWorker: OpfsWorkerBridge | null = null;
  private seq = 0;
  private readonly pendingOps = new Map<string, { reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }>();

  private rejectAllPending(reason: string): void {
    for (const [id, entry] of this.pendingOps) {
      clearTimeout(entry.timer);
      entry.reject(new WorkbenchError('INTERNAL', reason));
      this.pendingOps.delete(id);
    }
  }

  constructor(options: StorageManagerOptions = {}) {
    this.volatileRamOnly = options.volatileRamOnly ?? false;
    this.sessionId = options.sessionId ?? this.generateSessionId();
    this.createOpfsWorker = options.createOpfsWorker;
    this.metadata = new LocalMetadataStore(() => this.volatileRamOnly);
  }

  private generateSessionId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `s-${crypto.randomUUID().slice(0, 12)}`;
    }
    return `s-${Date.now()}-${Math.floor(Math.random() * 100_000)}`;
  }

  get mode(): StorageMode {
    return this.volatileRamOnly ? 'volatile-ram' : 'opfs';
  }

  get isVolatile(): boolean {
    return this.volatileRamOnly;
  }

  setVolatileRamOnly(enabled: boolean): void {
    if (enabled && !this.volatileRamOnly) {
      // Tear down any active OPFS worker immediately, reject in-flight promises, and wipe volatile RAM/cache.
      this.rejectAllPending('OPFS worker terminated because Volatile RAM-Only Mode was enabled.');
      this.opfsWorker?.terminate();
      this.opfsWorker = null;
      this.volatileArena.wipeAll();
      this.metadata.clearVolatileCache();
    }
    if (!enabled && this.volatileRamOnly) {
      this.volatileArena.wipeAll();
      this.metadata.clearVolatileCache();
    }
    this.volatileRamOnly = enabled;
  }

  assertDiskWriteAllowed(target: 'opfs' | 'indexeddb' | 'localStorage' | 'cache'): void {
    if (this.volatileRamOnly) {
      throw new WorkbenchError(
        'VOLATILE_WRITE_DENIED',
        `Blocked ${target} write because Volatile RAM-Only Mode is active.`
      );
    }
  }

  /**
   * Guarded replacement for localStorage.setItem so preferences never leak to disk in volatile mode.
   */
  setPreference(key: string, value: string): void {
    this.assertDiskWriteAllowed('localStorage');
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  }

  private getWorker(): OpfsWorkerBridge {
    this.assertDiskWriteAllowed('opfs');
    if (this.opfsWorker !== null) return this.opfsWorker;
    if (this.createOpfsWorker === undefined) {
      throw new WorkbenchError('CAPABILITY_MISSING', 'No OPFS worker factory configured');
    }
    this.opfsWorker = this.createOpfsWorker();
    return this.opfsWorker;
  }

  private sendOp(req: Omit<OpfsWorkerRequest, 'requestId' | 'sessionId' | 'volatileRamOnly'>, transfer?: Transferable[]): Promise<OpfsWorkerResponse> {
    const worker = this.getWorker();
    const requestId = `opfs-${++this.seq}`;
    const fullReq: OpfsWorkerRequest = {
      ...req,
      requestId,
      sessionId: this.sessionId,
      volatileRamOnly: this.volatileRamOnly
    };
    return new Promise<OpfsWorkerResponse>((resolve, reject) => {
      const cleanup = (): void => {
        const pending = this.pendingOps.get(requestId);
        if (pending !== undefined) clearTimeout(pending.timer);
        this.pendingOps.delete(requestId);
        worker.removeEventListener('message', onMessage);
      };
      const onMessage = (ev: MessageEvent<OpfsWorkerResponse>): void => {
        if (ev.data.requestId !== requestId) return;
        cleanup();
        if (ev.data.ok) {
          resolve(ev.data);
        } else {
          reject(
            new WorkbenchError(
              ev.data.errorCode === 'VOLATILE_WRITE_DENIED' ? 'VOLATILE_WRITE_DENIED' : 'INTERNAL',
              ev.data.errorMessage ?? 'OPFS worker operation failed'
            )
          );
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new WorkbenchError('INTERNAL', `OPFS worker operation "${req.op}" timed out.`));
      }, 30_000);
      this.pendingOps.set(requestId, { reject, timer });
      worker.addEventListener('message', onMessage);
      worker.postMessage(fullReq, transfer);
    });
  }

  async writeTempBytes(filename: string, data: ArrayBuffer): Promise<{ opfsPath: string; bytesWritten: number; chunkSizeBytes: number }> {
    this.assertDiskWriteAllowed('opfs');
    const res = await this.sendOp(
      { op: 'write-chunked', path: filename, data },
      [data]
    );
    return {
      opfsPath: res.opfsPath ?? '',
      bytesWritten: res.bytesWritten ?? 0,
      chunkSizeBytes: OPFS_CHUNK_BYTES
    };
  }

  async readTempBytes(filename: string, offset = 0, length?: number): Promise<ArrayBuffer> {
    const res = await this.sendOp({ op: 'read-bytes', path: filename, offset, length });
    return res.data ?? new ArrayBuffer(0);
  }

  async deleteTempFile(filename: string): Promise<void> {
    if (this.volatileRamOnly || this.opfsWorker === null) return;
    await this.sendOp({ op: 'delete-file', path: filename });
  }

  async sweepStaleSessions(): Promise<number> {
    if (this.volatileRamOnly || this.createOpfsWorker === undefined) return 0;
    const res = await this.sendOp({ op: 'sweep-stale' });
    return res.sweptCount ?? 0;
  }

  async sweepCurrentSession(): Promise<void> {
    if (this.volatileRamOnly || this.opfsWorker === null) return;
    await this.sendOp({ op: 'sweep-session' }).catch(() => {
      // Best-effort cleanup during tab shutdown.
    });
  }

  /**
   * Explicitly overwrites all tracked volatile RAM buffers with 0x00.
   */
  wipeVolatile(): number {
    this.metadata.clearVolatileCache();
    return this.volatileArena.wipeAll();
  }

  async getQuotaSnapshot(): Promise<QuotaSnapshot> {
    const storageApi = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (storageApi === undefined || typeof storageApi.estimate !== 'function') {
      return {
        usageBytes: 0,
        quotaBytes: 0,
        availableBytes: 0,
        persisted: false,
        supported: false
      };
    }
    const [est, persisted] = await Promise.all([
      storageApi.estimate(),
      typeof storageApi.persisted === 'function' ? storageApi.persisted() : Promise.resolve(false)
    ]);
    const usage = est.usage ?? 0;
    const quota = est.quota ?? 0;
    return {
      usageBytes: usage,
      quotaBytes: quota,
      availableBytes: Math.max(0, quota - usage),
      persisted,
      supported: true
    };
  }

  async requestPersistence(): Promise<boolean> {
    this.assertDiskWriteAllowed('cache');
    const storageApi = typeof navigator !== 'undefined' ? navigator.storage : undefined;
    if (storageApi === undefined || typeof storageApi.persist !== 'function') {
      return false;
    }
    return storageApi.persist();
  }

  dispose(): void {
    this.rejectAllPending('OPFS storage manager disposed.');
    this.volatileArena.wipeAll();
    this.opfsWorker?.terminate();
    this.opfsWorker = null;
  }
}
