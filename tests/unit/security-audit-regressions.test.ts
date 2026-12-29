import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { safeUnzip, ZipBombLimitError } from '../../packages/engines/compress/src/guards.ts';
import { scrubJpegForensics, scrubOoxmlForensics } from '../../packages/engines/pdf-compliance/src/scrubber.ts';
import { generateLocalSignerIdentity, signPdfIncremental } from '../../packages/engines/pdf-compliance/src/pdf-sign.ts';
import { sanitizeHar } from '../../packages/engines/data-forensics/src/har-sanitizer.ts';
import { inspectX509Certificate } from '../../packages/engines/data-forensics/src/x509-inspector.ts';
import { buildPluginIframeSandbox } from '../../packages/plugin-sdk/src/index.ts';
import { markdownToSafeHtml } from '../../apps/web/src/lib/ops/text-ops.ts';
import { serializeCsv, simpleYamlToJson, unflattenJson } from '../../apps/web/src/lib/ops/data-ops.ts';
import { convertCurlToCode } from '../../apps/web/src/lib/ops/dev-ops.ts';
import { encodeOpticalQrFrames } from '../../apps/web/src/lib/optical-qr.ts';
import { encodeQrMatrix } from '../../apps/web/src/lib/ops/qr-barcode.ts';

function buildSpoofedZeroSizeZip(entryName: string, rawBytes: Uint8Array): Uint8Array {
  const zipped = zipSync({ [entryName]: rawBytes }, { level: 9 });
  const copy = new Uint8Array(zipped);
  const view = new DataView(copy.buffer, copy.byteOffset, copy.byteLength);
  // Zero out uncompressed size in local file header (offset 22) and central directory (offset 24 from PK\x01\x02).
  if (view.getUint32(0, true) === 0x04034b50) {
    view.setUint32(22, 0, true);
  }
  for (let i = 0; i <= copy.byteLength - 46; i += 1) {
    if (view.getUint32(i, true) === 0x02014b50) {
      view.setUint32(i + 24, 0, true);
    }
  }
  return copy;
}

describe('Adversarial Security Audit Regressions', () => {
  it('SEC-01 & SEC-02: blocks ZIP bomb even when headers spoof originalSize=0', () => {
    const big = new Uint8Array(300_000).fill(0x41);
    const spoofed = buildSpoofedZeroSizeZip('bomb.xml', big);
    expect(() => safeUnzip(spoofed, 100_000)).toThrow(ZipBombLimitError);
    expect(() => scrubOoxmlForensics(spoofed, 100_000)).toThrow(/RAM guard/i);
  });

  it('SEC-03 & SEC-42: sanitizes HAR queryString, redirectURL, URL #fragment, and flags diffTruncated', () => {
    const har = JSON.stringify({
      log: {
        entries: Array.from({ length: 60 }, (_, idx) => ({
          request: {
            url: `http://127.0.0.1:8080/cb?api_key=rawKey${idx}#access_token=fragSecret${idx}`,
            queryString: [{ name: 'token', value: `qsSecret${idx}` }],
            headers: [],
            cookies: []
          },
          response: {
            status: 302,
            redirectURL: `http://127.0.0.1:8080/next?secret=redirSecret${idx}`,
            headers: [],
            cookies: [],
            content: { text: '' }
          }
        }))
      }
    });
    const res = sanitizeHar(har);
    expect(res.sanitizedJson).not.toContain('qsSecret0');
    expect(res.sanitizedJson).not.toContain('redirSecret0');
    expect(res.sanitizedJson).not.toContain('fragSecret0');
    expect(res.diffTruncated).toBe(true);
  });

  it('SEC-04: neutralizes javascript: and data: links in markdownToSafeHtml', () => {
    const html = markdownToSafeHtml('[bad](javascript:alert(1)) [data](data:text/html,hi) [ok](https://example.org) [frag](#sec)');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:text/html');
    expect(html).toContain('href="https://example.org"');
    expect(html).toContain('href="#sec"');
  });

  it('SEC-05: neutralizes CSV formula injection while keeping negative numbers intact', () => {
    const csv = serializeCsv([['=SUM(A1)', '+1+1', '@cmd', '-cmd', '-42.5', 'a\rb']]);
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).toContain("'+1+1");
    expect(csv).toContain("'@cmd");
    expect(csv).toContain("'-cmd");
    expect(csv).toContain('-42.5');
    expect(csv).toContain('"a\rb"');
  });

  it('SEC-06: blocks prototype pollution in unflattenJson and simpleYamlToJson', () => {
    const unf = unflattenJson({ '__proto__.polluted': 'yes', 'constructor.prototype.x': '1', 'safe.key': 'ok' });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect((unf.safe as Record<string, unknown>).key).toBe('ok');

    const yml = simpleYamlToJson('__proto__:\n  polluted: yes\nname: chroniq') as Record<string, unknown>;
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(yml.name).toBe('chroniq');
  });

  it('SEC-09: strips trailing JPEG payload even when trailing bytes contain FF D9', () => {
    const trailing = new Uint8Array([0x53, 0x45, 0x43, 0x52, 0x45, 0x54, 0xff, 0xd9]);
    const jpg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x11, 0x22,
      0xff, 0xd9,
      ...trailing
    ]);
    const scrubbed = scrubJpegForensics(jpg);
    expect(scrubbed.trailingBytesRemoved).toBe(trailing.byteLength);
    expect(scrubbed.bytes.byteLength).toBe(jpg.byteLength - trailing.byteLength);
  });

  it('SEC-15: computes exact UTF-8 startxref byte offset for non-ASCII PDF signature metadata', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    const pdfBytes = await doc.save();
    const identity = await generateLocalSignerIdentity('Chroniq Test');
    const signed = await signPdfIncremental(pdfBytes, {
      identity,
      reason: 'Signed by Café © 2026',
      location: 'München'
    });
    const text = new TextDecoder('latin1').decode(signed.bytes);
    const matches = [...text.matchAll(/startxref\s+(\d+)/g)];
    const lastOffset = Number(matches[matches.length - 1]![1]);
    expect(new TextDecoder('latin1').decode(signed.bytes.subarray(lastOffset, lastOffset + 4))).toBe('xref');
  });

  it('SEC-16: rejects ASN.1 DER 4-byte length overflow (bit 31 set)', async () => {
    const badDer = new Uint8Array([0x30, 0x84, 0x80, 0x00, 0x00, 0x00, 0x00]);
    await expect(inspectX509Certificate(badDer)).rejects.toThrow(/exceeds input buffer/i);
  });

  it('SEC-19: shell-escapes single quotes in HTTPie cURL conversion', () => {
    const out = convertCurlToCode("curl -H 'X-Test: a'b' http://127.0.0.1:8080/x", 'httpie');
    expect(out).not.toContain("'X-Test: a'b'");
    expect(out).toContain("http 'GET'");
  });

  it('SEC-21: plugin iframe sandbox allowlists ONLY allow-scripts', () => {
    expect(buildPluginIframeSandbox(['allow-scripts'])).toBe('allow-scripts');
    expect(() => buildPluginIframeSandbox(['allow-scripts', 'allow-same-origin'])).toThrow(/Security violation/);
    expect(() => buildPluginIframeSandbox(['allow-scripts', 'allow-top-navigation'])).toThrow(/Security violation/);
  });

  it('SEC-22: OOXML scrubber neutralizes single-quoted and paired external Relationship tags', () => {
    const rels =
      `<?xml version="1.0"?><Relationships>` +
      `<Relationship Id="r1" TargetMode='External' Target="http://canary.invalid/1"></Relationship>` +
      `<Relationship Id="r2" TargetMode="External" Target="http://canary.invalid/2"/>` +
      `<Relationship Id="r3" Target="styles.xml"/>` +
      `</Relationships>`;
    const zipped = zipSync({ 'word/_rels/document.xml.rels': new TextEncoder().encode(rels) });
    const res = scrubOoxmlForensics(zipped);
    expect(res.externalLinksNeutralized).toBe(2);
    const outRels = new TextDecoder().decode(safeUnzip(res.bytes)['word/_rels/document.xml.rels']!);
    expect(outRels).not.toContain('canary.invalid');
    expect(outRels).toContain('styles.xml');
  });

  it('SEC-30 & QR boundary: enforces chunkBytes <= 140 and QR v10 max 213 UTF-8 bytes', async () => {
    await expect(encodeOpticalQrFrames(new Uint8Array(10), 200)).rejects.toThrow(RangeError);
    expect(encodeQrMatrix('G'.repeat(213)).version).toBe(10);
    expect(() => encodeQrMatrix('G'.repeat(214))).toThrow(/213 UTF-8 bytes/);
  });
});
