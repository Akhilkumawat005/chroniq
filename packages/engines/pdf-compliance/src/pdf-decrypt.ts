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

export async function decryptPdfWithQpdf(
  encryptedPdf: Uint8Array,
  password: string,
  wasmBinary: ArrayBuffer,
  createQpdf?: QpdfFactory
): Promise<Uint8Array> {
  if (encryptedPdf.byteLength === 0) {
    throw new Error('Input PDF file is empty.');
  }
  const factory = createQpdf ?? (await loadQpdfFactory());
  const stderrLines: string[] = [];
  let instantiateError: unknown = null;
  let settled = false;
  let timerId: ReturnType<typeof globalThis.setTimeout> | undefined;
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
