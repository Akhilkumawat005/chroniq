## Summary
- Describe what changed and why.

## Checklist
- [ ] Zero external URLs, zero inline scripts/styles, zero `blob:` workers
- [ ] Any new dependencies are exact-pinned and audited in `docs/LICENSES.md`
- [ ] `npm run typecheck` passes
- [ ] `npm run test:unit` passes
- [ ] `npm run build && npm run build:airgap` passes
- [ ] `npm run audit:static` passes
- [ ] `npm run test:e2e` passes (0 outbound requests)
