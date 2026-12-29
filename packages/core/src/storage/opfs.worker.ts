import { OPFS_CHUNK_BYTES, OPFS_TEMP_ROOT } from './types.ts';
import type { OpfsWorkerRequest, OpfsWorkerResponse } from './types.ts';

interface SyncAccessHandleLike {
  getSize(): number;
  truncate(size: number): void;
  write(buffer: BufferSource, options?: { at?: number }): number;
  read(buffer: BufferSource, options?: { at?: number }): number;
  flush(): void;
  close(): void;
}

interface SyncFileHandleLike {
  createSyncAccessHandle(): Promise<SyncAccessHandleLike>;
}

function sanitizeSegment(seg: string): string {
  return seg.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'item';
}

async function getTempRoot(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_TEMP_ROOT, { create: true });
}

async function writeChunked(sessionId: string, relName: string, buffer: ArrayBuffer): Promise<OpfsWorkerResponse> {
  const tempRoot = await getTempRoot();
  const sessionDir = await tempRoot.getDirectoryHandle(sanitizeSegment(sessionId), { create: true });
  const safeFile = sanitizeSegment(relName);
  const fileHandle = (await sessionDir.getFileHandle(safeFile, { create: true })) as unknown as SyncFileHandleLike;
  const sync = await fileHandle.createSyncAccessHandle();

  const view = new Uint8Array(buffer);
  let offset = 0;
  try {
    sync.truncate(0);
    while (offset < view.byteLength) {
      const end = Math.min(offset + OPFS_CHUNK_BYTES, view.byteLength);
      const chunk = view.subarray(offset, end);
      sync.write(chunk, { at: offset });
      offset = end;
    }
    sync.flush();
    return {
      requestId: '',
      ok: true,
      opfsPath: `${OPFS_TEMP_ROOT}/${sanitizeSegment(sessionId)}/${safeFile}`,
      bytesWritten: offset
    };
  } finally {
    sync.close();
  }
}

async function readBytes(sessionId: string, relName: string, offset = 0, length?: number): Promise<OpfsWorkerResponse> {
  const tempRoot = await getTempRoot();
  const sessionDir = await tempRoot.getDirectoryHandle(sanitizeSegment(sessionId), { create: false });
  const safeFile = sanitizeSegment(relName);
  const fileHandle = (await sessionDir.getFileHandle(safeFile, { create: false })) as unknown as SyncFileHandleLike;
  const sync = await fileHandle.createSyncAccessHandle();
  try {
    const totalSize = sync.getSize();
    const start = Math.max(0, Math.min(offset, totalSize));
    const readLen = length === undefined ? totalSize - start : Math.min(length, totalSize - start);
    const out = new Uint8Array(readLen);
    let pos = 0;
    while (pos < readLen) {
      const chunkLen = Math.min(OPFS_CHUNK_BYTES, readLen - pos);
      const slice = out.subarray(pos, pos + chunkLen);
      sync.read(slice, { at: start + pos });
      pos += chunkLen;
    }
    return {
      requestId: '',
      ok: true,
      data: out.buffer
    };
  } finally {
    sync.close();
  }
}

async function sweepStaleSessions(activeSessionId: string): Promise<number> {
  const tempRoot = await getTempRoot();
  const activeSafe = sanitizeSegment(activeSessionId);
  let removed = 0;
  const toDelete: string[] = [];
  for await (const [name, handle] of tempRoot.entries()) {
    if (handle.kind === 'directory' && name !== activeSafe) {
      toDelete.push(name);
    }
  }
  for (const name of toDelete) {
    try {
      await tempRoot.removeEntry(name, { recursive: true });
      removed += 1;
    } catch {
      // Directory may still be locked by another live tab.
    }
  }
  return removed;
}

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

workerScope.addEventListener('message', (event: MessageEvent<OpfsWorkerRequest>) => {
  const req = event.data;

  void (async () => {
    try {
      if (req.volatileRamOnly && req.op !== 'read-bytes') {
        workerScope.postMessage({
          requestId: req.requestId,
          ok: false,
          errorCode: 'VOLATILE_WRITE_DENIED',
          errorMessage: `OPFS operation "${req.op}" rejected because Volatile RAM-Only Mode is active.`
        } satisfies OpfsWorkerResponse);
        return;
      }

      if (req.op === 'write-chunked') {
        if (req.path === undefined || req.data === undefined) {
          throw new Error('Missing path or data for OPFS write-chunked');
        }
        const res = await writeChunked(req.sessionId, req.path, req.data);
        workerScope.postMessage({ ...res, requestId: req.requestId } satisfies OpfsWorkerResponse);
      } else if (req.op === 'read-bytes') {
        if (req.path === undefined) {
          throw new Error('Missing path for OPFS read-bytes');
        }
        const res = await readBytes(req.sessionId, req.path, req.offset, req.length);
        const transfer = res.data !== undefined ? [res.data] : [];
        workerScope.postMessage(
          { ...res, requestId: req.requestId } satisfies OpfsWorkerResponse,
          transfer
        );
      } else if (req.op === 'delete-file') {
        const tempRoot = await getTempRoot();
        const sessionDir = await tempRoot.getDirectoryHandle(sanitizeSegment(req.sessionId), { create: false });
        if (req.path !== undefined) {
          await sessionDir.removeEntry(sanitizeSegment(req.path));
        }
        workerScope.postMessage({ requestId: req.requestId, ok: true } satisfies OpfsWorkerResponse);
      } else if (req.op === 'sweep-stale') {
        const sweptCount = await sweepStaleSessions(req.sessionId);
        workerScope.postMessage({
          requestId: req.requestId,
          ok: true,
          sweptCount
        } satisfies OpfsWorkerResponse);
      } else if (req.op === 'sweep-session') {
        const tempRoot = await getTempRoot();
        await tempRoot.removeEntry(sanitizeSegment(req.sessionId), { recursive: true }).catch(() => {
          // Already swept.
        });
        workerScope.postMessage({
          requestId: req.requestId,
          ok: true,
          sweptCount: 1
        } satisfies OpfsWorkerResponse);
      }
    } catch (error) {
      workerScope.postMessage({
        requestId: req.requestId,
        ok: false,
        errorCode: 'INTERNAL',
        errorMessage: error instanceof Error ? error.message : String(error)
      } satisfies OpfsWorkerResponse);
    }
  })();
});
