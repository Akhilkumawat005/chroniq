# ADR 0001: Zero-Upload Two-Zone CSP Isolation

- **Status**: Accepted
- **Date**: 2026-12-28

## Context
Users handling sensitive PDFs, Office files, HAR captures, and credentials cannot rely on verbal "we don't upload your files" marketing claims.

## Decision
Split the web application into two explicit CSP zones enforced via HTTP headers (Air-Gap Nginx / Vite dev / preview server) and HTML `<meta>` CSP tags (for static hosts like GitHub Pages):
- **Zone A (`index.html`)**: `connect-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'` — serves UI and explicitly user-triggered local pack downloads only.
- **Zone B (`isolate.html` iframe)**: `connect-src 'none'` — hosts Dedicated Web Workers executing file parsing, crypto, forensics, and transforms. Communication happens strictly through typed `postMessage` RPC.

Provide a live **Verify Privacy** probe attempting `fetch('./__isolation_probe__')` inside Zone B and capturing `SecurityPolicyViolationEvent`.

## Rejected Alternatives
- **Global `connect-src 'none'` on the whole app**: Blocks optional user-triggered Tier 1/Tier 2 local pack downloads and Service Worker updates.
- **Global `COOP`/`COEP` headers**: Breaks popups/embeds and faces inconsistent `COEP: credentialless` support across Safari versions.

## Consequences
- Zero outbound runtime requests even on static hosts lacking custom response headers (via `<meta>` CSP).
- Zero inline `<script>` tags, zero inline `style=` attributes, and zero `blob:` workers allowed across the entire codebase (enforced deterministically by `scripts/audit-static.mjs`).
