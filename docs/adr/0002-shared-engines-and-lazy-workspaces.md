# ADR 0002: Shared Hardened Engines Projected into Lazy Workspaces

- **Status**: Accepted
- **Date**: 2026-12-28 (updated 2026-12-30)

## Context
Many online tool sites ship hundreds of duplicated, main-thread wrappers that bloat bundle size, duplicate bugs, and vary wildly in security hygiene.

## Decision
- Maintain hardened, worker-isolated compute packages under `packages/engines/*` implementing the shared `PipelineNode` contract (typed stream / OPFS handle in → out) and Recipe AST (`#recipe=` URL-fragment sharing).
- Project a single typed catalog ([catalog-full.ts](apps/web/src/data/catalog-full.ts), 575 entries across 12 families) and 35 preset routes ([presets.json](apps/web/specs/presets.json), with 6 engine-only modules marked `library-only`) onto **11 lazy-loaded parameterized studio workspaces** via dynamic `import()`.

## Rejected Alternatives
- **575 separate React page bundles / copied tool implementations**: Unmaintainable, inconsistent error handling, multiplied security surface.
- **Eagerly bundling all codecs/workspaces into `main.js`**: Violates initial JS performance budgets (initial `main.js` stays around `143 kB` gzip).

## Consequences
- Fixes (e.g., ISO/IEC 18004 QR mask scoring, 250 MB ZIP-bomb guard, monotonic no-bloat guard) benefit every tool in that family immediately.
- Minor trade-off: some specialized workflows share a studio frame layout rather than having completely bespoke single-purpose UIs.
