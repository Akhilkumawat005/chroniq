# Product Requirements Document (PRD) — Chroniq Local-First Browser Workstation

> **Status:** Implemented (v0.1.0 — 575 utilities across 12 families, 35 presets)  
> **Companion Documents:** `AGENTS.md`, `.agents/rules/security-and-wasm.md`, `docs/PHASES.md`, `docs/architecture.md`, `docs/LICENSES.md`, `docs/traceability.md`  
> **Scope:** Hardened, composable, zero-upload browser workstation projecting shared worker-isolated core engines into 575 interactive utilities and 35 preset routes (6 engine-only routes marked `library-only`).

---

## 1. Product Vision & Positioning

Single-purpose "548-tool directory" sites deliver strong SEO discovery and instant utility, but suffer from systemic engineering and security debt:
- Hundreds of duplicated thin React wrappers executing compute on the browser **main thread**.
- Weak shims and legacy cryptography (e.g., RC4-only PDF locking via `@pdfsmaller/pdf-encrypt-lite`, stubbed hash shims like `blake3-shim.ts`, `canvas.toBlob()` compressors that bloat files, 1x `MediaRecorder` video hacks).
- Permissive CSP gaps (`connect-src https: http:`, inline `<script>` tags inside sandboxed preview pages, unpinned `"latest"` dependencies).
- No native way to **chain** operations across files (e.g., *Strip EXIF -> Remove Background -> Compress to WebP under 200 KB*, or *Sanitize PDF metadata -> Redact PII -> Encrypt AES-256 -> Sign PAdES*).

**Our Position:** Build **25–40 hardened, worker-isolated core engines** implementing a single typed `PipelineNode` contract, then project them into **60–100+ data-driven, localized preset landing routes** (starting with 30+ in Phase 2). Every tool runs both:
1. **Standalone** (familiar fast preset UI modeled on the clean sidebar / top-bar / drop-zone ergonomics of the reference directory), and
2. **Composable** inside a visual multi-step **Recipe Pipeline Builder** with shareable `#recipe=` URL-fragment links (zero server storage) and a **Web-CLI progressive disclosure** drawer (raw JSON recipe AST & flags).

---

## 2. Target Users & Core Jobs-to-be-Done (JTBD)

| Persona | Core JTBD | Differentiating Capability |
| :--- | :--- | :--- |
| **Privacy-Conscious Personal User** (default owner use case) | Compress PDFs/images/DOCX, merge/sign PDFs, convert MOV→MP4, strip EXIF/GPS before sharing — without uploading personal files to random cloud converters. | Verifiable `connect-src 'none'` processing zone, live **Verify Isolation** probe, Airplane Mode self-test, zero telemetry. |
| **Legal / Compliance / HR Operator** | Redact sensitive PDFs permanently, scrub hidden revision history & OOXML comments/metadata, encrypt PDF 2.0 AES-256, apply incremental PKCS#7 PAdES signatures. | Content-stream redaction OR **Sanitize-by-Reconstruction**, deep forensic inventory diff, **Volatile RAM-Only Mode** (zero disk traces + `.fill(0)` wipe). |
| **Developer / Security / Data Engineer** | Run SQL joins across 100–200 MB CSV/JSONL/Parquet locally, sanitize HAR captures before pasting into tickets, decode schema-less Protobuf, inspect X.509 chains, run Argon2id/AES-GCM recipes. | DuckDB-WASM + Hyparquet preview, HAR secret sanitizer with side-by-side visual diff, CyberChef-style composable recipes, local stdio **MCP CLI**. |
| **AI Power User** | Remove PII from contracts/logs before pasting into ChatGPT/Claude, then restore real names locally when the LLM responds; transcribe audio to `.srt`/`.vtt`; remove backgrounds; OCR scanned PDFs. | **Reversible Pre-LLM PII Firewall** with AES-256-GCM encrypted local token vault (`[PERSON_1]`) & 1-click rehydration, opt-in Tier 2 WebGPU AI packs (zero auto-download). |
| **Air-Gapped / Self-Hosted Operator** | Deploy a stripped static Docker image on an isolated LAN or open files straight from OS Finder/Explorer. | `docker/Dockerfile.airgap`, offline SRI + CycloneDX SBOM + SLSA v1.1 CI, PWA `file_handlers`, WebRTC/QR phone drop. |

---

## 3. Product Scope: Core Engine Families & Reference Parity Mapping

Rather than duplicating 548 separate implementations, the workbench organizes capabilities into **4 phased studio waves** totaling ~30–36 hardened core engines, covering the highest-value categories from the reference directory (`Documents/PDF/Typesetting`, `Images`, `Media`, `Data`, `Files`, `Developer`, `Security`, `Text`, `Design`, `Utilities`, `Business`, `Social`).

### 3.1 Phase 1 — Platform Core & Shell (Foundation)
- **Universal Intake**: Drag-and-drop overlay, `Cmd+V`/`Ctrl+V` clipboard intake, magic-byte file-type detection (never trusts file extensions), smart routing to matching engine(s) or active recipe.
- **Command Palette (`Cmd+K`/`Ctrl+K`)**: Instant search across engines, preset routes, saved recipes, and recent history (disabled when `volatileRamOnly` is active).
- **Visual Recipe Pipeline Builder**: Chain `PipelineNode` steps with typed port validation (`image/*`, `application/pdf`, `text/csv`, `video/*`, `application/octet-stream`), intermediate stage inspection, cancellation (`AbortController`), and **shareable `#recipe=` URL-fragment** encoding/decoding.
- **Web-CLI Progressive Disclosure Drawer**: Every standalone engine and recipe exposes its equivalent JSON recipe step / raw flags for power users, copy-paste automation, and MCP CLI parity.
- **Dual-Mode Storage Engine**:
  - Default: Disk-backed **OPFS** streaming (2 MB chunks via `createSyncAccessHandle()` inside Dedicated Web Workers) + startup/completion temp-file sweeper + IndexedDB presets/recents.
  - **Volatile RAM-Only Mode**: Toggleable global lock that refuses *all* OPFS/IndexedDB/localStorage writes and explicitly overwrites sensitive `Uint8Array` / `WebAssembly.Memory` buffers with `.fill(0)` on completion or tab lock.
- **Verifiable Privacy UI**: Persistent isolation status badge + **Verify Isolation** drawer (deliberate probe blocked by `connect-src 'none'`, plus guided Airplane Mode self-test).
- **Tiered Offline Pack Manager**: Manages Tier 0 (`<2 MB` precached), Tier 1 (`4–35 MB` lazy-cached), and Tier 2 (`140 MB–1 GB` explicit user opt-in) with `navigator.storage.estimate()`, `navigator.storage.persist()`, progress, cancel, evict, and Safari "Add to Home Screen" guidance to prevent 7-day ITP eviction.

### 3.2 Phase 2 — Four Non-AI Flagship Studios + Preset Route Generator
1. **Compression & Native OOXML Studio** (`packages/engines/compress`) — *Tier 1*
   - Image codecs: MozJPEG (`@jsquash/jpeg`), OxiPNG (`@jsquash/oxipng`) + perceptual quantization (license-gated — see Section 8), `libwebp` (`method: 6`, Sharp YUV), lazy `libaom` AVIF (`@jsquash/avif`).
   - Text-preserving PDF compressor (`pdf-lib` + MozJPEG XObject recompression + `fflate` + binary-search **Target Size** mode, e.g., "Under 2 MB").
   - Native OOXML compressor (`.docx`, `.pptx`, `.xlsx` via `fflate`): optimizes `word/media/`, `ppt/media/`, `xl/media/` in place; preserves XML structure, styles, slides, and Excel formulas verbatim; auto-skips encrypted OLE2 and `_xmlsignatures/`.
   - **Verification UI**: Split-screen before/after slider, byte-delta readout, PSNR/SSIM metric, "Chain Output ->" button.
   - **Hard Guards**: Monotonic no-bloat guard (returns original bytes if output is larger) and 250 MB decompressed ZIP-bomb RAM guard.
2. **Compliance PDF, Deep Forensic Sanitizer & Typst Studio** (`packages/engines/pdf-compliance`) — *Tier 1 (+ optional Tier 2 BusyTeX)*
   - PDF 2.0 **AES-256** encryption (`V=5/R=6` via `@pdfsmaller/pdf-encrypt` or `qpdf` WASM) — RC4-only forbidden.
   - Cryptographic **X.509 / PKCS#7 PAdES** digital signing (`.p12`/`.pfx` import or local Web Crypto RSA generation) via byte-perfect incremental PDF updates + optional RFC 3161 TSA timestamping hook.
   - Dual redaction modes:
     - Content-stream text-preserving redaction (if MuPDF is enabled — AGPL isolation required; see `docs/LICENSES.md`).
     - High-assurance **Sanitize-by-Reconstruction** (rasterize at 200+ DPI → optional local OCR → brand-new PDF with zero residual hidden layers).
   - **Deep Forensic Metadata & History Scrubber**:
     - PDF: inventory `/Info` vs. XMP mismatches, incremental revision counts, embedded JavaScript, external URI callbacks; collapse update history (`qpdf --linearize` or full rebuild).
     - OOXML: strip `docProps/core.xml`, `app.xml`, `custom.xml`, `docProps/thumbnail.jpeg`, comments, tracked changes, `rsids`, pivot caches, external relationship canary URLs, and embedded media EXIF.
     - Images: strip EXIF, GPS, XMP, vendor MakerNotes, embedded thumbnails, MPF secondary images, trailing bytes past JPEG EOI (or clean decode-to-pixels re-encode).
   - **Typst WASM (`@myriaddreamin/typst.ts`)** live typesetting editor & PDF renderer (with optional Tier 2 BusyTeX pack hook mirroring the reference LaTeX editor).
   - Core PDF assembly utilities (merge, split, reorder, rotate, crop, watermark, PDF.js viewer/preview).
3. **WebCodecs Hardware Media Studio** (`packages/engines/media-webcodecs`) — *Tier 0/1*
   - Powered by **Mediabunny** (MPL-2.0) over browser **WebCodecs** with lazy byte-range reading & `StreamTarget` streaming.
   - Runtime codec probing; instant lossless **MOV → MP4 transmuxing** (no re-encode), hardware trim, resize, rotate, crop, audio extraction/conversion via modular encoders (`@mediabunny/aac-encoder`, `mp3-encoder`, `flac-encoder`).
   - Strictly forbids 1x `MediaRecorder` canvas hacks; keeps `ffmpeg.wasm` strictly out of default bundle due to GPL trap.
4. **Local SQL, Parquet & Developer Forensics Studio** (`packages/engines/data-forensics`) — *Tier 1*
   - **DuckDB-WASM** (Dedicated Worker, remote autoload disabled) + **Hyparquet** (<70 KB instant preview) + `hyparquet-writer` for 100–200 MB multi-file CSV/JSONL/Parquet SQL joins, column profiling, and Parquet/CSV export.
   - **HAR Waterfall & Secret Sanitizer**: strips cookies, `Authorization` headers, JWTs, API keys, URL credentials, POST bodies, and custom keys with **side-by-side visual diff**.
   - **Developer & Crypto Forensics**: schema-less Protobuf wire-format decoder, MessagePack/CBOR converter, X.509 certificate chain inspector, and CyberChef-style multi-stage encoding/hashing/crypto recipes (`@noble/hashes`, `@noble/ciphers`, Web Crypto; Argon2id OWASP min `m=19456 KiB, t=2, p=1` or PBKDF2-HMAC-SHA256 `≥ 600,000` iterations, unique 16-byte random salts).
5. **Data-Driven Preset Route Generator**:
   - Emits **30+ initial preset landing routes** in Phase 2 (expanding to **60–100+** post-Phase 2) mapped cleanly from `specs/presets.json` onto the core engines — zero duplicated logic.
   - Examples: `/mov-to-mp4-no-reencode`, `/compress-docx-images`, `/compress-pptx-images`, `/compress-xlsx-keep-formulas`, `/pdf-under-2mb`, `/sanitize-har-file`, `/scrub-pdf-metadata`, `/scrub-exif-gps`, `/redact-pdf-for-legal`, `/encrypt-pdf-aes256`, `/sign-pdf-pades`, `/anonymize-pii-for-chatgpt`, `/sql-on-parquet`, `/decode-protobuf-wire`, `/typst-editor`, `/remove-image-background`, `/ocr-pdf-searchable`, `/transcribe-audio-srt`.

### 3.3 Phase 3 — Opt-In Tier 2 On-Device AI Packs
Zero auto-download on initial load; every pack is explicitly installed/cancelled/evicted via the **Offline Pack Manager**, runs on WebGPU (two-step detector) with deterministic WASM CPU fallback, and calls `dispose()`/`unload()` on unmount:
1. **Reversible Pre-LLM PII Firewall**: Hybrid deterministic regex (SSN, Luhn cards, IBAN, JWT, API keys) + quantized local ONNX NER (INT8 XLM-RoBERTa / GLiNER v2.1+ Apache-2.0) + **AES-256-GCM encrypted local token vault** (`[PERSON_1]`, `[ORG_1]`) + 1-click LLM response rehydration UI + leak-check verification suite.
2. **BEN2 Background Removal**: MIT Base model (`onnx-community/BEN2-ONNX`, `model_fp16.onnx`, ~219–235 MB) with alpha-checkerboard split comparison.
3. **Multi-Engine Offline OCR**: **PaddleOCR (`PP-OCRv5`/`PP-OCRv6`)** ONNX (WebGPU/CPU default) + **Tesseract.js** (~4.3 MB trained data per script) fallback for Data Saver / 100+ scripts; chains directly into PDF Searchable Layer and Sanitize-by-Reconstruction pipelines.
4. **Local Whisper / Moonshine Audio Transcription**: MIT English/streaming Moonshine (or Whisper ONNX) chained into an interactive `.srt`/`.vtt` subtitle editor.

### 3.4 Phase 4 — OS Integration, P2P Transfer, Plugin Sandbox, MCP CLI & Air-Gap Release
1. **OS-Native PWA Bridges**: `file_handlers` + `share_target`, `window.launchQueue.setConsumer()` with magic-byte validation and explicit overwrite confirmation before mutating any source handle.
2. **P2P Phone Drop Drawer**: PairDrop-style encrypted WebRTC peer-to-peer handoff (QR pairing code + optional minimal self-hostable signaling server config) plus an **animated QR optical transfer mode** for fully air-gapped devices.
3. **Sandboxed Plugin SDK (`packages/plugin-sdk`)**: QuickJS-WASM (`@sebastianwessel/quickjs`) inside a Dedicated Web Worker (`allowFetch: false`, `allowFs: false`, execution timeout, 3-crash/5-min circuit breaker) + `<iframe sandbox="allow-scripts">` UI RPC bridge (NEVER `allow-same-origin`).
4. **Local MCP CLI (`packages/mcp-cli`)**: Exposes core engines (HAR sanitizer, reversible PII scrubber, PDF/OOXML compressor, forensic scrubber, DuckDB SQL) as stdio MCP tools with an `OFFLINE=true` fail-closed switch and lazy per-tool module loading.
5. **Air-Gap Docker & Supply-Chain CI**: `docker/Dockerfile.airgap` stripped zero-marketing static bundle + `.github/workflows/release.yml` (40-char SHA-pinned GitHub Actions, SRI manifest, CycloneDX SBOM, Sigstore SLSA v1.1 provenance attestation).

### 3.5 Explicitly Out of Scope (v1)
- Cloud accounts, server-side file processing, analytics/telemetry, advertising, or sponsorship modals.
- Duplicating 500+ low-value static calculators/copy widgets as separate codebases (simple stateless utility presets may be added later purely as declarative recipes/nodes inside Phase 2+ without violating the 25–40 core engine cap).
- Third-party CDN runtime fetches (fonts, WASM, CMaps, Hugging Face Hub, Google Analytics).
- Global `COOP`/`COEP` headers.

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement | Verification Method |
| :--- | :--- | :--- |
| **Network Isolation** | `0` outbound network requests during file processing across all engines; `0` third-party URLs in built bundles. | `npm run audit:static` + offline Playwright E2E (`HTTP_PROXY=` cleared, `NO_PROXY=127.0.0.1,localhost`). |
| **CSP Hardening** | Isolated processing zone uses `default-src 'self'; connect-src 'none'; worker-src 'self'; object-src 'none'; base-uri 'none'`. Pack loader zone restricts `connect-src 'self'`. Zero inline `<script>` tags, zero `blob:` workers. | Built HTML/header inspection in `audit:static` + live **Verify Isolation** probe + Playwright CSP console check. |
| **Performance / Tiering** | Initial shell + Tier 0 precache `< 2 MB` (gzipped/brotli); Tier 1 engines lazy-load `4–35 MB` on demand; Tier 2 AI packs `140 MB–1 GB` require explicit user click. | Bundle size check in build script + SW route audit. |
| **Memory & Resilience** | OPFS chunk size = `2 MB`; archive/OOXML decompressed RAM ceiling = `250 MB` with explicit buffer caps; monotonic no-bloat guard on every compressor; `volatileRamOnly` writes `0` bytes to disk and `.fill(0)` wipes sensitive buffers. | Vitest unit tests (zero-byte, corrupt, ZIP-bomb, volatile cleanup, no-bloat assertions). |
| **Accessibility & i18n** | Keyboard-first (`Cmd+K`, Escape, focus traps), WCAG 2.1 AA contrast, semantic ARIA landmarks, automatic `dir="rtl"` support architecture (English `en` primary; optional multi-locale JSON packs mirroring the reference `specs/locales.json` pattern). | Playwright accessibility/keyboard assertions + locale parity script (when >1 locale enabled). |
| **Supply Chain** | `100%` exact-pinned dependencies (`1.2.3`, zero `^`/`~`/`latest`), `100%` 40-char SHA-pinned GitHub Actions, verified license matrix (`docs/LICENSES.md`), SRI hashes + CycloneDX SBOM + SLSA v1.1 attestation. | `audit:static` + CI release workflow. |
| **Cross-Browser Support** | Works without `crossOriginIsolated` on latest Chromium (Chrome/Edge), Firefox, and Safari; graceful degradation when WebGPU, WebCodecs, File System Access API, `InstallEvent.addRoutes()`, or `Memory64` are absent. | Capability detector unit tests + Playwright simulated no-WebGPU test. |

---

## 5. UX Design & Reference Parity Highlights

Chroniq's original UI emphasizes clarity, calm visual hierarchy, and instant accessibility:
- **Shell Layout**: Collapsible left category sidebar (grouping Studios + Preset shortcuts + Favorites/Recents), compact top bar (Universal Drop trigger, `Cmd+K` search, **Volatile RAM-Only** toggle pill, **Isolation Badge**, **Offline Pack Manager** icon, theme toggle), and crisp mobile bottom/drawer navigation.
- **Visual Direction**: Clean, high-contrast studio aesthetic using **self-hosted** variable fonts (`@fontsource-variable/space-grotesk`, `noto-sans`, `jetbrains-mono`) — zero Google Fonts CDN calls — light/dark mode CSS tokens, monospace byte-delta / CLI flags styling, and split-screen visual verification surfaces.
- **Favorites & Recents**: Stored in IndexedDB by default, automatically disabled/purged from persistence while `volatileRamOnly === true`.
- **Single-Click Chaining**: Every engine output bar displays **"Download"**, **"Copy / Share Recipe (#recipe=)"**, and **"Chain Output →"** to append another `PipelineNode` seamlessly.

---

## 6. Success Metrics

1. **Security & Isolation**: `0` external requests, `0` inline scripts, `0` `blob:` workers, `0` unpinned deps, `100%` pass on PII leak tests and plugin sandbox escape tests.
2. **Engine Quality**: PDF compressor preserves selectable vector text (`pdfjs-dist` text extraction assertion); OOXML compressor preserves Excel formula evaluation & `_xmlsignatures/` skipping; every compressor returns original bytes on zero-gain inputs.
3. **Footprint**: Tier 0 initial app shell `< 2 MB`; Tier 2 AI downloads = `0 bytes` on first load.
4. **Offline Durability**: Full core studio suite works with browser DevTools set to **Offline** / Airplane Mode after initial load.

---

## 7. Resolved Product & Licensing Decisions

1. **Brand Name**: **Chroniq** (`chroniq` package, PWA manifest, `chroniq-mcp` CLI, `chroniq:airgap` Docker tag).
2. **GPL/AGPL Codec Policy** (see `docs/LICENSES.md`): `libimagequant` (GPL-3.0/commercial), `mupdf.js` (AGPL-3.0), and `ffmpeg.wasm` (GPL default trap) are excluded from the default permissive build.
3. **Locale Scope**: English (`en`) primary with RTL-ready document scaffolding.
4. **Extension Target**: Web/PWA + Air-Gap Docker first; hardened MV3 extension remains a post-v1 option.
5. **Package Manager**: `pnpm@12.31.0` with exact-pinned dependencies (`save-exact=true`).
6. **PII NER Model Choice**: Standardizes on opt-in Apache-2.0 GLiNER v2.1+ INT8 / MIT ONNX packs gated behind Offline Downloads.
