export function sortJsonKeys(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortJsonKeys);
  if (val !== null && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      out[k] = sortJsonKeys((val as Record<string, unknown>)[k]);
    }
    return out;
  }
  return val;
}

export function flattenJson(val: unknown, prefix = '', out: Record<string, unknown> = {}): Record<string, unknown> {
  if (val === null || typeof val !== 'object') {
    out[prefix || 'value'] = val;
    return out;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) out[prefix] = [];
    val.forEach((item, i) => flattenJson(item, prefix ? `${prefix}[${i}]` : `[${i}]`, out));
    return out;
  }
  const entries = Object.entries(val as Record<string, unknown>);
  if (entries.length === 0 && prefix) out[prefix] = {};
  for (const [k, v] of entries) flattenJson(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function unflattenJson(flat: Record<string, unknown>): Record<string, unknown> {
  const root: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const [path, val] of Object.entries(flat)) {
    const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
    if (parts.some((p) => UNSAFE_KEYS.has(p))) continue;
    let cur: Record<string, unknown> = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const p = parts[i]!;
      const next = Object.prototype.hasOwnProperty.call(cur, p) ? cur[p] : undefined;
      if (next === undefined || typeof next !== 'object' || next === null) {
        cur[p] = /^\d+$/.test(parts[i + 1]!) ? [] : (Object.create(null) as Record<string, unknown>);
      }
      cur = cur[p] as Record<string, unknown>;
    }
    const last = parts[parts.length - 1];
    if (last !== undefined) cur[last] = val;
  }
  return root;
}

export function queryJsonPath(data: unknown, path: string): unknown {
  const clean = path.replace(/^\$\.?/, '').trim();
  if (!clean) return data;
  const tokens = clean.replace(/\[(\d+|\*)\]/g, '.$1').split('.').filter(Boolean);
  let cur: unknown = data;
  for (const tok of tokens) {
    if (cur === null || cur === undefined) return undefined;
    if (tok === '*' && Array.isArray(cur)) {
      const idx = tokens.indexOf(tok);
      const rest = tokens.slice(idx + 1).join('.');
      return rest ? cur.map((item) => queryJsonPath(item, rest)) : cur;
    }
    if (Array.isArray(cur)) cur = cur[Number(tok)];
    else if (typeof cur === 'object') cur = (cur as Record<string, unknown>)[tok];
    else return undefined;
  }
  return cur;
}

export function inferJsonSchema(val: unknown): Record<string, unknown> {
  if (val === null) return { type: 'null' };
  if (Array.isArray(val)) {
    return { type: 'array', items: val.length > 0 ? inferJsonSchema(val[0]) : {} };
  }
  if (typeof val === 'object') {
    const props: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      props[k] = inferJsonSchema(v);
      required.push(k);
    }
    return { type: 'object', properties: props, required };
  }
  if (typeof val === 'number') return { type: Number.isInteger(val) ? 'integer' : 'number' };
  return { type: typeof val };
}

export function jsonToTypeScript(val: unknown, rootName = 'Root'): string {
  const defs: string[] = [];
  const cap = (s: string): string => s.replace(/[^a-zA-Z0-9]+/g, ' ').trim().split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('') || 'Item';
  const emit = (node: unknown, name: string): string => {
    if (node === null) return 'null';
    if (Array.isArray(node)) return node.length === 0 ? 'unknown[]' : `${emit(node[0], `${name}Item`)}[]`;
    if (typeof node === 'object') {
      const fields = Object.entries(node as Record<string, unknown>).map(
        ([k, v]) => `  ${/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k) ? k : JSON.stringify(k)}: ${emit(v, cap(k))};`
      );
      defs.push(`export interface ${name} {\n${fields.join('\n')}\n}`);
      return name;
    }
    return typeof node;
  };
  const rootType = emit(val, rootName);
  if (defs.length === 0) return `export type ${rootName} = ${rootType};`;
  return defs.reverse().join('\n\n');
}

export function parseCsv(input: string, delimiter = ','): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i]!;
    const next = input[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0] === ''));
}

export function serializeCsv(rows: readonly (readonly string[])[], delimiter = ','): string {
  const neutralizeFormula = (s: string): string => {
    if (s.length === 0) return s;
    const first = s[0]!;
    if (first === '=' || first === '+' || first === '@' || first === '\t' || first === '\r') {
      return `'${s}`;
    }
    if (first === '-' && !/^-\d+(?:\.\d+)?$/.test(s)) {
      return `'${s}`;
    }
    return s;
  };
  const esc = (raw: string): string => {
    const s = neutralizeFormula(raw);
    return s.includes(delimiter) || s.includes('"') || s.includes('\n') || s.includes('\r')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  return rows.map((r) => r.map(esc).join(delimiter)).join('\n');
}

export function rowsToSqlInserts(tableName: string, headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const tbl = tableName.replace(/[^a-zA-Z0-9_]/g, '_') || 'records';
  const cols = headers.map((h) => h.replace(/[^a-zA-Z0-9_]/g, '_') || 'col').join(', ');
  const sqlLit = (v: unknown): string => {
    if (v === null || v === undefined || v === '') return 'NULL';
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
    if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
    return `'${String(v).replace(/'/g, "''")}'`;
  };
  return rows.map((r) => `INSERT INTO ${tbl} (${cols}) VALUES (${r.map(sqlLit).join(', ')});`).join('\n');
}

export function formatXml(xml: string): string {
  const cleaned = xml.replace(/>\s*</g, '><').trim();
  const parts = cleaned.split(/(<[^>]+>)/g).filter(Boolean);
  let depth = 0;
  const out: string[] = [];
  for (const part of parts) {
    if (part.startsWith('</')) {
      depth = Math.max(0, depth - 1);
      out.push(`${'  '.repeat(depth)}${part}`);
    } else if (part.startsWith('<?') || part.startsWith('<!') || part.endsWith('/>')) {
      out.push(`${'  '.repeat(depth)}${part}`);
    } else if (part.startsWith('<')) {
      out.push(`${'  '.repeat(depth)}${part}`);
      depth += 1;
    } else if (part.trim().length > 0) {
      out.push(`${'  '.repeat(depth)}${part.trim()}`);
    }
  }
  return out.join('\n');
}

export function jsonToYaml(val: unknown, indent = 0): string {
  const pad = '  '.repeat(indent);
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  if (typeof val === 'string') {
    if (val === '' || /[:#[\]{},&*!?|>'"%@`\n]/.test(val) || /^(true|false|null|\d+)$/i.test(val)) {
      return JSON.stringify(val);
    }
    return val;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    return val
      .map((item) => {
        if (item !== null && typeof item === 'object') {
          const inner = jsonToYaml(item, indent + 1);
          return `${pad}- ${inner.trimStart()}`;
        }
        return `${pad}- ${jsonToYaml(item, indent + 1)}`;
      })
      .join('\n');
  }
  const entries = Object.entries(val as Record<string, unknown>);
  if (entries.length === 0) return '{}';
  return entries
    .map(([k, v]) => {
      if (v !== null && typeof v === 'object') {
        const sub = jsonToYaml(v, indent + 1);
        return sub === '{}' || sub === '[]' ? `${pad}${k}: ${sub}` : `${pad}${k}:\n${sub}`;
      }
      return `${pad}${k}: ${jsonToYaml(v, indent + 1)}`;
    })
    .join('\n');
}

function parseYamlScalar(raw: string): unknown {
  const s = raw.trim();
  if (s === 'null' || s === '~' || s === '') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s);
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1);
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    return s.slice(1, -1).split(',').map((x) => parseYamlScalar(x)).filter((x) => x !== null);
  }
  return s;
}

export function simpleYamlToJson(yaml: string): unknown {
  const lines = yaml.split(/\r?\n/).filter((l) => l.trim().length > 0 && !l.trim().startsWith('#'));
  const root: Record<string, unknown> = {};
  const stack: { indent: number; obj: Record<string, unknown> | unknown[] }[] = [{ indent: -1, obj: root }];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const indent = line.search(/\S/);
    const trimmed = line.trim();
    while (stack.length > 1 && indent <= stack[stack.length - 1]!.indent) stack.pop();
    const top = stack[stack.length - 1]!.obj;
    if (trimmed.startsWith('- ')) {
      const valStr = trimmed.slice(2);
      if (Array.isArray(top)) top.push(parseYamlScalar(valStr));
      continue;
    }
    const colon = trimmed.indexOf(':');
    if (colon < 0) continue;
    const key = trimmed.slice(0, colon).trim();
    if (UNSAFE_KEYS.has(key)) continue;
    const rest = trimmed.slice(colon + 1).trim();
    if (!Array.isArray(top)) {
      if (rest.length === 0) {
        const nextLine = lines[i + 1]?.trim() ?? '';
        const child: Record<string, unknown> | unknown[] = nextLine.startsWith('- ') ? [] : (Object.create(null) as Record<string, unknown>);
        top[key] = child;
        stack.push({ indent, obj: child });
      } else {
        top[key] = parseYamlScalar(rest);
      }
    }
  }
  return root;
}

export function computeStatistics(nums: readonly number[]): {
  count: number;
  sum: number;
  mean: number;
  median: number;
  min: number;
  max: number;
  variance: number;
  stdDev: number;
  p90: number;
  p95: number;
} | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const count = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
  const variance = sorted.reduce((acc, v) => acc + (v - mean) ** 2, 0) / count;
  const pct = (p: number): number => {
    const idx = Math.min(count - 1, Math.max(0, Math.ceil((p / 100) * count) - 1));
    return sorted[idx]!;
  };
  return {
    count,
    sum,
    mean,
    median,
    min: sorted[0]!,
    max: sorted[count - 1]!,
    variance,
    stdDev: Math.sqrt(variance),
    p90: pct(90),
    p95: pct(95)
  };
}

export function generateMockRecords(count: number): Record<string, unknown>[] {
  const first = ['Aarav', 'Maya', 'Kenji', 'Sofia', 'Liam', 'Nadia', 'Lucas', 'Priya'];
  const last = ['Patel', 'Chen', 'Sato', 'Silva', 'Hayes', 'Khan', 'Weber', 'Nair'];
  const role = ['Engineer', 'Analyst', 'Designer', 'Architect', 'Operator'];
  const out: Record<string, unknown>[] = [];
  const bytes = new Uint32Array(count * 3);
  crypto.getRandomValues(bytes);
  for (let i = 0; i < count; i += 1) {
    const fn = first[(bytes[i * 3] ?? i) % first.length]!;
    const ln = last[(bytes[i * 3 + 1] ?? i) % last.length]!;
    const rl = role[(bytes[i * 3 + 2] ?? i) % role.length]!;
    out.push({
      id: i + 1,
      name: `${fn} ${ln}`,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}${i + 1}@example.test`,
      role: rl,
      active: i % 3 !== 0
    });
  }
  return out;
}
