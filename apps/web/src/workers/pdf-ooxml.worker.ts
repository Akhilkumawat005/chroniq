import { zeroize, type NodeResult, type WorkerRequest, type WorkerResponse } from '@workbench/core';
import { compressImageWasm, compressOoxml, compressPdfPreservingText } from '@workbench/engine-compress';
import { previewParquetBuffer } from '@workbench/engine-data-forensics';
import {
  convertDocxToPdf,
  convertPptxToPdf,
  convertXlsxToPdf,
  decryptPdfWithQpdf,
  encryptPdfAes256,
  generateLocalSignerIdentity,
  repairPdfWithQpdf,
  scrubPdfDeep,
  signPdfIncremental
} from '@workbench/engine-pdf-compliance';
import { PDFDocument, PageSizes } from 'pdf-lib';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;

function copyToAb(bytes: Uint8Array): ArrayBuffer {
  const out = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(out).set(bytes);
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
      if (buf === undefined) throw new Error('No input buffer supplied to pdf-ooxml worker.');
      const bytes = new Uint8Array(buf);
      let result: NodeResult;

      if (req.nodeId === 'compress.pdf.target_size') {
        const compressed = await compressPdfPreservingText(bytes, {
          quality: typeof req.config.quality === 'number' ? req.config.quality : 72,
          targetBytes: typeof req.config.targetBytes === 'number' ? req.config.targetBytes : undefined,
          recompressJpeg: async (jpegBytes, q) => {
            const out = await compressImageWasm(jpegBytes, 'image/jpeg', { format: 'jpeg', quality: q });
            return out.bytes;
          }
        });
        const outBuf = copyToAb(compressed.bytes);
        result = {
          output: {
            id: `${req.input.id}:pdf-compressed`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `compressed-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              pageCount: compressed.pageCount,
              imagesFound: compressed.imagesFound,
              imagesRecompressed: compressed.imagesRecompressed,
              qualityUsed: compressed.qualityUsed,
              metTarget: compressed.metTarget
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            guardTriggered: compressed.guardTriggered
          },
          warnings: compressed.warnings
        };
      } else if (req.nodeId === 'compress.ooxml.media') {
        const jpegQuality = typeof req.config.jpegQuality === 'number' ? req.config.jpegQuality : 74;
        const optimized = await compressOoxml(
          bytes,
          async (mediaBytes, mimeType) => {
            if (mimeType === 'image/jpeg') {
              const out = await compressImageWasm(mediaBytes, 'image/jpeg', { format: 'jpeg', quality: jpegQuality });
              return out.bytes;
            }
            if (mimeType === 'image/png') {
              const out = await compressImageWasm(mediaBytes, 'image/png', { format: 'oxipng', quality: 100, oxipngLevel: 2 });
              return out.bytes;
            }
            return mediaBytes;
          },
          9
        );
        const outBuf = copyToAb(optimized.bytes);
        result = {
          output: {
            id: `${req.input.id}:ooxml-opt`,
            mimeType: req.input.mimeType,
            byteLength: outBuf.byteLength,
            filename: `optimized-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              mediaEntriesFound: optimized.mediaEntriesFound,
              formulasPreserved: optimized.formulasPreserved,
              totalDecompressedBytes: optimized.totalDecompressedBytes
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            guardTriggered: optimized.guardTriggered
          },
          warnings: optimized.warnings
        };
      } else if (req.nodeId === 'pdf.decrypt.qpdf') {
        const pw = typeof req.config.password === 'string' ? req.config.password : '';
        const wasmBinary = req.config.wasmBinary;
        if (!(wasmBinary instanceof ArrayBuffer)) {
          throw new Error('Missing pre-fetched qpdf.wasm binary buffer.');
        }
        const decrypted = await decryptPdfWithQpdf(bytes, pw, wasmBinary);
        const outBuf = copyToAb(decrypted);
        result = {
          output: {
            id: `${req.input.id}:decrypted`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `unlocked-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { engine: 'qpdf-wasm (Apache-2.0)', decryptedBytes: outBuf.byteLength }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: []
        };
      } else if (req.nodeId === 'pdf.repair.qpdf') {
        const wasmBinary = req.config.wasmBinary;
        if (!(wasmBinary instanceof ArrayBuffer)) {
          throw new Error('Missing pre-fetched qpdf.wasm binary buffer.');
        }
        const repaired = await repairPdfWithQpdf(bytes, wasmBinary);
        const outBuf = copyToAb(repaired.bytes);
        result = {
          output: {
            id: `${req.input.id}:repaired`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `repaired-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              engine: 'qpdf-wasm (Apache-2.0)',
              linearized: repaired.linearized,
              recoveryMethod: repaired.recoveryMethod,
              exitCode: repaired.exitCode,
              warningsCount: repaired.warnings.length
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: repaired.warnings
        };
      } else if (req.nodeId === 'pdf.encrypt.aes256') {
        const pw = typeof req.config.password === 'string' ? req.config.password : '';
        const encrypted = await encryptPdfAes256(bytes, {
          userPassword: pw,
          allowPrinting: req.config.allowPrinting !== false,
          allowCopying: req.config.allowCopying === true,
          allowModifying: req.config.allowModifying === true
        });
        const outBuf = copyToAb(encrypted);
        result = {
          output: {
            id: `${req.input.id}:aes256`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `locked-aes256-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { algorithm: 'AES-256 (V=5/R=6)' }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: []
        };
      } else if (req.nodeId === 'pdf.sign.incremental') {
        const cn = typeof req.config.commonName === 'string' ? req.config.commonName : 'Chroniq User';
        const identity = await generateLocalSignerIdentity(cn);
        const signed = await signPdfIncremental(bytes, {
          identity,
          reason: typeof req.config.reason === 'string' ? req.config.reason : 'Signed offline locally'
        });
        const outBuf = copyToAb(signed.bytes);
        result = {
          output: {
            id: `${req.input.id}:signed`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `signed-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              subFilter: 'adbe.pkcs7.detached',
              byteRange: signed.byteRange.join(' '),
              cmsDerLength: signed.cmsDerLength,
              certificateSha256Hex: signed.certificateSha256Hex
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: ['Signed with locally generated self-signed X.509 identity (offline mode).']
        };
      } else if (req.nodeId === 'pdf.scrub.deep') {
        const scrubbed = await scrubPdfDeep(bytes);
        let finalBytes = scrubbed.bytes;
        const warnings: string[] = [];
        const wasmBinary = req.config.wasmBinary;
        let linearized = false;
        if (wasmBinary instanceof ArrayBuffer) {
          try {
            const lin = await repairPdfWithQpdf(scrubbed.bytes, wasmBinary);
            finalBytes = lin.bytes;
            linearized = lin.linearized;
            warnings.push(...lin.warnings);
          } catch {
            warnings.push('Linearization skipped; metadata/XMP/actions were still scrubbed via pdf-lib rebuild.');
          }
        }
        const outBuf = copyToAb(finalBytes);
        result = {
          output: {
            id: `${req.input.id}:scrubbed-pdf`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `scrubbed-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              strippedInfoFields: scrubbed.strippedInfoFields,
              strippedXmp: scrubbed.strippedXmp,
              removedActions: scrubbed.removedActions.join(', ') || 'none',
              linearized,
              bytes: outBuf.byteLength
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start)),
            findingsCount: scrubbed.removedActions.length + (scrubbed.strippedXmp ? 1 : 0)
          },
          warnings
        };
      } else if (req.nodeId === 'pdf.resize') {
        const sizeName = req.config.paperSize === 'Letter' ? 'Letter' : req.config.paperSize === 'Legal' ? 'Legal' : 'A4';
        const [tw, th] = PageSizes[sizeName];
        const srcDoc = await PDFDocument.load(bytes);
        const outDoc = await PDFDocument.create();
        const srcPages = srcDoc.getPages();
        for (const sp of srcPages) {
          const embedded = await outDoc.embedPage(sp);
          const target = outDoc.addPage([tw, th]);
          const scale = Math.min(tw / Math.max(1, embedded.width), th / Math.max(1, embedded.height));
          const dw = embedded.width * scale;
          const dh = embedded.height * scale;
          target.drawPage(embedded, {
            x: (tw - dw) / 2,
            y: (th - dh) / 2,
            width: dw,
            height: dh
          });
        }
        const outBytes = await outDoc.save({ useObjectStreams: true });
        const outBuf = copyToAb(outBytes);
        result = {
          output: {
            id: `${req.input.id}:resized`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `resized-${sizeName.toLowerCase()}-${req.input.filename}`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { paperSize: sizeName, pages: srcPages.length, scaledContent: true }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: []
        };
      } else if (req.nodeId === 'office.docx.toPdf') {
        const conv = await convertDocxToPdf(bytes);
        const outBuf = copyToAb(conv.bytes);
        result = {
          output: {
            id: `${req.input.id}:docx-pdf`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename.replace(/\.docx$/i, '') || 'document'}.pdf`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { paragraphs: conv.paragraphs, images: conv.images, bytes: outBuf.byteLength }
          },
          metrics: { inputBytes: bytes.byteLength, outputBytes: outBuf.byteLength, durationMs: Math.max(1, Math.round(performance.now() - start)) },
          warnings: conv.warnings
        };
      } else if (req.nodeId === 'office.pptx.toPdf') {
        const conv = await convertPptxToPdf(bytes);
        const outBuf = copyToAb(conv.bytes);
        result = {
          output: {
            id: `${req.input.id}:pptx-pdf`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename.replace(/\.pptx$/i, '') || 'slides'}.pdf`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { slides: conv.slides, images: conv.images, bytes: outBuf.byteLength }
          },
          metrics: { inputBytes: bytes.byteLength, outputBytes: outBuf.byteLength, durationMs: Math.max(1, Math.round(performance.now() - start)) },
          warnings: conv.warnings
        };
      } else if (req.nodeId === 'office.xlsx.toPdf') {
        const conv = await convertXlsxToPdf(bytes);
        const outBuf = copyToAb(conv.bytes);
        result = {
          output: {
            id: `${req.input.id}:xlsx-pdf`,
            mimeType: 'application/pdf',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename.replace(/\.xlsx$/i, '') || 'workbook'}.pdf`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: { sheets: conv.sheets, rows: conv.rows, bytes: outBuf.byteLength }
          },
          metrics: { inputBytes: bytes.byteLength, outputBytes: outBuf.byteLength, durationMs: Math.max(1, Math.round(performance.now() - start)) },
          warnings: conv.warnings
        };
      } else if (req.nodeId === 'data.parquet.preview') {
        const preview = await previewParquetBuffer(copyToAb(bytes), 100);
        const encoded = new TextEncoder().encode(JSON.stringify(preview, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v), 2));
        const outBuf = copyToAb(encoded);
        result = {
          output: {
            id: `${req.input.id}:parquet-preview`,
            mimeType: 'application/json',
            byteLength: outBuf.byteLength,
            filename: `${req.input.filename}.preview.json`,
            buffer: outBuf,
            volatile: req.volatileRamOnly,
            metadata: {
              numRows: preview.numRows,
              columnCount: preview.columns.length
            }
          },
          metrics: {
            inputBytes: bytes.byteLength,
            outputBytes: outBuf.byteLength,
            durationMs: Math.max(1, Math.round(performance.now() - start))
          },
          warnings: []
        };
      } else {
        throw new Error(`Unknown pdf-ooxml nodeId: ${req.nodeId}`);
      }

      const transfer = result.output.buffer !== undefined ? [result.output.buffer] : [];
      workerScope.postMessage({ type: 'result', jobId: req.jobId, result } satisfies WorkerResponse, transfer);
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
