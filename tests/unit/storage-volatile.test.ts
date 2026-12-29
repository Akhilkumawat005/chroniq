import { describe, expect, it } from 'vitest';
import { DualModeStorageManager, OPFS_CHUNK_BYTES } from '@workbench/core';

describe('DualModeStorageManager', () => {
  it('refuses ALL OPFS, IndexedDB, localStorage, and cache writes in Volatile RAM-Only Mode', async () => {
    let workerCreated = false;
    const manager = new DualModeStorageManager({
      volatileRamOnly: true,
      createOpfsWorker: () => {
        workerCreated = true;
        throw new Error('Should never spawn OPFS worker while volatile');
      }
    });

    expect(manager.mode).toBe('volatile-ram');
    expect(() => manager.assertDiskWriteAllowed('opfs')).toThrow(/VOLATILE|Volatile/);
    expect(() => manager.assertDiskWriteAllowed('indexeddb')).toThrow(/Volatile/);
    expect(() => manager.setPreference('theme', 'dark')).toThrow(/Volatile/);
    await expect(manager.requestPersistence()).rejects.toThrow(/Volatile/);
    await expect(manager.writeTempBytes('secret.bin', new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow(/Volatile/);
    await expect(
      manager.metadata.savePreset({ id: 'p1', title: 'Test', recipeFragment: '#recipe=', updatedAt: Date.now() })
    ).rejects.toThrow(/Volatile/);
    expect(workerCreated).toBe(false);

    const sensitive = new Uint8Array([42, 43, 44, 45]);
    manager.volatileArena.track(sensitive);
    const wipedBytes = manager.wipeVolatile();
    expect(wipedBytes).toBe(4);
    expect(sensitive.every((b) => b === 0)).toBe(true);
  });

  it('uses 2 MB OPFS chunk size constant', () => {
    expect(OPFS_CHUNK_BYTES).toBe(2 * 1024 * 1024);
  });
});
