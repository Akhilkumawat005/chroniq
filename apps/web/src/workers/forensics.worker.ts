import { zeroize, type NodeResult, type WorkerRequest, type WorkerResponse } from '@workbench/core';
import {
  computeDigests,
  decodeProtobufWire,
  inspectX509Certificate,
  sanitizeHar
} from '@workbench/engine-data-forensics';
import {
  inspectPdfForensics,
  scrubImageForensics,
  scrubOoxmlForensics
} from '@workbench/engine-pdf-compliance';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

function toJsonBuffer(value: unknown): ArrayBuffer {
  const encoded = new TextEncoder().encode(JSON.stringify(value, null, 2));
  const out = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(out).set(encoded);
  return out;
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
        throw new Error('No input buffer supplied to forensics worker.');
      }
      const bytes = new Uint8Array(buf);
      let result: NodeResult;

      if (req.nodeId === 'forensics.har.sanitize') {
        const rawText = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const sanitized = sanitizeHar(rawText, {
          stripCookies: req.config.stripCookies !== false,
          stripAuthHeaders: req.config.stripAuthHeaders !== false,
          stripPostBodies: req.config.stripPostBodies !== false,
          stripUrlCredentials: req.config.stripUrlCredentials !== false,
          stripJwtAndApiKeys: req.config.stripJwtAndApiKeys !== false
        });
        const outBuf = toJsonBuffer({
          sanitized: JSON.parse(sanitized.sanitizedJson),
          countsByCategory: sanitized.countsByCategory,
          diffLines: sanitized.diffLines
        });
        result = {
          output: {
            id: `${req.input.id}:har-clean`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: req.input.filename.replace(/\.har$/i, '') + '.sanitized.har',
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              findingsCount: sanitized.findingsCount,
              categories: Object.keys(sanitized.countsByCategory).join(', ') || 'none'
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: sanitized.findingsCount
          },
          warnings: []
        };
      } else if (req.nodeId === 'forensics.image.scrub') {
        const scrubbed = scrubImageForensics(bytes);
        const outBuf = new ArrayBuffer(scrubbed.bytes.byteLength);
        new Uint8Array(outBuf).set(scrubbed.bytes);
        result = {
          output: {
            id: `${req.input.id}:scrubbed`,
            mimeType: scrubbed.format === 'png' ? 'image/png' : scrubbed.format === 'jpeg' ? 'image/jpeg' : req.input.mimeType,
            byteLength: outBuf.byteLength,
            filename: `clean-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              format: scrubbed.format,
              removedBytes: scrubbed.removedBytes,
              trailingBytesRemoved: scrubbed.trailingBytesRemoved,
              findings: scrubbed.findings.join(' | ') || 'No metadata found'
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: scrubbed.findings.length
          },
          warnings: scrubbed.format === 'unsupported' ? ['Unsupported image format for lossless header scrub.'] : []
        };
      } else if (req.nodeId === 'forensics.ooxml.scrub') {
        const scrubbed = scrubOoxmlForensics(bytes);
        const outBuf = new ArrayBuffer(scrubbed.bytes.byteLength);
        new Uint8Array(outBuf).set(scrubbed.bytes);
        result = {
          output: {
            id: `${req.input.id}:ooxml-clean`,
            mimeType: req.input.mimeType,
            byteLength: outBuf.byteLength,
            filename: `scrubbed-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              skipped: scrubbed.skipped,
              strippedCount: scrubbed.strippedEntries.length,
              externalLinksNeutralized: scrubbed.externalLinksNeutralized,
              mediaFilesScrubbed: scrubbed.mediaFilesScrubbed
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: scrubbed.findings.length
          },
          warnings: scrubbed.skipped ? scrubbed.findings : []
        };
      } else if (req.nodeId === 'forensics.pdf.inspect') {
        const report = inspectPdfForensics(bytes);
        const outBuf = toJsonBuffer(report);
        result = {
          output: {
            id: `${req.input.id}:pdf-forensics`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename}.forensics.json`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              eofRevisionCount: report.eofRevisionCount,
              hasJavaScript: report.hasJavaScript,
              externalUriCount: report.externalUriCount,
              isEncrypted: report.isEncrypted
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: report.findings.length
          },
          warnings: report.findings
        };
      } else if (req.nodeId === 'forensics.protobuf.decode') {
        const fields = decodeProtobufWire(bytes);
        const outBuf = toJsonBuffer({ fields });
        result = {
          output: {
            id: `${req.input.id}:protobuf`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename}.decoded.json`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { fieldCount: fields.length }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: []
        };
      } else if (req.nodeId === 'forensics.x509.inspect') {
        const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
        const input = text.includes('BEGIN CERTIFICATE') ? text : bytes;
        const summary = await inspectX509Certificate(input);
        const outBuf = toJsonBuffer(summary);
        result = {
          output: {
            id: `${req.input.id}:x509`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename}.x509.json`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              subject: summary.subject,
              expired: summary.isExpired,
              sha256Fingerprint: summary.sha256Fingerprint
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: summary.isExpired ? ['Certificate validity period has expired.'] : []
        };
      } else if (req.nodeId === 'crypto.hash.multi') {
        const digests = computeDigests(bytes);
        const outBuf = toJsonBuffer(digests);
        result = {
          output: {
            id: `${req.input.id}:digests`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename}.digests.json`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: digests
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: []
        };
      } else {
        throw new Error(`Unknown forensics nodeId: ${req.nodeId}`);
      }

      const transfer = result.output.buffer !== undefined ? [result.output.buffer] : [];
      workerScope.postMessage({ type: 'result', jobId: req.jobId, result } satisfies WorkerResponse, transfer);
    } catch (err) {
      workerScope.postMessage({
        type: 'error',
        jobId: req.jobId,
        code: 'CORRUPT_INPUT',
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
