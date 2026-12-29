import { detectMagicBytes, type MagicDetectionResult } from '@workbench/core';

export interface LaunchHandleLike {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable?: () => Promise<{ write(data: Blob | BufferSource): Promise<void>; close(): Promise<void> }>;
}

export interface LaunchParamsLike {
  readonly files?: readonly LaunchHandleLike[];
}

export interface LaunchQueueLike {
  setConsumer(consumer: (params: LaunchParamsLike) => void): void;
}

export interface ValidatedLaunchedFile {
  readonly file: File;
  readonly handle: LaunchHandleLike;
  readonly magic: MagicDetectionResult;
}

/**
 * Registers PWA file_handlers consumer on window.launchQueue (Chromium desktop).
 * Every launched file is validated strictly by magic bytes (never extension alone).
 */
export function registerLaunchQueueConsumer(
  onLaunched: (files: readonly ValidatedLaunchedFile[]) => void
): boolean {
  const win = typeof window !== 'undefined' ? (window as unknown as { launchQueue?: LaunchQueueLike }) : undefined;
  if (win?.launchQueue === undefined || typeof win.launchQueue.setConsumer !== 'function') {
    return false;
  }

  win.launchQueue.setConsumer((params) => {
    const handles = params.files ?? [];
    if (handles.length === 0) return;

    void (async () => {
      const validated: ValidatedLaunchedFile[] = [];
      for (const handle of handles) {
        const file = await handle.getFile();
        const header = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
        const magic = detectMagicBytes(header, file.name);
        validated.push({ file, handle, magic });
      }
      onLaunched(validated);
    })();
  });
  return true;
}

/**
 * Never overwrite a source FileSystemFileHandle without explicit user confirmation.
 */
export async function writeBackWithConfirmation(
  handle: LaunchHandleLike,
  data: Uint8Array,
  mimeType: string,
  confirmFn: (message: string) => boolean
): Promise<boolean> {
  if (typeof handle.createWritable !== 'function') {
    throw new Error('Source handle does not support writable access in this browser.');
  }
  const approved = confirmFn(
    `Overwrite original file "${handle.name}" (${data.byteLength} bytes)? This cannot be undone.`
  );
  if (!approved) return false;
  const copy = new ArrayBuffer(data.byteLength);
  new Uint8Array(copy).set(data);
  const writable = await handle.createWritable();
  try {
    await writable.write(new Blob([copy], { type: mimeType }));
  } finally {
    await writable.close();
  }
  return true;
}
