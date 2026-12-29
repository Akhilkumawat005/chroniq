import { WorkbenchError } from '../worker-rpc/protocol.ts';
import type { HistoryRecord, PackInstallRecord, PresetRecord } from './types.ts';

const DB_NAME = 'wb-local-db';
const DB_VERSION = 1;
const STORE_PRESETS = 'presets';
const STORE_HISTORY = 'history';
const STORE_PACKS = 'packs';

export class LocalMetadataStore {
  private readonly isVolatile: () => boolean;
  private dbPromise: Promise<IDBDatabase> | null = null;
  private readonly volatilePresets = new Map<string, PresetRecord>();
  private readonly volatileHistory: HistoryRecord[] = [];

  constructor(isVolatile: () => boolean) {
    this.isVolatile = isVolatile;
  }

  private assertWritable(action: string): void {
    if (this.isVolatile()) {
      throw new WorkbenchError(
        'VOLATILE_WRITE_DENIED',
        `Blocked IndexedDB write (${action}) because Volatile RAM-Only Mode is active.`
      );
    }
  }

  private open(): Promise<IDBDatabase> {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new WorkbenchError('CAPABILITY_MISSING', 'IndexedDB is unavailable'));
    }
    if (this.dbPromise !== null) return this.dbPromise;
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PRESETS)) {
          db.createObjectStore(STORE_PRESETS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_HISTORY)) {
          db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_PACKS)) {
          db.createObjectStore(STORE_PACKS, { keyPath: 'packId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    });
    return this.dbPromise;
  }

  async savePreset(record: PresetRecord): Promise<void> {
    this.assertWritable('savePreset');
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PRESETS, 'readwrite');
      tx.objectStore(STORE_PRESETS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write preset'));
    });
  }

  async listPresets(): Promise<readonly PresetRecord[]> {
    if (this.isVolatile()) {
      return Array.from(this.volatilePresets.values());
    }
    const db = await this.open().catch(() => null);
    if (db === null) return [];
    return new Promise<readonly PresetRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PRESETS, 'readonly');
      const req = tx.objectStore(STORE_PRESETS).getAll();
      req.onsuccess = () => resolve((req.result as PresetRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to read presets'));
    });
  }

  async recordHistory(record: HistoryRecord): Promise<void> {
    this.assertWritable('recordHistory');
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_HISTORY, 'readwrite');
      tx.objectStore(STORE_HISTORY).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to write history'));
    });
  }

  async listHistory(): Promise<readonly HistoryRecord[]> {
    if (this.isVolatile()) {
      return this.volatileHistory;
    }
    const db = await this.open().catch(() => null);
    if (db === null) return [];
    return new Promise<readonly HistoryRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_HISTORY, 'readonly');
      const req = tx.objectStore(STORE_HISTORY).getAll();
      req.onsuccess = () => {
        const items = ((req.result as HistoryRecord[]) ?? []).sort(
          (a, b) => b.timestamp - a.timestamp
        );
        resolve(items.slice(0, 20));
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to read history'));
    });
  }

  async savePackRecord(record: PackInstallRecord): Promise<void> {
    this.assertWritable('savePackRecord');
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      tx.objectStore(STORE_PACKS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save pack record'));
    });
  }

  async deletePackRecord(packId: string): Promise<void> {
    this.assertWritable('deletePackRecord');
    const db = await this.open();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readwrite');
      tx.objectStore(STORE_PACKS).delete(packId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete pack record'));
    });
  }

  async listPackRecords(): Promise<readonly PackInstallRecord[]> {
    const db = await this.open().catch(() => null);
    if (db === null) return [];
    return new Promise<readonly PackInstallRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PACKS, 'readonly');
      const req = tx.objectStore(STORE_PACKS).getAll();
      req.onsuccess = () => resolve((req.result as PackInstallRecord[]) ?? []);
      req.onerror = () => reject(req.error ?? new Error('Failed to list packs'));
    });
  }

  clearVolatileCache(): void {
    this.volatilePresets.clear();
    this.volatileHistory.length = 0;
  }
}
