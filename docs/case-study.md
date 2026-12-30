# Chroniq — Technical Case Study & Portfolio Brief

## 1. Problem Statement & Root Cause
Most browser-based utility websites ship hundreds of thin, duplicated single-tool pages that execute on the main thread, pull remote CDNs/analytics, substitute weak shims (`canvas.toBlob()`, RC4 PDF locking, 1× `MediaRecorder` hacks), and rely on unverifiable "we don't upload your files" claims.

**Root cause**: Treating every tool as an isolated page wrapper instead of designing shared, capability-probed compute engines inside a strict browser isolation boundary.

## 2. Architecture & Technical Differentiators
- **575 Tools → Shared Worker Engines → 11 Lazy Workspaces**: Single typed catalog (`apps/web/src/data/catalog-full.ts`) and 35 preset routes (29 `ready`, 6 `library-only`) projecting onto hardened worker-isolated engines (`packages/engines/*`) implementing a shared `PipelineNode` contract and `#recipe=` URL-fragment sharing (`main.js` ≈ `143 kB` gzip).
- **Verifiable Two-Zone CSP Isolation**: Zone A (`connect-src 'self'`) handles UI and user-triggered local downloads; Zone B (`connect-src 'none'`) runs Dedicated Web Workers, proven live via `SecurityPolicyViolationEvent` probe (and enforced by `<meta>` CSP even on static GitHub Pages).
- **Dual-Mode Memory & Storage**: 2 MB chunked OPFS streaming for large payloads, paired with **Private Mode** refusing persistence and overwriting owned typed buffers with `.fill(0)`.
- **No Weak Shims / No Copyleft Traps**: MozJPEG, OxiPNG, WebP Sharp YUV, lazy AVIF, PDF 2.0 AES-256 (`V=5/R=6`), incremental PKCS#7 signing, OWASP Argon2id + AES-256-GCM, and pure TypeScript **ISO/IEC 18004 QR v1–v10** (8-mask penalty scoring, 4-module quiet zone, merged `<path>`). GPL/AGPL codecs are explicitly excluded (`docs/LICENSES.md`).
- **Companion Sandbox & CLI**: QuickJS-WASM plugin host (`allowFetch: false`, `allowFs: false`, 3-crash circuit breaker, opaque iframe RPC) and local `chroniq-mcp` stdio server (`OFFLINE=true` fail-closed).
- **Supply-Chain Hygiene**: Exact-pinned dependencies (`1.2.3`), 40-char SHA-pinned GitHub Actions, SHA-384 SRI manifest (89 assets), CycloneDX SBOM, and Sigstore SLSA v1.1 provenance attestation.

## 3. Verified Metrics (Do Not Embellish)
- **Strict TypeScript**: `14/14` workspace projects passing.
- **Automated Tests**: `15/15` Vitest files (`84/84` tests), offline Playwright E2E (`2/2` suites, `13.4s`, incl. 15-flow `pdf-suite.spec.ts` with PDF.js baseline/post-redact extraction, SVG sanitizer, and 500 ms ReDoS timeout) asserting **0 outbound requests**, independent 5-pass re-audit verdict **`PASS`**.
- **Initial Bundle**: `main-C_B4Ryvp.js` `466.39 kB` (`142.77 kB` gzip); `PdfStudioWorkspace-ahFnSENP.js` `60.28 kB` (`17.07 kB` gzip); `sw.js` `2.10 kB` (`0.89 kB` gzip); `95` SHA-384 SRI assets.
- **Hosting Cost**: **$0/month** on GitHub Pages (100% static).

## 4. Engineering Competencies Demonstrated
1. **Browser Security Architecture**: Two-zone CSP, SRI, QuickJS-WASM sandboxing, iframe origin isolation, supply-chain hardening.
2. **Systems & Storage Engineering**: Dedicated Web Workers, chunked OPFS streaming, binary protocols (ISO/IEC 18004 QR, Protobuf wire, MsgPack/CBOR, ZIP/OOXML guards).
3. **Applied Cryptography**: OWASP Argon2id/PBKDF2, AES-256-GCM vaulting, PDF 2.0 AES-256, PKCS#7 incremental updates, SHA-256/512/BLAKE3.
4. **Design Systems & Accessibility**: Three-layer semantic tokens, dual themes, self-hosted variable fonts, plain-English progressive disclosure.
5. **CI/CD & Provenance**: Automated offline E2E, static security audit, CycloneDX SBOM, Sigstore SLSA v1.1 attestation.

## 5. Honest Commercial & Real-World Value Assessment
- **Practical value**: Zero-upload privacy works out of the box for developers, students, legal/finance staff, and teams inspecting HAR logs, scrubbing metadata, or compressing Office/PDF files without sending documents to third-party SaaS servers.
- **Market reality** *(no invented demand)*: Free consumer browser tools are heavily commoditized. Potential sustainable angles would require real validation first — e.g., **self-hosted air-gap enterprise bundles** (pre-verified Docker + internal AI model shards + compliance receipts), **desktop packaging**, or **consulting around local-first privacy tools**.
- **Operating cost**: `$0` for static hosting; optional self-hosted AI pack hosting scales with CDN egress if offered publicly.

## 6. Resume-Ready Project Summary (3 Bullets)
- Architected **Chroniq**, a zero-upload local-first browser workstation (`575` tools across `12` families, `11` lazy workspaces, `~143 kB` gzip initial JS) built on a 14-project TypeScript monorepo with worker-isolated WASM codecs and strict two-zone CSP (`connect-src 'none'`).
- Implemented pure TypeScript ISO/IEC 18004 QR v1–v10 encoding (8-mask scoring, verified via OpenCV), formula-safe OOXML/PDF compression with no-bloat and 250 MB ZIP-bomb guards, PDF 2.0 AES-256 locking, HAR secret diff sanitization, and a QuickJS-WASM plugin sandbox + `OFFLINE=true` stdio MCP server.
- Hardened CI/CD with exact-pinned dependencies, 40-char SHA-pinned GitHub Actions, static security auditing, offline Playwright E2E (0 outbound requests), SHA-384 SRI manifest, CycloneDX SBOM, and Sigstore SLSA v1.1 provenance; deployed live at `$0` on GitHub Pages.
