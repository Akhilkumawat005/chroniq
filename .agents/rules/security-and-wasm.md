---
trigger: glob
globs: "**/workers/**, **/engines/**, **/crypto/**, **/plugin-sdk/**, **/sw.ts, **/*.worker.ts"
description: "Strict security, memory hygiene, sandboxing, and cross-browser fallback rules for workers, WASM, crypto, and Service Worker code."
---

# Worker, WASM, Crypto & Sandbox Rules

1. **Cross-Origin Isolation (`COOP`/`COEP`)**:
   - Do NOT enable `COOP`/`COEP` headers globally (they break embeds/popups, and Safari does not support `COEP: credentialless`).
   - Prefer WebCodecs and WebGPU (neither requires `crossOriginIsolated`). Only scope `COOP`/`COEP` to isolated opt-in multithreaded routes if explicitly approved.
2. **Memory Hygiene & GPU Cleanup**:
   - Never hold raw passwords, private keys, or decrypted secrets as immutable JS strings in long-lived state. Convert immediately to `Uint8Array`, operate inside `Uint8Array` or `WebAssembly.Memory`, and explicitly call `.fill(0)` in a `finally` block.
   - Explicitly call `engine.unload()` / `.dispose()` on WebGPU/ONNX/WebLLM sessions when unmounting to prevent silent VRAM leaks.
3. **Plugin Sandbox Boundaries**:
   - Run untrusted plugin compute inside QuickJS-WASM in a Dedicated Web Worker with `allowFetch: false` and `allowFs: false`, plus execution timeout and crash-cap circuit breaker (max 3 crashes in 5 minutes).
   - Render plugin UIs ONLY in `<iframe sandbox="allow-scripts">` communicating via structured `postMessage` RPC. NEVER combine `allow-scripts` with `allow-same-origin`.
4. **Tiered Offline Caching**:
   - Tier 0 (`<2 MB`): Precache in Service Worker using `InstallEvent.addRoutes()` (feature-detected for Chrome 123+/Safari 27+) with standard `fetch` handler fallback for Firefox.
   - Tier 1 (`4-35 MB`): Lazy-fetch on first engine launch and cache in Cache Storage.
   - Tier 2 (`140 MB-1 GB`): Never auto-download; require explicit user action in the Offline Pack Manager with `navigator.storage.estimate()`, `navigator.storage.persist()`, progress, cancellation, delete support, and an inline Safari "Add to Home Screen" prompt to prevent 7-day ITP storage eviction.
5. **Browser Compatibility Fallbacks**:
   - File System Access API (`showOpenFilePicker`, `showSaveFilePicker`, `showDirectoryPicker`) is Chromium-desktop only: always feature-detect and fall back to `<input type="file">` + streamed Blob/OPFS downloads for Firefox and Safari.
   - PWA `file_handlers` (`window.launchQueue.setConsumer()`): validate every opened file by magic bytes (never extension) and never overwrite the source file handle without explicit user confirmation.
   - WebAssembly `Memory64` (`wasm64`, 16 GB ceiling): serve dual `wasm32`/`wasm64` binaries with automatic runtime fallback to `wasm32` for memory-heavy workloads only.
