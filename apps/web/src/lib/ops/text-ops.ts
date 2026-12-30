export interface TextMetrics {
  readonly words: number;
  readonly chars: number;
  readonly charsNoSpaces: number;
  readonly lines: number;
  readonly sentences: number;
  readonly paragraphs: number;
  readonly bytes: number;
  readonly readingMinutes: number;
  readonly speakingMinutes: number;
}

export function analyzeText(input: string): TextMetrics {
  const trimmed = input.trim();
  const words = trimmed.length === 0 ? 0 : trimmed.split(/\s+/).length;
  const chars = input.length;
  const charsNoSpaces = input.replace(/\s+/g, '').length;
  const lines = input.length === 0 ? 0 : input.split(/\r?\n/).length;
  const sentences = trimmed.length === 0 ? 0 : trimmed.split(/[.!?]+/).filter((s) => s.trim().length > 0).length;
  const paragraphs = trimmed.length === 0 ? 0 : trimmed.split(/\r?\n\s*\r?\n/).filter((p) => p.trim().length > 0).length;
  const bytes = new TextEncoder().encode(input).byteLength;
  return {
    words,
    chars,
    charsNoSpaces,
    lines,
    sentences,
    paragraphs,
    bytes,
    readingMinutes: Math.max(0, Math.round((words / 225) * 10) / 10),
    speakingMinutes: Math.max(0, Math.round((words / 140) * 10) / 10)
  };
}

function splitWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-./\\]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

export type CaseKind =
  | 'upper' | 'lower' | 'title' | 'sentence' | 'camel' | 'pascal'
  | 'snake' | 'kebab' | 'constant' | 'dot' | 'path' | 'slug';

export function convertCase(input: string, kind: CaseKind): string {
  switch (kind) {
    case 'upper': return input.toUpperCase();
    case 'lower': return input.toLowerCase();
    case 'title':
      return input.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    case 'sentence':
      return input.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, (c) => c.toUpperCase());
    case 'camel': {
      const ws = splitWords(input);
      return ws.map((w, i) => (i === 0 ? w : w.charAt(0).toUpperCase() + w.slice(1))).join('');
    }
    case 'pascal':
      return splitWords(input).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
    case 'snake': return splitWords(input).join('_');
    case 'kebab': return splitWords(input).join('-');
    case 'constant': return splitWords(input).join('_').toUpperCase();
    case 'dot': return splitWords(input).join('.');
    case 'path': return splitWords(input).join('/');
    case 'slug':
      return input
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
  }
}

function mapAlphaRange(s: string, upperStart: number, lowerStart: number, digitStart?: number): string {
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 65 && code <= 90) out += String.fromCodePoint(upperStart + (code - 65));
    else if (code >= 97 && code <= 122) out += String.fromCodePoint(lowerStart + (code - 97));
    else if (digitStart !== undefined && code >= 48 && code <= 57) out += String.fromCodePoint(digitStart + (code - 48));
    else out += ch;
  }
  return out;
}

const SMALL_CAPS_MAP: Readonly<Record<string, string>> = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ғ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ',
  k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ', s: 's', t: 'ᴛ',
  u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ'
};

const UPSIDE_DOWN_MAP: Readonly<Record<string, string>> = {
  a: 'ɐ', b: 'q', c: 'ɔ', d: 'p', e: 'ǝ', f: 'ɟ', g: 'ƃ', h: 'ɥ', i: 'ᴉ', j: 'ɾ',
  k: 'ʞ', l: 'l', m: 'ɯ', n: 'u', o: 'o', p: 'd', q: 'b', r: 'ɹ', s: 's', t: 'ʇ',
  u: 'n', v: 'ʌ', w: 'ʍ', x: 'x', y: 'ʎ', z: 'z',
  A: '∀', B: '𐐒', C: 'Ɔ', D: 'ᗡ', E: 'Ǝ', F: 'Ⅎ', G: 'פ', H: 'H', I: 'I', J: 'ſ',
  L: '˥', M: 'W', N: 'N', P: 'Ԁ', T: '⊥', U: '∩', V: 'Λ', W: 'M', Y: '⅄',
  '?': '¿', '!': '¡', '.': '˙', ',': "'"
};

export type FancyStyle = 'bold' | 'italic' | 'cursive' | 'bubble' | 'strike' | 'smallcaps' | 'upsidedown' | 'plain';

export function stylizeText(input: string, style: FancyStyle): string {
  switch (style) {
    case 'bold': return mapAlphaRange(input, 0x1d400, 0x1d41a, 0x1d7ce);
    case 'italic': return mapAlphaRange(input, 0x1d434, 0x1d44e);
    case 'cursive': return mapAlphaRange(input, 0x1d4d0, 0x1d4ea);
    case 'bubble': return mapAlphaRange(input, 0x24b6, 0x24d0);
    case 'strike': return Array.from(input, (c) => (c === '\n' ? c : `${c}\u0336`)).join('');
    case 'smallcaps': return Array.from(input, (c) => SMALL_CAPS_MAP[c.toLowerCase()] ?? c).join('');
    case 'upsidedown':
      return Array.from(input, (c) => UPSIDE_DOWN_MAP[c] ?? c).reverse().join('');
    case 'plain':
      return input
        .normalize('NFKD')
        .replace(/[\u0336\u0300-\u036f]/g, '')
        .replace(/[\u24b6-\u24cf]/g, (c) => String.fromCharCode(65 + c.charCodeAt(0) - 0x24b6))
        .replace(/[\u24d0-\u24e9]/g, (c) => String.fromCharCode(97 + c.charCodeAt(0) - 0x24d0));
  }
}

export type LineCleanOp =
  | 'trim' | 'dedupe' | 'remove-empty' | 'collapse-spaces' | 'sort-asc' | 'sort-desc'
  | 'reverse' | 'shuffle' | 'number-lines' | 'single-line' | 'smart-quotes' | 'strip-html';

export function cleanLines(input: string, op: LineCleanOp): string {
  const lines = input.split(/\r?\n/);
  switch (op) {
    case 'trim': return lines.map((l) => l.trim()).join('\n');
    case 'dedupe': return Array.from(new Set(lines)).join('\n');
    case 'remove-empty': return lines.filter((l) => l.trim().length > 0).join('\n');
    case 'collapse-spaces': return lines.map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n');
    case 'sort-asc': return [...lines].sort((a, b) => a.localeCompare(b)).join('\n');
    case 'sort-desc': return [...lines].sort((a, b) => b.localeCompare(a)).join('\n');
    case 'reverse': return [...lines].reverse().join('\n');
    case 'shuffle': {
      const arr = [...lines];
      const rand = new Uint32Array(arr.length);
      crypto.getRandomValues(rand);
      for (let i = arr.length - 1; i > 0; i -= 1) {
        const j = (rand[i] ?? 0) % (i + 1);
        const tmp = arr[i]!;
        arr[i] = arr[j]!;
        arr[j] = tmp;
      }
      return arr.join('\n');
    }
    case 'number-lines': return lines.map((l, i) => `${i + 1}. ${l}`).join('\n');
    case 'single-line': return input.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
    case 'smart-quotes':
      return input
        .replace(/(^|[\s(\[])"/g, '$1\u201c')
        .replace(/"/g, '\u201d')
        .replace(/(^|[\s(\[])'/g, '$1\u2018')
        .replace(/'/g, '\u2019');
    case 'strip-html': return input.replace(/<[^>]*>/g, '');
    default: return input;
  }
}

export type ExtractKind = 'emails' | 'urls' | 'phones' | 'numbers' | 'hashtags' | 'mentions';

export function extractTokens(input: string, kind: ExtractKind): string[] {
  const patterns: Record<ExtractKind, RegExp> = {
    emails: /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    urls: /\b[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s<>")]+/g,
    phones: /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/g,
    numbers: /-?\d+(?:\.\d+)?/g,
    hashtags: /#[a-zA-Z0-9_]+/g,
    mentions: /@[a-zA-Z0-9_.]+/g
  };
  return Array.from(new Set(input.match(patterns[kind]) ?? []));
}

export function findDuplicateWords(input: string): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const w of input.toLowerCase().match(/\b[a-z0-9']+\b/g) ?? []) {
    counts.set(w, (counts.get(w) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, c]) => c > 1)
    .sort((a, b) => b[1] - a[1])
    .map(([word, count]) => ({ word, count }));
}

export function findRepeatedPhrases(input: string, n = 2): { phrase: string; count: number }[] {
  const words = input.toLowerCase().match(/\b[a-z0-9']+\b/g) ?? [];
  const counts = new Map<string, number>();
  for (let i = 0; i <= words.length - n; i += 1) {
    const p = words.slice(i, i + n).join(' ');
    counts.set(p, (counts.get(p) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, c]) => c > 1)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 30)
    .map(([phrase, count]) => ({ phrase, count }));
}

export function visualizeWhitespace(input: string): string {
  return input.replace(/ /g, '·').replace(/\t/g, '→   ').replace(/\r\n/g, '↵\n').replace(/\n/g, '↵\n');
}

export function generateLorem(paragraphs: number, wordsPer = 42): string {
  const bank = [
    'local', 'stream', 'worker', 'cipher', 'frame', 'module', 'buffer', 'vector',
    'matrix', 'schema', 'packet', 'ledger', 'canvas', 'kernel', 'archive', 'token',
    'digest', 'format', 'signal', 'prefix', 'sector', 'record', 'branch', 'layout',
    'binary', 'header', 'filter', 'sample', 'offset', 'syntax', 'client', 'metric'
  ];
  const out: string[] = [];
  for (let p = 0; p < Math.max(1, Math.min(20, paragraphs)); p += 1) {
    const words: string[] = [];
    for (let w = 0; w < wordsPer; w += 1) {
      words.push(bank[(p * 7 + w * 5 + 3) % bank.length]!);
    }
    words[0] = words[0]!.charAt(0).toUpperCase() + words[0]!.slice(1);
    out.push(`${words.join(' ')}.`);
  }
  return out.join('\n\n');
}

export interface DiffRow {
  readonly line: number;
  readonly kind: 'same' | 'added' | 'removed' | 'changed';
  readonly left: string;
  readonly right: string;
}

/**
 * LCS-based line diff (Myers/DP bounded cleanly at 160k cells to stay fast & bounded in RAM).
 * Falls back to index-paired comparison only for giant inputs exceeding the cell budget.
 */
export function computeLineDiff(a: string, b: string): DiffRow[] {
  const la = a.split(/\r?\n/);
  const lb = b.split(/\r?\n/);
  const m = la.length;
  const n = lb.length;
  if (m * n > 160_000) {
    const max = Math.max(m, n);
    const rows: DiffRow[] = [];
    for (let i = 0; i < max; i += 1) {
      const left = la[i] ?? '';
      const right = lb[i] ?? '';
      const kind =
        left === right ? 'same' : i >= m ? 'added' : i >= n ? 'removed' : 'changed';
      rows.push({ line: i + 1, kind, left, right });
    }
    return rows;
  }

  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i -= 1) {
    const row = dp[i]!;
    const nextRow = dp[i + 1]!;
    for (let j = n - 1; j >= 0; j -= 1) {
      if (la[i] === lb[j]) row[j] = (nextRow[j + 1] ?? 0) + 1;
      else row[j] = Math.max(nextRow[j] ?? 0, row[j + 1] ?? 0);
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  let lineNo = 1;
  while (i < m && j < n) {
    if (la[i] === lb[j]) {
      rows.push({ line: lineNo++, kind: 'same', left: la[i]!, right: lb[j]! });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) {
      rows.push({ line: lineNo++, kind: 'removed', left: la[i]!, right: '' });
      i += 1;
    } else {
      rows.push({ line: lineNo++, kind: 'added', left: '', right: lb[j]! });
      j += 1;
    }
  }
  while (i < m) rows.push({ line: lineNo++, kind: 'removed', left: la[i++]!, right: '' });
  while (j < n) rows.push({ line: lineNo++, kind: 'added', left: '', right: lb[j++]! });
  return rows;
}

export function extractMarkdownToc(md: string): string {
  const lines = md.split(/\r?\n/);
  const items: string[] = [];
  for (const line of lines) {
    const m = /^(#{1,6})\s+(.+)$/.exec(line);
    if (!m) continue;
    const depth = m[1]!.length - 1;
    const title = m[2]!.trim();
    const slug = convertCase(title, 'slug');
    items.push(`${'  '.repeat(depth)}- [${title}](#${slug})`);
  }
  return items.join('\n') || 'No headings found.';
}

export function extractMarkdownLinks(md: string): { text: string; href: string }[] {
  const out: { text: string; href: string }[] = [];
  const re = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  let m;
  while ((m = re.exec(md)) !== null) out.push({ text: m[1]!, href: m[2]! });
  return out;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function sanitizeMarkdownHref(rawEscapedHref: string): string {
  const unescaped = rawEscapedHref.replace(/&amp;/g, '&').trim();
  if (
    unescaped.startsWith('#') ||
    unescaped.startsWith('/') ||
    unescaped.startsWith('./') ||
    unescaped.startsWith('../')
  ) {
    return escapeHtml(unescaped);
  }
  try {
    const parsed = new URL(unescaped);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
      return escapeHtml(unescaped);
    }
    return '#';
  } catch {
    // Reject scheme-relative / obfuscated schemes like "java&#x09;script:" or bare unknown schemes.
    if (/^[a-z0-9+.-]*:/i.test(unescaped) || unescaped.startsWith('//')) return '#';
    return escapeHtml(unescaped);
  }
}

/**
 * Generates sanitized HTML from Markdown (escapes raw tags and allowlists link schemes).
 */
export function markdownToSafeHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inCode = false;
  for (const raw of lines) {
    if (raw.trim().startsWith('```')) {
      out.push(inCode ? '</code></pre>' : '<pre><code>');
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      out.push(escapeHtml(raw));
      continue;
    }
    const line = escapeHtml(raw)
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
        return `<a href="${sanitizeMarkdownHref(href)}" rel="noopener noreferrer">${label}</a>`;
      });
    const h = /^(#{1,6})\s+(.+)$/.exec(raw);
    if (h) {
      const lvl = h[1]!.length;
      out.push(`<h${lvl}>${escapeHtml(h[2]!.trim())}</h${lvl}>`);
    } else if (/^[-*]\s+/.test(raw)) {
      out.push(`<li>${line.replace(/^[-*]\s+/, '')}</li>`);
    } else if (raw.trim().length === 0) {
      out.push('');
    } else {
      out.push(`<p>${line}</p>`);
    }
  }
  return out.join('\n');
}
