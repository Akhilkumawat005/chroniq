# Release Readiness Checklist — Chroniq Local-First Browser Workstation

> **Repository Root:** `<repo-root>`  
> **Release Baseline:** Chroniq — 572-Tool Local-First Browser Workstation (`v0.1.0`)  
> **Date Verified:** 2026-12-29

---

## 1. Automated Verification Summary

| Gate | Command | Result |
| :--- | :--- | :--- |
| TypeScript Strict Typecheck | `npm run typecheck` | **PASS** (exit 0 — **14/14** projects: `core`, `compress`, `pdf-compliance`, `media-webcodecs`, `data-forensics`, `ai-shared`, `pii-firewall`, `bg-remove`, `ocr`, `transcribe`, `plugin-sdk`, `mcp-cli`, `web`, `tsconfig.tests.json`) |
| Vitest Unit, Security & Corpus Suite | `npm run test:unit` | **PASS** (exit 0 — **13/13 files, 58/58 tests**; includes 572-tool uniqueness/branding/pure-ops/QR/barcode tests) |
| Build + WASM Staging + Presets + SRI | `npm run build` | **PASS** (exit 0 — **13** self-hosted WASM/worker assets staged, **36** preset routes emitted, **89+** assets SHA-384 SRI hashed; initial `main.js` `~447 kB` / `136 kB` gzip via 11 lazy workspace chunks) |
| Air-Gap Static Bundle | `npm run build:airgap` | **PASS** (exit 0 — stripped `dist-airgap/` with `sri-manifest.json` and `THIRD_PARTY_NOTICES.md`) |
| Static Security & Supply-Chain Audit | `npm run audit:static` | **PASS** (exit 0 — 0 external URLs, 0 inline scripts, 0 `blob:` workers, 0 unpinned deps, 0 UA sniffing, 0 forbidden runtime calls, 0 unpinned GitHub Actions across `release.yml` and `pages.yml`) |
| Offline Playwright E2E + 39-Check QA Sweep | `npm run test:e2e` + `qa-sweep.mjs` | **PASS** (0 outbound requests, **39/39** live workspace checks, 0 console errors, 0 page errors, 0 failed requests) |

---

## 2. Phase 1–4 Architecture & Security Checklist

- [x] Exact-pinned dependencies (`1.2.3` only; zero `^`, `~`, or `"latest"`); pnpm v12 lockfile passes supply-chain policies; untrusted postinstall scripts blocked (`cbor-extract`, `onnxruntime-node`, `protobufjs`, `tesseract.js`).
- [x] Two-zone CSP enforced in HTML meta tags, preview server, and air-gap Nginx config:
  - Zone A (`index.html`): `connect-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'`, `style-src 'self'`, `worker-src 'self'`, `object-src 'none'`, `base-uri 'none'`.
  - Zone B (`isolate.html`): `connect-src 'none'`, verified live via `SecurityPolicyViolationEvent` probe.
- [x] Zero inline `<script>` tags, zero `blob:` workers, zero User-Agent sniffing, zero global `COOP`/`COEP` headers.
- [x] Dual-Mode Storage: OPFS Dedicated Worker (`createSyncAccessHandle()` in 2 MB chunks + startup/session sweeper) + **Volatile RAM-Only Mode** refusing all OPFS/IDB/`localStorage`/Cache writes and wiping tracked buffers with `.fill(0)`.
- [x] Three-tier offline caching (`InstallEvent.addRoutes()` feature-detected + Firefox `fetch` fallback) + Offline Pack Manager (`estimate()`, `persist()`, evict, Safari 7-day ITP Home Screen guidance).
- [x] Copyleft isolation: `libimagequant` (GPL-3.0/commercial), `mupdf.js` (AGPL-3.0), and `ffmpeg.wasm` (GPL trap) excluded from default builds and documented in `docs/LICENSES.md` and `packages/engines/optional-copyleft/README.md`.
- [x] Hardened crypto only: PDF 2.0 AES-256 (`V=5/R=6`), incremental PKCS#7 detached signing, `@noble/hashes` Argon2id (OWASP `m>=19456,t>=2,p>=1`) & PBKDF2-HMAC-SHA256 (`>= 600,000`), `@noble/ciphers` AES-256-GCM, BLAKE3/SHA-512/SHA-256.
- [x] Tier 2 AI zero auto-download: local-only `Transformers.js` v4 lock (`allowRemoteModels = false`), two-step WebGPU → WASM fallback, mandatory `unload()`/`dispose()` cleanup, fail-closed `PACK_NOT_INSTALLED` gates.
- [x] PWA `file_handlers` + `share_target` (`window.launchQueue.setConsumer()`, magic-byte validation, explicit overwrite confirmation).
- [x] P2P Phone Drop drawer with zero hardcoded remote signaling servers + animated air-gap `WBQ1:` real scannable ISO/IEC 18004 optical QR handoff.
- [x] Sandboxed Plugin SDK (`@sebastianwessel/quickjs` + `@jitl/quickjs-ng-wasmfile-release-sync` inside QuickJS-WASM with `allowFetch: false`, `allowFs: false`, `fetchAdapter` fail-closed + `globalThis.fetch` undefined lock, timeout, 3-crash/5-min circuit breaker, `<iframe sandbox="allow-scripts">` forbidding `allow-same-origin`).
- [x] Local stdio MCP CLI (`packages/mcp-cli`) with `OFFLINE=true` fail-closed guard and lazy per-tool `await import(...)`.
- [x] `docker/Dockerfile.airgap` + `docker/nginx.airgap.conf` (non-root UID 101, read-only container ready, zero marketing assets).
- [x] `.github/workflows/release.yml` & `.github/workflows/pages.yml` — all 8 unique GitHub Actions pinned to real verified 40-char commit SHAs, generating SHA-384 SRI manifest, CycloneDX SBOM, Sigstore-signed SLSA v1.1 provenance attestation, and live GitHub Pages deployment (`https://akhilkumawat005.github.io/chroniq/`).
- [x] Verified green CI runs on commit `43c0bce`:
  - `Release & Supply-Chain Verification`: run `52503328877` (all 18 steps passed, including Playwright offline E2E, CycloneDX SBOM, and Sigstore SLSA v1.1 provenance attestation).
  - `Deploy Chroniq to GitHub Pages`: run `52503328852` (`build` and `deploy` passed).

---

## 3. Verified 40-Character GitHub Action SHAs

- `actions/checkout@11d5960a326750d5838078e36cf38b85af677262` (`v4`)
- `pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1` (`v4`)
- `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020` (`v4`)
- `anchore/sbom-action@e22c389904149dbc22b58101806040fa8d37a610` (`v0`)
- `actions/configure-pages@983d7736d9b0ae728b81ab479565c72886d7745b` (`v5`)
- `actions/upload-pages-artifact@56afc609e74202658d3ffba0e8f6dda462b719fa` (`v3`)
- `actions/deploy-pages@d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e` (`v4`)
- `actions/attest-build-provenance@e8998f949152b193b063cb0ec769d69d929409be` (`v2`)

---

## 4. Operational Notes & Optional Post-v1 Roadmap
- **Air-Gap Docker Image**: Build locally on any Docker-enabled host via `docker build -f docker/Dockerfile.airgap -t chroniq:airgap .` and run read-only with `docker run --rm --read-only --tmpfs /tmp -p 8080:8080 chroniq:airgap`. *(Docker daemon verification was not executed in this environment.)*
- **Tier 2 Model Weight Hosting**: Place verified self-hosted model shards (`BEN2-ONNX`, `GLiNER v2.1+`, `PaddleOCR PP-OCRv5/v6`, `Moonshine` MIT, `tessdata`) under `/packs/models/` and `/packs/tessdata/` with matching SHA-256 digests in `apps/web/public/packs/catalog.json` when deploying full offline AI packs.
- **Optional Future Enhancements**:
  - Dedicated interactive SQL console UI wired to the staged DuckDB-WASM binaries.
  - Dedicated live Typst preview pane wired to the staged `typst_ts_web_compiler_bg.wasm`.
  - Split worker-safe sub-exports on `@workbench/core` to trim `zod` out of Tier 0 worker chunks.
  - Optional hardened Chrome MV3 extension target with strict offline CSP.
  - Multi-locale pack ports (`dir="rtl"` scaffolding already in place).
