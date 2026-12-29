import { argon2id } from '@noble/hashes/argon2.js';
import { blake3 } from '@noble/hashes/blake3.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { gcm } from '@noble/ciphers/aes.js';
import { encode as msgpackEncode, decode as msgpackDecode } from '@msgpack/msgpack';
import { encode as cborEncode, decode as cborDecode } from 'cbor-x';
import { randomBytes, textToSecretBytes, zeroize } from '@workbench/core';

export const OWASP_ARGON2ID_DEFAULTS = {
  m: 19_456, // 19 MiB minimum OWASP row
  t: 2,
  p: 1,
  dkLen: 32
} as const;

export const OWASP_ARGON2ID_FAST_ROW = {
  m: 47_104, // 46 MiB OWASP row (t=1, p=1)
  t: 1,
  p: 1,
  dkLen: 32
} as const;

export const MIN_PBKDF2_ITERATIONS = 600_000;
export const SALT_BYTES = 16;

export interface DerivedKeyResult {
  readonly algorithm: 'argon2id' | 'pbkdf2-hmac-sha256';
  readonly key: Uint8Array;
  readonly salt: Uint8Array;
  readonly params: Readonly<Record<string, number>>;
}

export function deriveKeyArgon2id(
  password: string,
  salt?: Uint8Array,
  opts?: { m?: number; t?: number; p?: number; dkLen?: number }
): DerivedKeyResult {
  const m = opts?.m ?? OWASP_ARGON2ID_DEFAULTS.m;
  const t = opts?.t ?? OWASP_ARGON2ID_DEFAULTS.t;
  const p = opts?.p ?? OWASP_ARGON2ID_DEFAULTS.p;
  const dkLen = opts?.dkLen ?? 32;

  const validOwaspRow =
    (m >= 19_456 && t >= 2 && p >= 1) || (m >= 47_104 && t >= 1 && p >= 1);
  if (!validOwaspRow) {
    throw new Error(
      `Argon2id parameters (m=${m}, t=${t}, p=${p}) are below OWASP minimum (m=19456,t=2,p=1 or m=47104,t=1,p=1).`
    );
  }
  const actualSalt = salt ?? randomBytes(SALT_BYTES);
  if (actualSalt.byteLength < SALT_BYTES) {
    throw new Error(`Salt must be at least ${SALT_BYTES} bytes.`);
  }
  const pwBytes = textToSecretBytes(password);
  try {
    const key = argon2id(pwBytes, actualSalt, { m, t, p, dkLen });
    return {
      algorithm: 'argon2id',
      key,
      salt: actualSalt,
      params: { m, t, p, dkLen }
    };
  } finally {
    zeroize(pwBytes);
  }
}

export async function deriveKeyPbkdf2(
  password: string,
  salt?: Uint8Array,
  iterations = MIN_PBKDF2_ITERATIONS,
  dkLen = 32
): Promise<DerivedKeyResult> {
  if (iterations < MIN_PBKDF2_ITERATIONS) {
    throw new Error(`PBKDF2-HMAC-SHA256 requires at least ${MIN_PBKDF2_ITERATIONS} iterations.`);
  }
  const actualSalt = salt ?? randomBytes(SALT_BYTES);
  if (actualSalt.byteLength < SALT_BYTES) {
    throw new Error(`Salt must be at least ${SALT_BYTES} bytes.`);
  }
  const pwBytes = textToSecretBytes(password);
  try {
    const key = await pbkdf2Async(sha256, pwBytes, actualSalt, { c: iterations, dkLen });
    return {
      algorithm: 'pbkdf2-hmac-sha256',
      key,
      salt: actualSalt,
      params: { iterations, dkLen }
    };
  } finally {
    zeroize(pwBytes);
  }
}

export interface AesGcmEnvelope {
  readonly algorithm: 'AES-256-GCM';
  readonly kdf: 'argon2id' | 'pbkdf2-hmac-sha256';
  readonly saltHex: string;
  readonly nonceHex: string;
  readonly ciphertextHex: string;
  readonly params: Readonly<Record<string, number>>;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function encryptAes256GcmWithPassword(
  plaintext: Uint8Array,
  password: string,
  kdf: 'argon2id' | 'pbkdf2-hmac-sha256' = 'argon2id'
): Promise<AesGcmEnvelope> {
  return (async () => {
    const derived =
      kdf === 'argon2id'
        ? deriveKeyArgon2id(password)
        : await deriveKeyPbkdf2(password);
    const nonce = randomBytes(12);
    try {
      const cipher = gcm(derived.key, nonce);
      const ciphertext = cipher.encrypt(plaintext);
      return {
        algorithm: 'AES-256-GCM',
        kdf,
        saltHex: bytesToHex(derived.salt),
        nonceHex: bytesToHex(nonce),
        ciphertextHex: bytesToHex(ciphertext),
        params: derived.params
      };
    } finally {
      zeroize(derived.key);
    }
  })();
}

export async function decryptAes256GcmWithPassword(
  envelope: AesGcmEnvelope,
  password: string
): Promise<Uint8Array> {
  const salt = hexToBytes(envelope.saltHex);
  const nonce = hexToBytes(envelope.nonceHex);
  const ciphertext = hexToBytes(envelope.ciphertextHex);
  const derived =
    envelope.kdf === 'argon2id'
      ? deriveKeyArgon2id(password, salt, {
          m: envelope.params.m ?? OWASP_ARGON2ID_DEFAULTS.m,
          t: envelope.params.t ?? OWASP_ARGON2ID_DEFAULTS.t,
          p: envelope.params.p ?? OWASP_ARGON2ID_DEFAULTS.p
        })
      : await deriveKeyPbkdf2(password, salt, envelope.params.iterations ?? MIN_PBKDF2_ITERATIONS);
  try {
    const cipher = gcm(derived.key, nonce);
    return cipher.decrypt(ciphertext);
  } finally {
    zeroize(derived.key);
  }
}

export function computeDigests(bytes: Uint8Array): {
  readonly sha256: string;
  readonly sha512: string;
  readonly blake3: string;
} {
  return {
    sha256: bytesToHex(sha256(bytes)),
    sha512: bytesToHex(sha512(bytes)),
    blake3: bytesToHex(blake3(bytes))
  };
}

export function jsonToMsgPack(jsonValue: unknown): Uint8Array {
  return msgpackEncode(jsonValue);
}

export function msgPackToJson(bytes: Uint8Array): unknown {
  return msgpackDecode(bytes);
}

export function jsonToCbor(jsonValue: unknown): Uint8Array {
  return new Uint8Array(cborEncode(jsonValue));
}

export function cborToJson(bytes: Uint8Array): unknown {
  return cborDecode(bytes);
}
