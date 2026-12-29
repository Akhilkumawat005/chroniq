import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  encryptPdfAes256,
  generateLocalSignerIdentity,
  inspectPdfForensics,
  rebuildSanitizedPdf,
  scrubJpegForensics,
  scrubOoxmlForensics,
  scrubPngForensics,
  signPdfIncremental
} from '@workbench/engine-pdf-compliance';

async function makeSamplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([400, 200]);
  page.drawText('Confidential Agreement', { x: 30, y: 140, size: 16, font });
  doc.setAuthor('Alice Attorney');
  doc.setCreator('SecretTool');
  return doc.save({ useObjectStreams: false });
}

describe('Compliance PDF & Deep Forensic Scrubber', () => {
  it('encrypts PDFs with strong AES-256 (V=5/R=6), never RC4-only', async () => {
    const raw = await makeSamplePdf();
    const encrypted = await encryptPdfAes256(raw, { userPassword: 'Test-Strong-Password!99' });
    const latin = new TextDecoder('latin1').decode(encrypted);
    expect(latin).toContain('/Encrypt');
    expect(latin).toMatch(/\/V\s+5/);
    expect(latin).toMatch(/\/R\s+6/);
  });

  it('appends byte-perfect incremental PKCS#7 detached signature preserving original bytes', async () => {
    const raw = await makeSamplePdf();
    const identity = await generateLocalSignerIdentity('Acme Legal Signer');
    const signed = await signPdfIncremental(raw, { identity, reason: 'Contract approval' });

    // Original prefix bytes MUST be identical (true incremental update).
    expect(signed.bytes.subarray(0, raw.byteLength)).toEqual(raw);
    expect(signed.byteRange[0]).toBe(0);
    expect(signed.byteRange[2]).toBeGreaterThan(signed.byteRange[1]);
    expect(signed.cmsDerLength).toBeGreaterThan(100);
    const tail = new TextDecoder('latin1').decode(signed.bytes.subarray(raw.byteLength));
    expect(tail).toContain('/SubFilter /adbe.pkcs7.detached');
    expect(tail).toContain('/ByteRange');
    expect(tail).toContain('/Prev');

    const forensics = inspectPdfForensics(signed.bytes);
    expect(forensics.eofRevisionCount).toBeGreaterThanOrEqual(2);
  });

  it('strips JPEG APP1 EXIF/GPS, COM comments, and trailing bytes after EOI (FF D9)', () => {
    const exif = new TextEncoder().encode('Exif\0\0GPS_SECRET');
    const com = new TextEncoder().encode('VendorMakerNote');
    const tail = new TextEncoder().encode('PAYLOAD_AFTER_EOI');
    const jpeg = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe1, 0x00, exif.byteLength + 2, ...exif,
      0xff, 0xfe, 0x00, com.byteLength + 2, ...com,
      0xff, 0xda, 0x00, 0x04, 0x00, 0x00, 0xaa, 0x55,
      0xff, 0xd9,
      ...tail
    ]);
    const res = scrubJpegForensics(jpeg);
    expect(res.format).toBe('jpeg');
    expect(res.trailingBytesRemoved).toBe(tail.byteLength);
    expect(res.removedBytes).toBeGreaterThan(tail.byteLength);
    const outText = new TextDecoder('latin1').decode(res.bytes);
    expect(outText).not.toContain('GPS_SECRET');
    expect(outText).not.toContain('VendorMakerNote');
    expect(outText).not.toContain('PAYLOAD_AFTER_EOI');
    expect(res.bytes[res.bytes.byteLength - 2]).toBe(0xff);
    expect(res.bytes[res.bytes.byteLength - 1]).toBe(0xd9);
  });

  it('strips PNG tEXt metadata chunks while keeping IHDR/IDAT/IEND intact', () => {
    const enc = new TextEncoder();
    const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + data.byteLength);
      new DataView(out.buffer).setUint32(0, data.byteLength, false);
      out.set(enc.encode(type), 4);
      out.set(data, 8);
      return out;
    };
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...makeChunk('IHDR', new Uint8Array(13)),
      ...makeChunk('tEXt', enc.encode('Author\0SecretAuthor')),
      ...makeChunk('IDAT', new Uint8Array([1, 2, 3])),
      ...makeChunk('IEND', new Uint8Array(0))
    ]);
    const res = scrubPngForensics(png);
    expect(res.findings.some((f) => f.includes('tEXt'))).toBe(true);
    expect(new TextDecoder('latin1').decode(res.bytes)).not.toContain('SecretAuthor');
  });

  it('deep-scrubs OOXML docProps, comments, rsids, w:del, pivotCache, and external canary rels', () => {
    const enc = new TextEncoder();
    const docx = zipSync({
      'docProps/core.xml': enc.encode('<cp:coreProperties><dc:creator>Jane Doe</dc:creator></cp:coreProperties>'),
      'docProps/app.xml': enc.encode('<Properties><Company>SecretCorp</Company></Properties>'),
      'docProps/thumbnail.jpeg': new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      'word/comments.xml': enc.encode('<w:comments><w:comment>Confidential note</w:comment></w:comments>'),
      'word/_rels/document.xml.rels': enc.encode('<Relationships><Relationship Id="rId1" TargetMode="External" Target="canary"/></Relationships>'),
      'word/document.xml': enc.encode('<w:document><w:p w:rsidR="00AA11BB"><w:del>Old secret</w:del><w:ins><w:t>Kept</w:t></w:ins></w:p></w:document>')
    });

    const scrubbed = scrubOoxmlForensics(docx);
    expect(scrubbed.skipped).toBe(false);
    expect(scrubbed.externalLinksNeutralized).toBe(1);
    expect(scrubbed.strippedEntries).toContain('word/comments.xml');
    expect(scrubbed.strippedEntries).toContain('docProps/app.xml');
    const out = unzipSync(scrubbed.bytes);
    const docXml = new TextDecoder().decode(out['word/document.xml']);
    expect(docXml).not.toContain('w:rsidR');
    expect(docXml).not.toContain('Old secret');
    expect(docXml).toContain('Kept');
    expect(new TextDecoder().decode(out['docProps/core.xml'])).not.toContain('Jane Doe');
  });

  it('reconstructs a clean blank-metadata PDF from flattened page raster bytes', async () => {
    const onePxPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82
    ]);
    const rebuilt = await rebuildSanitizedPdf([
      { imageBytes: onePxPng, mimeType: 'image/png', widthPt: 612, heightPt: 792 }
    ]);
    const reloaded = await PDFDocument.load(rebuilt);
    expect(reloaded.getPageCount()).toBe(1);
    expect(reloaded.getAuthor() ?? '').toBe('');
  });
});
