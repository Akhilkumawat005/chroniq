import { describe, expect, it } from 'vitest';
import { zipSync } from 'fflate';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { inflateSync } from 'node:zlib';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  buildDocxFromPositionedPages,
  buildMarkdownFromPositionedPages,
  buildPptxFromSlidePngs,
  buildXlsxFromPositionedPages,
  convertDocxToPdf,
  convertPptxToPdf,
  convertXlsxToPdf,
  getAttr,
  safeUnzipOffice,
  unescapeXml,
  xmlEscape
} from '../../packages/engines/pdf-compliance/src/office-convert.ts';
import { initQpdf } from '../../packages/engines/pdf-compliance/src/pdf-decrypt.ts';
import { scrubPdfDeep } from '../../packages/engines/pdf-compliance/src/scrubber.ts';
import { countWorkingDays, isoWeekNumber } from '../../apps/web/src/lib/ops/calc-ops.ts';
import { escapeVcardField, escapeVcardUrl, escapeWifiField, escapeXmlAttr, sanitizeSvgStyle } from '../../apps/web/src/lib/ops/sanitize.ts';
import { computeLineDiff } from '../../apps/web/src/lib/ops/text-ops.ts';
import { auditWorkspace } from '../../scripts/audit-static.mjs';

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

  it('blocks ZIP bombs, ratio bombs under 1 KB, __proto__ keys, and .. traversal paths', () => {
    const hugeZeros = new Uint8Array(256 * 1024); // compresses to <1 KB!
    const bomb = zipSync({ 'xl/huge.xml': hugeZeros }, { level: 9 });
    expect(bomb.byteLength).toBeLessThan(1024);
    expect(() => safeUnzipOffice(bomb)).toThrow(/ratio|ZIP-bomb/i);
    expect(() => safeUnzipOffice(zipSync({ 'a.txt': new Uint8Array(2000) }, { level: 0 }), 500)).toThrow(/250|limit|exceed/i);
    expect(() => safeUnzipOffice(zipSync({ '__proto__/evil.xml': new Uint8Array([65]) }))).toThrow(/unsafe/i);
    expect(() => safeUnzipOffice(zipSync({ 'word/../../escape.xml': new Uint8Array([65]) }))).toThrow(/unsafe/i);
  });

  it('handles astral Unicode, strips lone surrogates/nonchars, preserves leading-zero IDs, and fixes sharedStrings edge cases', async () => {
    expect(unescapeXml('&#x1F600;')).toBe('😀');
    expect(xmlEscape('a\uD800b\uFFFE\uFFFF\u0007c')).toBe('abc');

    const xlsxWithIds = buildXlsxFromPositionedPages([
      {
        pageNum: 1,
        width: 595,
        height: 842,
        items: [
          { str: '00412', x: 48, y: 730, fontSize: 11, width: 40 },
          { str: '42500', x: 180, y: 730, fontSize: 11, width: 40 }
        ]
      }
    ]);
    const sheetXml = new TextDecoder().decode(safeUnzipOffice(xlsxWithIds.bytes)['xl/worksheets/sheet1.xml']);
    expect(sheetXml).toContain('t="inlineStr"');
    expect(sheetXml).toContain('00412');
    expect(sheetXml).toContain('<v>42500</v>');

    const enc = new TextEncoder();
    const trickyXlsx = zipSync({
      '[Content_Types].xml': enc.encode('<Types/>'),
      'xl/workbook.xml': enc.encode('<workbook><sheets><sheet name="S1"/></sheets></workbook>'),
      'xl/sharedStrings.xml': enc.encode('<sst><si><t>FIRST</t></si><si/><si><t>THIRD</t><rPh><t>RUBY</t></rPh></si></sst>'),
      'xl/worksheets/sheet1.xml': enc.encode(
        '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v/></c><c r="B1" t="s"><v>2</v></c><c r="C1" t="inlineStr"><is><t>日本語</t></is></c></row></sheetData></worksheet>'
      )
    });
    const out = await convertXlsxToPdf(trickyXlsx);
    expect(out.sheets).toBe(1);
    expect(out.rows).toBe(1);
    expect(out.warnings.some((w) => w.includes('non-Latin-1'))).toBe(true);
    // Inflate every FlateDecode PDF content stream so positive & negative text assertions are genuine (never vacuous).
    const inflateAllStreams = async (pdfBytes: Uint8Array): Promise<string> => {
      const loaded = await PDFDocument.load(pdfBytes, { updateMetadata: false });
      const parts: string[] = [];
      for (const [, obj] of loaded.context.enumerateIndirectObjects()) {
        if (obj instanceof PDFRawStream) {
          const filter = obj.dict.get(PDFName.of('Filter'))?.toString() ?? '';
          const raw = obj.getContents();
          if (filter.includes('FlateDecode')) {
            try { parts.push(inflateSync(Buffer.from(raw)).toString('latin1')); } catch { parts.push(Buffer.from(raw).toString('latin1')); }
          } else {
            parts.push(Buffer.from(raw).toString('latin1'));
          }
        }
      }
      return parts.join('\n');
    };
    const decodePdfHexLiterals = (streamText: string): string => {
      // pdf-lib StandardFonts drawText writes WinAnsi hex strings <5448495244> Tj or (THIRD) Tj.
      const hexMatches = streamText.match(/<([0-9A-Fa-f]{2,})>/g) ?? [];
      const fromHex = hexMatches.map((h) => Buffer.from(h.slice(1, -1), 'hex').toString('latin1')).join(' ');
      return `${streamText}\n${fromHex}`;
    };

    const trickyDecoded = decodePdfHexLiterals(await inflateAllStreams(out.bytes));
    expect(trickyDecoded).toContain('THIRD'); // B1 sharedStrings[2] genuinely rendered
    expect(trickyDecoded).not.toContain('FIRST'); // empty t="s" <v/> must NOT leak sharedStrings[0]
    expect(trickyDecoded).not.toContain('RUBY'); // <rPh> phonetic run stripped

    // Verify attribute parsing edge cases (incl. nested quote inside unrelated attr) & textbox stripping.
    expect(getAttr('<sheet name="Q1\'s Report"/>', 'name')).toBe("Q1's Report");
    expect(getAttr('<c data-r="Z9" r="A1"/>', 'r')).toBe('A1');
    expect(getAttr('<sheet foo="x name=\'fake\'" name="Real"/>', 'name')).toBe('Real');

    const docxWithBox = zipSync({
      'word/document.xml': enc.encode(
        '<w:document><w:body><w:p><w:r><w:t>BODYMARKER</w:t></w:r><w:txbxContent><w:p><w:r><w:t>BOXTEXT</w:t></w:r></w:p></w:txbxContent></w:p></w:body></w:document>'
      )
    });
    const boxPdf = await convertDocxToPdf(docxWithBox);
    const boxDoc = await PDFDocument.load(boxPdf.bytes);
    expect(boxDoc.getPageCount()).toBe(1);
    expect(boxPdf.paragraphs).toBe(1);
    const boxDecoded = decodePdfHexLiterals(await inflateAllStreams(boxPdf.bytes));
    expect(boxDecoded).toContain('BODYMARKER');
    expect(boxDecoded).not.toContain('BOXTEXT');
  });

  it('rejects .rels path traversal and embeds multiple images on one PPTX slide', async () => {
    const enc = new TextEncoder();
    const pptx = zipSync({
      'ppt/slides/slide1.xml': enc.encode('<p:sld><a:p><a:r><a:t>Deck</a:t></a:r></a:p></p:sld>'),
      'ppt/slides/_rels/slide1.xml.rels': enc.encode(
        '<Relationships>' +
          '<Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/a.png"/>' +
          '<Relationship Id="r2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/b.png"/>' +
          '<Relationship Id="r3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../../../../../etc/passwd.png"/>' +
        '</Relationships>'
      ),
      'ppt/media/a.png': TINY_PNG,
      'ppt/media/b.png': TINY_PNG
    });
    const pdf = await convertPptxToPdf(pptx);
    expect(pdf.images).toBe(2);
    expect(pdf.warnings.some((w) => /Blocked unsafe/i.test(w))).toBe(true);
  });

  it('strips /Info (incl. custom keys), XMP /Metadata, /PieceInfo, /Names, and annotation /A actions in scrubPdfDeep', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([200, 200]);
    doc.setTitle('Secret Title');
    doc.setAuthor('Alice');
    const infoDict = doc.context.lookup(doc.context.trailerInfo.Info!);
    if (infoDict && 'set' in infoDict) {
      (infoDict as { set: (k: PDFName, v: unknown) => void }).set(PDFName.of('Company'), doc.context.obj('AcmeSecret'));
    }
    const metaStream = doc.context.flateStream('<x:xmpmeta>secret</x:xmpmeta>');
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(metaStream));
    doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ S: 'JavaScript', JS: 'app.alert(1)' }));
    doc.catalog.set(PDFName.of('PieceInfo'), doc.context.obj({ App: 'Secret' }));
    doc.catalog.set(PDFName.of('Names'), doc.context.obj({ EmbeddedFiles: { Names: [] }, JavaScript: { Names: [] } }));
    const annotRef = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], A: { S: 'JavaScript', JS: 'app.alert(2)' } }));
    page.node.set(PDFName.of('Annots'), doc.context.obj([annotRef]));
    page.node.set(PDFName.of('Metadata'), doc.context.register(doc.context.flateStream('<x:xmpmeta>page</x:xmpmeta>')));
    const dirty = await doc.save();

    const scrubbed = await scrubPdfDeep(dirty);
    expect(scrubbed.strippedInfoFields).toBe(true);
    expect(scrubbed.strippedXmp).toBe(true);
    expect(scrubbed.removedActions).toContain('Catalog /OpenAction');
    expect(scrubbed.removedActions).toContain('Catalog /PieceInfo');
    expect(scrubbed.removedActions).toContain('Catalog /Names /EmbeddedFiles');
    expect(scrubbed.removedActions).toContain('Catalog /Names /JavaScript');
    expect(scrubbed.removedActions.some((a) => a.includes('Annot[0] /A'))).toBe(true);

    const reloaded = await PDFDocument.load(scrubbed.bytes, { updateMetadata: false });
    expect(reloaded.context.trailerInfo.Info).toBeUndefined();
    expect(reloaded.catalog.has(PDFName.of('Metadata'))).toBe(false);
    expect(reloaded.catalog.has(PDFName.of('OpenAction'))).toBe(false);
    expect(reloaded.catalog.has(PDFName.of('PieceInfo'))).toBe(false);
    expect(reloaded.getPage(0).node.has(PDFName.of('Metadata'))).toBe(false);
  });

  it('times out initQpdf cleanly if WASM factory stalls', async () => {
    await expect(
      initQpdf(new ArrayBuffer(8), () => new Promise(() => {}), 60)
    ).rejects.toThrow(/timed out/i);
  });

  it('uses LCS diff so prepending a line produces 1 addition instead of shifting every line', () => {
    const diff = computeLineDiff('alpha\nbeta\ngamma', 'HEADER\nalpha\nbeta\ngamma');
    expect(diff.filter((r) => r.kind === 'added')).toHaveLength(1);
    expect(diff.filter((r) => r.kind === 'same')).toHaveLength(3);
  });

  it('hardens sanitize helpers and UTC date calculations', () => {
    expect(sanitizeSvgStyle('fill: \\75 rl(https://evil.example/x)')).toBe('');
    expect(sanitizeSvgStyle("background: image-set('https://evil.example/x')")).toBe('');
    expect(sanitizeSvgStyle('fill: #2563eb; opacity: 0.8')).toBe('fill: #2563eb; opacity: 0.8');
    expect(escapeWifiField('My;Net:1\r\n')).toBe('My\\;Net\\:1');
    expect(escapeVcardField('Alice\nEMAIL:evil@x.test')).toBe('Alice EMAIL\\:evil@x.test'.replace('\\:', ':'));
    expect(escapeVcardUrl('https://example.com/a,b;c\r\n')).toBe('https://example.com/a,b;c');
    expect(escapeXmlAttr('ok\u0007\uFFFE<tag>')).toBe('ok&lt;tag&gt;');
    // 2026-01-05T00:00:00Z is Monday of ISO week 2 regardless of host timezone.
    expect(isoWeekNumber(new Date(Date.UTC(2026, 0, 5)))).toBe(2);
    expect(countWorkingDays(new Date(Date.UTC(2026, 0, 5)), new Date(Date.UTC(2026, 0, 9)))).toBe(5);
  });

  it('hardens audit:static independently against spoofing, unquoted HTML, comment-swallowing accept=image/*, eval, Function, and storage bypass', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chroniq-audit-'));
    try {
      fs.mkdirSync(path.join(tmp, 'apps/web/src'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'apps/web/index.html'),
        '<html><head><script src=//evil.example/x.js></script><script src="a.js" onload="x()"></script></head></html>'
      );
      fs.mkdirSync(path.join(tmp, 'apps/web/public'), { recursive: true });
      fs.writeFileSync(
        path.join(tmp, 'apps/web/public/meta.html'),
        '<html><head><meta http-equiv="refresh" content="0;url=//evil.example"></head></html>'
      );
      fs.writeFileSync(
        path.join(tmp, 'apps/web/src/loopback.ts'),
        'export const bad = "http://127.0.0.1.evil.com/leak";'
      );
      fs.writeFileSync(
        path.join(tmp, 'apps/web/src/eval_tricky.tsx'),
        'export const ui = () => <input accept="image/*" />;\nexport const bad = () => eval("1");\n/* end */'
      );
      fs.writeFileSync(
        path.join(tmp, 'apps/web/src/fn_and_storage.ts'),
        'export const fn = Function("return 1"); export const ev = (globalThis as any)["eval"]; localStorage["k"]="v";'
      );
      fs.writeFileSync(
        path.join(tmp, 'apps/web/src/proto_css.css'),
        '.x { background: url(//evil.example/f.woff2); }'
      );
      const findings = auditWorkspace(tmp);
      const has = (fileSub: string, rule: string) =>
        findings.some((f: { file: string; rule: string }) => f.file.replace(/\\/g, '/').includes(fileSub) && f.rule === rule);

      expect(has('index.html', 'external-url')).toBe(true);
      expect(has('index.html', 'inline-script')).toBe(true);
      expect(has('meta.html', 'external-url')).toBe(true);
      expect(has('loopback.ts', 'external-url')).toBe(true);
      expect(has('eval_tricky.tsx', 'dynamic-eval')).toBe(true);
      expect(has('fn_and_storage.ts', 'dynamic-eval')).toBe(true);
      expect(has('fn_and_storage.ts', 'storage-bypass')).toBe(true);
      expect(has('proto_css.css', 'external-url')).toBe(true);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
