# Security Policy

## Core Security Invariants

Chroniq enforces verifiable browser-level isolation and strict supply-chain rules:

- **Two-Zone CSP**: App shell (`connect-src 'self'`) is separated from the isolated processing frame (`connect-src 'none'`).
- **Zero External Runtime Fetches**: No remote CDNs, fonts, analytics, or external WASM/model fetches.
- **Zero Inline Scripts & Zero `blob:` Workers**: Enforced automatically by `npm run audit:static`.
- **Hardened Crypto Only**: Audited Web Crypto, `@noble/hashes`, and `@noble/ciphers` (OWASP Argon2id, AES-256-GCM, PDF 2.0 AES-256 `V=5/R=6`). Legacy RC4 PDF locking and stub hash shims are banned.
- **Supply Chain**: Exact-pinned npm dependencies, 40-character SHA-pinned GitHub Actions, SHA-384 SRI manifest, CycloneDX SBOM, and Sigstore SLSA v1.1 build provenance.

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
