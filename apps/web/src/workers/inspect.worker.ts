import {
  detectMagicBytes,
  sha256Hex,
  shannonEntropy,
  zeroize,
  type NodeResult,
  type WorkerRequest,
  type WorkerResponse
} from '@workbench/core';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;
const activeControllers = new Map<string, AbortController>();

function post(msg: WorkerResponse, transfer?: Transferable[]): void {
  if (transfer !== undefined && transfer.length > 0) {
    workerScope.postMessage(msg, transfer);
  } else {
    workerScope.postMessage(msg);
  }
}

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;

  if (req.type === 'abort') {
    activeControllers.get(req.jobId)?.abort();
    return;
  }

  if (req.type === 'dispose') {
    for (const ctrl of activeControllers.values()) {
      ctrl.abort();
    }
    activeControllers.clear();
    post({ type: 'disposed', jobId: req.jobId });
    return;
  }

  if (req.type !== 'run') return;

  const ctrl = new AbortController();
  activeControllers.set(req.jobId, ctrl);

  void (async () => {
    const start = performance.now();
    let scratchCopy: Uint8Array | null = null;
    try {
      const buf = req.input.buffer;
      if (buf === undefined) {
        post({
          type: 'error',
          jobId: req.jobId,
          code: 'CORRUPT_INPUT',
          message: 'No input buffer provided to inspect worker.',
          recoverable: true
        });
        return;
      }

      const bytes = new Uint8Array(buf);
      const includeEntropy = req.config.includeEntropy !== false;
      post({
        type: 'progress',
        jobId: req.jobId,
        event: {
          jobId: req.jobId,
          phase: 'Inspecting magic bytes & computing SHA-256',
          percent: 35,
          bytesProcessed: 0,
          bytesTotal: bytes.byteLength,
          message: `Analyzing ${req.input.filename}`
        }
      });

      const magic = detectMagicBytes(bytes, req.input.filename);
      if (ctrl.signal.aborted) {
        post({
          type: 'error',
          jobId: req.jobId,
          code: 'ABORTED',
          message: 'Inspection aborted.',
          recoverable: true
        });
        return;
      }

      const digestHex = await sha256Hex(bytes);
      const entropy = includeEntropy ? shannonEntropy(bytes) : 0;

      // Preserve bytes cleanly for downstream chaining in a multi-step recipe.
      const outBuffer = new ArrayBuffer(bytes.byteLength);
      scratchCopy = new Uint8Array(outBuffer);
      scratchCopy.set(bytes);
      scratchCopy = null; // Ownership transferred below.

      const warnings: string[] = [];
      if (magic.extensionMismatch) {
        warnings.push(
          `Extension mismatch: filename "${req.input.filename}" does not match detected magic type "${magic.mimeType}".`
        );
      }

      const result: NodeResult = {
        output: {
          id: `${req.input.id}:inspected`,
          mimeType: magic.mimeType,
          byteLength: bytes.byteLength,
          filename: req.input.filename,
          buffer: outBuffer,
          volatile: req.volatileRamOnly,
          metadata: {
            detectedLabel: magic.label,
            detectedMime: magic.mimeType,
            confidence: magic.confidence,
            extensionMismatch: magic.extensionMismatch,
            signatureHex: magic.signatureHex,
            sha256: digestHex,
            entropyBitsPerByte: entropy,
            byteLength: bytes.byteLength
          }
        },
        metrics: {
          inputBytes: bytes.byteLength,
          outputBytes: bytes.byteLength,
          durationMs: Math.max(1, Math.round(performance.now() - start)),
          findingsCount: magic.extensionMismatch ? 1 : 0
        },
        warnings
      };

      post({ type: 'result', jobId: req.jobId, result }, [outBuffer]);
    } catch (err) {
      post({
        type: 'error',
        jobId: req.jobId,
        code: 'INTERNAL',
        message: err instanceof Error ? err.message : String(err),
        recoverable: false
      });
    } finally {
      if (scratchCopy !== null) {
        zeroize(scratchCopy);
      }
      if (req.volatileRamOnly && req.input.buffer !== undefined) {
        zeroize(req.input.buffer);
      }
      activeControllers.delete(req.jobId);
    }
  })();
});
