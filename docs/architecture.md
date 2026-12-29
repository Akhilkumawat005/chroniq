# System Architecture — Local-First Composable Browser Workbench

> **Status:** Draft awaiting approval (Prompt 0)  
> **Enforces:** `AGENTS.md`, `.agents/rules/security-and-wasm.md`, `docs/LICENSES.md`, `docs/PHASES.md`, `docs/PRD.md`

---

## 1. High-Level Architecture Diagram

```mermaid
flowchart TD
    User["User / OS File Handler / Clipboard / Drop"] --> Shell["apps/web Shell (Zone A / Navigation & Intake)"]
    Shell -->|"User-triggered Tier 1/2 Pack Download"| PackZone["Pack Loader Zone (CSP: connect-src 'self')"]
    PackZone --> Cache["Cache Storage / OPFS Model Packs"]
    PackZone --> SW["Service Worker (addRoutes + fetch fallback)"]

    Shell -->|"Same-Origin Worker RPC (no blob:)"| ProcZone["Isolated Processing Zone (CSP: connect-src 'none')"]
    ProcZone --> RecipeExec["Recipe AST Executor (packages/core)"]
    RecipeExec --> W1["Dedicated Worker: Compress & OOXML"]
    RecipeExec --> W2["Dedicated Worker: PDF Compliance & Typst"]
    RecipeExec --> W3["Dedicated Worker: Media WebCodecs"]
    RecipeExec --> W4["Dedicated Worker: DuckDB-WASM & Forensics"]
    RecipeExec --> W5["Dedicated Worker: Tier 2 ONNX / WebGPU AI"]
    RecipeExec --> W6["Dedicated Worker: QuickJS-WASM Plugin Host"]

    W1 --> Store["Dual-Mode Storage (OPFS 2 MB Chunks / Volatile RAM)"]
    W2 --> Store
    W3 --> Store
    W4 --> Store
    W5 --> Store
    W6 --> Store

    Store --> Cache
    W6 -.->|"postMessage RPC only"| SandboxUI["iframe sandbox='allow-scripts' (Plugin UI)"]
    CLI["packages/mcp-cli (stdio, OFFLINE=true)"] --> RecipeExec
```

---

## 2. pnpm Monorepo Boundaries

```text
chroniq/
├── AGENTS.md                            # Global non-negotiable workspace rules
├── .agents/
│   ├── rules/security-and-wasm.md       # Glob-scoped worker/WASM/crypto/SW rules
│   └── skills/build-engine/SKILL.md     # Standardized engine build workflow
├── docs/
│   ├── PRD.md                           # Product requirements & scope
│   ├── architecture.md                  # This document
│   ├── PHASES.md                        # Phased roadmap (1-4)
│   ├── LICENSES.md                      # Audited dependency & license matrix
│   └── release-checklist.md             # Generated at end of Phase 4
├── apps/
│   └── web/                             # React + Vite + TypeScript (strict) PWA shell
│       ├── index.html                   # App shell (zero inline <script>)
│       ├── isolate.html                 # Isolated processing zone entry (connect-src 'none')
│       ├── public/
│       │   ├── manifest.webmanifest     # PWA file_handlers + share_target
│       │   ├── icons/                   # Self-hosted icons
│       │   ├── fonts/                   # Optional static assets (or @fontsource)
│       │   ├── wasm/                    # Staged self-hosted WASM/CMaps/ORT assets
│       │   └── packs/                   # Local pack manifests (Tier 1 & Tier 2 metadata)
│       ├── src/
│       │   ├── sw.ts                    # Tiered Service Worker (addRoutes + fallback)
│       │   ├── components/              # Layout, Dropzone, Cmd+K, Recipe Builder, Web-CLI Drawer, Pack Manager, Verify Isolation
│       │   ├── routes/                  # Data-driven Preset Route Generator UI + Studio hosts
│       │   ├── i18n/                    # Locale loader (en default; RTL-ready)
│       │   └── state/                   # Volatile RAM-only lock, favorites/recents, active recipe
│       └── specs/
│           ├── presets.json             # Canonical 30-100+ preset route definitions
│           └── packs.json               # Tier 0/1/2 asset manifests + SHA-256 SRI + sizes
├── packages/
│   ├── core/                            # Zero-DOM shared engine contracts & infrastructure
│   │   ├── src/pipeline/                # PipelineNode, typed ports, Recipe AST, #recipe= codec
│   │   ├── src/capabilities/            # Two-step WebGPU, WebCodecs, OPFS, FSA, Memory64 probes
│   │   ├── src/magic/                   # Magic-byte file signature detector
│   │   ├── src/storage/                 # OPFS 2 MB chunked streaming, sweeper, Volatile RAM guard
│   │   ├── src/worker-rpc/              # Typed Worker RPC protocol, AbortController, error taxonomy
│   │   └── src/crypto/                  # Web Crypto + @noble wrappers, KDF defaults, .fill(0) helpers
│   ├── engines/                         # Hardened, worker-isolated core engines
│   │   ├── compress/                    # MozJPEG, OxiPNG, WebP, AVIF, PDF target-size, OOXML
│   │   ├── pdf-compliance/              # AES-256, PAdES signing, redaction/reconstruct, scrubber, Typst
│   │   ├── media-webcodecs/             # Mediabunny + WebCodecs + audio encoder extensions
│   │   ├── data-forensics/              # DuckDB-WASM, Hyparquet, HAR sanitizer, Protobuf/CBOR/X.509
│   │   ├── ai-shared/                   # Shared Transformers.js v4 / ORT-Web runner (WebGPU -> WASM)
│   │   ├── pii-firewall/                # Hybrid regex + ONNX NER + AES-256-GCM token vault
│   │   ├── bg-remove/                   # BEN2 fp16 ONNX background removal
│   │   ├── ocr/                         # PaddleOCR PP-OCRv5/v6 + Tesseract.js fallback
│   │   ├── transcribe/                  # Moonshine / Whisper ONNX + SRT/VTT exporter
│   │   └── optional-copyleft/           # Strictly isolated boundary for opt-in AGPL/GPL modules (disabled by default)
│   ├── plugin-sdk/                      # QuickJS-WASM worker host + iframe sandbox RPC + sample plugin
│   └── mcp-cli/                         # Local stdio MCP server wrapping core engines (OFFLINE=true)
├── scripts/
│   ├── audit-static.mjs                 # Fails on external URLs, inline scripts, blob workers, unpinned deps
│   ├── stage-assets.mjs                 # Copies self-hosted WASM/CMaps/ORT/PDF.js assets into public/wasm/
│   ├── generate-presets.mjs             # Validates specs/presets.json & emits static preset shells
│   ├── generate-sri.mjs                 # Computes SHA-384 Subresource Integrity manifest (Phase 4)
│   └── build-airgap-bundle.mjs          # Strips marketing/non-essential assets for air-gap Docker (Phase 4)
├── docker/
│   └── Dockerfile.airgap                # Minimal read-only static nginx/caddy air-gap image (Phase 4)
├── tests/
│   ├── unit/                            # Vitest suites + synthetic/corpus fixtures
│   └── e2e/                             # Offline Playwright E2E suites (0 outbound requests)
├── .github/workflows/
│   └── release.yml                      # 40-char SHA-pinned CI, SBOM, SLSA v1.1 attestation (Phase 4)
├── package.json                         # Root workspace scripts (exact-pinned devDeps)
├── pnpm-workspace.yaml
└── tsconfig.base.json                   # Strict TS baseline (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes)
```

**Import Boundary Rules (enforced via TypeScript project references & `audit:static`):**
- `packages/core` imports NO React, NO DOM-coupled UI libs, and NO engine packages.
- `packages/engines/*` may depend on `packages/core`, NEVER on `apps/web` or sibling engines (except through explicit `PipelineNode` contracts or `ai-shared`).
- `packages/engines/optional-copyleft/*` is NEVER statically imported by `apps/web` or default builds.
- `packages/mcp-cli` imports pure Node-compatible / WASM engine entrypoints with lazy per-tool `await import(...)` for fast startup.

---

## 3. `PipelineNode` Contract & Recipe AST

Every standalone engine and chained transform implements a single canonical contract in `packages/core/src/pipeline/types.ts`:

```ts
export type MediaPortType =
  | 'image/*'
  | 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif'
  | 'application/pdf'
  | 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  | 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  | 'text/csv' | 'application/json' | 'application/x-parquet'
  | 'video/*' | 'audio/*'
  | 'text/plain' | 'application/octet-stream';

export type PackTier = 0 | 1 | 2;

export interface ArtifactRef {
  readonly id: string;
  readonly mimeType: MediaPortType;
  readonly byteLength: number;
  readonly filename: string;
  /** Disk-backed OPFS path (relative to workbench temp root). Undefined in volatileRamOnly mode. */
  readonly opfsPath?: string;
  /** Transferable in-memory stream/buffer used when volatileRamOnly === true or payload < threshold. */
  readonly stream?: ReadableStream<Uint8Array>;
  readonly buffer?: ArrayBuffer;
  readonly volatile: boolean;
  /** Non-sensitive diagnostic summary (dimensions, pageCount, formulaCount, exifCount). */
  readonly metadata: Readonly<Record<string, string | number | boolean>>;
}

export interface ExecutionContext {
  readonly jobId: string;
  readonly signal: AbortSignal;
  readonly volatileRamOnly: boolean;
  readonly onProgress: (event: ProgressEvent) => void;
  readonly capabilities: RuntimeCapabilities;
}

export interface PipelineNode<TConfig = unknown> {
  readonly id: string;                    // e.g. "compress.image.mozjpeg"
  readonly version: string;               // semver
  readonly tier: PackTier;
  readonly requiresPacks: readonly string[];
  readonly accepts: readonly MediaPortType[];
  readonly produces: readonly MediaPortType[];
  readonly configSchema: ZodType<TConfig>;
  readonly defaultConfig: TConfig;
  /** Deterministic pre-flight check (MIME, magic bytes, capabilities). */
  canProcess(input: ArtifactRef, capabilities: RuntimeCapabilities): CompatibilityResult;
  /** Executes inside a Dedicated Web Worker via Worker RPC. */
  execute(input: ArtifactRef, config: TConfig, ctx: ExecutionContext): Promise<NodeResult>;
  /** Explicit resource/VRAM release hook. */
  dispose?(): Promise<void>;
}

export interface NodeResult {
  readonly output: ArtifactRef;
  readonly metrics: {
    readonly inputBytes: number;
    readonly outputBytes: number;
    readonly durationMs: number;
    readonly guardTriggered?: 'monotonic-no-bloat' | 'zip-bomb-cap' | 'signature-skip' | 'ole2-skip';
    readonly psnrDb?: number;
    readonly findingsCount?: number;
  };
  readonly warnings: readonly string[];
}
```

### Recipe AST & `#recipe=` URL-Fragment Sharing
- A **Recipe** is a strictly validated JSON DAG/linear array (`{ schemaVersion: 1, title, steps: [{ id, nodeId, config }] }`), validated via Zod before execution.
- Encoding into `#recipe=<base64url(deflate(JSON))>`:
  - Stays exclusively in the URL fragment (`window.location.hash`) so it is **never transmitted in HTTP requests** to any server or proxy.
  - Decoder enforces a hard max decompressed size (64 KB), rejects unknown `nodeId`s, validates each step's `config` through `node.configSchema`, and **never** includes file contents, passwords, or vault keys.

---

## 4. Dedicated Worker RPC Protocol

All compute workers are spawned using **same-origin module URLs** (`new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`). `blob:` URLs and `importScripts(URL.createObjectURL(...))` are banned and rejected by `scripts/audit-static.mjs`.

| Direction | Message `type` | Payload Summary |
| :--- | :--- | :--- |
| Main → Worker | `init` | `{ jobId, nodeId, volatileRamOnly, packBaseUrl, capabilities }` |
| Main → Worker | `run` | `{ jobId, input: ArtifactRef, config, transfer: Transferable[] }` |
| Main → Worker | `abort` | `{ jobId, reason }` (triggers worker `AbortController.abort()` + cleanup) |
| Main → Worker | `dispose` | `{ jobId }` (calls `.unload()`/`.dispose()` on GPU/ONNX sessions, wipes buffers, closes OPFS handles) |
| Worker → Main | `progress` | `{ jobId, phase, percent, bytesProcessed, bytesTotal, message }` |
| Worker → Main | `result` | `{ jobId, result: NodeResult }` (with `Transferable` buffers when volatile) |
| Worker → Main | `error` | `{ jobId, code, message, recoverable }` (structured taxonomy: `CORRUPT_INPUT`, `ZIP_BOMB_LIMIT`, `VOLATILE_WRITE_DENIED`, `CAPABILITY_MISSING`, `OUT_OF_QUOTA`, `ABORTED`, `INTERNAL`) |

**Secret Handling Rule (`.agents/rules/security-and-wasm.md`):**
- Passwords, P12 passphrases, PII vault master keys, and decrypted private keys are converted immediately to `Uint8Array` (never retained as JS strings), transferred zero-copy into the worker, and wiped via `.fill(0)` inside `finally`.
- Workers hosting WebGPU / ONNX / WebLLM sessions invoke `.dispose()` / `.unload()` on route unmount, tab hide timeout, or explicit `dispose` RPC to eliminate silent VRAM leaks.

---

## 5. OPFS 2 MB Chunked Streaming, Sweeper & Volatile RAM-Only Mode

### 5.1 Default Disk-Backed Streaming Mode (`volatileRamOnly === false`)
1. Root temp namespace: `/wb-tmp/<sessionId>/<jobId>/`.
2. **Write path**: Intake files or streams are written sequentially in **2 MB (`2 * 1024 * 1024` byte) chunks** inside a Dedicated Web Worker using `FileSystemFileHandle.createSyncAccessHandle()`, flushing periodically and releasing the handle immediately on completion/abort.
3. **Read path**: Workers read 2 MB slices via `accessHandle.read(buf, { at: offset })` (or lazy byte-range slicing for Mediabunny/Hyparquet), keeping peak JS heap low even on 200 MB–1 GB inputs.
4. **Temp-File Sweeper**:
   - **Startup sweep**: On app launch, acquire a Web Lock (`wb-session-<id>`) and delete any orphaned `/wb-tmp/<staleSessionId>/` directories from crashed tabs.
   - **Completion sweep**: On job finish, abort, or `pagehide`, delete intermediate stage artifacts once the user no longer pins them in the Recipe Inspector.
   - **Archive / OOXML safety cap**: Track cumulative decompressed bytes across entries during `fflate` inflation; abort immediately and delete temp outputs if `totalDecompressed > 250 * 1024 * 1024` bytes (250 MB) OR per-entry ratio exceeds safety threshold.

### 5.2 Volatile RAM-Only Mode (`volatileRamOnly === true`)
- Enforced at **both** the storage facade (`packages/core/src/storage`) and inside every Worker:
  - Calling `opfs.open()`, `idb.put()`, `localStorage.setItem()`, or `caches.put()` throws `VOLATILE_WRITE_DENIED`.
  - Favorites/recents writes are suspended in-memory only and cleared on tab lock/unload.
  - All sensitive `Uint8Array` and mutable `WebAssembly.Memory` views registered with the active `VolatileArena` are overwritten with `.fill(0)` on job completion, abort, visibility lock, and `beforeunload`.
  - Clear UI banner displays `"Volatile RAM Mode — Zero Disk Writes"` and caps payload size warnings based on available device memory (`navigator.deviceMemory` if available, else conservative default).

### 5.3 Storage Quota Governance & Safari 7-Day ITP Mitigation
- Before downloading any Tier 1 or Tier 2 pack (or writing >50 MB OPFS temp files), query `navigator.storage.estimate()` (`usage`, `quota`) and display exact remaining headroom.
- On explicit Tier 2 pack download, invoke `await navigator.storage.persist()` and show persisted vs. best-effort status.
- **Safari 7-Day ITP Eviction Mitigation**: Because Safari evicts non-installed site script-writable storage after 7 days of inactivity, the Offline Pack Manager detects Safari non-standalone mode (`!window.matchMedia('(display-mode: standalone)').matches`) and shows an inline **"Add to Home Screen to keep offline packs permanently"** guide.

---

## 6. Strict Two-Zone CSP & Verifiable Isolation

To maintain zero network exfiltration *during* file processing while still allowing explicit, user-triggered local pack downloads from the same origin, we enforce a **two-zone architecture** (eliminating `jellykitsite`'s overly broad `connect-src https: http:`):

| Zone | Entry / Context | Content-Security-Policy | Purpose |
| :--- | :--- | :--- | :--- |
| **Zone A: App Shell & Pack Loader** | `apps/web/index.html` | `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self'; frame-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'` | Navigation, UI shell, Offline Pack Manager downloading **only** explicitly user-clicked same-origin Tier 1/Tier 2 packs. |
| **Zone B: Isolated Processing Context** | `apps/web/isolate.html` (sandboxed same-origin runner frame / strict worker context) | `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' data: blob:; worker-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'` | All file processing orchestration and workers run with **`connect-src 'none'`** — even a compromised dependency cannot send a `fetch()`, `XHR`, `WebSocket`, or `EventSource` request anywhere. |
| **Zone C: Untrusted Plugin UI** | `<iframe sandbox="allow-scripts">` | `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'` | Renders third-party plugin UIs via structured `postMessage` RPC. **NEVER** combined with `allow-same-origin`. |

*(Note: For P2P WebRTC Phone Drop in Phase 4, signaling lives strictly in an opt-in, explicitly user-opened drawer inside Zone A with configurable self-hosted signaling endpoint; Zone B processing remains `connect-src 'none'`.)*

### Live "Verify Isolation" Drawer
- Clicking **"Run Live Isolation Probe"** attempts a deliberate `fetch('/__isolation_probe__')` (and optionally a blocked external sentinel URL) inside Zone B.
- Because `connect-src 'none'` blocks it at the browser engine layer, the drawer captures the `SecurityPolicyViolationEvent` (`blockedURI`, `violatedDirective: "connect-src"`) and displays a green **VERIFIED — Network Blocked by Browser CSP** proof card alongside a 3-step Airplane Mode self-test checklist.

---

## 7. Three-Tier Offline Caching Strategy

| Tier | Budget | Assets | Caching Mechanism | Auto-Download? |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 0** | `< 2 MB` | App shell HTML/JS/CSS, `@fontsource` subset, core icons, `packages/core`, router, Preset catalog | Precached in Service Worker `install` event. Uses **`InstallEvent.addRoutes()`** (Chrome 123+/Edge 123+/Safari 27+) to route static shell directly from cache bypassing SW startup, with standard `fetch` handler fallback for Firefox. | Yes (shell only) |
| **Tier 1** | `4–35 MB` each | MozJPEG/OxiPNG/WebP/AVIF WASM, PDF.js + CMaps, `qpdf` WASM, Typst WASM, DuckDB-WASM, Tesseract core + single language (`~4.3 MB`) | Lazy-fetched from `'self'` via Zone A on **first launch of that studio/engine**, verified via SHA-256 digest, stored in versioned Cache Storage (`wb-tier1-v1`). | Never on homepage load |
| **Tier 2** | `140 MB–1 GB` each | BEN2 fp16 ONNX (~219–235 MB), GLiNER v2.1+ / XLM-RoBERTa INT8 NER (~280 MB), PaddleOCR PP-OCRv5/v6 ONNX, Whisper/Moonshine ONNX, optional BusyTeX shard pack | **Explicit user action only** in Offline Pack Manager; byte-range resumable/cancellable download, SRI hash verification, quota check, `persist()` request, one-click eviction. | **NEVER** |

*(Note: Mirrors the shard/byte-range delivery architecture from the reference diagram while keeping initial load tiny and strictly opt-in.)*

---

## 8. Dual-License & Air-Gap Commercial Boundary

All default packages in `apps/web` and `packages/engines/*` are **permissive** (`MIT`, `Apache-2.0`, `BSD-3-Clause`) or **file-level copyleft** (`MPL-2.0`: `mediabunny` + audio encoders; note underlying LAME/libavcodec LGPL-2.1+ notices preserved in `THIRD_PARTY_NOTICES.txt`).

Strict isolation boundaries apply to copyleft codecs flagged during license research:
1. **`mupdf` (`mupdf.js`, AGPL-3.0)**: NEVER imported into default core. Placed behind `packages/engines/optional-copyleft/mupdf-redact/` and enabled only via explicit build flag `ENABLE_AGPL_MUPDF=true` (for AGPL-compliant open-source or commercially licensed builds). Default builds ship permissive **Sanitize-by-Reconstruction** (`pdfjs-dist` + `pdf-lib` + OCR).
2. **`libimagequant` (GPL-3.0 / Commercial)**: Important catch — even MIT-licensed WASM wrappers embedding `libimagequant` inherit GPL-3.0/commercial obligations! Default commercial-safe builds omit it (relying on Apache-2.0/MIT `@jsquash/oxipng`, MozJPEG, WebP, AVIF) unless `ENABLE_GPL_IMAGEQUANT=true` is explicitly selected for GPL-3.0 / licensed builds.
3. **`ffmpeg.wasm` (`@ffmpeg/core`, GPL risk)**: Default `@ffmpeg/core` bundles GPL components. Excluded completely from Phases 1–4 default builds; Mediabunny + WebCodecs provides lossless transmuxing and hardware transforms.

### Air-Gap Docker Image (`docker/Dockerfile.airgap`)
- Multi-stage build produces a zero-marketing, stripped static bundle with all selected Tier 0/1/2 WASM & ONNX packs pre-staged under `/packs/` and `/wasm/`.
- Runs non-root read-only static HTTP server emitting strict CSP headers, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy` lock-down — **no global `COOP`/`COEP`**.

---

## 9. Browser Compatibility Matrix & Fallback Table

No User-Agent sniffing anywhere in the codebase. All feature gating lives in `packages/core/src/capabilities/probe.ts`.

| Capability | Chromium (Chrome/Edge) | Firefox | Safari (macOS/iOS) | Detection & Deterministic Fallback |
| :--- | :--- | :--- | :--- | :--- |
| **WebGPU** (no `COOP`/`COEP` required) | Stable (desktop/Android) | Partial / platform-gated | Platform-gated | **Two-step check:** `if ('gpu' in navigator && (await navigator.gpu.requestAdapter()) !== null)` → else fall back to `onnxruntime-web` WASM CPU backend. |
| **WebCodecs** (no `COOP`/`COEP` required) | Stable | Video/Audio expanding | Stable (recent versions) | Probe `VideoEncoder.isConfigSupported` / `VideoDecoder.isConfigSupported` per codec; gracefully report unsupported codecs (never fall back to 1x `MediaRecorder` transcoding!). |
| **OPFS `createSyncAccessHandle()`** | Stable (Worker) | Stable (Worker) | Stable (Worker) | Attempt handle open inside Dedicated Worker; if unavailable or `volatileRamOnly === true`, fall back to bounded streaming in-memory buffer with explicit size cap warning. |
| **File System Access API** (`showOpenFilePicker`, `showSaveFilePicker`, `showDirectoryPicker`) | Desktop only | Unsupported | Unsupported | Feature-detect method presence; fall back to `<input type="file">` / `<input webkitdirectory>` and streamed Blob/OPFS download links. |
| **PWA `file_handlers` + `launchQueue`** | Desktop Chromium | Unsupported | Unsupported | Guard with `'launchQueue' in window`; validate every launched file by **magic bytes**, never overwrite source handle without explicit modal confirmation. |
| **WebAssembly `Memory64` (`wasm64`)** | Chrome 133+ | Firefox 134+ | Safari 17.3/27.3+ | Feature-detect via tiny `WebAssembly.validate(wasm64ProbeBytes)`; serve dual `wasm32`/`wasm64` binaries for heavy engines only, automatically falling back to `wasm32`. |
| **SW `InstallEvent.addRoutes()`** | Chrome/Edge 123+ | Unsupported | Safari 27+ | Feature-detect `'addRoutes' in event` inside `install`; always register equivalent standard `fetch` handler for Firefox and older browsers. |
| **`COOP`/`COEP` (`crossOriginIsolated`)** | Opt-in only | Opt-in only | No `credentialless` | **NOT set globally.** Avoid `SharedArrayBuffer`-only paths; WebGPU and WebCodecs work without it. Multi-threaded WASM routes (if ever added) live on an isolated opt-in sub-path only. |
| **Storage Eviction (`ITP`)** | Best-effort / `persist()` | Best-effort / `persist()` | 7-day script-storage eviction in browser tabs | Call `navigator.storage.persist()` on Tier 2 install; show inline Safari "Add to Home Screen" guidance when non-standalone. |
