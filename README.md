<div align="center">
  <img src="apps/web/public/icon.svg" alt="Chroniq Logo" width="84" height="84" />
  <h1>Chroniq</h1>
  <p><strong>Work with files privately.</strong></p>
  <p>
    A local-first, zero-upload browser workstation with <strong>575 real utilities</strong> across 12 families.<br />
    Powered by hardened Web Workers, WebAssembly codecs, strict CSP isolation, and opt-in on-device AI.
  </p>

  <p>
    <a href="https://akhilkumawat005.github.io/chroniq/">
      <img alt="Live Demo" src="https://img.shields.io/badge/Live_Demo-Open_Chroniq-2563eb?style=for-the-badge&logo=githubpages&logoColor=white" />
    </a>
    &nbsp;
    <a href="#575-tools-across-12-families">
      <img alt="Browse Tools" src="https://img.shields.io/badge/Explore-575_Tools-18181b?style=for-the-badge" />
    </a>
    &nbsp;
    <a href="#quick-start">
      <img alt="Quick Start" src="https://img.shields.io/badge/Run-Locally-18181b?style=for-the-badge" />
    </a>
  </p>

  <p>
    <a href="https://github.com/Akhilkumawat005/chroniq/actions/workflows/release.yml"><img alt="Release & Supply-Chain Verification" src="https://github.com/Akhilkumawat005/chroniq/actions/workflows/release.yml/badge.svg" /></a>
    &nbsp;
    <a href="https://github.com/Akhilkumawat005/chroniq/actions/workflows/pages.yml"><img alt="Deploy Chroniq to GitHub Pages" src="https://github.com/Akhilkumawat005/chroniq/actions/workflows/pages.yml/badge.svg" /></a>
  </p>

  <p>
    <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-09090b?style=flat-square" />
    <img alt="Tools: 575" src="https://img.shields.io/badge/tools-575%20local-2563eb?style=flat-square" />
    <img alt="TypeScript Strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square" />
    <img alt="Zero Uploads" src="https://img.shields.io/badge/network-connect--src%20'none'-10b981?style=flat-square" />
    <img alt="Exact-Pinned Deps" src="https://img.shields.io/badge/deps-exact--pinned-111827?style=flat-square" />
  </p>
</div>

---

## Preview

<p align="center">
  <img src="docs/screenshots/overview-dark.png" alt="Chroniq Overview — Dark Mode" width="100%" />
</p>

| Light Mode (Overview) | All 575 Tools Directory |
| :---: | :---: |
| ![Chroniq Overview Light](docs/screenshots/overview-light.png) | ![Chroniq Catalog](docs/screenshots/catalog.png) |

| Live Privacy Verification | Send to Phone (Scannable QR) |
| :---: | :---: |
| ![Chroniq Verify Privacy](docs/screenshots/verify-privacy.png) | ![Chroniq Send to Phone Scannable QR](docs/screenshots/send-to-phone-qr.png) |

<details>
  <summary>More screenshots (Studio Frame — JSON Formatter &amp; Validator)</summary>
  <br />
  <p align="center">
    <img src="docs/screenshots/json-studio.png" alt="Chroniq JSON Studio" width="90%" />
  </p>
</details>

---

## Why Chroniq?

| Capability | Typical Online Tool Sites | Chroniq |
| :--- | :--- | :--- |
| **File privacy** | Uploads files or relies on unverified promises | Processing frame locked to `connect-src 'none'` with a live **Run Privacy Test** probe |
| **Architecture** | Hundreds of thin, main-thread wrappers & CDNs | **575 tools** projected from shared, worker-isolated engines into **11 lazy workspaces** (`466 kB` / `143 kB` gzip initial JS) |
| **Codecs & crypto** | `canvas.toBlob()`, RC4 PDF lock, fake hashes | MozJPEG, OxiPNG, WebP Sharp YUV, lazy AVIF, `qpdf-wasm` PDF unlock, `pdfjs-dist` render/extract, PDF 2.0 AES-256 (`V=5/R=6`), PKCS#7 signing, OWASP Argon2id + AES-256-GCM |
| **Safety guards** | Silent file bloat or ZIP-bomb crashes | Monotonic **no-bloat guard** + **250 MB ZIP-bomb RAM guard** on every archive/OOXML parser |
| **Offline & handoff** | Breaks without internet, cloud-only sharing | `chroniq-tier0-v3` Service Worker, opt-in AI packs (`0` auto-download), **real scannable ISO/IEC 18004 QR frames** (`WBQ1:`) |
| **Large files & memory** | Crashes tabs or leaves files cached | 2 MB **OPFS** chunked streaming + **Private Mode** (zero disk writes, `0x00` buffer wipe) |
| **Supply chain** | Floating `^`/`~` deps & external scripts | Exact-pinned deps, 40-char SHA-pinned Actions, 95 SHA-384 SRI assets, CycloneDX SBOM & Sigstore SLSA v1.1 provenance |

---

## Key Capabilities

- **575 Tools, 35 Quick Presets** — chain tools inside the visual **Workflows** builder with `#recipe=` URL-fragment sharing (no server needed) and Web-CLI JSON export.
- **Scannable Air-Gap Phone Drop** — click **Send** to turn payloads into checksummed, animated **ISO/IEC 18004 QR codes** (ECC Level M, zero signaling) or configure your own LAN WebRTC endpoint.
- **Local Privacy & Subtitle Lab** — includes the working **Reversible Pre-LLM PII Firewall** (AES-256-GCM token vault + 1-click rehydration) and **SRT / WebVTT Subtitle Editor**. Unbundled multi-hundred-MB AI weights (BEN2, PaddleOCR, Moonshine) are excluded from the live UI until self-hosted.
- **Built-In Companion Tooling** — QuickJS-WASM sandboxed **Plugin SDK** (`allowFetch: false`, `allowFs: false`, opaque iframe RPC) and a local **`chroniq-mcp`** stdio server (`OFFLINE=true` fail-closed).

---

## 575 Tools Across 12 Families

| Family | Count | Highlights |
| :--- | :---: | :--- |
| **Imaging** | 94 | MozJPEG / OxiPNG / WebP / AVIF compress & convert, lossless EXIF/GPS/EOI scrub, 24 RGBA pixel filters, crop, split, horizontal/vertical stitch, split compare, browser/laptop/phone mockups, batch export, watermarks, redaction, palettes, ASCII, SVG clean/export |
| **Documents (PDF)** | 73 | Merge, split, odd/even, delete, reverse, rotate, crop, resize, watermark, Bates legal numbering, flatten, 2-up landscape imposition, no-bloat compress, AES-256 lock, `qpdf-wasm` unlock & repair/linearize, `pdfjs-dist` PDF-to-PNG/JPG/WebP, text/HTML/Markdown extraction, side-by-side 2-PDF compare, **interactive Edit PDF, pixel-flattened Redact PDF, fillable PDF Forms, camera Scan-to-PDF**, offline best-effort PDF ↔ DOCX / PPTX / XLSX, incremental PKCS#7 sign, forensic scan |
| **Developer** | 73 | HAR secret sanitizer + visual diff, Protobuf wire decoder, MsgPack/CBOR, Base32/64/URL/Hex/Binary/Morse/ROT13, SQL/CSS/HTML format, Regex lab, JWT decode & HS256 sign, cURL converters, CIDR, chmod, cron, SemVer, Git helpers, opaque-origin sandbox preview |
| **Math & Time** | 65 | Safe zero-`eval()` scientific calculator, math helpers, 7 unit families, dates/ISO week/working days/timezones, timer/stopwatch/pomodoro, EMI/SIP/CAGR/tax/salary/BMI/calorie/pace |
| **Text** | 63 | Counters + Shannon entropy, 12 case converters, 8 Unicode styles, 12 line cleaners, find/replace & redactor, 6 extractors, diff, safe escaped Markdown suite, Pre-LLM PII Firewall |
| **Data** | 45 | JSON format/minify/sort/tree/flatten/path/schema/TS/SQL/CSV, CSV studio/clean/filter/dedupe/merge/split/chart SVG, YAML↔JSON, XML, CSPRNG mock data, statistics, Hyparquet preview |
| **Audio & Video** | 41 | Web Audio PCM DSP + lossless 16-bit WAV export, waveform SVG, synths/DTMF/metronome, video frame grabber, Mediabunny WebCodecs hardware probe, `.srt`/`.vtt` subtitle editor |
| **Design** | 31 | Hex/RGB/HSL/CMYK converter, WCAG 2.1 contrast, palettes, SVG-backed CSS previews, `clamp()`, type-scale, `px`/`rem`, grid, golden ratio, aspect/DPI, local font magic inspector |
| **Security** | 28 | Argon2id + AES-256-GCM text/file encryption, SHA-256/512/BLAKE3, CSPRNG passwords/passphrases/UUID/NanoID/dice, offline RFC 6238 TOTP 2FA, RSA-2048 PEM keypair, X.509 inspector |
| **Social & QR** | 24 | Real offline ISO/IEC 18004 SVG QR codes (Text, Wi-Fi, vCard), EAN-13 & Code39 SVG barcodes, social cards & post limit tools |
| **Business** | 23 | Formula-safe DOCX/PPTX/XLSX media optimizer, margin/markup/break-even/ROI/ROAS/CPC/CPM/CTR/freelance calculators, printable Invoice/Quote/Receipt/PO/Credit Note/Expense builders |
| **Archives** | 15 | ZIP inspect/create (250 MB guard), deep OOXML forensic scrubber, magic-byte file detector, paged binary hex viewer, SHA-256 duplicate finder, batch renamer |

---

## Architecture

```mermaid
flowchart LR
  User["Browser User"] --> ZoneA["Zone A · App Shell (connect-src 'self')"]
  ZoneA --> Catalog["575 Tools & 11 Lazy Workspaces"]
  ZoneA --> SW["Tiered Service Worker (chroniq-tier0-v3)"]
  ZoneA --> Storage["OPFS 2 MB Chunks / Private Mode (0x00 wipe)"]
  ZoneA -->|postMessage RPC| ZoneB["Zone B · Isolated Frame (connect-src 'none')"]
  ZoneB --> Workers["Dedicated Web Workers (WASM / Crypto / PDF / Forensics / PII)"]
  Workers --> Output["Monotonic No-Bloat & 250 MB Guard Output"]
```

<details>
  <summary><strong>Monorepo Layout</strong></summary>

```text
chroniq/
├── apps/web/                 # React 19 + Vite 8 + Tailwind 4 web app & Service Worker
├── packages/core/            # PipelineNode contract, Recipe AST, #recipe= codec, OPFS & Volatile RAM
├── packages/engines/
│   ├── compress/             # MozJPEG, OxiPNG, WebP, AVIF, PDF & formula-safe OOXML
│   ├── pdf-compliance/       # AES-256 PDF lock, PKCS#7 signing, deep forensic scrubbers
│   ├── media-webcodecs/      # Mediabunny (MPL-2.0) WebCodecs probe & transmux
│   ├── data-forensics/       # HAR sanitizer, Protobuf, MsgPack/CBOR, X.509, Argon2id, Hyparquet
│   ├── ai-shared/            # Local-only Transformers.js gate & WebGPU -> WASM fallback
│   ├── pii-firewall/         # Reversible PII scrubber + AES-256-GCM token vault
│   ├── bg-remove/            # SDK/self-host BEN2 pack gate & alpha masking (excluded from live UI)
│   ├── ocr/                  # Opt-in PaddleOCR / self-hosted Tesseract fallback
│   └── transcribe/           # Opt-in Moonshine ASR gate & SRT/WebVTT editor
├── packages/plugin-sdk/      # QuickJS-WASM worker sandbox + opaque iframe RPC
├── packages/mcp-cli/         # Local stdio MCP server (chroniq-mcp, OFFLINE=true guard)
├── docker/                   # Stripped non-root read-only air-gap Nginx image
├── scripts/                  # Static audit, WASM staging, presets, SRI, air-gap builder
└── tests/                    # Vitest unit/corpus suite + offline Playwright E2E
```

</details>

---

## Quick Start

Requires **Node.js `24.18.0`** and **pnpm `12.31.0`** (or Corepack).

```bash
pnpm install --frozen-lockfile
npm run build
npm run preview
```

Open `http://127.0.0.1:4179/` (auto-falls back to the next free port if busy).

### Verification Suite

```bash
npm run typecheck      # Strict TypeScript across all 14 projects
npm run test:unit      # Vitest unit, security, crypto, corpus & catalog suite (15 files, 84 tests)
npm run build          # Stage WASM, generate presets, Vite build, SW & SHA-384 SRI (95 assets)
npm run build:airgap   # Produce stripped static air-gap bundle in dist-airgap/
npm run audit:static   # Enforce 0 external URLs, 0 inline scripts/styles, 0 blob workers, 0 unpinned deps
npm run test:e2e       # Offline Playwright E2E (2 suites incl. 15-flow PDF/SVG/ReDoS suite, 0 outbound)
```

---

## Deployment

### GitHub Pages ($0)

Live deployment: **https://akhilkumawat005.github.io/chroniq/**

1. Keep the repository **Public**.
2. In **Settings → Pages → Build and deployment → Source**, select **GitHub Actions**.
3. Push to `main` — [pages.yml](.github/workflows/pages.yml) computes the repo base path, adds `404.html` + `.nojekyll`, runs `audit:static`, and deploys automatically.

### Air-Gap Docker (Self-Hosted)

Non-root (`UID 101`), read-only static container with strict two-zone CSP headers:

```bash
docker build -f docker/Dockerfile.airgap -t chroniq:airgap .
docker run --rm --read-only --tmpfs /tmp -p 8080:8080 chroniq:airgap
```

> **Note:** Heavy Tier 2 AI model weights (`BEN2`, `PaddleOCR`, `Moonshine`, `GLiNER`) are not shipped in the default static site and are excluded from the live catalog UI. Their SDK packages remain in `packages/engines/` for self-hosters who supply verified local model weights.

---

## Honest Boundaries

Chroniq removes dead stubs rather than shipping fake outputs:
- **PDF ↔ Office (DOCX / PPTX / XLSX)**: Works 100% offline with zero uploads (editable DOCX text/headings, crisp 16:9 image-backed PPTX slides, coordinate-clustered XLSX tables, and clean DOCX/PPTX/XLSX → PDF exports with a 250 MB ZIP-bomb guard). Pixel-identical MS Office layout pagination still requires server/desktop LibreOffice.
- **Removed from Live UI**: `latex-editor` (full Typst typesetting requires bundled font packs), plus unbundled weight-dependent `remove-background`, `remove-image-background`, and `paddle-ocr`.
- **Hardware Video Re-Encoding**: Probed honestly via WebCodecs (never faked with 1× `MediaRecorder` hacks); GPL `ffmpeg.wasm` builds are excluded by default.
- **Copyleft Codecs**: GPL `libimagequant`, AGPL `mupdf.js`, and GPL `ffmpeg.wasm` are excluded from the default permissive distribution. See [docs/LICENSES.md](docs/LICENSES.md).

---

## Documentation

| Doc | Description |
| :--- | :--- |
| [docs/architecture.md](docs/architecture.md) | Two-zone CSP, OPFS streaming, worker RPC & browser matrix |
| [docs/PRD.md](docs/PRD.md) | Product goals, constraints & user workflows |
| [docs/LICENSES.md](docs/LICENSES.md) | Dependency license & copyleft audit matrix |
| [docs/release-checklist.md](docs/release-checklist.md) | Verified CI runs, pinned Action SHAs & release notes |
| [docs/traceability.md](docs/traceability.md) | EARS requirements-to-test traceability matrix |
| [docs/audit-report.md](docs/audit-report.md) | Independent 5-pass audit & remediation log |
| [SECURITY.md](SECURITY.md) | Threat model, security policy & vulnerability reporting |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Local development & contribution rules |

## License

MIT — see [LICENSE](LICENSE). Third-party WASM/codec licenses are tracked in [docs/LICENSES.md](docs/LICENSES.md).
