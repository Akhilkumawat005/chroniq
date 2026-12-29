---
name: build-engine
description: Scaffolds, implements, benchmarks, and verifies a worker-isolated local compute engine conforming to the PipelineNode contract, OPFS streaming, security invariants, and offline E2E checks.
---

# Build Engine Workflow

When asked to build or upgrade an engine, execute these steps strictly in order:

1. **Contract & Capability Audit**:
   - Define input/output MIME types, typed config schema (`zod`), and Tier classification (`Tier 0`, `Tier 1`, or `Tier 2`).
   - Verify package licenses, update `docs/LICENSES.md`, and pin exact versions in `package.json`.
   - Implement runtime feature detection (two-step WebGPU / WebCodecs / OPFS) with deterministic fallback paths.
2. **Worker Implementation**:
   - Create a Dedicated Web Worker under `packages/engines/<engine-id>/worker.ts` (same-origin module URL, zero `blob:` URLs).
   - Accept OPFS file handles or chunked `ReadableStream` inputs (2 MB chunks) and strictly obey the `volatileRamOnly` flag.
   - Enforce monotonic no-bloat guards (for compressors) and 250 MB ZIP-bomb RAM guards (for archives/OOXML).
   - Emit structured progress events, support `AbortController` cancellation, and dispose/zeroize buffers in `finally`.
3. **UI & Verification Surface**:
   - Expose both a clean preset panel and a **Web-CLI progressive disclosure** drawer showing the equivalent JSON recipe step / raw flags.
   - Include visual verification (split-screen before/after slider, byte-delta / PSNR readout, or side-by-side redaction diff).
   - Wire a **"Chain Output ->"** button that passes the output handle directly into the Recipe Pipeline builder.
4. **Automated Evidence**:
   - Write Vitest unit tests covering happy path, malformed/corrupt inputs, zero-byte files, oversized/bomb guard rejection, and volatile memory cleanup.
   - Add an offline Playwright E2E test proving the engine works with network disabled and triggers zero outbound requests.
   - Run `npm run typecheck && npm run test:unit && npm run audit:static` and summarize exact pass/fail metrics in a Walkthrough artifact.
