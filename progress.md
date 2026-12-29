# Chroniq — Engineering Progress & Continuity Log (`progress.md`)

> Last updated: **2026-12-29** · Baseline commit: `29ffed3` · Rigor Tier: **Tier 2** (with Tier 3 supply-chain controls)

## Current Status
- **Live site**: https://akhilkumawat005.github.io/chroniq/ (GitHub Pages — **deployed & verified**)
- **Repository metadata**: Public repo, description (153 chars), website URL, and 18 topics all configured.
- **CI runs on `29ffed3`**:
  - `Release & Supply-Chain Verification` (`52510915469`): **success**
  - `Deploy Chroniq to GitHub Pages` (`52510915499`): **success**

## Completed Milestones
1. **Core Shell & Isolation** — Monorepo (14 projects, exact-pinned `pnpm@12.31.0`), `PipelineNode`/Recipe AST/`#recipe=`, OPFS 2 MB streaming + Private Mode zeroization, two-zone CSP (`connect-src 'none'` Zone B), live Verify Privacy probe, `chroniq-tier0-v3` Service Worker, Offline Downloads manager.
2. **Flagship Studios & 565-Tool Catalog** — 4 non-AI studios (Compress/OOXML, PDF Compliance/Forensics, WebCodecs/Mediabunny, Data Forensics/SQL), 565 unique tools across 12 families projected onto 11 lazy workspaces, 35 Quick Presets.
3. **Real PDF Unlock / Render / Extract + Final Stub Audit & Polish** — Wired `@jspawn/qpdf-wasm` (`qpdf.wasm`, Zone B `connect-src 'none'`, 38 ms AES-256 decrypt), local `pdfjs-dist` (`pdf.worker.min.mjs`, PDF-to-PNG/JPG/WebP & text extraction), live `getUserMedia`/`getDisplayMedia` capture buttons in Media studio, real `BarcodeDetector` upload UI in QR scanner, real Canvas crop/mockup/compare/split/stitch/batch in Image studio, realistic calculator defaults & labels, `volatileRamOnly` wired to Parquet preview, and cleaned ghost AI packs from `packs/catalog.json`. Cleanly removed `docx-to-pdf`, `pptx-to-pdf`, `xlsx-to-pdf`, `latex-editor`, `remove-background`, `remove-image-background`, and `paddle-ocr` from the live UI/catalog/presets.
4. **Companion Packages & Supply Chain** — QuickJS-WASM Plugin SDK, `chroniq-mcp` stdio CLI (`OFFLINE=true`), air-gap Docker config, SHA-384 SRI manifest (89 assets), CycloneDX SBOM, Sigstore SLSA v1.1 provenance, 40-char SHA-pinned GitHub Actions.
5. **Chroniq v3 Redesign & QR Fix** — Original geometric C-ring monogram, neutral Zinc/Porcelain + Sapphire palette, plain-English UI copy, **real ISO/IEC 18004 QR v1–v10** (auto 8-mask scoring, 4-module quiet zone, merged `<path>`, clickable current-page default URL, `Multi-Frame` `WBQ1` receive/decode box), upgraded `README.md` with 6 screenshots.
6. **Master Prompt Tier 2 Continuity Docs** — Added `DESIGN.md`, `VOICE.md`, `docs/adr/0001..0004`, `feature_list.json`, `progress.md`, and `docs/case-study.md`.

## Honest Open Boundaries (Not Faked)
- **Tier 2 AI Weights**: Requires self-hosted model shards under `/packs/` with SHA-256 digests.
- **Air-Gap Docker Image**: Verified statically; container build/run requires a host with Docker daemon.
- **Software QR Image Reader**: `Local QR Code Reader` uses native `BarcodeDetector` probe (desktop Firefox lacks it); `WBQ1` frame paste decoder works everywhere.
- **External Tools Not Installed Here**: `axe-core`, `Stryker` (mutation testing), and snippet-level SCA (`SCANOSS` / `ScanCode`) are not installed in this sandbox; automated Playwright DOM/WCAG/CWV checks are used instead.

## Latest Verification (PDF Engine Upgrade & Stub Removal Pass)
- `npm run typecheck`: **PASS** (14/14 projects)
- `npm run test:unit`: **PASS** (14/14 files, **70/70 tests**, including 12 adversarial security regression tests in `tests/unit/security-audit-regressions.test.ts`)
- `npm run build` + `build:airgap`: **PASS** (`main.js` `462.07 kB` / `141.69 kB` gzip; `PdfStudioWorkspace` `14.83 kB`; lazy `pdfjs-dist` chunk `443.91 kB` / `133.28 kB` gzip; `DataStudioWorkspace` `11.41 kB`; `sw.js` `2.10 kB`; `93` SHA-384 SRI assets)
- `npm run audit:static`: **PASS** (scans `dist-airgap/`, `apps/web/scripts/`, unsafe DOM sinks, `sendBeacon`/`XMLHttpRequest`, TSX inline `style=`, and TSX `allow-same-origin`; added two non-fetchable `pdfjs-dist` dummy `new URL()` base literals `http://example.com` and `https://foo.bar`)
- `npm run test:e2e`: **PASS** (`1 passed (6.0s)`, 0 outbound requests)
- Real Chromium PDF feature check (`verify-pdf-features.mjs`): **PASS** (wrong password rejected with exit code 2; AES-256 PDF unlocked in Zone B via `qpdf-wasm` in `38 ms` → `1390 bytes`, 1 page; `pdf-to-text` extracted `"Chroniq Real PDF Verification 2026"`; `pdf-to-png` rendered crisp `12949 byte` PNG via local `pdf.worker.min.mjs`; `0` console errors, `0` page errors, `0` external requests)
- Playwright WCAG 2.2 AA & CWV audit (5 views: Dark, Light, QR Drawer Light, Privacy Drawer Dark, Mobile `390px`): **`FCP 516 ms`, `LCP 516 ms`, `CLS 0`, `0` contrast failures, `0` targets `<24×24px`, `0` unlabeled buttons/inputs, `0` inline styles, `0` horizontal overflow, `0` page errors, `0` external requests**.
- Modal focus traps + `Escape` + restore-focus (`useDialogA11y.ts`), `CommandPalette` `ArrowUp`/`ArrowDown`/`Enter`, drawer logical `border-ie-0`, PWA `registerLaunchQueueConsumer`, and `chroniq-mcp` `bin` name all completed and verified.
- See [docs/audit-report.md](docs/audit-report.md) for the full record.

## Honest External / Optional Items (Not Code Bugs)
- **Tier 2 AI model weights** (~160–290 MB each): optional external files placed under `/packs/` when self-hosting full AI inference.
- **Air-gap Docker runtime test**: `docker/Dockerfile.airgap` & `docker/nginx.airgap.conf` are fixed and ready; build/run on any machine with Docker installed.
- **Optional future expansions**: `Local QR Code Reader` software decoder for non-Chromium desktop browsers, live Typst/DuckDB UI panes, and migrating remaining secondary studio helpers into Zone B workers.
