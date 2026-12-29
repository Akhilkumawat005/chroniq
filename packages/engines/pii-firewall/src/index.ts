import { randomBytes, textToSecretBytes, zeroize } from '@workbench/core';
import { z } from 'zod';

export type PiiEntityType =
  | 'PERSON'
  | 'ORG'
  | 'SSN'
  | 'CREDIT_CARD'
  | 'IBAN'
  | 'EMAIL'
  | 'PHONE'
  | 'JWT'
  | 'API_KEY'
  | 'IPV4';

export interface PiiSpan {
  readonly type: PiiEntityType;
  readonly start: number;
  readonly end: number;
  readonly value: string;
  readonly source: 'regex' | 'ner';
}

export interface NerEntity {
  readonly type: 'PERSON' | 'ORG';
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export type LocalNerDetector = (text: string) => Promise<readonly NerEntity[]>;

export const piiFirewallConfigSchema = z.object({
  enableNerIfInstalled: z.boolean().default(true),
  enabledTypes: z
    .array(
      z.enum(['PERSON', 'ORG', 'SSN', 'CREDIT_CARD', 'IBAN', 'EMAIL', 'PHONE', 'JWT', 'API_KEY', 'IPV4'])
    )
    .default(['PERSON', 'ORG', 'SSN', 'CREDIT_CARD', 'IBAN', 'EMAIL', 'PHONE', 'JWT', 'API_KEY', 'IPV4'])
});

export function isValidLuhn(rawNumber: string): boolean {
  const digits = rawNumber.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = digits.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function isValidIbanMod97(rawIban: string): boolean {
  const cleaned = rawIban.replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(cleaned)) return false;
  const rearranged = cleaned.slice(4) + cleaned.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const val = code - 55; // A=10 .. Z=35
      remainder = (remainder * 100 + val) % 97;
    } else {
      return false;
    }
  }
  return remainder === 1;
}

function isValidSsn(raw: string): boolean {
  const m = /^(\d{3})-(\d{2})-(\d{4})$/.exec(raw);
  if (m === null) return false;
  const area = Number(m[1]);
  const group = Number(m[2]);
  const serial = Number(m[3]);
  return area !== 0 && area !== 666 && area < 900 && group !== 0 && serial !== 0;
}

const REGEX_DETECTORS: readonly {
  readonly type: PiiEntityType;
  readonly regex: RegExp;
  readonly validate?: (match: string) => boolean;
}[] = [
  { type: 'JWT', regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  {
    type: 'API_KEY',
    regex: /(?:-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,}|glpat-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{10,})\b)/g
  },
  { type: 'SSN', regex: /\b\d{3}-\d{2}-\d{4}\b/g, validate: isValidSsn },
  {
    type: 'CREDIT_CARD',
    regex: /\b(?:\d[ -]?){13,19}\b/g,
    validate: (m) => isValidLuhn(m)
  },
  {
    type: 'IBAN',
    regex: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?\b/g,
    validate: (m) => isValidIbanMod97(m)
  },
  {
    type: 'EMAIL',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
  },
  {
    type: 'PHONE',
    regex: /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g
  },
  {
    type: 'IPV4',
    regex: /\b(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\b/g
  }
];

function deduplicateOverlaps(spans: readonly PiiSpan[]): PiiSpan[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const accepted: PiiSpan[] = [];
  for (const span of sorted) {
    const prev = accepted[accepted.length - 1];
    if (prev !== undefined && span.start < prev.end) continue;
    accepted.push(span);
  }
  return accepted;
}

export async function detectPiiSpans(
  text: string,
  enabledTypes?: ReadonlySet<PiiEntityType>,
  nerDetector?: LocalNerDetector
): Promise<readonly PiiSpan[]> {
  const found: PiiSpan[] = [];
  for (const det of REGEX_DETECTORS) {
    if (enabledTypes !== undefined && !enabledTypes.has(det.type)) continue;
    det.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = det.regex.exec(text)) !== null) {
      const value = m[0];
      if (det.validate !== undefined && !det.validate(value)) continue;
      found.push({
        type: det.type,
        start: m.index,
        end: m.index + value.length,
        value,
        source: 'regex'
      });
    }
  }

  if (nerDetector !== undefined) {
    const nerEntities = await nerDetector(text);
    for (const ent of nerEntities) {
      if (enabledTypes !== undefined && !enabledTypes.has(ent.type)) continue;
      if (ent.start < 0 || ent.end > text.length || ent.end <= ent.start) continue;
      found.push({
        type: ent.type,
        start: ent.start,
        end: ent.end,
        value: text.slice(ent.start, ent.end),
        source: 'ner'
      });
    }
  }

  return deduplicateOverlaps(found);
}

export interface EncryptedPiiVault {
  readonly algorithm: 'AES-256-GCM';
  readonly ivHex: string;
  readonly ciphertextHex: string;
  readonly tokenCount: number;
  readonly createdAt: number;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function generateVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function deriveVaultKeyFromPassphrase(
  passphrase: string,
  salt: Uint8Array,
  iterations = 600_000
): Promise<CryptoKey> {
  if (iterations < 600_000) {
    throw new Error('Vault PBKDF2-HMAC-SHA256 requires at least 600,000 iterations.');
  }
  const raw = textToSecretBytes(passphrase);
  try {
    const keyBuf = new ArrayBuffer(raw.byteLength);
    new Uint8Array(keyBuf).set(raw);
    const saltBuf = new ArrayBuffer(salt.byteLength);
    new Uint8Array(saltBuf).set(salt);
    const baseKey = await crypto.subtle.importKey('raw', keyBuf, 'PBKDF2', false, ['deriveKey']);
    return await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: saltBuf, iterations, hash: 'SHA-256' },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } finally {
    zeroize(raw);
  }
}

export async function sealPiiVault(
  mapping: Readonly<Record<string, string>>,
  key: CryptoKey
): Promise<EncryptedPiiVault> {
  const iv = randomBytes(12);
  const plainBytes = new TextEncoder().encode(JSON.stringify(mapping));
  try {
    const ivBuf = new ArrayBuffer(iv.byteLength);
    new Uint8Array(ivBuf).set(iv);
    const plainBuf = new ArrayBuffer(plainBytes.byteLength);
    new Uint8Array(plainBuf).set(plainBytes);
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivBuf }, key, plainBuf);
    return {
      algorithm: 'AES-256-GCM',
      ivHex: bytesToHex(iv),
      ciphertextHex: bytesToHex(new Uint8Array(cipherBuf)),
      tokenCount: Object.keys(mapping).length,
      createdAt: Date.now()
    };
  } finally {
    zeroize(plainBytes);
  }
}

export async function openPiiVault(
  vault: EncryptedPiiVault,
  key: CryptoKey
): Promise<Record<string, string>> {
  if (vault.algorithm !== 'AES-256-GCM') {
    throw new Error(`Unsupported PII vault algorithm: ${String(vault.algorithm)}`);
  }
  if (!/^[0-9a-f]{24}$/i.test(vault.ivHex)) {
    throw new Error('Invalid PII vault IV: expected 12-byte (24-char) hex string.');
  }
  if (vault.ciphertextHex.length === 0 || vault.ciphertextHex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(vault.ciphertextHex)) {
    throw new Error('Invalid PII vault ciphertext hex encoding.');
  }
  const iv = hexToBytes(vault.ivHex);
  const ct = hexToBytes(vault.ciphertextHex);
  const ivBuf = new ArrayBuffer(iv.byteLength);
  new Uint8Array(ivBuf).set(iv);
  const ctBuf = new ArrayBuffer(ct.byteLength);
  new Uint8Array(ctBuf).set(ct);
  const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivBuf }, key, ctBuf);
  const plainBytes = new Uint8Array(plainBuf);
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plainBytes)) as Record<string, string>;
  } finally {
    zeroize(plainBytes);
  }
}

export interface AnonymizeResult {
  readonly anonymizedText: string;
  readonly vault: EncryptedPiiVault;
  readonly entityCounts: Readonly<Record<string, number>>;
  readonly leakCheckPassed: boolean;
  readonly leakedSamples: readonly string[];
  readonly totalReplaced: number;
}

/**
 * Deterministic leak-check verifying ZERO raw regex-detectable PII survived redaction.
 */
export async function runPiiLeakCheck(
  anonymizedText: string,
  enabledTypes?: ReadonlySet<PiiEntityType>
): Promise<{ readonly passed: boolean; readonly leaks: readonly PiiSpan[] }> {
  const leaks = await detectPiiSpans(anonymizedText, enabledTypes);
  return { passed: leaks.length === 0, leaks };
}

/**
 * Reversible Pre-LLM PII Firewall: detects PII via regex + optional local ONNX NER,
 * replaces spans with deterministic placeholders ([PERSON_1], [SSN_1], etc.),
 * encrypts the local lookup table with AES-256-GCM, and executes a leak-check pass.
 */
export async function anonymizeForLlm(
  text: string,
  vaultKey: CryptoKey,
  options: {
    enabledTypes?: readonly PiiEntityType[] | undefined;
    nerDetector?: LocalNerDetector | undefined;
  } = {}
): Promise<AnonymizeResult> {
  const enabledSet =
    options.enabledTypes !== undefined ? new Set<PiiEntityType>(options.enabledTypes) : undefined;
  const spans = await detectPiiSpans(text, enabledSet, options.nerDetector);

  const valueToToken = new Map<string, string>();
  const tokenToValue: Record<string, string> = {};
  const counters: Record<string, number> = {};
  const entityCounts: Record<string, number> = {};

  let out = '';
  let cursor = 0;

  for (const span of spans) {
    out += text.slice(cursor, span.start);
    let token = valueToToken.get(span.value);
    if (token === undefined) {
      const nextNum = (counters[span.type] ?? 0) + 1;
      counters[span.type] = nextNum;
      token = `[${span.type}_${nextNum}]`;
      valueToToken.set(span.value, token);
      tokenToValue[token] = span.value;
    }
    entityCounts[span.type] = (entityCounts[span.type] ?? 0) + 1;
    out += token;
    cursor = span.end;
  }
  out += text.slice(cursor);

  const vault = await sealPiiVault(tokenToValue, vaultKey);
  const leak = await runPiiLeakCheck(out, enabledSet);

  return {
    anonymizedText: out,
    vault,
    entityCounts,
    leakCheckPassed: leak.passed,
    leakedSamples: leak.leaks.map((l) => l.type),
    totalReplaced: spans.length
  };
}

/**
 * 1-click response rehydration: restores original sensitive tokens from the
 * AES-256-GCM encrypted local vault back into an LLM's reply strictly on-device.
 */
export async function rehydrateFromLlm(
  llmResponse: string,
  vault: EncryptedPiiVault,
  vaultKey: CryptoKey
): Promise<{ readonly restoredText: string; readonly restoredCount: number }> {
  const mapping = await openPiiVault(vault, vaultKey);
  let restoredText = llmResponse;
  let restoredCount = 0;
  for (const [token, original] of Object.entries(mapping)) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'g');
    restoredText = restoredText.replace(regex, () => {
      restoredCount += 1;
      return original;
    });
  }
  return { restoredText, restoredCount };
}
