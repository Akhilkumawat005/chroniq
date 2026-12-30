/**
 * Safe recursive-descent scientific expression evaluator.
 * Strictly zero eval(), zero new Function(), zero dynamic code execution.
 */
export function evaluateMathExpression(raw: string): number {
  const src = raw
    .replace(/\u00d7/g, '*')
    .replace(/\u00f7/g, '/')
    .replace(/\u2212/g, '-')
    .replace(/\bpi\b/gi, String(Math.PI))
    .replace(/\be\b/g, String(Math.E));
  let pos = 0;

  const skipWs = (): void => {
    while (pos < src.length && /\s/.test(src[pos]!)) pos += 1;
  };

  const readNumber = (): number => {
    skipWs();
    const start = pos;
    while (pos < src.length && /[0-9.]/.test(src[pos]!)) pos += 1;
    const token = src.slice(start, pos);
    if (!token || token === '.') throw new Error(`Expected number at position ${pos}.`);
    const n = Number(token);
    if (!Number.isFinite(n)) throw new Error(`Invalid number "${token}".`);
    return n;
  };

  const parsePrimary = (): number => {
    skipWs();
    const ch = src[pos];
    if (ch === '(') {
      pos += 1;
      const val = parseAddSub();
      skipWs();
      if (src[pos] !== ')') throw new Error('Missing closing parenthesis.');
      pos += 1;
      return val;
    }
    if (ch === '-') { pos += 1; return -parseUnary(); }
    if (ch === '+') { pos += 1; return parseUnary(); }
    if (ch !== undefined && /[a-zA-Z]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[a-zA-Z0-9_]/.test(src[pos]!)) pos += 1;
      const fn = src.slice(start, pos).toLowerCase();
      skipWs();
      if (src[pos] !== '(') throw new Error(`Unknown identifier "${fn}".`);
      pos += 1;
      const arg = parseAddSub();
      skipWs();
      if (src[pos] !== ')') throw new Error(`Missing ')' for ${fn}().`);
      pos += 1;
      switch (fn) {
        case 'sqrt': return Math.sqrt(arg);
        case 'abs': return Math.abs(arg);
        case 'sin': return Math.sin(arg);
        case 'cos': return Math.cos(arg);
        case 'tan': return Math.tan(arg);
        case 'log': return Math.log10(arg);
        case 'ln': return Math.log(arg);
        case 'exp': return Math.exp(arg);
        case 'floor': return Math.floor(arg);
        case 'ceil': return Math.ceil(arg);
        case 'round': return Math.round(arg);
        default: throw new Error(`Unsupported function "${fn}".`);
      }
    }
    return readNumber();
  };

  const parseUnary = (): number => {
    const base = parsePrimary();
    skipWs();
    if (src[pos] === '^') {
      pos += 1;
      return Math.pow(base, parseUnary());
    }
    return base;
  };

  const parseMulDiv = (): number => {
    let val = parseUnary();
    while (true) {
      skipWs();
      const op = src[pos];
      if (op === '*') { pos += 1; val *= parseUnary(); }
      else if (op === '/') { pos += 1; val /= parseUnary(); }
      else if (op === '%') { pos += 1; val %= parseUnary(); }
      else break;
    }
    return val;
  };

  const parseAddSub = (): number => {
    let val = parseMulDiv();
    while (true) {
      skipWs();
      const op = src[pos];
      if (op === '+') { pos += 1; val += parseMulDiv(); }
      else if (op === '-') { pos += 1; val -= parseMulDiv(); }
      else break;
    }
    return val;
  };

  const result = parseAddSub();
  skipWs();
  if (pos < src.length) throw new Error(`Unexpected token "${src.slice(pos)}" at position ${pos}.`);
  return result;
}

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) { const t = x % y; x = y; y = t; }
  return x;
}

export function lcm(a: number, b: number): number {
  const g = gcd(a, b);
  return g === 0 ? 0 : Math.abs(Math.trunc(a) * Math.trunc(b)) / g;
}

export function isPrime(n: number): boolean {
  const v = Math.trunc(n);
  if (v < 2) return false;
  if (v === 2) return true;
  if (v % 2 === 0) return false;
  for (let i = 3; i * i <= v; i += 2) if (v % i === 0) return false;
  return true;
}

export function primeFactors(n: number): number[] {
  let v = Math.abs(Math.trunc(n));
  const out: number[] = [];
  if (v < 2) return out;
  for (let d = 2; d * d <= v; d += 1) {
    while (v % d === 0) { out.push(d); v /= d; }
  }
  if (v > 1) out.push(v);
  return out;
}

export function factorial(n: number): string {
  const k = Math.max(0, Math.min(170, Math.trunc(n)));
  let acc = 1;
  for (let i = 2; i <= k; i += 1) acc *= i;
  return Number.isFinite(acc) ? String(acc) : 'Overflow (>170!)';
}

export function toRoman(num: number): string {
  let n = Math.trunc(num);
  if (n < 1 || n > 3999) return 'Enter 1–3999';
  const table: [number, string][] = [
    [1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
    [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']
  ];
  let out = '';
  for (const [v, sym] of table) while (n >= v) { out += sym; n -= v; }
  return out;
}

const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function under1000(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n]!;
  if (n < 100) return `${TENS[Math.floor(n / 10)]!}${n % 10 ? `-${ONES[n % 10]!}` : ''}`;
  return `${ONES[Math.floor(n / 100)]!} hundred${n % 100 ? ` ${under1000(n % 100)}` : ''}`;
}

export function numberToWords(raw: number): string {
  const n = Math.trunc(raw);
  if (n === 0) return 'zero';
  if (n < 0) return `minus ${numberToWords(-n)}`;
  if (n >= 1e12) return 'Value too large (max 999 billion)';
  const scales: [number, string][] = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [1, '']];
  let rem = n;
  const parts: string[] = [];
  for (const [s, label] of scales) {
    if (rem >= s) {
      const q = Math.floor(rem / s);
      rem %= s;
      parts.push(`${under1000(q)}${label ? ` ${label}` : ''}`);
    }
  }
  return parts.join(' ');
}

export function solveQuadratic(a: number, b: number, c: number): string {
  if (a === 0) return b === 0 ? 'No variable x' : `Linear root: x = ${(-c / b).toFixed(4)}`;
  const d = b * b - 4 * a * c;
  if (d > 0) {
    const r1 = (-b + Math.sqrt(d)) / (2 * a);
    const r2 = (-b - Math.sqrt(d)) / (2 * a);
    return `Two real roots: x₁ = ${r1.toFixed(4)}, x₂ = ${r2.toFixed(4)} (Δ = ${d.toFixed(2)})`;
  }
  if (d === 0) return `One repeated root: x = ${(-b / (2 * a)).toFixed(4)}`;
  const real = (-b / (2 * a)).toFixed(4);
  const imag = (Math.sqrt(-d) / (2 * a)).toFixed(4);
  return `Complex roots: ${real} ± ${imag}i`;
}

export function computeEmi(principal: number, annualRatePct: number, months: number): {
  emi: number;
  totalPayment: number;
  totalInterest: number;
} {
  if (months <= 0) return { emi: 0, totalPayment: 0, totalInterest: 0 };
  const r = annualRatePct / 1200;
  const emi = r === 0 ? principal / months : (principal * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1);
  const totalPayment = emi * months;
  return { emi, totalPayment, totalInterest: totalPayment - principal };
}

export function computeSip(monthly: number, annualRatePct: number, years: number): {
  invested: number;
  maturity: number;
  gain: number;
} {
  const n = Math.max(1, Math.round(years * 12));
  const r = annualRatePct / 1200;
  const invested = monthly * n;
  const maturity = r === 0 ? invested : monthly * (((Math.pow(1 + r, n) - 1) / r) * (1 + r));
  return { invested, maturity, gain: maturity - invested };
}

export type UnitFamily = 'storage' | 'length' | 'area' | 'volume' | 'weight' | 'speed' | 'temperature';

export const UNIT_FACTORS: Readonly<Record<Exclude<UnitFamily, 'temperature'>, Readonly<Record<string, number>>>> = {
  storage: { B: 1, KB: 1000, KiB: 1024, MB: 1e6, MiB: 1048576, GB: 1e9, GiB: 1073741824, TB: 1e12, TiB: 1099511627776 },
  length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
  area: { 'cm²': 0.0001, 'm²': 1, 'km²': 1e6, ha: 10000, acre: 4046.856, 'ft²': 0.092903, 'mi²': 2589988.11 },
  volume: { mL: 0.001, L: 1, 'm³': 1000, tsp: 0.004929, tbsp: 0.014787, cup: 0.236588, pt: 0.473176, gal: 3.785412 },
  weight: { mg: 0.000001, g: 0.001, kg: 1, t: 1000, oz: 0.0283495, lb: 0.453592 },
  speed: { 'm/s': 1, 'km/h': 1 / 3.6, mph: 0.44704, knot: 0.514444, 'ft/s': 0.3048 }
};

export function convertUnit(family: UnitFamily, value: number, from: string, to: string): number {
  if (family === 'temperature') {
    const c = from === 'F' ? ((value - 32) * 5) / 9 : from === 'K' ? value - 273.15 : value;
    return to === 'F' ? (c * 9) / 5 + 32 : to === 'K' ? c + 273.15 : c;
  }
  const table = UNIT_FACTORS[family];
  const base = value * (table[from] ?? 1);
  return base / (table[to] ?? 1);
}

export function isoWeekNumber(date: Date): number {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function countWorkingDays(start: Date, end: Date): number {
  let a = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
  const b = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate()));
  if (a > b) return 0;
  let count = 0;
  while (a <= b) {
    const dow = a.getUTCDay();
    if (dow !== 0 && dow !== 6) count += 1;
    a = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate() + 1));
  }
  return count;
}
