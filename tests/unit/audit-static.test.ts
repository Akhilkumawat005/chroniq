import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { auditWorkspace } from '../../scripts/audit-static.mjs';

describe('audit-static scanner', () => {
  it('flags unpinned deps, inline scripts, blob workers, external URLs, and UA sniffing', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-audit-'));
    try {
      fs.mkdirSync(path.join(tmp, 'apps/web/src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'package.json'),
        JSON.stringify({ dependencies: { foo: '^1.2.3', bar: 'latest' } })
      );
      fs.writeFileSync(
        path.join(tmp, 'apps/web/index.html'),
        '<!doctype html><html><head><script>alert(1)</script></head><body></body></html>'
      );
      fs.writeFileSync(
        path.join(tmp, 'apps/web/src/bad.ts'),
        'const w = new Worker(URL.createObjectURL(new Blob([]))); const ua = navigator.userAgent; const cdn = "https://cdn.example.com/a.js";'
      );

      const findings = auditWorkspace(tmp);
      const rules = new Set(findings.map((f) => f.rule));
      expect(rules.has('unpinned-dep')).toBe(true);
      expect(rules.has('inline-script')).toBe(true);
      expect(rules.has('blob-worker')).toBe(true);
      expect(rules.has('ua-sniff')).toBe(true);
      expect(rules.has('external-url')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
