# Contributing to Chroniq

Thanks for contributing! Please keep these non-negotiable standards intact in every pull request.

## Prerequisites

- Node.js `24.18.0`
- pnpm `12.31.0`

```bash
pnpm install --frozen-lockfile
```

## Engineering Rules

1. **Exact-pinned dependencies only** — never use `^`, `~`, or `"latest"` in any `package.json`.
2. **License audit** — check licenses against `docs/LICENSES.md` before adding any package. Keep GPL/AGPL codecs out of the default permissive build.
3. **Zero external URLs** — self-host all assets, fonts, workers, and WASM modules.
4. **Strict CSP compliance** — no inline `<script>` tags, no React `style={{...}}` inline styles, no `blob:` workers, and no `eval()` / `new Function()`.
5. **No main-thread heavy compute** — PDF, image codecs, crypto, OOXML, SQL, and AI workloads belong in Dedicated Web Workers under Zone B (`connect-src 'none'`).
6. **Mandatory guards** — monotonic no-bloat guards for compressors, 250 MB decompressed RAM guards for archives/OOXML, and `.fill(0)` memory hygiene for secrets.
7. **Pin GitHub Actions** — every `uses:` entry in `.github/workflows/` must be pinned to a full 40-character commit SHA.

## Verification Checklist (Required Before PR)

```bash
npm run typecheck
npm run test:unit
npm run build
npm run build:airgap
npm run audit:static
npm run test:e2e
```
