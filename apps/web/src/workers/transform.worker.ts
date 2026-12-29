import {
  zeroize,
  type NodeResult,
  type WorkerRequest,
  type WorkerResponse
} from '@workbench/core';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

function bytesToHexSample(bytes: Uint8Array, maxBytes: number): string {
  const limit = Math.min(bytes.byteLength, maxBytes);
  const parts: string[] = [];
  for (let i = 0; i < limit; i += 1) {
    const b = bytes[i];
    if (b !== undefined) parts.push(b.toString(16).padStart(2, '0'));
  }
  return parts.join(' ');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i];
    if (b !== undefined) binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type === 'dispose') {
    workerScope.postMessage({ type: 'disposed', jobId: req.jobId } satisfies WorkerResponse);
    return;
  }
  if (req.type !== 'run') return;

  void (async () => {
    const start = performance.now();
    try {
      const buf = req.input.buffer;
      if (buf === undefined) {
        workerScope.postMessage({
          type: 'error',
          jobId: req.jobId,
          code: 'CORRUPT_INPUT',
          message: 'No input buffer provided to byte-report worker.',
          recoverable: true
        } satisfies WorkerResponse);
        return;
      }

      const mode = req.config.format === 'base64-preview' ? 'base64-preview' : 'hex-manifest';
      const maxPreviewBytes =
        typeof req.config.maxPreviewBytes === 'number'
          ? Math.max(16, Math.min(4096, Math.floor(req.config.maxPreviewBytes)))
          : 128;

      const inputBytes = new Uint8Array(buf);
      const preview =
        mode === 'base64-preview'
          ? bytesToBase64(inputBytes.subarray(0, maxPreviewBytes))
          : bytesToHexSample(inputBytes, maxPreviewBytes);

      const report = {
        schema: 'workbench.inspect-manifest.v1',
        filename: req.input.filename,
        mimeType: req.input.mimeType,
        byteLength: inputBytes.byteLength,
        volatile: req.volatileRamOnly,
        previousMetadata: req.input.metadata,
        previewFormat: mode,
        previewBytesIncluded: Math.min(inputBytes.byteLength, maxPreviewBytes),
        preview
      };

      const encoded = new TextEncoder().encode(JSON.stringify(report, null, 2));
      const outBuffer = encoded.buffer;

      const result: NodeResult = {
        output: {
          id: `${req.input.id}:manifest`,
          mimeType: 'application/json',
          byteLength: encoded.byteLength,
          filename: `${req.input.filename}.workbench-report.json`,
          buffer: outBuffer,
          volatile: req.volatileRamOnly,
          metadata: {
            previewFormat: mode,
            sourceBytes: inputBytes.byteLength,
            reportBytes: encoded.byteLength
          }
        },
        metrics: {
          inputBytes: inputBytes.byteLength,
          outputBytes: encoded.byteLength,
          durationMs: Math.max(1, Math.round(performance.now() - start))
        },
        warnings: []
      };

      workerScope.postMessage({ type: 'result', jobId: req.jobId, result } satisfies WorkerResponse, [
        outBuffer
      ]);
    } catch (err) {
      workerScope.postMessage({
        type: 'error',
        jobId: req.jobId,
        code: 'INTERNAL',
        message: err instanceof Error ? err.message : String(err),
        recoverable: false
      } satisfies WorkerResponse);
    } finally {
      if (req.volatileRamOnly && req.input.buffer !== undefined) {
        zeroize(req.input.buffer);
      }
    }
  })();
});
