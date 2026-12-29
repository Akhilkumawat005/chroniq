declare module '@jspawn/qpdf-wasm' {
  import type { QpdfFactory } from './pdf-decrypt.ts';
  const createQpdf: QpdfFactory;
  export default createQpdf;
}

declare module '@jspawn/qpdf-wasm/qpdf.js' {
  import type { QpdfFactory } from './pdf-decrypt.ts';
  const createQpdf: QpdfFactory;
  export default createQpdf;
}
