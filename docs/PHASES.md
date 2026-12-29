# Phased Build Execution Roadmap

Execute one phase per conversation (run `/compact` between phases). Always follow `@AGENTS.md`, `@.agents/rules/security-and-wasm.md`, `@docs/PRD.md`, `@docs/architecture.md`, and `@docs/LICENSES.md`.

## Phase 1: Core Shell, OPFS Worker Bus, Recipe Engine, CSP & Tiered PWA
1. Scaffold the pnpm TypeScript (strict) monorepo (`apps/web`, `packages/core`, `packages/engines`, `packages/plugin-sdk`, `packages/mcp-cli`) with exact-pinned dependencies (zero `^`, `~`, or `"latest"`).
2. Implement `packages/core`:
   - `PipelineNode` typed stream/OPFS handle contract (`image/*`, `application/pdf`, `text/csv`, `video/*`, `application/octet-stream`), Recipe AST executor with intermediate stage inspection and abort handling, and `#recipe=` URL-fragment encoder/decoder.
   - Magic-byte file signature detector and runtime capability detector (two-step WebGPU, WebCodecs encoder/decoder probe, OPFS sync handle check, File System Access API check).
   - Dual-Mode Storage Manager: OPFS Dedicated Worker streaming (`createSyncAccessHandle()` in 2 MB chunks + startup/completion temp-file sweeper), IndexedDB workspace presets/history, and **Volatile RAM-Only Mode** (refuses all disk writes and explicitly `.fill(0)` wipes buffers).
3. Implement `apps/web` foundation:
   - Universal Drop + `Cmd+V` clipboard intake + `Cmd+K` command palette + Visual Recipe Pipeline Builder shell with **Web-CLI progressive disclosure** (JSON recipe & flags drawer).
   - Two-zone CSP configuration (`connect-src 'none'` isolated execution context + `connect-src 'self'` pack loader) and the live **Verify Isolation** drawer (deliberate blocked network probe + Airplane Mode self-test guide).
   - Service Worker using `InstallEvent.addRoutes()` (feature-detected for Chrome 123+/Safari 27+ with Firefox `fetch` fallback) + **Offline Pack Manager** UI (`navigator.storage.estimate()`, `persist()`, progress/cancel/evict, and Safari Home Screen guidance).
4. Add `scripts/audit-static.mjs` (enforcing 0 external CDN URLs, 0 inline scripts, 0 blob workers, 0 unpinned deps), Vitest unit tests, and an offline Playwright E2E test confirming zero outbound requests during processing.

## Phase 2: Four Non-AI Flagship Studios & Preset Route Generator
Use `/build-engine` for each studio (can run in parallel across workspaces via `/swarm`):
1. **Compression & Native OOXML Studio** (`packages/engines/compress`):
   - Worker WASM codecs: MozJPEG (`@jsquash/jpeg`), `libimagequant` + Rust OxiPNG (perceptual & pixel-lossless), `libwebp` (`method: 6`, Sharp YUV), lazy `libaom` AVIF (`@jsquash/avif`).
   - Text-preserving PDF compression (`pdf-lib` + MozJPEG XObject recompression + `fflate` + binary-search **Target Size** mode, e.g., "Under 2 MB") keeping vector text selectable.
   - Native OOXML compressor (`.docx`, `.pptx`, `.xlsx` via `fflate`): optimizes `word/media/`, `ppt/media/`, `xl/media/` in place while preserving XML, styles, slides, and Excel formulas untouched; auto-skips encrypted OLE2 and `_xmlsignatures/`.
   - Enforce monotonic no-bloat guard, 250 MB ZIP-bomb RAM guard, and split-screen visual/byte-delta/PSNR verification UI.
2. **Compliance PDF, Deep Forensic Sanitizer & Typst Studio** (`packages/engines/pdf-compliance`):
   - PDF 2.0 **AES-256 encryption** (`@pdfsmaller/pdf-encrypt` or Apache-2.0 `qpdf` WASM — NEVER RC4-only `pdf-encrypt-lite`).
   - Cryptographic **X.509 / PKCS#7 PAdES digital signing** (`.p12`/`.pfx` import or local RSA key generation) appended via byte-perfect **incremental PDF updates** (plus optional RFC 3161 TSA timestamping hook).
   - Dual redaction modes: content-stream text-preserving redaction (isolate any AGPL MuPDF module cleanly and document commercial dual-licensing boundaries in `docs/LICENSES.md`) AND high-assurance **Sanitize-by-Reconstruction** (rasterize -> local OCR -> fresh PDF).
   - Deep Forensic Metadata & History Scrubber:
     - PDF: inventory `/Info` vs. XMP mismatches, revision counts, embedded JS, external URI callbacks; collapse incremental update history (`qpdf --linearize` or full rebuild).
     - OOXML: strip `docProps/core.xml`, `app.xml`, `custom.xml`, `docProps/thumbnail.jpeg`, comments, tracked changes, `rsids`, pivot caches, external relationship canary URLs, and embedded media EXIF.
     - Images: strip EXIF, GPS, XMP, vendor MakerNotes, embedded thumbnails, MPF secondary images, and trailing bytes after JPEG EOI (or decode-to-pixels clean re-encode).
   - Fast **Typst WASM (`typst.ts`)** live typesetting editor (plus optional Tier 2 BusyTeX/GlyphTeX pack hook).
3. **WebCodecs Hardware Media Studio** (`packages/engines/media-webcodecs`):
   - Powered by **Mediabunny** (MPL-2.0) over browser **WebCodecs** with lazy byte-range reading and `StreamTarget` streaming so large videos never fill RAM.
   - Probe codec support first; support instant lossless **MOV -> MP4 transmuxing** (no re-encode), hardware trim, resize, rotate, crop, and modular audio encoder extensions (`@mediabunny/aac-encoder`, `mp3-encoder`, `flac-encoder`).
   - Note: Keep `ffmpeg.wasm` strictly optional/lazy and gated behind explicit GPL build review in `docs/LICENSES.md`.
4. **Local SQL, Parquet & Developer Forensics Studio** (`packages/engines/data-forensics`):
   - **DuckDB-WASM** (Dedicated Worker) + **Hyparquet** (<70 KB instant preview) supporting 100-200 MB multi-file CSV/JSONL/Parquet SQL joins, column profiling, and Parquet/CSV export.
   - **HAR Waterfall & Secret Sanitizer**: strips cookies, `Authorization` headers, JWTs, API keys, URL credentials, POST bodies, and custom keys with a **side-by-side visual diff** before export.
   - **Schema-less Protobuf wire-format decoder**, MessagePack/CBOR converter, X.509 certificate chain inspector, and CyberChef-style multi-stage encoding/hashing/crypto recipes powered by Web Crypto + `@noble/hashes` + `@noble/ciphers` (Argon2id + PBKDF2 `>= 600,000` iterations).
5. **Preset Route Generator**: Data-driven localized SEO landing route generator emitting 30+ initial preset routes wired directly to these hardened engines (e.g., `/mov-to-mp4-no-reencode`, `/compress-docx-images`, `/sanitize-har-file`, `/pdf-under-2mb`, `/redact-pdf-for-legal`, `/anonymize-pii-for-chatgpt`).
6. Verify every engine with corpus unit tests (asserting selectable text, Excel formula preservation, and zero bloat) and offline Playwright E2E tests.

## Phase 3: Opt-In Tier 2 On-Device AI Packs (WebGPU + WASM Fallback)
Use `/build-engine` for all four Tier 2 AI modules:
1. Gate every AI model strictly through the **Offline Pack Manager** (zero auto-download on initial load; explicit size badges, download progress, cancel, and eviction).
2. Build a shared `Transformers.js` v4 / ONNX Runtime Web worker runner using the two-step WebGPU detector (`navigator.gpu` + `await navigator.gpu.requestAdapter() !== null`) with automatic WASM CPU fallback and mandatory `dispose()`/`unload()` GPU cleanup on unmount.
3. Implement the four AI Recipe Nodes:
   - **Reversible Pre-LLM PII Firewall**: hybrid regex (SSN, Luhn credit cards, IBAN, JWT, API keys) + quantized local ONNX NER (INT8 XLM-RoBERTa / GLiNER) + **AES-256-GCM encrypted local token vault** (`[PERSON_1]`, `[ORG_1]`) + 1-click ChatGPT/Claude response rehydration UI + deterministic leak-check test suite.
   - **BEN2 Background Removal** (MIT, ~219 MB fp16 weights, WebGPU + WASM fallback) with alpha-checkerboard split comparison.
   - **Multi-Engine Offline OCR**: **PaddleOCR (`PP-OCRv5`/`PP-OCRv6`)** ONNX WebGPU/CPU default + lightweight **Tesseract.js** (~4.3 MB) fallback for Data Saver / 100+ scripts; chain directly into PDF Searchable Layer and Sanitize-by-Reconstruction pipelines.
   - **Local Whisper / Moonshine Audio Transcription** chained into an interactive `.srt`/`.vtt` subtitle editor.
4. Verify simulated no-WebGPU fallback, VRAM unload on unmount, and zero outbound requests once packs are cached.

## Phase 4: OS Integration, P2P Transfer, Plugin Sandbox, MCP CLI & Air-Gap Release
1. **OS-Native PWA Bridges**: Add manifest `file_handlers` + `share_target`, consume files in `window.launchQueue.setConsumer()`, validate by magic bytes (never extension), and require explicit confirmation before writing back to any source handle.
2. **P2P Phone Drop Drawer**: Build a PairDrop-style encrypted WebRTC peer-to-peer phone-to-desktop transfer drawer (QR room/pairing code + minimal self-hostable signaling config) plus an optional animated QR optical transfer mode for fully air-gapped handoff.
3. **Sandboxed Plugin SDK (`packages/plugin-sdk`)**: Implement a QuickJS-WASM worker host (`allowFetch: false`, `allowFs: false`, execution timeout, 3-crash/5-min circuit breaker) and `<iframe sandbox="allow-scripts">` UI RPC bridge, plus one sample plugin and security escape tests verifying plugins cannot touch `window.parent`, storage, or network.
4. **Local MCP CLI (`packages/mcp-cli`)**: Expose core offline engines (HAR sanitizer, reversible PII scrubber, PDF/OOXML compressor, forensic scrubber, DuckDB SQL) as stdio MCP tools with an `OFFLINE=true` fail-closed switch and lazy per-tool module loading for fast startup.
5. **Air-Gap Docker & Supply-Chain CI**:
   - Create `docker/Dockerfile.airgap` and an asset bundling script producing a stripped, zero-marketing static image with all WASM/ONNX packs self-hosted.
   - Create `.github/workflows/release.yml` (every action pinned to 40-char commit SHAs) running `typecheck`, `test:unit`, `audit:static`, offline `test:e2e`, SRI hash generation, **CycloneDX SBOM**, and **Sigstore-signed SLSA v1.1 provenance attestation**.
6. Run the full verification loop and write a final Release Readiness Walkthrough at `docs/release-checklist.md`.
