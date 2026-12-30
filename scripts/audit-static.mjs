import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const IGNORED_DIRS = new Set(['node_modules', '.git', 'test-results', 'playwright-report']);
const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs', '.css', '.html', '.json', '.webmanifest', '.svg']);

const ALLOWED_URL_PREFIXES = [
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xlink',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1998/Math/MathML',
  'http://www.w3.org/XML/1998/namespace',
  'http://schemas.openxmlformats.org/'
];

function isAllowedLoopbackUrl(rawUrl) {
  if (/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\$\{[A-Za-z0-9_]+\})?(?:\/|$)/.test(rawUrl)) {
    return true;
  }
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  } catch {
    return false;
  }
}

const ALLOWED_DIST_SPEC_LITERALS = new Set([
  'https://json-schema.org/draft/2020-12/schema',
  'http://json-schema.org/draft-07/schema#',
  'http://json-schema.org/draft-04/schema#',
  'http://[${e}]'
]);
const ALLOWED_DIST_VENDOR_LITERALS = new Set([
  'https://github.com/Hopding/pdf-lib',
  'https://pdfsmaller.com',
  'https://pdfsmaller.com/protect-pdf',
  // Upstream duckdb-wasm vendor worker JS embeds this literal comment/banner string with trailing brace.
  'https://github.com/emn178/js-sha256}',
  'http://www.apache.org/licenses/LICENSE-2.0',
  'http://${e}',
  'http://www.w3.org/2000/09/xmldsig#',
  'http://www.w3.org/1999/XSL/Transform',
  // pdfjs-dist dummy base literals passed only to URL.parse() / new URL() for relative-link parsing (never fetched).
  'http://example.com',
  'https://foo.bar'
]);
const ALLOWED_DIST_XMLNS_PREFIXES = [
  'http://www.xfa.org/schema/',
  'http://ns.adobe.com/'
];
const ALLOWED_DIST_ERROR_DOC_HOSTS = new Set(['react.dev', 'fb.me']);

/**
 * Quote-aware JS/TS comment stripper so `/*` inside string literals (e.g. `accept="image/*"`)
 * NEVER hides code after it from static security checks.
 */
function stripCommentsQuoteAware(code) {
  let out = '';
  let i = 0;
  let quote = '';
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];
    if (quote !== '') {
      out += ch;
      if (ch === '\\' && next !== undefined) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = '';
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = code.indexOf('*/', i + 2);
      i = end === -1 ? code.length : end + 2;
      out += ' ';
      continue;
    }
    if (ch === '/' && next === '/') {
      const nl = code.indexOf('\n', i + 2);
      i = nl === -1 ? code.length : nl;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function walk(dir, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, results);
    } else if (TEXT_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

export function auditWorkspace(targetRoot = rootDir) {
  const findings = [];

  // 1. Check all package.json manifests for unpinned dependencies (^, ~, latest, *, ranges).
  const pkgFiles = [
    path.join(targetRoot, 'package.json'),
    ...walk(path.join(targetRoot, 'apps')).filter((f) => path.basename(f) === 'package.json'),
    ...walk(path.join(targetRoot, 'packages')).filter((f) => path.basename(f) === 'package.json')
  ].filter((f) => fs.existsSync(f));

  const exactSemver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
  for (const pkgPath of pkgFiles) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    const rel = path.relative(targetRoot, pkgPath);
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      const deps = pkg[section];
      if (!deps || typeof deps !== 'object') continue;
      for (const [name, version] of Object.entries(deps)) {
        if (typeof version !== 'string') {
          findings.push({ rule: 'unpinned-dep', file: rel, detail: `${section}.${name} has non-string version` });
          continue;
        }
        if (version.startsWith('workspace:')) continue;
        if (!exactSemver.test(version)) {
          findings.push({
            rule: 'unpinned-dep',
            file: rel,
            detail: `${section}.${name}="${version}" must be an exact semver (zero ^, ~, or latest)`
          });
        }
      }
    }
  }

  // 2. Scan source files, scripts (excluding audit-static.mjs itself), and built dist/ output.
  const scanDirs = [
    path.join(targetRoot, 'apps/web/src'),
    path.join(targetRoot, 'apps/web/scripts'),
    path.join(targetRoot, 'apps/web/public'),
    path.join(targetRoot, 'apps/web/dist'),
    path.join(targetRoot, 'dist-airgap'),
    path.join(targetRoot, 'scripts'),
    path.join(targetRoot, 'packages/core/src'),
    path.join(targetRoot, 'packages/engines/compress/src'),
    path.join(targetRoot, 'packages/engines/pdf-compliance/src'),
    path.join(targetRoot, 'packages/engines/media-webcodecs/src'),
    path.join(targetRoot, 'packages/engines/data-forensics/src'),
    path.join(targetRoot, 'packages/engines/ai-shared/src'),
    path.join(targetRoot, 'packages/engines/pii-firewall/src'),
    path.join(targetRoot, 'packages/engines/bg-remove/src'),
    path.join(targetRoot, 'packages/engines/ocr/src'),
    path.join(targetRoot, 'packages/engines/transcribe/src'),
    path.join(targetRoot, 'packages/plugin-sdk/src'),
    path.join(targetRoot, 'packages/mcp-cli/src')
  ];
  const explicitFiles = [
    path.join(targetRoot, 'apps/web/index.html'),
    path.join(targetRoot, 'apps/web/isolate.html'),
    path.join(targetRoot, 'apps/web/vite.config.ts')
  ].filter((f) => fs.existsSync(f));

  const files = [...explicitFiles];
  for (const d of scanDirs) {
    walk(d, files);
  }

  const seen = new Set();
  for (const file of files) {
    if (seen.has(file)) continue;
    seen.add(file);
    const rel = path.relative(targetRoot, file);
    if (rel.replace(/\\/g, '/') === 'scripts/audit-static.mjs') continue;
    const isDist = rel.includes(`${path.sep}dist${path.sep}`) || rel.startsWith(`dist-airgap${path.sep}`);
    const isVendorAsset = isDist || rel.includes(`${path.sep}public${path.sep}wasm${path.sep}`);
    const ext = path.extname(file).toLowerCase();
    const content = fs.readFileSync(file, 'utf8');

    // 2a. Zero inline <script> tags, inline event handlers, and external/protocol-relative HTML asset refs.
    if (ext === '.html') {
      const scriptTagRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
      let match;
      while ((match = scriptTagRe.exec(content)) !== null) {
        const attrs = match[1] ?? '';
        const body = (match[2] ?? '').trim();
        const hasSrc = /\bsrc\s*=/i.test(attrs);
        const hasInlineHandler = /\bon[a-z]+\s*=/i.test(attrs);
        if (!hasSrc || body.length > 0 || hasInlineHandler) {
          findings.push({
            rule: 'inline-script',
            file: rel,
            detail: `Inline <script> or inline handler detected (hasSrc=${hasSrc}, bodyLen=${body.length}, on*=${hasInlineHandler})`
          });
        }
      }
      if (/<[a-z][^>]*\bon[a-z]+\s*=/i.test(content)) {
        findings.push({
          rule: 'inline-script',
          file: rel,
          detail: 'Inline HTML on*= event handler detected'
        });
      }
      const extTagRe = /<(?:script|link|img|iframe|object|embed|video|audio|source|form|base|meta)\b[^>]*\b(?:src|href|action|poster|data|srcset)\s*=\s*(?:["']\s*(?:https?:)?\/\/|(?:https?:)?\/\/)|<meta\b[^>]*\bcontent\s*=\s*["'][^"']*url\s*=\s*(?:https?:)?\/\//gi;
      if (extTagRe.test(content)) {
        findings.push({
          rule: 'external-url',
          file: rel,
          detail: 'HTML tag references an external or protocol-relative URL'
        });
      }
    }

    // 2b. Zero blob: workers / importScripts(URL.createObjectURL(...)).
    if (
      /new\s+Worker\s*\(\s*URL\.createObjectURL\b/.test(content) ||
      /importScripts\s*\(\s*URL\.createObjectURL\b/.test(content) ||
      /new\s+Worker\s*\(\s*['"]blob:/.test(content)
    ) {
      findings.push({
        rule: 'blob-worker',
        file: rel,
        detail: 'Forbidden blob: Worker or importScripts(URL.createObjectURL(...)) pattern'
      });
    }

    // 2c. Zero User-Agent sniffing & forbidden unsafe DOM/network/sandbox/eval/storage sinks in first-party source code.
    if (!isVendorAsset && (ext === '.ts' || ext === '.tsx' || ext === '.js' || ext === '.mjs')) {
      const codeNoComments = stripCommentsQuoteAware(content);
      if (/\bnavigator\.userAgent\b/.test(codeNoComments) || /\bnavigator\.vendor\b/.test(codeNoComments)) {
        findings.push({
          rule: 'ua-sniff',
          file: rel,
          detail: 'User-Agent sniffing is forbidden; use runtime capability probes'
        });
      }
      if (
        /\bdangerouslySetInnerHTML\b/.test(codeNoComments) ||
        /\.innerHTML\s*=/.test(codeNoComments) ||
        /\.outerHTML\s*=/.test(codeNoComments) ||
        /\bdocument\.write\s*\(/.test(codeNoComments)
      ) {
        findings.push({
          rule: 'unsafe-dom-sink',
          file: rel,
          detail: 'Forbidden unsafe HTML sink (dangerouslySetInnerHTML / innerHTML / outerHTML / document.write)'
        });
      }
      if (/\bnavigator\.sendBeacon\s*\(/.test(codeNoComments) || /\bnew\s+XMLHttpRequest\b/.test(codeNoComments)) {
        findings.push({
          rule: 'unsafe-network-api',
          file: rel,
          detail: 'Forbidden sendBeacon or XMLHttpRequest usage'
        });
      }
      // Flag eval(), bracket ['eval'], and new/bare Function() (allowing prose like "zero eval()").
      if (
        /(?<!zero\s)(?<!no\s)(?<!without\s)(?<!never\s)\beval\s*\(/i.test(codeNoComments) ||
        /\[\s*['"`]eval['"`]\s*\]/.test(codeNoComments) ||
        /(?:\bnew\s+)?(?<!function\s)\bFunction\s*\(/.test(codeNoComments)
      ) {
        findings.push({
          rule: 'dynamic-eval',
          file: rel,
          detail: 'Forbidden eval(), bracket eval lookup, or Function() constructor under strict CSP'
        });
      }
      const isStorageCore = rel.replace(/\\/g, '/').startsWith('packages/core/src/storage/');
      if (
        !isStorageCore &&
        (/\blocalStorage\.(?:setItem|removeItem|clear)\s*\(/.test(codeNoComments) ||
          /\blocalStorage\[\s*[^\]]+\s*\]\s*=/.test(codeNoComments) ||
          /\blocalStorage\.(?!getItem\b|length\b|key\b)[A-Za-z_$][\w$]*\s*=/.test(codeNoComments))
      ) {
        findings.push({
          rule: 'storage-bypass',
          file: rel,
          detail: 'Direct localStorage write bypasses DualModeStorageManager volatile guard'
        });
      }
      if (
        /[A-Za-z]:[\\/]+Users[\\/]+[^\\/"'\s]+/.test(content) ||
        /\/Users\/[A-Za-z0-9._-]+\//.test(content) ||
        /\/home\/[A-Za-z0-9._-]+\//.test(content)
      ) {
        findings.push({
          rule: 'local-path-leak',
          file: rel,
          detail: 'Absolute local user directory path detected in source code'
        });
      }
      if (ext === '.tsx' && /\bstyle=\{\{?/.test(codeNoComments)) {
        findings.push({
          rule: 'inline-style',
          file: rel,
          detail: 'Inline style= attribute is forbidden under strict CSP style-src self'
        });
      }
      if (ext === '.tsx' && /\ballow-same-origin\b/.test(codeNoComments)) {
        findings.push({
          rule: 'unsafe-sandbox',
          file: rel,
          detail: 'allow-same-origin must not be used on sandboxed iframes in TSX'
        });
      }
    }

    // 2d. Zero runtime outbound network calls anywhere (including protocol-relative // refs).
    if (
      /\bfetch\s*\(\s*["'`]\s*(?:https?:)?\/\//i.test(content) ||
      /\bnew\s+WebSocket\s*\(\s*["'`]\s*(?:wss?:)?\/\//i.test(content) ||
      /\bnew\s+EventSource\s*\(\s*["'`]\s*(?:https?:)?\/\//i.test(content) ||
      /\bimport\s*\(\s*["'`]\s*(?:https?:)?\/\//i.test(content) ||
      /\burl\s*\(\s*["']?\s*(?:https?:)?\/\//i.test(ext === '.css' ? content.replace(/\/\*[\s\S]*?\*\//g, '') : content) ||
      (ext === '.css' && /@import\s+["']\s*(?:https?:)?\/\//i.test(content.replace(/\/\*[\s\S]*?\*\//g, '')))
    ) {
      findings.push({
        rule: 'external-url',
        file: rel,
        detail: 'Forbidden runtime network call or CSS url() to external/protocol-relative URL'
      });
    }

    // 2e. Zero external CDN/analytics/font/WASM URLs.
    const scanText = ext === '.css' ? content.replace(/\/\*[\s\S]*?\*\//g, '') : content;
    const urlRe = /https?:\/\/[^\s"'`)<>]+/gi;
    let urlMatch;
    while ((urlMatch = urlRe.exec(scanText)) !== null) {
      const url = urlMatch[0];
      if (ALLOWED_URL_PREFIXES.some((prefix) => url.startsWith(prefix))) continue;
      if (isAllowedLoopbackUrl(url)) continue;
      if (isVendorAsset) {
        if (ALLOWED_DIST_SPEC_LITERALS.has(url)) continue;
        if (ALLOWED_DIST_VENDOR_LITERALS.has(url)) continue;
        if (ALLOWED_DIST_XMLNS_PREFIXES.some((prefix) => url.startsWith(prefix))) continue;
        try {
          const parsed = new URL(url);
          if (ALLOWED_DIST_ERROR_DOC_HOSTS.has(parsed.hostname)) continue;
        } catch {
          // Flag unparseable URL strings.
        }
      }
      findings.push({
        rule: 'external-url',
        file: rel,
        detail: `Unexpected external URL: ${url}`
      });
    }
  }

  // 3. Enforce 40-char commit SHA pinning on all GitHub Actions in .github/workflows/
  const workflowDir = path.join(targetRoot, '.github', 'workflows');
  if (fs.existsSync(workflowDir)) {
    for (const entry of fs.readdirSync(workflowDir)) {
      if (!entry.endsWith('.yml') && !entry.endsWith('.yaml')) continue;
      const wfPath = path.join(workflowDir, entry);
      const rel = path.relative(targetRoot, wfPath);
      const content = fs.readFileSync(wfPath, 'utf8');
      const usesRe = /^\s*-?\s*uses:\s*([^\s#]+)/gm;
      let m;
      while ((m = usesRe.exec(content)) !== null) {
        const ref = m[1] ?? '';
        if (ref.startsWith('./')) continue;
        if (!/^[^@]+@[0-9a-f]{40}$/i.test(ref)) {
          findings.push({
            rule: 'unpinned-action',
            file: rel,
            detail: `GitHub Action "${ref}" must be pinned to a full 40-character commit SHA`
          });
        }
      }
    }
  }

  return findings;
}

const isCli = process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isCli) {
  const findings = auditWorkspace(rootDir);
  if (findings.length > 0) {
    console.error(`audit:static FAILED with ${findings.length} finding(s):`);
    for (const f of findings) {
      console.error(`  [${f.rule}] ${f.file}: ${f.detail}`);
    }
    process.exit(1);
  }
  console.log('audit:static PASSED (0 external URLs, 0 inline scripts, 0 blob workers, 0 unpinned deps, 0 UA sniffing).');
}
