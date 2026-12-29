import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cborToJson,
  computeDigests,
  decodeProtobufWire,
  decryptAes256GcmWithPassword,
  deriveKeyArgon2id,
  deriveKeyPbkdf2,
  encryptAes256GcmWithPassword,
  inspectX509Certificate,
  jsonToCbor,
  jsonToMsgPack,
  msgPackToJson,
  previewParquetBuffer,
  sanitizeHar,
  writeRowsToParquetBuffer
} from '@workbench/engine-data-forensics';
import { generateLocalSignerIdentity } from '@workbench/engine-pdf-compliance';

describe('Local SQL, Parquet & Developer Forensics Studio', () => {
  it('sanitizes HAR cookies, auth headers, JWTs, API keys, URL credentials, and POST bodies', () => {
    const rawHar = JSON.stringify({
      log: {
        entries: [
          {
            request: {
              url: 'http://admin:s3cr3t@127.0.0.1:8080/api?access_token=tok123&ok=1',
              headers: [
                { name: 'Authorization', value: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sigABCDEF123456' },
                { name: 'Cookie', value: 'sid=secret-cookie' },
                { name: 'X-Custom-Tenant', value: 'tenant-secret' }
              ],
              cookies: [{ name: 'sid', value: 'secret-cookie' }],
              postData: { text: '{"password":"hunter2"}' }
            },
            response: {
              headers: [{ name: 'Set-Cookie', value: 'r=refresh' }],
              cookies: [],
              content: { text: 'leak sk-1234567890abcdefghijklmnop' }
            }
          }
        ]
      }
    });

    const clean = sanitizeHar(rawHar, { customKeys: ['x-custom-tenant'] });
    expect(clean.findingsCount).toBeGreaterThanOrEqual(7);
    expect(clean.sanitizedJson).not.toContain('secret-cookie');
    expect(clean.sanitizedJson).not.toContain('hunter2');
    expect(clean.sanitizedJson).not.toContain('s3cr3t');
    expect(clean.sanitizedJson).not.toContain('tok123');
    expect(clean.sanitizedJson).not.toContain('tenant-secret');
    expect(clean.sanitizedJson).not.toContain('sk-1234567890abcdefghijklmnop');
    expect(clean.diffLines.some((l) => l.kind !== 'same')).toBe(true);
  });

  it('decodes schema-less Protobuf wire format accurately (varint + string)', () => {
    // field 1 (varint)=150 -> 08 96 01; field 2 (string)="testing" -> 12 07 "testing"
    const payload = new Uint8Array([0x08, 0x96, 0x01, 0x12, 0x07, ...new TextEncoder().encode('testing')]);
    const fields = decodeProtobufWire(payload);
    expect(fields).toHaveLength(2);
    expect(fields[0]?.fieldNumber).toBe(1);
    expect(fields[0]?.value).toBe(150);
    expect(fields[1]?.fieldNumber).toBe(2);
    expect(fields[1]?.value).toBe('testing');
  });

  it('inspects generated X.509 certificate DER and computes SHA-256 fingerprint', async () => {
    const id = await generateLocalSignerIdentity('Forensics Cert Test');
    const summary = await inspectX509Certificate(id.certificateDer);
    expect(summary.version).toBe(3);
    expect(summary.subject).toContain('CN=Forensics Cert Test');
    expect(summary.signatureAlgorithm).toBe('sha256WithRSAEncryption');
    expect(summary.isExpired).toBe(false);
    expect(summary.sha256Fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('enforces OWASP Argon2id & PBKDF2-600k floors and round-trips AES-256-GCM', async () => {
    expect(() => deriveKeyArgon2id('pw', undefined, { m: 1024, t: 1, p: 1 })).toThrow(/OWASP minimum/);
    await expect(deriveKeyPbkdf2('pw', undefined, 10_000)).rejects.toThrow(/600000/);

    const plaintext = new TextEncoder().encode('Top-secret local workbench payload');
    const env = await encryptAes256GcmWithPassword(plaintext, 'CorrectHorseBatteryStaple!');
    expect(env.kdf).toBe('argon2id');
    expect(env.params.m).toBeGreaterThanOrEqual(19_456);
    const decrypted = await decryptAes256GcmWithPassword(env, 'CorrectHorseBatteryStaple!');
    expect(new TextDecoder().decode(decrypted)).toBe('Top-secret local workbench payload');
  });

  it('computes real SHA-256, SHA-512, BLAKE3 and round-trips MsgPack & CBOR', () => {
    const digests = computeDigests(new TextEncoder().encode('abc'));
    expect(digests.sha256).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(digests.sha512).toHaveLength(128);
    expect(digests.blake3).toHaveLength(64);

    const sample = { ok: true, count: 42, label: 'local' };
    expect(msgPackToJson(jsonToMsgPack(sample))).toEqual(sample);
    expect(cborToJson(jsonToCbor(sample))).toEqual(sample);
  });

  it('writes and previews Apache Parquet buffers via hyparquet-writer + hyparquet', async () => {
    const pqBuf = writeRowsToParquetBuffer([
      { id: 1, name: 'Alpha', score: 98.5 },
      { id: 2, name: 'Beta', score: 87.25 }
    ]);
    const preview = await previewParquetBuffer(pqBuf, 10);
    expect(preview.numRows).toBe(2);
    expect(preview.columns.map((c) => c.name)).toEqual(['id', 'name', 'score']);
    expect(preview.rows[0]?.name).toBe('Alpha');
  });

  it('ships >= 30 unique validated preset routes in specs/presets.json', () => {
    const specPath = path.resolve(process.cwd(), 'apps/web/specs/presets.json');
    const spec = JSON.parse(fs.readFileSync(specPath, 'utf8')) as { presets: { slug: string }[] };
    expect(spec.presets.length).toBeGreaterThanOrEqual(30);
    expect(new Set(spec.presets.map((p) => p.slug)).size).toBe(spec.presets.length);
  });
});
