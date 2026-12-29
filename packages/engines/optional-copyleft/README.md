# Optional Copyleft Codec Boundary

Default builds of **Local Workbench** exclude GPL and AGPL codecs so the core product remains permissive (`MIT` / `Apache-2.0` / `BSD-3-Clause` / `ISC`) or file-level copyleft (`MPL-2.0`).

Explicitly excluded from default builds:
- **`mupdf` (`mupdf.js`) — AGPL-3.0**: Isolate any content-stream PDF redaction adapter here behind `ENABLE_AGPL_MUPDF=true`. Default builds use permissive **Sanitize-by-Reconstruction** (`pdfjs-dist` + `pdf-lib`).
- **`libimagequant` — GPL-3.0 / Commercial**: Even MIT WASM wrappers embedding `libimagequant` inherit GPL-3.0 / commercial obligations. Default builds use Apache-2.0/MIT `@jsquash/oxipng`, `@jsquash/jpeg`, `@jsquash/webp`, and `@jsquash/avif`.
- **`ffmpeg.wasm` (`@ffmpeg/core`) — GPL trap**: Default `@ffmpeg/core` enables GPL components. Excluded completely; media workflows use `mediabunny` (MPL-2.0) over browser WebCodecs.
