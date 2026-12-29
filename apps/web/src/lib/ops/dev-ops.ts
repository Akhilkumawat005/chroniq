const BASE32_ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(input: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHA[(value >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHA[(value << (5 - bits)) & 31]!;
  while (out.length % 8 !== 0) out += '=';
  return out;
}

export function base32Decode(str: string): Uint8Array {
  const clean = str.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHA.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

const MORSE_MAP: Readonly<Record<string, string>> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....',
  I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.',
  Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-',
  Y: '-.--', Z: '--..', '0': '-----', '1': '.----', '2': '..---', '3': '...--',
  '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.', ' ': '/'
};

export function toMorse(text: string): string {
  return Array.from(text.toUpperCase(), (c) => MORSE_MAP[c] ?? c).join(' ');
}

export function rot13(text: string): string {
  return text.replace(/[a-zA-Z]/g, (c) => {
    const base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

export function encodeHtmlEntities(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

export function formatSql(sql: string): string {
  const keywords = /\b(SELECT|FROM|WHERE|AND|OR|JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN|GROUP BY|ORDER BY|HAVING|LIMIT|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM)\b/gi;
  return sql
    .replace(/\s+/g, ' ')
    .trim()
    .replace(keywords, (m) => `\n${m.toUpperCase()}`)
    .trim();
}

export function minifyCss(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').replace(/;}/g, '}').trim();
}

export function formatCss(css: string): string {
  return css.replace(/\{/g, ' {\n  ').replace(/;/g, ';\n  ').replace(/\s*\}/g, '\n}\n').replace(/\n  \n}/g, '\n}').trim();
}

export function computeSubnet(ipStr: string, prefixLen: number): {
  network: string;
  broadcast: string;
  mask: string;
  firstHost: string;
  lastHost: string;
  totalHosts: number;
  binary: string;
} | null {
  const parts = ipStr.trim().split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  const p = Math.max(0, Math.min(32, Math.floor(prefixLen)));
  const ip = ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
  const mask = p === 0 ? 0 : (0xffffffff << (32 - p)) >>> 0;
  const net = (ip & mask) >>> 0;
  const bcast = (net | (~mask >>> 0)) >>> 0;
  const toIp = (n: number): string => `${(n >>> 24) & 255}.${(n >>> 16) & 255}.${(n >>> 8) & 255}.${n & 255}`;
  const totalHosts = p >= 31 ? Math.pow(2, 32 - p) : Math.max(0, Math.pow(2, 32 - p) - 2);
  return {
    network: toIp(net),
    broadcast: toIp(bcast),
    mask: toIp(mask),
    firstHost: p >= 31 ? toIp(net) : toIp(net + 1),
    lastHost: p >= 31 ? toIp(bcast) : toIp(bcast - 1),
    totalHosts,
    binary: parts.map((n) => n.toString(2).padStart(8, '0')).join('.')
  };
}

export function chmodToSymbolic(octal: string): string {
  const clean = octal.replace(/[^0-7]/g, '').slice(-3).padStart(3, '0');
  const map = ['---', '--x', '-w-', '-wx', 'r--', 'r-x', 'rw-', 'rwx'];
  return clean.split('').map((d) => map[Number(d)] ?? '---').join('');
}

export function explainCron(expr: string): string {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return 'Expected 5 space-separated fields: minute hour day-of-month month day-of-week.';
  const [min, hour, dom, mon, dow] = parts as [string, string, string, string, string];
  const describe = (v: string, unit: string): string => {
    if (v === '*') return `every ${unit}`;
    if (v.startsWith('*/')) return `every ${v.slice(2)} ${unit}(s)`;
    return `${unit} ${v}`;
  };
  return `Runs at ${describe(min, 'minute')}, ${describe(hour, 'hour')}, ${describe(dom, 'day')}, ${describe(mon, 'month')}, ${describe(dow, 'weekday')}.`;
}

export function parseSemver(v: string): { major: number; minor: number; patch: number; pre: string } | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(v.trim());
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre: m[4] ?? '' };
}

export function convertCurlToCode(curl: string, target: 'fetch' | 'axios' | 'httpie'): string {
  const urlMatch = /(https?:\/\/[^\s'"]+)/.exec(curl);
  const url = urlMatch?.[1] ?? 'http://127.0.0.1:8080/api/example';
  const methodMatch = /-X\s+([A-Z]+)/.exec(curl);
  const method = methodMatch?.[1] ?? (curl.includes('-d ') || curl.includes('--data') ? 'POST' : 'GET');
  const headers: Record<string, string> = {};
  const hRe = /-H\s+['"]([^:'"]+):\s*([^'"]+)['"]/g;
  let hm;
  while ((hm = hRe.exec(curl)) !== null) headers[hm[1]!] = hm[2]!;
  const bodyMatch = /(?:-d|--data|--data-raw)\s+['"]([^'"]+)['"]/.exec(curl);
  const body = bodyMatch?.[1];
  if (target === 'fetch') {
    const opts: Record<string, unknown> = { method };
    if (Object.keys(headers).length > 0) opts.headers = headers;
    if (body) opts.body = body;
    return `const res = await fetch(${JSON.stringify(url)}, ${JSON.stringify(opts, null, 2)});\nconst data = await res.json();`;
  }
  if (target === 'axios') {
    return `const res = await axios(${JSON.stringify({ url, method, headers, ...(body ? { data: body } : {}) }, null, 2)});`;
  }
  const sq = (val: string): string => `'${val.replace(/'/g, "'\\''")}'`;
  const hArgs = Object.entries(headers).map(([k, v]) => sq(`${k}:${v}`)).join(' ');
  return `http ${sq(method)} ${sq(url)}${hArgs ? ` ${hArgs}` : ''}`;
}

export function stripTrackingParams(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  const drop = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'ref']);
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (drop.has(key.toLowerCase()) || key.toLowerCase().startsWith('utm_')) {
      parsed.searchParams.delete(key);
    }
  }
  return parsed.toString();
}

export const HTTP_STATUS_TABLE: readonly { code: number; label: string; note: string }[] = [
  { code: 200, label: 'OK', note: 'Request succeeded.' },
  { code: 201, label: 'Created', note: 'New resource created.' },
  { code: 204, label: 'No Content', note: 'Succeeded with empty body.' },
  { code: 301, label: 'Moved Permanently', note: 'Permanent redirect target.' },
  { code: 304, label: 'Not Modified', note: 'Cached representation still fresh.' },
  { code: 400, label: 'Bad Request', note: 'Malformed client syntax.' },
  { code: 401, label: 'Unauthorized', note: 'Authentication credentials required.' },
  { code: 403, label: 'Forbidden', note: 'Authenticated but denied access.' },
  { code: 404, label: 'Not Found', note: 'Resource does not exist.' },
  { code: 409, label: 'Conflict', note: 'State conflict with existing target.' },
  { code: 422, label: 'Unprocessable Entity', note: 'Semantic validation error.' },
  { code: 429, label: 'Too Many Requests', note: 'Rate limit exceeded.' },
  { code: 500, label: 'Internal Server Error', note: 'Unhandled server exception.' },
  { code: 502, label: 'Bad Gateway', note: 'Invalid upstream gateway response.' },
  { code: 503, label: 'Service Unavailable', note: 'Server temporarily overloaded or down.' },
  { code: 504, label: 'Gateway Timeout', note: 'Upstream server timed out.' }
];

export const MIME_TABLE: readonly { ext: string; mime: string }[] = [
  { ext: '.pdf', mime: 'application/pdf' },
  { ext: '.png', mime: 'image/png' },
  { ext: '.jpg / .jpeg', mime: 'image/jpeg' },
  { ext: '.webp', mime: 'image/webp' },
  { ext: '.avif', mime: 'image/avif' },
  { ext: '.svg', mime: 'image/svg+xml' },
  { ext: '.json', mime: 'application/json' },
  { ext: '.csv', mime: 'text/csv' },
  { ext: '.xml', mime: 'application/xml' },
  { ext: '.wasm', mime: 'application/wasm' },
  { ext: '.zip', mime: 'application/zip' },
  { ext: '.docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
  { ext: '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { ext: '.pptx', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  { ext: '.mp4', mime: 'video/mp4' },
  { ext: '.webm', mime: 'video/webm' },
  { ext: '.mp3', mime: 'audio/mpeg' },
  { ext: '.wav', mime: 'audio/wav' },
  { ext: '.parquet', mime: 'application/vnd.apache.parquet' }
];
