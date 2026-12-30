/// <reference path="./qpdf-wasm.d.ts" />
/**
 * Real offline PDF decryption powered by @jspawn/qpdf-wasm (Apache-2.0, qpdf.wasm).
 * Accepts pre-fetched wasmBinary so Zone B (connect-src 'none') never calls fetch().
 */
export interface QpdfModuleLike {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
    unlink(path: string): void;
  };
  callMain(args: string[]): number;
}

export type QpdfFactory = (options: {
  noInitialRun: boolean;
  instantiateWasm: (
    imports: WebAssembly.Imports,
    successCallback: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void
  ) => WebAssembly.Exports;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
}) => Promise<QpdfModuleLike>;

export async function loadQpdfFactory(): Promise<QpdfFactory> {
  const mod = await import('@jspawn/qpdf-wasm/qpdf.js');
  const candidate = (mod as unknown as { default?: QpdfFactory; Module?: QpdfFactory }).default
    ?? (mod as unknown as { Module?: QpdfFactory }).Module
    ?? (mod as unknown as QpdfFactory);
  if (typeof candidate !== 'function') {
    throw new Error('qpdf-wasm factory failed to initialize.');
  }
  return candidate;
}

export async function initQpdf(
  wasmBinary: ArrayBuffer,
  createQpdf?: QpdfFactory,
  initTimeoutMs = 15_000
): Promise<{ qpdf: QpdfModuleLike; stderrLines: string[] }> {
  const factory = createQpdf ?? (await loadQpdfFactory());
  const stderrLines: string[] = [];
  let instantiateError: unknown = null;
  let settled = false;
  let timerId: ReturnType<typeof globalThis.setTimeout> | undefined;
  const startedAt = Date.now();
  const qpdf = await Promise.race([
    factory({
      noInitialRun: true,
      print: () => {},
      printErr: (line: string) => {
        stderrLines.push(line);
      },
      instantiateWasm: (imports, successCallback) => {
        void WebAssembly.instantiate(wasmBinary, imports)
          .then((res) => {
            successCallback(res.instance, res.module);
          })
          .catch((err) => {
            instantiateError = err;
          });
        return {};
      }
    }),
    new Promise<never>((_, reject) => {
      const check = () => {
        if (settled) return;
        if (instantiateError !== null) {
          reject(instantiateError);
        } else if (Date.now() - startedAt >= initTimeoutMs) {
          reject(new Error(`qpdf-wasm initialization timed out after ${initTimeoutMs} ms.`));
        } else {
          timerId = globalThis.setTimeout(check, 25);
        }
      };
      timerId = globalThis.setTimeout(check, 25);
    })
  ]).finally(() => {
    settled = true;
    if (timerId !== undefined) globalThis.clearTimeout(timerId);
  });
  return { qpdf, stderrLines };
}

export async function decryptPdfWithQpdf(
  encryptedPdf: Uint8Array,
  password: string,
  wasmBinary: ArrayBuffer,
  createQpdf?: QpdfFactory
): Promise<Uint8Array> {
  if (encryptedPdf.byteLength === 0) {
    throw new Error('Input PDF file is empty.');
  }
  const { qpdf, stderrLines } = await initQpdf(wasmBinary, createQpdf);

  const inPath = '/in.pdf';
  const outPath = '/out.pdf';
  try {
    qpdf.FS.writeFile(inPath, encryptedPdf);
    const args = password.length > 0
      ? [`--password=${password}`, '--decrypt', inPath, outPath]
      : ['--decrypt', inPath, outPath];
    const rc = qpdf.callMain(args);
    if (rc !== 0 && rc !== 3) {
      const detail = stderrLines.join(' ').trim();
      throw new Error(detail.length > 0 ? detail : `qpdf failed to decrypt PDF (exit code ${rc}). Check password.`);
    }
    const decrypted = qpdf.FS.readFile(outPath);
    if (decrypted.byteLength === 0) {
      throw new Error('qpdf returned an empty PDF output.');
    }
    return new Uint8Array(decrypted);
  } finally {
    try { qpdf.FS.unlink(inPath); } catch { /* ignore */ }
    try { qpdf.FS.unlink(outPath); } catch { /* ignore */ }
  }
}

export async function repairPdfWithQpdf(
  pdfBytes: Uint8Array,
  wasmBinary: ArrayBuffer,
  createQpdf?: QpdfFactory
): Promise<{ bytes: Uint8Array; warnings: string[]; exitCode: number; linearized: boolean; recoveryMethod: string }> {
  if (pdfBytes.byteLength === 0) {
    throw new Error('Input PDF file is empty.');
  }
  const runQpdfOnce = async (
    input: Uint8Array,
    args: string[]
  ): Promise<{ bytes: Uint8Array | null; warnings: string[]; rc: number }> => {
    const { qpdf, stderrLines } = await initQpdf(wasmBinary, createQpdf);
    const inPath = '/in.pdf';
    const outPath = '/out.pdf';
    try {
      qpdf.FS.writeFile(inPath, input);
      const rc = qpdf.callMain([...args, inPath, outPath]);
      let out: Uint8Array | null = null;
      try {
        const raw = qpdf.FS.readFile(outPath);
        if (raw.byteLength > 0) out = new Uint8Array(raw);
      } catch {
        out = null;
      }
      return { bytes: out, warnings: stderrLines.map((l) => l.trim()).filter(Boolean).slice(0, 20), rc };
    } finally {
      try { qpdf.FS.unlink(inPath); } catch { /* ignore */ }
      try { qpdf.FS.unlink(outPath); } catch { /* ignore */ }
    }
  };

  // Pass 1: qpdf repair + linearization.
  const pass1 = await runQpdfOnce(pdfBytes, ['--warning-exit-0', '--linearize']);
  if ((pass1.rc === 0 || pass1.rc === 3) && pass1.bytes !== null) {
    return { bytes: pass1.bytes, warnings: pass1.warnings, exitCode: pass1.rc, linearized: true, recoveryMethod: 'qpdf-linearize' };
  }

  // Pass 2: qpdf plain rewrite (fresh WASM instance).
  const pass2 = await runQpdfOnce(pdfBytes, ['--warning-exit-0']);
  if ((pass2.rc === 0 || pass2.rc === 3) && pass2.bytes !== null) {
    return { bytes: pass2.bytes, warnings: pass2.warnings, exitCode: pass2.rc, linearized: false, recoveryMethod: 'qpdf-rewrite' };
  }

  // Pass 3: Salvage corrupt startxref/xref streams with pdf-lib full object scan, then linearize with qpdf.
  const { PDFDocument } = await import('pdf-lib');
  let salvaged: Uint8Array;
  try {
    const recovered = await PDFDocument.load(pdfBytes, { updateMetadata: false });
    salvaged = await recovered.save({ useObjectStreams: true });
  } catch (err) {
    const detail = pass2.warnings.join(' ').trim();
    throw new Error(detail.length > 0 ? detail : (err instanceof Error ? err.message : 'Unable to repair PDF.'));
  }

  const pass3 = await runQpdfOnce(salvaged, ['--warning-exit-0', '--linearize']);
  if ((pass3.rc === 0 || pass3.rc === 3) && pass3.bytes !== null) {
    return {
      bytes: pass3.bytes,
      warnings: ['Salvaged broken xref/trailer via full object rescan, then linearized with qpdf.', ...pass3.warnings],
      exitCode: pass3.rc,
      linearized: true,
      recoveryMethod: 'pdflib-salvage+qpdf-linearize'
    };
  }
  return {
    bytes: salvaged,
    warnings: ['Salvaged broken xref/trailer via full object rescan.', ...pass2.warnings],
    exitCode: 0,
    linearized: false,
    recoveryMethod: 'pdflib-salvage'
  };
}
