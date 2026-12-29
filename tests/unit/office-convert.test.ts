import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  buildDocxFromPositionedPages,
  buildMarkdownFromPositionedPages,
  buildPptxFromSlidePngs,
  buildXlsxFromPositionedPages,
  convertDocxToPdf,
  convertPptxToPdf,
  convertXlsxToPdf,
  safeUnzipOffice
} from '../../packages/engines/pdf-compliance/src/office-convert.ts';

const SAMPLE_PAGES = [
  {
    pageNum: 1,
    width: 595,
    height: 842,
    items: [
      { str: 'Quarterly Revenue Report', x: 48, y: 780, fontSize: 22, width: 240 },
      { str: 'Product', x: 48, y: 730, fontSize: 11, width: 50 },
      { str: 'Revenue', x: 220, y: 730, fontSize: 11, width: 55 },
      { str: 'Chroniq Pro', x: 48, y: 710, fontSize: 11, width: 70 },
      { str: '42500', x: 220, y: 710, fontSize: 11, width: 45 }
    ]
  }
];

// Minimal 1x1 transparent PNG
const TINY_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82
]);

describe('Offline PDF ↔ Office (DOCX / PPTX / XLSX) converters', () => {
  it('builds valid OOXML .docx and round-trips cleanly back to PDF', async () => {
    const docx = buildDocxFromPositionedPages(SAMPLE_PAGES);
    expect(docx.paragraphs).toBeGreaterThanOrEqual(3);
    const entries = safeUnzipOffice(docx.bytes);
    expect(entries['word/document.xml']).toBeDefined();
    expect(entries['[Content_Types].xml']).toBeDefined();
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toContain('Quarterly Revenue Report');
    expect(xml).toContain('Heading1');

    const pdf = await convertDocxToPdf(docx.bytes);
    expect(pdf.paragraphs).toBeGreaterThanOrEqual(3);
    const loaded = await PDFDocument.load(pdf.bytes);
    expect(loaded.getPageCount()).toBe(1);
  });

  it('builds valid 16:9 OOXML .pptx with embedded slide PNG and converts back to PDF', async () => {
    const pptx = buildPptxFromSlidePngs([{ pngBytes: TINY_PNG, widthPx: 1280, heightPx: 720 }]);
    expect(pptx.slides).toBe(1);
    const entries = safeUnzipOffice(pptx.bytes);
    expect(entries['ppt/presentation.xml']).toBeDefined();
    expect(entries['ppt/slides/slide1.xml']).toBeDefined();
    expect(entries['ppt/media/slide1.png']).toBeDefined();

    const pdf = await convertPptxToPdf(pptx.bytes);
    expect(pdf.slides).toBe(1);
    expect(pdf.images).toBe(1);
    const loaded = await PDFDocument.load(pdf.bytes);
    expect(loaded.getPageCount()).toBe(1);
  });

  it('builds valid OOXML .xlsx with numeric cells and converts back to landscape PDF table', async () => {
    const xlsx = buildXlsxFromPositionedPages(SAMPLE_PAGES);
    expect(xlsx.sheets).toBe(1);
    expect(xlsx.rows).toBe(3);
    const entries = safeUnzipOffice(xlsx.bytes);
    const sheetXml = new TextDecoder().decode(entries['xl/worksheets/sheet1.xml']);
    expect(sheetXml).toContain('<v>42500</v>');
    expect(sheetXml).toContain('Chroniq Pro');

    const pdf = await convertXlsxToPdf(xlsx.bytes);
    expect(pdf.sheets).toBe(1);
    expect(pdf.rows).toBe(3);
    const loaded = await PDFDocument.load(pdf.bytes);
    expect(loaded.getPageCount()).toBe(1);
    const { width, height } = loaded.getPage(0).getSize();
    expect(width).toBeGreaterThan(height);
  });

  it('escapes XML special characters and strips control chars in DOCX/XLSX output', () => {
    const nasty = [
      {
        pageNum: 1,
        width: 595,
        height: 842,
        items: [{ str: 'A & B <script>\u0007 "ok"', x: 48, y: 780, fontSize: 12, width: 120 }]
      }
    ];
    const docx = buildDocxFromPositionedPages(nasty);
    const xml = new TextDecoder().decode(safeUnzipOffice(docx.bytes)['word/document.xml']);
    expect(xml).toContain('A &amp; B &lt;script&gt; &quot;ok&quot;');
    expect(xml).not.toContain('\u0007');
  });

  it('rejects empty or corrupt Office archives cleanly', () => {
    expect(() => safeUnzipOffice(new Uint8Array(0))).toThrow(/empty/i);
    expect(() => safeUnzipOffice(new Uint8Array([1, 2, 3, 4]))).toThrow();
  });

  it('converts positioned PDF pages into Markdown headings and pipe tables', () => {
    const md = buildMarkdownFromPositionedPages(SAMPLE_PAGES);
    expect(md.headings).toBe(1);
    expect(md.markdown).toContain('# Quarterly Revenue Report');
    expect(md.markdown).toContain('| Product | Revenue |');
    expect(md.markdown).toContain('| Chroniq Pro | 42500 |');
  });
});
