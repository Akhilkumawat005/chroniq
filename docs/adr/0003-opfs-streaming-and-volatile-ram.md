# ADR 0003: Dual-Mode OPFS Streaming and Volatile RAM-Only Storage

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
Large media/archive files can crash browser tabs when loaded entirely into RAM, while high-sensitivity workflows require leaving zero persistent artifacts in browser storage.

## Decision
Implement a dual-mode storage layer inside `packages/core`:
1. **Default Mode**: Stream payloads in 2 MB chunks via OPFS (`createSyncAccessHandle()` inside Dedicated Web Workers) with temp-file sweeping on completion and app startup.
2. **Private Mode (`volatileRamOnly === true`)**: Refuse all OPFS, IndexedDB, `localStorage`, and Cache writes, track sensitive `Uint8Array` / `WebAssembly.Memory` buffers, and overwrite them with `.fill(0)` on completion or lock (`finally` block).

Use `navigator.storage.estimate()` / `persist()` with Safari ITP guidance for cached offline packs, and fall back to `<input type="file">` + streamed downloads where File System Access API is absent.

## Rejected Alternatives
- **Always buffering entire files as JS strings/ArrayBuffers**: Fails on large archives/video files and creates immutable password strings in memory.
- **Relying exclusively on File System Access API**: Chromium-desktop only; breaks Firefox and Safari users.

## Consequences
- Predictable memory ceiling and graceful cross-browser support.
- Note JavaScript engine GC limitations: `.fill(0)` clears owned typed buffers, though JS runtimes cannot guarantee zero copies of immutable strings already created elsewhere.
