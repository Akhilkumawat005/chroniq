import { Copy } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  cborToJson,
  decodeProtobufWire,
  jsonToCbor,
  jsonToMsgPack,
  msgPackToJson
} from '@workbench/engine-data-forensics';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import {
  HTTP_STATUS_TABLE,
  MIME_TABLE,
  base32Decode,
  base32Encode,
  chmodToSymbolic,
  computeSubnet,
  convertCurlToCode,
  decodeHtmlEntities,
  encodeHtmlEntities,
  explainCron,
  formatCss,
  formatSql,
  minifyCss,
  parseSemver,
  rot13,
  stripTrackingParams,
  toMorse
} from '../../lib/ops/dev-ops.ts';
import { formatXml } from '../../lib/ops/data-ops.ts';
import { convertCase } from '../../lib/ops/text-ops.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}

function fromBase64(s: string): string {
  const norm = s.trim().replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.trim().length / 4) * 4, '=');
  const bin = atob(norm);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

function toB64Url(bytes: Uint8Array): string {
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const REGEX_LIB = [
  ['Email', '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}'],
  ['UUID v4', '[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}'],
  ['IPv4', '\\b(?:\\d{1,3}\\.){3}\\d{1,3}\\b'],
  ['SemVer', '^v?(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)'],
  ['ISO Date', '\\b\\d{4}-\\d{2}-\\d{2}\\b']
] as const;

export default function DeveloperWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;

  const [input, setInput] = useState(() => {
    if (p === 'protobuf') return '08 96 01 12 07 63 68 72 6f 6e 69 71';
    if (p === 'msgpack') return '{"engine":"chroniq","local":true,"tier":0}';
    if (p === 'jwt-dec') return 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJjaHJvbmlxLWRlbW8iLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTg5MDAwMDAwMH0.signature-placeholder';
    if (p === 'url-parse' || p === 'url-clean') return 'http://127.0.0.1:4179/docs?utm_source=demo&fbclid=xyz&page=2#section';
    if (p === 'curl') return "curl -X POST 'http://127.0.0.1:8080/api/items' -H 'Content-Type: application/json' -d '{\"ok\":true}'";
    if (p === 'sql-fmt' || p === 'sql-min') return 'select id, name from users where active = true order by id limit 25';
    if (p === 'css-fmt' || p === 'css-min') return '.card{display:flex;padding:12px;color:#0f172a;border-radius:8px}';
    if (p === 'html-fmt' || p === 'html-min' || p === 'html-md') return '<section><h1>Chroniq</h1><p>Runs <strong>locally</strong>.</p></section>';
    if (p === 'regex' || p === 'regex-esc') return 'Contact ops@chroniq.test or admin@example.org for 2026 updates.';
    if (p === 'playground') return '<main><h2>Sandboxed Preview</h2><p>Isolated inside sandbox="allow-scripts" (opaque origin, zero inline styles).</p></main>';
    if (p === 'code-img') return 'export function verifyLocal(): boolean {\n  return navigator.onLine === false;\n}';
    if (p === 'sql-in') return '101\n102\n103\n104';
    return 'Chroniq — zero-upload workstation';
  });

  const [pattern, setPattern] = useState('[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}');
  const [ipStr, setIpStr] = useState('192.168.10.42');
  const [cidrLen, setCidrLen] = useState(24);
  const [chmodVal, setChmodVal] = useState('0755');
  const [cronVal, setCronVal] = useState('*/15 9-17 * * 1-5');
  const [semverVal, setSemverVal] = useState('1.4.2-beta.1');
  const [commitType, setCommitType] = useState('feat');
  const [commitScope, setCommitScope] = useState('engine');
  const [curlTarget, setCurlTarget] = useState<'fetch' | 'axios' | 'httpie'>('fetch');
  const [binFmt, setBinFmt] = useState<'msgpack' | 'cbor'>('msgpack');
  const [jwtSecret, setJwtSecret] = useState('local-dev-secret-change-me');
  const [jwtSigned, setJwtSigned] = useState('');
  const [regexOut, setRegexOut] = useState('');
  const [status, setStatus] = useState('Ready — strictly local');
  const [copied, setCopied] = useState(false);
  const regexSeqRef = useRef(0);

  // Offload user regex evaluation to a killable worker with a 500 ms ReDoS timeout ceiling.
  useEffect(() => {
    if (p !== 'regex') return;
    const seq = ++regexSeqRef.current;
    let settled = false;
    const worker = new Worker(new URL('../../workers/regex.worker.ts', import.meta.url), { type: 'module' });
    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      worker.terminate();
      if (regexSeqRef.current === seq) {
        setRegexOut('Error: Regex execution timed out after 500 ms (possible catastrophic backtracking / ReDoS).');
      }
    }, 500);
    worker.onmessage = (ev: MessageEvent<{ id: number; output: string }>) => {
      if (settled || ev.data.id !== seq) return;
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
      setRegexOut(ev.data.output);
    };
    worker.onerror = (ev) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
      setRegexOut(`Error: ${ev.message || 'Regex worker failed.'}`);
    };
    worker.postMessage({ id: seq, pattern, input });
    return () => {
      settled = true;
      window.clearTimeout(timer);
      worker.terminate();
    };
  }, [p, pattern, input]);

  const output = useMemo((): string => {
    try {
      switch (p) {
        case 'b64-enc': return toBase64(input);
        case 'b64-dec': return fromBase64(input);
        case 'b32-enc': return base32Encode(new TextEncoder().encode(input));
        case 'b32-dec': return new TextDecoder().decode(base32Decode(input));
        case 'url-enc': return encodeURIComponent(input);
        case 'url-dec': return decodeURIComponent(input);
        case 'url-clean': return stripTrackingParams(input);
        case 'url-parse': {
          const u = new URL(input);
          return JSON.stringify({ protocol: u.protocol, host: u.host, pathname: u.pathname, hash: u.hash, params: Object.fromEntries(u.searchParams.entries()) }, null, 2);
        }
        case 'html-enc': return encodeHtmlEntities(input);
        case 'html-dec': return decodeHtmlEntities(input);
        case 'hex-enc': return Array.from(new TextEncoder().encode(input), (b) => b.toString(16).padStart(2, '0')).join(' ');
        case 'hex-dec': {
          const clean = input.replace(/[^0-9a-fA-F]/g, '');
          const bytes = new Uint8Array(Math.floor(clean.length / 2));
          for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
          return new TextDecoder().decode(bytes);
        }
        case 'bin-enc': return Array.from(new TextEncoder().encode(input), (b) => b.toString(2).padStart(8, '0')).join(' ');
        case 'oct-enc': return Array.from(new TextEncoder().encode(input), (b) => b.toString(8).padStart(3, '0')).join(' ');
        case 'ascii-enc': return Array.from(input, (c) => `${c}: ${c.charCodeAt(0)}`).join('\n');
        case 'ascii-table': return Array.from({ length: 95 }, (_, i) => {
          const code = i + 32;
          return `${code}  0x${code.toString(16).toUpperCase()}  ${String.fromCharCode(code)}`;
        }).join('\n');
        case 'uni-enc': return Array.from(input, (c) => `U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}  ${c}`).join('\n');
        case 'morse': return toMorse(input);
        case 'rot13': return rot13(input);
        case 'jwt-dec': {
          const parts = input.trim().split('.');
          if (parts.length < 2) throw new Error('Expected header.payload[.signature]');
          const hdr = JSON.parse(fromBase64(parts[0]!)) as Record<string, unknown>;
          const pay = JSON.parse(fromBase64(parts[1]!)) as Record<string, unknown>;
          const exp = typeof pay.exp === 'number' ? new Date(pay.exp * 1000).toISOString() : 'none';
          return JSON.stringify({ header: hdr, payload: pay, expiresAt: exp, expired: typeof pay.exp === 'number' ? pay.exp * 1000 < Date.now() : false }, null, 2);
        }
        case 'regex': return regexOut || 'Evaluating in worker…';
        case 'regex-esc': return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        case 'regex-lib': return REGEX_LIB.map(([name, re]) => `${name}:\n  ${re}`).join('\n\n');
        case 'html-fmt': return formatXml(input);
        case 'html-min': return input.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim();
        case 'html-md': return input.replace(/<h([1-6])>(.*?)<\/h\1>/gi, (_, l, t) => `${'#'.repeat(Number(l))} ${t}\n`).replace(/<strong>(.*?)<\/strong>/gi, '**$1**').replace(/<p>(.*?)<\/p>/gi, '$1\n').replace(/<[^>]+>/g, '').trim();
        case 'css-fmt': return formatCss(input);
        case 'css-min': return minifyCss(input);
        case 'sql-fmt': return formatSql(input);
        case 'sql-min': return input.replace(/\s+/g, ' ').trim();
        case 'sql-in': {
          const items = input.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
          return `IN (${items.map((x) => (/^\d+$/.test(x) ? x : `'${x.replace(/'/g, "''")}'`)).join(', ')})`;
        }
        case 'curl': return convertCurlToCode(input, curlTarget);
        case 'http-status': return HTTP_STATUS_TABLE.map((s) => `${s.code} ${s.label} — ${s.note}`).join('\n');
        case 'mime': return MIME_TABLE.map((m) => `${m.ext.padEnd(14, ' ')} ${m.mime}`).join('\n');
        case 'cidr': {
          const sub = computeSubnet(ipStr, cidrLen);
          return sub ? JSON.stringify(sub, null, 2) : 'Invalid IPv4 address.';
        }
        case 'chmod': return `Octal: ${chmodVal}\nSymbolic: ${chmodToSymbolic(chmodVal)}`;
        case 'cron': return explainCron(cronVal);
        case 'semver': {
          const sv = parseSemver(semverVal);
          if (!sv) return 'Invalid SemVer string (expected e.g. 1.2.3).';
          return JSON.stringify({ parsed: sv, nextPatch: `${sv.major}.${sv.minor}.${sv.patch + 1}`, nextMinor: `${sv.major}.${sv.minor + 1}.0`, nextMajor: `${sv.major + 1}.0.0` }, null, 2);
        }
        case 'git': {
          const slug = convertCase(input, 'slug');
          return `Branch:\n  ${commitType}/${slug || 'task'}\n\nCommit:\n  ${commitType}${commitScope ? `(${commitScope})` : ''}: ${input.trim()}`;
        }
        case 'protobuf': {
          const clean = input.replace(/[^0-9a-fA-F]/g, '');
          const bytes = new Uint8Array(Math.floor(clean.length / 2));
          for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
          return JSON.stringify(decodeProtobufWire(bytes), null, 2);
        }
        case 'msgpack': {
          const val = JSON.parse(input) as unknown;
          const bytes = binFmt === 'msgpack' ? jsonToMsgPack(val) : jsonToCbor(val);
          const roundTrip = binFmt === 'msgpack' ? msgPackToJson(bytes) : cborToJson(bytes);
          return `${binFmt.toUpperCase()} (${bytes.byteLength} B vs ${input.length} B JSON):\n${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')}\n\nDecoded:\n${JSON.stringify(roundTrip, null, 2)}`;
        }
        case 'runtime':
          return JSON.stringify({
            language: navigator.language,
            languages: navigator.languages,
            hardwareConcurrency: navigator.hardwareConcurrency,
            maxTouchPoints: navigator.maxTouchPoints,
            screen: `${window.screen.width}x${window.screen.height}`,
            crossOriginIsolated: window.crossOriginIsolated,
            secureContext: window.isSecureContext,
            note: 'Client-side capability readout only (UA sniffing intentionally disabled per policy).'
          }, null, 2);
        default: return input;
      }
    } catch (err) {
      return `Error: ${err instanceof Error ? err.message : String(err)}`;
    }
  }, [p, input, regexOut, ipStr, cidrLen, chmodVal, cronVal, semverVal, commitType, commitScope, curlTarget, binFmt, tool.slug]);

  const signJwtHs256 = async (): Promise<void> => {
    try {
      const hdr = toB64Url(new TextEncoder().encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
      const pay = toB64Url(new TextEncoder().encode(JSON.stringify({ sub: 'chroniq-local', iat: Math.floor(Date.now() / 1000) })));
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(jwtSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${hdr}.${pay}`)));
      setJwtSigned(`${hdr}.${pay}.${toB64Url(sig)}`);
      setStatus('Signed HS256 JWT locally via Web Crypto');
    } catch (err) {
      setJwtSigned(err instanceof Error ? err.message : String(err));
    }
  };

  const copyOut = (): void => {
    void navigator.clipboard?.writeText(jwtSigned || output).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <WorkspaceFrame
      {...props}
      statusText={status}
      headerActions={
        <button type="button" onClick={copyOut} className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
          <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
        </button>
      }
    >
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5">
        {p === 'regex' && (
          <input type="text" value={pattern} onChange={(e) => setPattern(e.target.value)} className="cq-well w-full rounded-lg px-3 py-2 font-mono text-xs outline-none" aria-label="Regex pattern" />
        )}
        {p === 'curl' && (
          <div className="flex gap-1.5 text-xs">
            {(['fetch', 'axios', 'httpie'] as const).map((t) => (
              <button key={t} type="button" onClick={() => setCurlTarget(t)} className={`rounded-lg px-3 py-1.5 font-medium ${curlTarget === t ? 'cq-chip-brand' : 'cq-btn-ghost'}`}>{t}</button>
            ))}
          </div>
        )}
        {p === 'msgpack' && (
          <div className="flex gap-1.5 text-xs">
            {(['msgpack', 'cbor'] as const).map((f) => (
              <button key={f} type="button" onClick={() => setBinFmt(f)} className={`rounded-lg px-3 py-1.5 font-medium ${binFmt === f ? 'cq-chip-brand' : 'cq-btn-ghost'}`}>{f.toUpperCase()}</button>
            ))}
          </div>
        )}
        {p === 'cidr' && (
          <div className="flex flex-wrap gap-2 text-xs">
            <input type="text" value={ipStr} onChange={(e) => setIpStr(e.target.value)} className="cq-well rounded-lg px-3 py-2 font-mono" aria-label="IPv4 address" />
            <input type="number" min={0} max={32} value={cidrLen} onChange={(e) => setCidrLen(Number(e.target.value))} className="cq-well w-24 rounded-lg px-3 py-2 font-mono" aria-label="CIDR prefix" />
          </div>
        )}
        {p === 'chmod' && (
          <input type="text" value={chmodVal} onChange={(e) => setChmodVal(e.target.value)} className="cq-well w-32 rounded-lg px-3 py-2 font-mono text-xs" aria-label="Chmod octal" />
        )}
        {p === 'cron' && (
          <input type="text" value={cronVal} onChange={(e) => setCronVal(e.target.value)} className="cq-well w-64 rounded-lg px-3 py-2 font-mono text-xs" aria-label="Cron expression" />
        )}
        {p === 'semver' && (
          <input type="text" value={semverVal} onChange={(e) => setSemverVal(e.target.value)} className="cq-well w-48 rounded-lg px-3 py-2 font-mono text-xs" aria-label="SemVer version" />
        )}
        {p === 'git' && (
          <div className="flex gap-2 text-xs">
            <select value={commitType} onChange={(e) => setCommitType(e.target.value)} className="cq-well rounded-lg px-2 py-1.5">
              {['feat', 'fix', 'docs', 'refactor', 'test', 'chore'].map((t) => <option key={t}>{t}</option>)}
            </select>
            <input type="text" value={commitScope} onChange={(e) => setCommitScope(e.target.value)} placeholder="scope" className="cq-well w-32 rounded-lg px-2 py-1.5 font-mono" />
          </div>
        )}
        {p === 'jwt-gen' && (
          <div className="flex flex-wrap gap-2 text-xs">
            <input type="text" value={jwtSecret} onChange={(e) => setJwtSecret(e.target.value)} className="cq-well flex-1 rounded-lg px-3 py-2 font-mono" aria-label="HS256 secret" />
            <button type="button" onClick={() => void signJwtHs256()} className="cq-btn-brand rounded-lg px-4 py-2 font-semibold">Sign HS256 JWT</button>
          </div>
        )}

        {p === 'playground' ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={10} className="cq-well rounded-xl p-3 font-mono text-xs outline-none" />
            <iframe title="Sandboxed preview" sandbox="allow-scripts" srcDoc={input} className="cq-preview-frame" />
          </div>
        ) : p === 'code-img' ? (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={10} className="cq-well rounded-xl p-3 font-mono text-xs outline-none" />
            <svg viewBox="0 0 600 220" className="w-full rounded-xl border cq-divider">
              <rect width="600" height="220" rx="14" fill="#0b1120" />
              <circle cx="24" cy="24" r="5" fill="#fb7185" />
              <circle cx="42" cy="24" r="5" fill="#fbbf24" />
              <circle cx="60" cy="24" r="5" fill="#34d399" />
              {input.split('\n').slice(0, 9).map((line, i) => (
                <text key={i} x="24" y={62 + i * 18} fill="#7dd3fc" fontFamily="monospace" fontSize="13">
                  {line}
                </text>
              ))}
            </svg>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={12} aria-label="Developer input" className="cq-well cq-editor-tall rounded-xl p-3 font-mono text-xs leading-relaxed outline-none" />
            <pre className="cq-panel-elevated cq-editor-tall overflow-auto whitespace-pre-wrap break-all rounded-xl p-3 font-mono text-xs leading-relaxed">
              {jwtSigned || output}
            </pre>
          </div>
        )}
      </div>
    </WorkspaceFrame>
  );
}
