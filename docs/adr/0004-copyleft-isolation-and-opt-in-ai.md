# ADR 0004: Copyleft Exclusion and Opt-In Tier 2 AI Model Gates

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
Several popular browser media/PDF/image libraries carry GPL/AGPL licenses (`mupdf.js`, default `@ffmpeg/core`, `libimagequant`), and on-device AI models weigh 160–290 MB each.

## Decision
- Keep the default Chroniq distribution strictly permissive/file-copyleft (`MIT`, `Apache-2.0`, `BSD`, `MPL-2.0` for Mediabunny). Exclude GPL/AGPL codecs behind documentation boundaries (`docs/LICENSES.md`, `packages/engines/optional-copyleft/README.md`).
- Ban weak substitutes (`canvas.toBlob()` compressors, RC4 PDF locking, 1× `MediaRecorder` transcoding, corner-pixel background removal, fake hash shims).
- Gate all Tier 2 AI packs (`BEN2`, `GLiNER v2.1+`, `PaddleOCR`, `Moonshine`) strictly behind explicit user opt-in in **Offline Downloads** (`allowRemoteModels = false` in `Transformers.js`), failing closed with `PACK_NOT_INSTALLED` until self-hosted model shards exist.

## Rejected Alternatives
- **Silently shipping GPL `ffmpeg.wasm` or AGPL `mupdf.js`**: Creates redistribution/commercial licensing traps.
- **Auto-downloading 200+ MB ONNX weights on page load**: Destroys load time, wastes mobile bandwidth, and violates offline predictability.

## Consequences
- Clean permissive default license (`MIT` repo + audited matrix in `docs/LICENSES.md`).
- Full on-device AI inference requires optional self-hosted model shards under `/packs/` with verified SHA-256 checksums.
