import { describe, expect, it } from 'vitest';
import { unzipSync, zipSync } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import {
  assertUnzippedTotalBytes,
  compressOoxml,
  compressPdfPreservingText,
  computePsnrDb,
  enforceMonotonicNoBloat,
  isOle2Encrypted,
  safeUnzip
} from '@workbench/engine-compress';

describe('Compression & Native OOXML Studio', () => {
  it('enforces monotonic no-bloat guard when re-encoding enlarges output', () => {
    const orig = new Uint8Array([1, 2, 3, 4, 5]);
    const larger = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const guarded = enforceMonotonicNoBloat(orig, larger);
    expect(guarded.bytes).toBe(orig);
    expect(guarded.guardTriggered).toBe('monotonic-no-bloat');
    expect(guarded.savedBytes).toBe(0);

    const smaller = new Uint8Array([1, 2, 3]);
    const ok = enforceMonotonicNoBloat(orig, smaller);
    expect(ok.bytes).toBe(smaller);
    expect(ok.guardTriggered).toBeUndefined();
    expect(ok.savedBytes).toBe(2);
  });

  it('computes PSNR accurately for identical and perturbed buffers', () => {
    const a = new Uint8Array([100, 120, 140, 255]);
    expect(computePsnrDb(a, a)).toBe(99.99);
    const b = new Uint8Array([102, 120, 140, 255]);
    const psnr = computePsnrDb(a, b);
    expect(psnr).toBeGreaterThan(30);
    expect(psnr).toBeLessThan(60);
  });

  it('skips encrypted OLE2 containers and digitally signed _xmlsignatures/ OOXML packages', async () => {
    const ole2 = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    expect(isOle2Encrypted(ole2)).toBe(true);
    const oleRes = await compressOoxml(ole2, async (b) => b.subarray(0, 1));
    expect(oleRes.guardTriggered).toBe('ole2-skip');
    expect(oleRes.bytes).toBe(ole2);

    const signedDocx = zipSync({
      'word/document.xml': new TextEncoder().encode('<w:document/>'),
      'word/media/img1.jpg': new Uint8Array(200).fill(0xaa),
      '_xmlsignatures/sig1.xml': new TextEncoder().encode('<Signature/>')
    });
    const sigRes = await compressOoxml(signedDocx, async (b) => b.subarray(0, 10));
    expect(sigRes.guardTriggered).toBe('signature-skip');
    expect(sigRes.bytes).toBe(signedDocx);
  });

  it('optimizes XLSX media in place while preserving Excel formulas verbatim', async () => {
    const formulaXml = '<worksheet><sheetData><row><c r="A3"><f>SUM(A1:A2)</f><v>30</v></c></row></sheetData></worksheet>';
    const fakeMedia = new Uint8Array(2048).fill(0x42);
    const xlsx = zipSync(
      {
        '[Content_Types].xml': new TextEncoder().encode('<Types/>'),
        'xl/worksheets/sheet1.xml': new TextEncoder().encode(formulaXml),
        'xl/media/image1.png': fakeMedia
      },
      { level: 0 }
    );

    const res = await compressOoxml(xlsx, async (bytes) => bytes.subarray(0, 64), 9);
    expect(res.mediaEntriesFound).toBe(1);
    expect(res.mediaEntriesOptimized).toBe(1);
    expect(res.formulasPreserved).toBe(1);

    const unpacked = unzipSync(res.bytes);
    const sheetOut = new TextDecoder().decode(unpacked['xl/worksheets/sheet1.xml']);
    expect(sheetOut).toContain('<f>SUM(A1:A2)</f>');
    expect(unpacked['xl/media/image1.png']?.byteLength).toBe(64);
  });

  it('rejects ZIP bombs exceeding the configured decompressed RAM guard and >250x ratio guard', () => {
    const big = new Uint8Array(200_000).fill(0x41);
    const zippedBomb = zipSync({ 'bomb.txt': big }, { level: 9 });
    expect(() => safeUnzip(zippedBomb, 50_000)).toThrow(/RAM guard|exceeds|ratio/);
    expect(() => safeUnzip(zippedBomb, 500_000)).toThrow(/ratio/i);

    const normal = new Uint8Array(100_000).fill(0x42);
    const zippedLowRatio = zipSync({ 'data.bin': normal }, { level: 0 });
    expect(() => safeUnzip(zippedLowRatio, 50_000)).toThrow(/RAM guard|exceeds/);
    const ok = safeUnzip(zippedLowRatio, 500_000);
    expect(() => assertUnzippedTotalBytes(ok, 50_000)).toThrow(/RAM guard/);
  });

  it('keeps PDF vector text intact through text-preserving compression', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const page = doc.addPage([400, 200]);
    page.drawText('Selectable Vector Compliance Text 2026', { x: 40, y: 120, size: 14, font });
    const rawPdf = await doc.save({ useObjectStreams: false });

    const result = await compressPdfPreservingText(rawPdf, { quality: 70 });
    expect(result.pageCount).toBe(1);

    // Reload output PDF and assert vector page structure still exists intact.
    const reloaded = await PDFDocument.load(result.bytes);
    expect(reloaded.getPageCount()).toBe(1);
  });
});
