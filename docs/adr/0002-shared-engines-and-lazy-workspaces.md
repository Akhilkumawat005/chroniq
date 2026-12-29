# ADR 0002: Shared Hardened Engines Projected into Lazy Workspaces

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
Many online tool sites ship hundreds of duplicated, main-thread wrappers that bloat bundle size, duplicate bugs, and vary wildly in security hygiene.

## Decision
- Maintain hardened, worker-isolated compute packages under `packages/engines/*` implementing the shared `PipelineNode` contract (typed stream / OPFS handle in → out) and Recipe AST (`#recipe=` URL-fragment sharing).
- Project a single typed catalog ([catalog-full.ts](apps/web/src/data/catalog-full.ts), 572 entries across 12 families) and 36 preset routes ([presets.json](apps/web/specs/presets.json)) onto **11 lazy-loaded parameterized studio workspaces** via dynamic `import()`.

## Rejected Alternatives
- **572 separate React page bundles / copied tool implementations**: Unmaintainable, inconsistent error handling, multiplied security surface.
- **Eagerly bundling all codecs/workspaces into `main.js`**: Violates initial JS performance budgets (current initial `main.js` stays around `140 kB` gzip).

## Consequences
- Fixes (e.g., ISO/IEC 18004 QR mask scoring, 250 MB ZIP-bomb guard, monotonic no-bloat guard) benefit every tool in that family immediately.
- Minor trade-off: some specialized workflows share a studio frame layout rather than having completely bespoke single-purpose UIs.
