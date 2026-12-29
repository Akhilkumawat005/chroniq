# Starter Dependency License & Security Audit Matrix

Verify exact latest patch versions before pinning in `package.json` (zero `^`, `~`, or `"latest"`). Record every transitive native/WASM codec notice here.

| Package / Asset | Verified Reference Version | License | Commercial / Copyleft Risk & Notes |
| :--- | :--- | :--- | :--- |
| `@jsquash/jpeg` | `1.6.0` | Apache-2.0 | Permissive; wraps MozJPEG / libjpeg-turbo (BSD-3-Clause, IJG, Zlib). |
| `@jsquash/oxipng` | `2.3.0` | Apache-2.0 | Permissive; wraps OxiPNG `9.1.1` (MIT). |
| `@jsquash/webp` | `1.5.0` | Apache-2.0 | Permissive; wraps libwebp (BSD-3-Clause). |
| `@jsquash/avif` | `2.1.1` | Apache-2.0 | Permissive; lazy-load on demand. |
| `libimagequant` | Excluded | **GPL-3.0 / Commercial** | **EXCLUDED from default build.** MIT WASM wrappers inherit GPL-3.0/commercial obligations. |
| `fflate` | `0.8.4` | MIT | Permissive; enforces 250 MB decompressed RAM + output buffer caps. |
| `pdf-lib` | `1.17.1` | MIT | Permissive; verify `@pdf-lib/fontkit` notices before redistribution. |
| `pdfjs-dist` | `6.5.438` | Apache-2.0 | Permissive; self-host worker, CMaps, and WASM files. |
| `@pdfsmaller/pdf-encrypt` | `1.2.0` | MIT | Supports AES-256 (V=5/R=6) + RC4. **FORBIDDEN: `@pdfsmaller/pdf-encrypt-lite` (RC4-128 only).** |
| `@jspawn/qpdf-wasm` | `0.0.2` | Apache-2.0 | Permissive; structural repair, linearization, history collapse, encryption. |
| `mupdf` (`mupdf.js`) | Excluded | **AGPL-3.0** | **Copyleft! EXCLUDED from default build.** Isolate behind optional `packages/engines/optional-copyleft/` only. |
| `mediabunny` | `1.66.8` | MPL-2.0 | File-level copyleft on modified library files only; zero deps. |
| `@mediabunny/aac-encoder` | `1.66.8` | MPL-2.0 | Wraps FFmpeg `libavcodec`/`libavutil` (**LGPL-2.1+** notice preserved). |
| `@mediabunny/mp3-encoder` | `1.66.8` | MPL-2.0 | Wraps LAME (**LGPL-2.0+** notice preserved). |
| `@mediabunny/flac-encoder` | `1.66.8` | MPL-2.0 | Wraps `libFLAC` (**BSD-3-Clause**). |
| `ffmpeg.wasm` (`@ffmpeg/core`) | Excluded | MIT / LGPL / **GPL** | **TRAP:** default `@ffmpeg/core` enables GPL components! Excluded from default build. |
| `@duckdb/duckdb-wasm` | `1.33.1-dev57.0` | MIT | Permissive; self-host WASM & workers (disable remote autoload under strict CSP). |
| `hyparquet` | `1.35.3` | MIT | Permissive; zero deps. |
| `hyparquet-writer` | `0.18.12` | MIT | Permissive; Parquet writer companion. |
| `@noble/ciphers` | `2.5.0` | MIT | Permissive; note JS memory zeroization limits. |
| `@noble/hashes` | `2.5.1` | MIT | Permissive; Argon2id + PBKDF2-HMAC-SHA256 + SHA-256/512/BLAKE3. |
| `@msgpack/msgpack` | `3.1.3` | ISC | Permissive; MessagePack codec. |
| `cbor-x` | `1.6.12` | MIT | Permissive; CBOR codec. |
| `@myriaddreamin/typst.ts` | `0.7.0` | Apache-2.0 | Permissive; self-host compiler (`0.7.0`) + renderer (`0.7.0`) WASM modules. |
| `@huggingface/transformers` | `4.4.0` | Apache-2.0 | Permissive; local model paths only (`allowRemoteModels = false`, zero HF Hub runtime fetches). |
| `onnxruntime-web` | `1.31.1` | MIT | Permissive; self-host WASM/JSEP runtime binaries. |
| `tesseract.js` / `tessdata` | `7.0.0` | Apache-2.0 | Permissive; self-host worker, core WASM, and `4.0.0_best_int` trained data. |
| `@sebastianwessel/quickjs` | `3.1.0` | MIT | Permissive; Dedicated Web Worker with `allowFetch: false`, `allowFs: false`. |
| `@modelcontextprotocol/sdk` | `1.32.3` | MIT | Permissive; local stdio MCP server (`OFFLINE=true`). |
| BEN2 bg-removal weights | Phase 3 | MIT | Permissive; ~219–235 MB fp16 Tier 2 pack (`onnx-community/BEN2-ONNX`). |
| GLiNER v2.1+ INT8 NER | Phase 3 | Apache-2.0 | Use v2.1+ only (avoid v0/v1 CC-BY-NC-4.0). Verify model card weights before bundling. |
