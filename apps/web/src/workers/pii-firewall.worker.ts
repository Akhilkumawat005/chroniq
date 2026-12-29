import { zeroize, type NodeResult, type WorkerRequest, type WorkerResponse } from '@workbench/core';
import {
  anonymizeForLlm,
  generateVaultKey,
  rehydrateFromLlm,
  type EncryptedPiiVault
} from '@workbench/engine-pii-firewall';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

// Non-extractable session CryptoKey kept strictly inside Zone B worker memory.
let sessionVaultKey: CryptoKey | null = null;
let lastVault: EncryptedPiiVault | null = null;

function toJsonAb(data: unknown): ArrayBuffer {
  const bytes = new TextEncoder().encode(JSON.stringify(data, null, 2));
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
  return out;
}

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  if (req.type === 'dispose') {
    sessionVaultKey = null;
    lastVault = null;
    workerScope.postMessage({ type: 'disposed', jobId: req.jobId } satisfies WorkerResponse);
    return;
  }
  if (req.type !== 'run') return;

  void (async () => {
    const start = performance.now();
    try {
      const buf = req.input.buffer;
      if (buf === undefined) throw new Error('No input buffer provided to PII firewall worker.');
      const text = new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(buf));
      sessionVaultKey ??= await generateVaultKey();

      if (req.nodeId === 'ai.pii.anonymize') {
        const res = await anonymizeForLlm(text, sessionVaultKey);
        lastVault = res.vault;
        const outBuf = toJsonAb(res);
        const result: NodeResult = {
          output: {
            id: `${req.input.id}:pii-clean`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: 'pii-anonymized.json',
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              totalReplaced: res.totalReplaced,
              leakCheckPassed: res.leakCheckPassed,
              vaultAlgorithm: res.vault.algorithm,
              vaultTokenCount: res.vault.tokenCount
            }
          },
          metrics: {
            inputBytes: buf.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: res.totalReplaced
          },
          warnings: res.leakCheckPassed ? [] : [`Leak check flagged: ${res.leakedSamples.join(', ')}`]
        };
        workerScope.postMessage({ type: 'result', jobId: req.jobId, result } satisfies WorkerResponse, [
          outBuf
        ]);
      } else if (req.nodeId === 'ai.pii.rehydrate') {
        if (lastVault === null) {
          throw new Error('No encrypted PII vault exists yet. Run Anonymize first.');
        }
        const restored = await rehydrateFromLlm(text, lastVault, sessionVaultKey);
        const outBuf = toJsonAb(restored);
        const result: NodeResult = {
          output: {
            id: `${req.input.id}:pii-restored`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: 'pii-rehydrated.json',
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { restoredCount: restored.restoredCount }
          },
          metrics: {
            inputBytes: buf.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: restored.restoredCount
          },
          warnings: []
        };
        workerScope.postMessage({ type: 'result', jobId: req.jobId, result } satisfies WorkerResponse, [
          outBuf
        ]);
      } else {
        throw new Error(`Unknown PII firewall nodeId: ${req.nodeId}`);
      }
    } catch (err) {
      workerScope.postMessage({
        type: 'error',
        jobId: req.jobId,
        code: 'INTERNAL',
        message: err instanceof Error ? err.message : String(err),
        recoverable: true
      } satisfies WorkerResponse);
    } finally {
      if (req.volatileRamOnly && req.input.buffer !== undefined) {
        zeroize(req.input.buffer);
      }
    }
  })();
});
