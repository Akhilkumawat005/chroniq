import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const targetRoot = path.join(rootDir, 'apps', 'web', 'public', 'wasm');

const ASSETS = [
  // Compression Studio (Tier 1 — permissive Apache-2.0 / MIT only)
  {
    src: 'packages/engines/compress/node_modules/@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm',
    dest: 'compress/mozjpeg_enc.wasm'
  },
  {
    src: 'packages/engines/compress/node_modules/@jsquash/oxipng/codec/pkg/squoosh_oxipng_bg.wasm',
    dest: 'compress/squoosh_oxipng_bg.wasm'
  },
  {
    src: 'packages/engines/compress/node_modules/@jsquash/webp/codec/enc/webp_enc.wasm',
    dest: 'compress/webp_enc.wasm'
  },
  {
    src: 'packages/engines/compress/node_modules/@jsquash/webp/codec/enc/webp_enc_simd.wasm',
    dest: 'compress/webp_enc_simd.wasm'
  },
  {
    src: 'packages/engines/compress/node_modules/@jsquash/avif/codec/enc/avif_enc.wasm',
    dest: 'compress/avif_enc.wasm'
  },
  // PDF Compliance & Typst Studio (Tier 1)
  {
    src: 'packages/engines/pdf-compliance/node_modules/@jspawn/qpdf-wasm/qpdf.wasm',
    dest: 'pdf/qpdf.wasm'
  },
  {
    src: 'packages/engines/pdf-compliance/node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
    dest: 'pdf/pdf.worker.min.mjs'
  },
  {
    src: 'packages/engines/pdf-compliance/node_modules/@myriaddreamin/typst-ts-web-compiler/pkg/typst_ts_web_compiler_bg.wasm',
    dest: 'typst/typst_ts_web_compiler_bg.wasm'
  },
  {
    src: 'packages/engines/pdf-compliance/node_modules/@myriaddreamin/typst-ts-renderer/pkg/typst_ts_renderer_bg.wasm',
    dest: 'typst/typst_ts_renderer_bg.wasm'
  },
  // DuckDB-WASM (Tier 1)
  {
    src: 'packages/engines/data-forensics/node_modules/@duckdb/duckdb-wasm/dist/duckdb-mvp.wasm',
    dest: 'duckdb/duckdb-mvp.wasm'
  },
  {
    src: 'packages/engines/data-forensics/node_modules/@duckdb/duckdb-wasm/dist/duckdb-eh.wasm',
    dest: 'duckdb/duckdb-eh.wasm'
  },
  {
    src: 'packages/engines/data-forensics/node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser-mvp.worker.js',
    dest: 'duckdb/duckdb-browser-mvp.worker.js'
  },
  {
    src: 'packages/engines/data-forensics/node_modules/@duckdb/duckdb-wasm/dist/duckdb-browser-eh.worker.js',
    dest: 'duckdb/duckdb-browser-eh.worker.js'
  }
];

let copied = 0;
let missing = 0;

for (const item of ASSETS) {
  const from = path.join(rootDir, item.src);
  const to = path.join(targetRoot, item.dest);
  if (!fs.existsSync(from)) {
    console.warn(`[stage-assets] Missing optional source: ${item.src}`);
    missing += 1;
    continue;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  copied += 1;
}

console.log(`[stage-assets] Staged ${copied} self-hosted WASM/worker assets into apps/web/public/wasm/ (missing=${missing}).`);
