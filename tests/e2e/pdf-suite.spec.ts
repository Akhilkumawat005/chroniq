import { expect, test, type Page } from '@playwright/test';
import { zipSync } from 'fflate';
import { PDFDocument, PDFName, StandardFonts, rgb } from 'pdf-lib';

const LOCAL_ORIGIN = `http://127.0.0.1:${process.env.PORT ?? 4179}`;

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function makeTwoPagePdf(title = 'Demo Title', line1 = 'CONFIDENTIAL_SECRET_PAGE_1', line2 = 'SECRET_PAGE_2'): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(title);
  doc.setAuthor('Audit Author');
  const p1 = doc.addPage([400, 300]);
  p1.drawText(line1, { x: 40, y: 240, size: 16, font, color: rgb(0.1, 0.1, 0.2) });
  const p2 = doc.addPage([400, 300]);
  p2.drawText(line2, { x: 40, y: 240, size: 16, font, color: rgb(0.1, 0.1, 0.2) });
  doc.catalog.set(PDFName.of('Metadata'), doc.context.register(doc.context.flateStream('<x:xmpmeta>xmp-leak</x:xmpmeta>')));
  doc.catalog.set(PDFName.of('OpenAction'), doc.context.obj({ S: 'JavaScript', JS: 'app.alert(1)' }));
  return Buffer.from(await doc.save());
}

async function makeFormPdfWithOptionList(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const form = doc.getForm();
  const tf = form.createTextField('applicant');
  tf.setText('Jane');
  tf.addToPage(page, { x: 40, y: 320, width: 180, height: 24 });
  const ol = form.createOptionList('priority');
  ol.addOptions(['Low', 'High']);
  ol.select('Low');
  ol.addToPage(page, { x: 40, y: 220, width: 120, height: 60 });
  return Buffer.from(await doc.save());
}

async function uploadAndCaptureDownload(page: Page, triggerSelector: string, file: { name: string; mimeType: string; buffer: Buffer }) {
  await page.locator('input[type="file"]:not([aria-hidden="true"])').first().setInputFiles(file);
  const dlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: triggerSelector }).click();
  const dl = await dlPromise;
  const stream = await dl.createReadStream();
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.from(c));
  return { filename: dl.suggestedFilename(), bytes: Buffer.concat(chunks) };
}

/** Extracts real selectable text from a PDF buffer using Chroniq's own offline PDF.js tool. */
async function extractPdfTextOffline(page: Page, pdfBytes: Buffer): Promise<string> {
  await page.goto('/pdf-to-text');
  await page.locator('input[type="file"]:not([aria-hidden="true"])').first().setInputFiles({
    name: 'inspect.pdf', mimeType: 'application/pdf', buffer: pdfBytes
  });
  await page.getByRole('button', { name: 'Run PDF Text Extractor' }).click();
  await expect(page.getByTestId('tool-status-text')).toContainText('Extracted');
  return page.locator('pre').first().innerText();
}

test('Chroniq offline PDF suite proves real text/metadata/worker invariants with 0 outbound requests', async ({ page }) => {
  test.setTimeout(120_000);
  const externalRequests: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(LOCAL_ORIGIN) && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });

  const twoPage = await makeTwoPagePdf();

  // Baseline oracle: unredacted PDF MUST actually yield both secrets via PDF.js extraction.
  const baselineText = await extractPdfTextOffline(page, twoPage);
  expect(baselineText).toContain('CONFIDENTIAL_SECRET_PAGE_1');
  expect(baselineText).toContain('SECRET_PAGE_2');

  // 1. Multi-page Redact PDF: draw box on page 1 AND page 2 -> verify 0 metadata & 0 PDF.js extracted text!
  await page.goto('/pdf-redact');
  await page.locator('input[type="file"]:not([aria-hidden="true"])').first().setInputFiles({
    name: 'two.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  await expect(page.getByTestId('pdf-canvas-redact')).toBeVisible();
  await page.getByRole('button', { name: '+ Sample Box' }).click();
  await page.getByLabel('PDF page number').fill('2');
  await expect(page.getByTestId('tool-status-text')).toContainText('page 2 of 2');
  await page.getByRole('button', { name: '+ Sample Box' }).click();
  await expect(page.getByText('Total 2')).toBeVisible();
  const redactDlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Redacted PDF' }).click();
  const redactDl = await redactDlPromise;
  const rChunks: Buffer[] = [];
  for await (const c of await redactDl.createReadStream()) rChunks.push(Buffer.from(c));
  const redactedBuf = Buffer.concat(rChunks);
  const redactedDoc = await PDFDocument.load(redactedBuf, { updateMetadata: false });
  expect(redactedDoc.getPageCount()).toBe(2);
  expect(redactedDoc.getTitle() ?? '').toBe('');
  expect(redactedDoc.getAuthor() ?? '').toBe('');
  expect(redactedDoc.catalog.has(PDFName.of('Metadata'))).toBe(false);
  expect(redactedDoc.catalog.has(PDFName.of('OpenAction'))).toBe(false);
  const redactedExtracted = await extractPdfTextOffline(page, redactedBuf);
  expect(redactedExtracted).not.toContain('CONFIDENTIAL_SECRET_PAGE_1');
  expect(redactedExtracted).not.toContain('SECRET_PAGE_2');

  // 2. Deep PDF Forensic Scrub (Zone B pdf.scrub.deep + qpdf --linearize)
  await page.goto('/scrub-pdf-metadata');
  const scrubbed = await uploadAndCaptureDownload(page, 'Run Deep PDF Forensic Scrub', {
    name: 'dirty.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  expect(scrubbed.filename).toContain('scrubbed-');
  const scrubbedDoc = await PDFDocument.load(scrubbed.bytes, { updateMetadata: false });
  expect(scrubbedDoc.getTitle() ?? '').toBe('');
  expect(scrubbedDoc.getAuthor() ?? '').toBe('');
  expect(scrubbedDoc.catalog.has(PDFName.of('Metadata'))).toBe(false);
  expect(scrubbedDoc.catalog.has(PDFName.of('OpenAction'))).toBe(false);
  expect((scrubbed.bytes.toString('latin1').match(/%%EOF/g) ?? []).length).toBe(1);

  // 3. Resize PDF (Zone B pdf.resize actually scales to A4 595x842)
  await page.goto('/pdf-resize');
  const resized = await uploadAndCaptureDownload(page, 'Run Resize PDF Paper Format', {
    name: 'small.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  const resizedDoc = await PDFDocument.load(resized.bytes);
  expect(Math.round(resizedDoc.getPage(0).getSize().width)).toBe(595);
  expect(Math.round(resizedDoc.getPage(0).getSize().height)).toBe(842);

  // 4. Repair corrupt PDF (startxref 999999) via 3-pass qpdf-wasm
  await page.goto('/pdf-repair');
  const brokenBuf = Buffer.from(twoPage.toString('latin1').replace(/startxref\s+\d+/, 'startxref\n999999'), 'latin1');
  const repaired = await uploadAndCaptureDownload(page, 'Run Repair & Linearize PDF', {
    name: 'broken.pdf', mimeType: 'application/pdf', buffer: brokenBuf
  });
  expect((await PDFDocument.load(repaired.bytes)).getPageCount()).toBe(2);

  // 5. Encrypt AES-256 -> Unlock via qpdf-wasm
  await page.goto('/pdf-protect');
  await page.locator('input[type="password"]').fill('TopSecret!23');
  const locked = await uploadAndCaptureDownload(page, 'Run Protect PDF (AES-256)', {
    name: 'plain.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  await page.goto('/pdf-unlock');
  await page.locator('input[type="password"]').fill('TopSecret!23');
  const unlocked = await uploadAndCaptureDownload(page, 'Run Unlock Password PDF', {
    name: 'locked.pdf', mimeType: 'application/pdf', buffer: locked.bytes
  });
  expect((await PDFDocument.load(unlocked.bytes)).getPageCount()).toBe(2);

  // 6. PDF to Markdown
  await page.goto('/pdf-to-markdown');
  const md = await uploadAndCaptureDownload(page, 'Run PDF to Markdown (.md)', {
    name: 'report.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  expect(md.bytes.toString('utf8')).toContain('CONFIDENTIAL_SECRET_PAGE_1');

  // 7. Compare Two PDFs (LCS side-by-side diff)
  await page.goto('/pdf-compare');
  const otherPdf = await makeTwoPagePdf('Demo 2', 'UPDATED_LINE_1', 'SECRET_PAGE_2');
  await page.locator('input[type="file"]:not([aria-hidden="true"])').first().setInputFiles([
    { name: 'a.pdf', mimeType: 'application/pdf', buffer: twoPage },
    { name: 'b.pdf', mimeType: 'application/pdf', buffer: otherPdf }
  ]);
  await page.getByRole('button', { name: 'Run Compare Two PDFs' }).click();
  await expect(page.getByTestId('pdf-compare-diff')).toBeVisible();
  await expect(page.getByTestId('pdf-compare-diff')).toContainText('UPDATED_LINE_1');

  // 8. PDF Forms including PDFOptionList selection
  await page.goto('/pdf-forms');
  const formPdf = await makeFormPdfWithOptionList();
  await page.locator('input[type="file"]:not([aria-hidden="true"])').first().setInputFiles({
    name: 'form.pdf', mimeType: 'application/pdf', buffer: formPdf
  });
  await expect(page.getByTestId('pdf-forms-editor')).toContainText('optionlist');
  await page.getByLabel('priority').selectOption('High');
  const formDlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save Filled PDF' }).click();
  const formDl = await formDlPromise;
  const fChunks: Buffer[] = [];
  for await (const c of await formDl.createReadStream()) fChunks.push(Buffer.from(c));
  const savedFormDoc = await PDFDocument.load(Buffer.concat(fChunks));
  expect(savedFormDoc.getForm().getOptionList('priority').getSelected()).toEqual(['High']);

  // 9. Scan to PDF (photo upload -> valid 1-page A4 PDF)
  await page.goto('/scan-to-pdf');
  await page.getByLabel('Upload scan images').setInputFiles({
    name: 'scan.png', mimeType: 'image/png', buffer: TINY_PNG
  });
  const scanDlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export PDF (1)' }).click();
  const scanDl = await scanDlPromise;
  const sChunks: Buffer[] = [];
  for await (const c of await scanDl.createReadStream()) sChunks.push(Buffer.from(c));
  const scanDoc = await PDFDocument.load(Buffer.concat(sChunks));
  expect(scanDoc.getPageCount()).toBe(1);
  expect(Math.round(scanDoc.getPage(0).getSize().width)).toBe(595);

  // 10. HTML to PDF (nested block appears exactly once via PDF.js extraction)
  await page.goto('/html-to-pdf');
  await page.getByLabel('Document source text').fill('<h1>Title</h1><blockquote><p>Quoted once</p></blockquote>');
  const htmlDlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Run HTML Text to PDF' }).click();
  const htmlDl = await htmlDlPromise;
  const hChunks: Buffer[] = [];
  for await (const c of await htmlDl.createReadStream()) hChunks.push(Buffer.from(c));
  const htmlText = await extractPdfTextOffline(page, Buffer.concat(hChunks));
  expect(htmlText.split('Quoted once').length - 1).toBe(1);

  // 11. PDF -> Word -> PDF round-trip via Zone B worker + verify extracted text
  await page.goto('/pdf-to-word');
  const docx = await uploadAndCaptureDownload(page, 'Run PDF to Word (DOCX)', {
    name: 'src.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  await page.goto('/docx-to-pdf');
  const backPdf = await uploadAndCaptureDownload(page, 'Run Word (DOCX) to PDF', {
    name: 'src.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: docx.bytes
  });
  const backText = await extractPdfTextOffline(page, backPdf.bytes);
  expect(backText).toContain('CONFIDENTIAL_SECRET_PAGE_1');

  // 12. XLSX -> PDF via Zone B worker + verify extracted cell text
  const enc = new TextEncoder();
  const miniXlsx = Buffer.from(zipSync({
    '[Content_Types].xml': enc.encode('<Types/>'),
    'xl/workbook.xml': enc.encode('<workbook><sheets><sheet name="Sheet1"/></sheets></workbook>'),
    'xl/worksheets/sheet1.xml': enc.encode('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>InvoiceItem</t></is></c><c r="B1"><v>42</v></c></row></sheetData></worksheet>')
  }));
  await page.goto('/xlsx-to-pdf');
  const xlsxPdf = await uploadAndCaptureDownload(page, 'Run Excel (XLSX) to PDF', {
    name: 'mini.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: miniXlsx
  });
  const xlsxText = await extractPdfTextOffline(page, xlsxPdf.bytes);
  expect(xlsxText).toContain('InvoiceItem');
  expect(xlsxText).toContain('42');

  // 13. PDF to JPEG (MozJPEG WASM)
  await page.goto('/pdf-to-jpg');
  const jpg = await uploadAndCaptureDownload(page, 'Run PDF to JPEG', {
    name: 'single.pdf', mimeType: 'application/pdf', buffer: twoPage
  });
  expect(jpg.filename).toMatch(/\.jpg$/);
  expect(jpg.bytes[0]).toBe(0xff);
  expect(jpg.bytes[1]).toBe(0xd8);

  // 14. SVG sanitizer DOMParser check (strips script, CSS \75 rl, image-set, PI, CDATA)
  await page.goto('/svg-optimizer');
  await page.getByLabel('SVG markup input').fill(
    '<svg xmlns="http://www.w3.org/2000/svg"><?xml-stylesheet href="https://evil.example/x.xsl"?><rect style="fill: \\75 rl(https://evil.example/x); opacity: 0.5" width="10" height="10"/><rect style="fill: image-set(\'https://evil.example/y\')"/><script>alert(1)</script><![CDATA[bad]]></svg>'
  );
  const cleanSvgText = await page.locator('pre').first().innerText();
  expect(cleanSvgText).not.toContain('script');
  expect(cleanSvgText).not.toContain('xml-stylesheet');
  expect(cleanSvgText).not.toContain('CDATA');
  expect(cleanSvgText).not.toContain('evil.example');
  expect(cleanSvgText).not.toContain('image-set');

  // 15. Killable Regex Worker ReDoS timeout check (checked-in CI test)
  await page.goto('/regex-tester');
  await page.waitForFunction(() => !document.querySelector('pre')?.textContent?.includes('Evaluating in worker'));
  await expect(page.locator('pre').first()).toContainText('ops@chroniq.test');
  await page.getByLabel('Regex pattern').fill('(a+)+$');
  await page.getByLabel('Developer input').fill('aaaaaaaaaaaaaaaaaaaaaaaaaaaa!');
  await expect(page.locator('pre').first()).toContainText('timed out after 500 ms', { timeout: 3000 });

  expect(externalRequests).toEqual([]);
});
