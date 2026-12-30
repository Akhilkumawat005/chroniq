# Security Policy

## Core Security Invariants

Chroniq enforces verifiable browser-level isolation and strict supply-chain rules:

- **Two-Zone CSP**: App shell (`connect-src 'self'`) is separated from the isolated processing frame (`connect-src 'none'`).
- **Zero External Runtime Fetches**: No remote CDNs, fonts, analytics, or external WASM/model fetches.
- **Zero Inline Scripts & Zero `blob:` Workers**: Enforced automatically by `npm run audit:static`.
- **Hardened Crypto Only**: Audited Web Crypto, `@noble/hashes`, and `@noble/ciphers` (OWASP Argon2id, AES-256-GCM, PDF 2.0 AES-256 `V=5/R=6`). Legacy RC4 PDF locking and stub hash shims are banned.
- **Supply Chain**: Exact-pinned npm dependencies, 40-character SHA-pinned GitHub Actions, SHA-384 SRI manifest, CycloneDX SBOM, and Sigstore SLSA v1.1 build provenance.

## Threat Model Summary (Tier 2 + Supply-Chain Controls)

| Element | Details |
| :--- | :--- |
| **Protected Assets** | User documents/images/PDFs/OOXML/HAR captures, PDF passwords, AES-256-GCM PII token vaults, local signing keys, user-controlled browser session. |
| **Trust Boundaries** | (1) User device ↔ Network (blocked inside Zone B via `connect-src 'none'`). (2) Zone A UI shell (`connect-src 'self'`) ↔ Zone B iframe (`isolate.html`, `postMessage` checking `event.origin` and `event.source`). (3) Dedicated Web Workers ↔ Untrusted QuickJS-WASM plugins (`allowFetch: false`, `allowFs: false`, opaque iframe `sandbox="allow-scripts"` only). (4) Host filesystem/repo ↔ Supply chain (npm + GitHub Actions). |
| **Externally Accessible Entry Points** | File drop/picker/clipboard (`magic-byte` validated), URL `#recipe=` fragment (`zod`-validated AST), SVG/HTML/Markdown/XML/ZIP/OOXML/PDF parsers, `window.postMessage` RPC, PWA `launchQueue`, QuickJS plugin RPC, `chroniq-mcp` stdio JSON-RPC. |
| **Abuse Cases & Mitigations** | **ZIP / OOXML bombs**: streaming 64 KB `fflate` inflation aborting on 250 MB cap, entry cap (`10,000`), and always-active `>200×`/`>250×` ratio cap + `Object.create(null)` + `..` path rejection. **XSS / SVG / HTML injection**: `DOMParser` strict allowlists, escaped SVG/XML/Markdown URLs, zero `dangerouslySetInnerHTML`/`innerHTML`/`eval()`. **CSV formula injection**: prefix neutralization in `serializeCsv`. **ReDoS**: user regex runs in killable `regex.worker.ts` (500 ms terminate timeout); linear-time XML scanner in `office-convert.ts`. **Outbound exfiltration**: Zone B `connect-src 'none'` verified live via `SecurityPolicyViolationEvent`. **Weak crypto / legacy shims**: RC4 PDF lock banned, OWASP Argon2id/PBKDF2 minimums, real `@noble/*` & Web Crypto. |
| **Honest Residual Risks** | (1) **JS / Emscripten memory zeroization**: immutable JS strings (e.g. password input before submission) and Emscripten `qpdf.wasm` internal C++ linear heap copies cannot be guaranteed securely erased from engine RAM; Chroniq clears React state immediately, wipes owned `Uint8Array` buffers with `.fill(0)`, and calls worker `dispose()` on Private Mode toggle, while `qpdf` unlinks virtual FS entries. (2) **Canvas-DOM PDF.js rendering**: interactive PDF rendering uses main-thread 2D `<canvas>` for cross-browser compatibility (codec encoding, OOXML→PDF, `qpdf`, deep scrub, resize, HAR, PII run in Zone B workers). (3) **Non-Chromium QR image upload**: native `BarcodeDetector` is unavailable on desktop Firefox; multi-frame `WBQ1:` text paste works everywhere. (4) **Self-signed PAdES signatures**: local browser signing uses a locally generated self-signed X.509 identity (not a trusted external CA or RFC 3161 TSA). |

## Verifying Locally

```bash
npm run audit:static
npm run test:unit
npm run test:e2e
```

Inside the app, click **Privacy → Run Privacy Test** to verify your browser blocks outbound requests from Zone B directly.

## Reporting a Vulnerability

Please report security vulnerabilities responsibly by opening a private security advisory on GitHub (**Security → Advisories → Report a vulnerability**) rather than filing a public issue containing exploit details. Include:

- Affected package/engine and file path
- Minimal reproduction steps
- Impact assessment (CSP bypass, sandbox escape, ZIP-bomb DoS, secret leak, etc.)

We aim to acknowledge reports within 72 hours.
