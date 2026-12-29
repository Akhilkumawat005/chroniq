<div align="center">
  <img src="apps/web/public/icon.svg" alt="Chroniq Logo" width="76" height="76" />
  <h1>Chroniq</h1>
  <p><strong>Work with files privately.</strong></p>
  <p>
    A local-first, zero-upload browser workstation packing <strong>572 real utilities</strong> across 12 families — powered by hardened Web Workers, strict Content Security Policy isolation, WebAssembly codecs, and opt-in on-device AI.
  </p>

  <p>
    <a href="https://akhilkumawat005.github.io/chroniq/"><strong>Live Demo →</strong></a>
    &nbsp;·&nbsp;
    <a href="https://github.com/Akhilkumawat005/chroniq/actions/workflows/release.yml"><img alt="CI" src="https://github.com/Akhilkumawat005/chroniq/actions/workflows/release.yml/badge.svg" /></a>
    <a href="https://github.com/Akhilkumawat005/chroniq/actions/workflows/pages.yml"><img alt="GitHub Pages" src="https://github.com/Akhilkumawat005/chroniq/actions/workflows/pages.yml/badge.svg" /></a>
  </p>

  <p>
    <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-09090b?style=flat-square" />
    <img alt="Tools: 572" src="https://img.shields.io/badge/tools-572%20local-2563eb?style=flat-square" />
    <img alt="TypeScript Strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square" />
    <img alt="Zero Uploads" src="https://img.shields.io/badge/network-connect--src%20'none'-10b981?style=flat-square" />
    <img alt="Exact-Pinned Deps" src="https://img.shields.io/badge/deps-exact--pinned-111827?style=flat-square" />
  </p>
</div>

---

## Preview

| Dark Mode (Overview) | Light Mode (Overview) |
| :---: | :---: |
| ![Chroniq Overview Dark](docs/screenshots/overview-dark.png) | ![Chroniq Overview Light](docs/screenshots/overview-light.png) |

| All 572 Tools Directory | Live Privacy Verification Drawer |
| :---: | :---: |
| ![Chroniq Catalog](docs/screenshots/catalog.png) | ![Chroniq Verify Privacy](docs/screenshots/verify-privacy.png) |

| Studio Frame (JSON Formatter & Validator) |
| :---: |
| ![Chroniq JSON Studio](docs/screenshots/json-studio.png) |

---

## Why Chroniq?

Most browser tool websites scatter hundreds of thin, duplicated wrappers executing on the main thread with third-party CDNs, weak crypto shims, and unverified upload claims.

Chroniq is built around a **different architecture**:

- **572 Utilities, Shared Hardened Engines** — projected from worker-isolated core engines into 11 lazy-loaded studio workspaces (`446 kB` / `136 kB` gzip initial JS).
- **Verifiable Zero-Upload Privacy** — processing runs inside an isolated Zone B frame enforcing `connect-src 'none'`. Click **Privacy → Run Privacy Test** to watch your browser block a simulated upload live.
- **No Weak Shims or Legacy Crypto** — real WASM image codecs (MozJPEG, OxiPNG, WebP Sharp YUV, lazy AVIF), PDF 2.0 AES-256 (`V=5/R=6`, never RC4), incremental PKCS#7 signing, OWASP Argon2id + AES-256-GCM, and pure TypeScript ISO/IEC 18004 QR codes.
- **Mandatory Output Guards** — monotonic **no-bloat guard** on every compressor and **250 MB ZIP-bomb RAM guard** on every archive/OOXML parser.
- **Dual-Mode Storage** — streams large files in 2 MB OPFS chunks with automatic cleanup, or lock **Private Mode** to refuse all disk/storage writes and zeroize sensitive RAM buffers (`0x00`).
- **Tiered Offline Architecture** — instant core shell (`chroniq-tier0-v3` Service Worker), lazy WASM codecs on demand, and explicit opt-in gates for every Tier 2 AI model pack (`0` auto-downloaded AI bytes).
- **Supply-Chain Verified** — exact-pinned npm versions (zero `^`, `~`, or `"latest"`), zero inline `<script>` / `style=`, zero `blob:` workers, 40-char SHA-pinned GitHub Actions, SHA-384 SRI manifest, CycloneDX SBOM, and Sigstore SLSA v1.1 provenance.

---

## 572 Tools Across 12 Families

| Family | Count | Highlights |
| :--- | :---: | :--- |
| **Imaging** | 96 | MozJPEG / OxiPNG / WebP / AVIF compress & convert, lossless EXIF/GPS/EOI scrub, 24 RGBA pixel filters, crops, frames, watermarks, redaction, palettes, ASCII, SVG clean/export |
| **Documents (PDF)** | 68 | Merge, split, odd/even, delete, reverse, rotate, crop, resize, watermark, Bates legal numbering, flatten, no-bloat compress, AES-256 lock, incremental PKCS#7 sign, forensic scan, Typst staged |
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
  ZoneA --> Catalog["572 Tools & 11 Lazy Workspaces"]
  ZoneA --> SW["Tiered Service Worker (chroniq-tier0-v3)"]
  ZoneA --> Storage["OPFS 2 MB Chunks / Volatile RAM (0x00 wipe)"]
  ZoneA -->|postMessage RPC| ZoneB["Zone B · Isolated Frame (connect-src 'none')"]
  ZoneB --> Workers["Dedicated Web Workers (WASM / Crypto / PDF / Forensics / PII)"]
  Workers --> Output["Monotonic No-Bloat & 250 MB Guard Output"]
```

### Monorepo Layout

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
│   ├── bg-remove/            # Opt-in BEN2 pack gate & alpha masking
│   ├── ocr/                  # Opt-in PaddleOCR / self-hosted Tesseract fallback
│   └── transcribe/           # Opt-in Moonshine ASR gate & SRT/WebVTT editor
├── packages/plugin-sdk/      # QuickJS-WASM worker sandbox + opaque iframe RPC
├── packages/mcp-cli/         # Local stdio MCP server (chroniq-mcp, OFFLINE=true guard)
├── docker/                   # Stripped non-root read-only air-gap Nginx image
├── scripts/                  # Static audit, WASM staging, presets, SRI, air-gap builder
└── tests/                    # Vitest unit/corpus suite + offline Playwright E2E
```

---

## Quick Start

Requires **Node.js `24.18.0`** and **pnpm `12.31.0`** (or Corepack).

```bash
pnpm install --frozen-lockfile
npm run build
npm run preview
```

Then open `http://127.0.0.1:4179/`.

### Full Verification Suite

```bash
npm run typecheck      # Strict TypeScript across all 14 projects
npm run test:unit      # Vitest unit, security, crypto, corpus & catalog suite
npm run build          # Stage WASM, generate presets, Vite build, SW & SHA-384 SRI
npm run build:airgap   # Produce stripped static air-gap bundle in dist-airgap/
npm run audit:static   # Enforce 0 external URLs, 0 inline scripts, 0 blob workers, 0 unpinned deps
npm run test:e2e       # Offline Playwright E2E asserting 0 outbound network requests
```

---

## Free Live Deployment (GitHub Pages)

Live site: **https://akhilkumawat005.github.io/chroniq/**

Chroniq is 100% static (no backend server, database, or API keys) and deploys directly to **GitHub Pages** at **$0**:

1. Ensure the GitHub repository is **Public**.
2. Go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Push to `main` — [pages.yml](.github/workflows/pages.yml) automatically detects the repo base path, adds `404.html` + `.nojekyll`, runs `audit:static`, and deploys.

---

## Air-Gap Docker Deployment

Build a stripped, non-root (`UID 101`), read-only static container with strict two-zone CSP headers:

```bash
docker build -f docker/Dockerfile.airgap -t chroniq:airgap .
docker run --rm --read-only --tmpfs /tmp -p 8080:8080 chroniq:airgap
```

> **Note:** Tier 2 AI model weights (`BEN2`, `PaddleOCR`, `Moonshine`, `GLiNER`) are never auto-downloaded and can be optionally self-hosted under `/packs/` with matching SHA-256 checksums.

---

## Companion Packages

- **Plugin Sandbox (`packages/plugin-sdk`)**: Run untrusted extensions inside QuickJS-WASM (`allowFetch: false`, `allowFs: false`, `globalThis.fetch` undefined lock, timeout, 3-crash/5-min circuit breaker) + `<iframe sandbox="allow-scripts">` UI RPC.
- **Local MCP CLI (`packages/mcp-cli`)**: Expose offline engines (`chroniq-mcp`) over stdio with lazy tool loading and an `OFFLINE=true` fail-closed switch.

---

## Honest Boundaries

Features requiring massive optional runtimes or server-side suites are explicitly labeled rather than faked with weak shims:
- **AI Packs (Tier 2)**: Opt-in only; require self-hosted ONNX weights in Offline Downloads.
- **Office → PDF Exact Pagination**: Local text/table summary export works offline; pixel-exact MS Office layout pagination requires LibreOffice.
- **Hardware Video Re-Encoding**: Probed honestly via WebCodecs (never faked with 1× `MediaRecorder` hacks); `ffmpeg.wasm` GPL builds are excluded by default.
- **Copyleft Codecs**: GPL `libimagequant`, AGPL `mupdf.js`, and GPL `ffmpeg.wasm` are excluded from the default permissive distribution. See [docs/LICENSES.md](docs/LICENSES.md).

---

## Documentation

- [Architecture & Security Model](docs/architecture.md)
- [Product Requirements (PRD)](docs/PRD.md)
- [Dependency License Matrix](docs/LICENSES.md)
- [Release Readiness Checklist](docs/release-checklist.md)
- [Security Policy](SECURITY.md)
- [Contributing Guide](CONTRIBUTING.md)

## License

MIT — see [LICENSE](LICENSE). Third-party WASM/codec licenses are tracked in [docs/LICENSES.md](docs/LICENSES.md).
