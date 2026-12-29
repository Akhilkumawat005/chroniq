# Workspace Rules: Local-First Composable Workbench

## Core Philosophy
- Build **25-40 hardened, worker-isolated core engines** and project them into data-driven localized SEO preset routes — NEVER generate hundreds of thin, duplicated single-tool wrappers.
- Every file/media/data transform MUST implement the shared `PipelineNode` contract (typed stream / OPFS handle in -> typed stream / OPFS handle out) so any tool works both standalone and chained inside a multi-step Recipe.

## Non-Negotiable Architecture & Security Constraints
1. **Zero-Upload Isolation**: Never load third-party CDNs, analytics, remote fonts, or external WASM/model URLs at runtime. All assets must be self-hosted.
2. **Strict Two-Zone CSP**:
   - Isolated processing context: `default-src 'self'; connect-src 'none'; worker-src 'self'; object-src 'none'; base-uri 'none'`.
   - Asset/Pack loader context: `connect-src 'self'` only for explicitly user-triggered Tier 1/Tier 2 local pack downloads.
   - Zero inline `<script>` tags and zero `blob:` worker URLs (`new Worker(URL.createObjectURL(...))` and `importScripts(URL.createObjectURL(...))` are forbidden).
3. **No Main-Thread Compute**: All PDF, image codec, OOXML, video, SQL, OCR, crypto, and AI workloads MUST execute in Dedicated Web Workers.
4. **Disk-Backed Streaming + Volatile Mode**:
   - Stream large payloads in 2 MB chunks via OPFS (`createSyncAccessHandle()` inside Dedicated Web Workers) and sweep temp files on completion and app startup.
   - When `volatileRamOnly === true`, refuse ALL OPFS/IndexedDB/localStorage writes and explicitly overwrite sensitive `Uint8Array` / `WebAssembly.Memory` buffers with `.fill(0)` on completion or tab lock.
5. **No Weak Shims or Legacy Crypto**:
   - NEVER use `canvas.toBlob()` for image compression, RC4 for PDF locking, fake/toy hash shims, corner-pixel background removal, or 1x `MediaRecorder` canvas recording for video transcoding.
   - Use Web Crypto + `@noble/hashes` + `@noble/ciphers`. Default KDFs: Argon2id (exact OWASP row, minimum `m=19456 KiB, t=2, p=1` or `m=47104 KiB, t=1, p=1`) or PBKDF2-HMAC-SHA256 (`>= 600,000` iterations) with unique 16-byte random salts.
6. **Mandatory Output Guards**:
   - Every compressor MUST enforce a **monotonic no-bloat guard** (return original bytes unchanged if re-encoding increases file size).
   - Every archive/OOXML parser MUST enforce a **250 MB decompressed RAM guard** (and explicit output buffer limits) against ZIP bombs.
   - Every WASM/AI feature MUST check runtime capabilities (two-step WebGPU check: `navigator.gpu` + `await navigator.gpu.requestAdapter() !== null`), never User-Agent sniffing and never gated on `crossOriginIsolated`.
7. **Supply Chain Hygiene**:
   - Pin EVERY dependency in `package.json` to an exact version (`1.2.3`). NEVER use `"latest"`, `^`, or `~`.
   - Pin all GitHub Actions in `.github/workflows/` to full 40-character commit SHAs.
   - Audit licenses against `docs/LICENSES.md` before adding any package; flag GPL/AGPL codecs explicitly.

## Verification Loop (Required Before Finishing Any Task)
Never declare a task complete until you run and report passing results for:
1. `npm run typecheck`
2. `npm run test:unit`
3. `npm run audit:static` (0 external URLs, 0 inline scripts, 0 blob workers, 0 unpinned deps)
4. Offline Playwright E2E tests (`HTTP_PROXY= HTTPS_PROXY= http_proxy= https_proxy= NO_PROXY=127.0.0.1,localhost npm run test:e2e`) asserting 0 outbound network requests during file processing.
