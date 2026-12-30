# Release Readiness Checklist — Chroniq Local-First Browser Workstation

> **Repository Root:** `<repo-root>`  
> **Release Baseline:** Chroniq — 575-Tool Local-First Browser Workstation (`v0.1.0`, local remediation over `5e0d3da`)  
> **Date Verified:** 2026-12-30

---

## 1. Automated Verification Summary

| Gate | Command | Result |
| :--- | :--- | :--- |
| TypeScript Strict Typecheck | `npm run typecheck` | **PASS** (exit 0 — **14/14** projects) |
| Vitest Unit, Security & Corpus Suite | `npm run test:unit` | **PASS** (exit 0 — **15/15 files, 84/84 tests**) |
| Build + WASM Staging + Presets + SRI | `npm run build` | **PASS** (exit 0 — `main-C_B4Ryvp.js` `466.39 kB` / `142.77 kB` gzip, `PdfStudioWorkspace-ahFnSENP.js` `60.28 kB` / `17.07 kB` gzip, `sw.js` `2.10 kB` / `0.89 kB` gzip, **35** preset routes emitted, **95** SHA-384 SRI assets) |
| Air-Gap Static Bundle | `npm run build:airgap` | **PASS** (exit 0 — stripped `dist-airgap/` with `sri-manifest.json` and `THIRD_PARTY_NOTICES.md`) |
| Static Security & Supply-Chain Audit | `npm run audit:static` | **PASS** (exit 0 — quote-aware comment stripper, exact loopback host check, unquoted/on* HTML & `<meta content="...url=">`/`srcset` checks, CSS `@import` & protocol-relative refs, `eval`/`Function`/`['eval']`, direct & bracket `localStorage` writes, Windows/macOS/Linux user paths) |
| Offline Playwright E2E Suite | `npm run test:e2e` | **PASS** (**2 passed (13.4s)** — `offline-workbench.spec.ts` + 15-flow `pdf-suite.spec.ts` with PDF.js baseline/post-redact extraction, `%%EOF === 1`, SVG CSS-escape/image-set/PI/CDATA stripping, and 500 ms ReDoS timeout, **0 outbound requests**) |
| Independent 5-Pass Re-Audit | Fresh read-only reviewer | **`PASS`** (all Round 1 & Round 2 blockers closed; minor non-blocking notes recorded in `docs/audit-report.md`) |
| Full Catalog & Studio Live Sweeps | `sweep-all-572.mjs`, `deep-demo-all-studios.mjs`, `a11y-cwv-audit.mjs` | **PASS** (**575/575** tools 0 crashes/errors; **67/67** studio demos including 500 ms ReDoS worker timeout; `FCP 516 ms`, `LCP 516 ms`, `CLS 0`, 0 WCAG contrast/label/target defects across 5 views) |

---

## 2. Phase 1–4 Architecture & Security Checklist

- [x] Exact-pinned dependencies (`1.2.3` only; zero `^`, `~`, or `"latest"`).
- [x] Two-zone CSP enforced in HTML meta tags, preview server, and air-gap Nginx config (Zone A `connect-src 'self'`, Zone B `connect-src 'none'` verified live via `SecurityPolicyViolationEvent`).
- [x] Zero inline `<script>` / TSX `style=`, zero `blob:` workers, zero UA sniffing, zero global `COOP`/`COEP`.
- [x] Dual-Mode Storage: OPFS Dedicated Worker (2 MB chunks + sweeper) + Private Mode (`volatileRamOnly`) wiping owned `Uint8Array` buffers and calling `isolateBridge.disposeAll()` to clear worker PII vaults.
- [x] Hardened ZIP/OOXML guards: streaming 64 KB `fflate` inflation, 250 MB RAM cap, `10,000`-entry cap, always-active expansion-ratio cap (including `<1 KB` bombs), `Object.create(null)`, and `..` / `.rels` traversal rejection.
- [x] Hardened crypto only: PDF 2.0 AES-256 (`V=5/R=6`), incremental PKCS#7 signing, `@noble/hashes` Argon2id/PBKDF2-600k, `@noble/ciphers` AES-256-GCM, BLAKE3/SHA-512/SHA-256.
- [x] Companion tooling: QuickJS-WASM Plugin SDK (`allowFetch: false`, `allowFs: false`, opaque iframe `sandbox="allow-scripts"`) and `chroniq-mcp` stdio CLI (`OFFLINE=true`).
- [x] `.github/workflows/release.yml` & `.github/workflows/pages.yml` — all 8 unique GitHub Actions pinned to verified 40-char commit SHAs.
- [x] Threat Model documented in `SECURITY.md`; EARS traceability in `docs/traceability.md`; Section S statuses in `feature_list.json`.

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

## 4. Additional Library Dependencies Noted (Beyond Verbatim `docs/LICENSES.md`)
- `@myriaddreamin/typst-ts-renderer@0.7.0` & `@myriaddreamin/typst-ts-web-compiler@0.7.0` (Apache-2.0, in `packages/engines/pdf-compliance/package.json`; UI editor not mounted in static build).
- `@duckdb/duckdb-wasm@1.33.1-dev57.0` (MIT, in `packages/engines/data-forensics/package.json`; static UI uses instant Hyparquet preview).
- `mediabunny@1.66.8`, `@mediabunny/aac-encoder@1.66.8`, `@mediabunny/flac-encoder@1.66.8`, `@mediabunny/mp3-encoder@1.66.8` (MPL-2.0, in `packages/engines/media-webcodecs/package.json`; UI exposes WebCodecs probe & frame grab).

---

## 5. Honest Open Notes (`BLOCKED` / `NOT APPLICABLE`)
- **Air-Gap Docker Runtime (`BLOCKED`)**: `docker/Dockerfile.airgap` & `docker/nginx.airgap.conf` cannot be built/probed or digest-pinned offline in this Windows sandbox (no Docker daemon).
- **Tier 2 AI Weights & LibreOffice (`NOT APPLICABLE`)**: Unbundled heavy AI model weights (`BEN2`, `PaddleOCR`, `Moonshine`, `GLiNER`) and exact server LibreOffice pagination are excluded from the static UI.
- **Emscripten Heap Zeroization**: Documented honestly in `SECURITY.md` residual risks.
