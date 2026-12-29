import { Unzip, UnzipInflate, zipSync } from 'fflate';
import { PDFDocument, PageSizes, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { loadPdfDocumentLocal, type PositionedPdfPage } from './pdf-render.ts';

const MAX_DECOMPRESSED_BYTES = 250 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 10_000;
const MAX_COMPRESSION_RATIO = 200;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: false });

/** Streaming ZIP extractor enforcing the 250 MB RAM, entry-count, and ratio guards. */
export function safeUnzipOffice(zipBytes: Uint8Array): Record<string, Uint8Array> {
  if (zipBytes.byteLength === 0) {
    throw new Error('Input Office file is empty.');
  }
  if (zipBytes.byteLength < 4 || zipBytes[0] !== 0x50 || zipBytes[1] !== 0x4b) {
    throw new Error('Not a valid Office ZIP archive (missing PK signature).');
  }
  const out: Record<string, Uint8Array> = {};
  let totalBytes = 0;
  let entryCount = 0;
  let guardErr: Error | null = null;

  const unzipper = new Unzip((file) => {
    if (guardErr !== null) return;
    entryCount += 1;
    if (entryCount > MAX_ZIP_ENTRIES) {
      guardErr = new Error(`ZIP-bomb guard rejected archive (more than ${MAX_ZIP_ENTRIES} entries).`);
      return;
    }
    const chunks: Uint8Array[] = [];
    let fileBytes = 0;
    file.ondata = (err, chunk, final) => {
      if (guardErr !== null) return;
      if (err) {
        guardErr = new Error(`Failed to decompress "${file.name}": ${err.message}`);
        return;
      }
      if (chunk.byteLength > 0) {
        fileBytes += chunk.byteLength;
        totalBytes += chunk.byteLength;
        if (totalBytes > MAX_DECOMPRESSED_BYTES) {
          guardErr = new Error('ZIP-bomb guard rejected archive (decompressed size exceeds 250 MB limit).');
          return;
        }
        chunks.push(chunk);
      }
      if (final) {
        if (zipBytes.byteLength > 1024 && totalBytes / zipBytes.byteLength > MAX_COMPRESSION_RATIO) {
          guardErr = new Error('ZIP-bomb guard rejected archive (compression ratio exceeds safe limit).');
          return;
        }
        const merged = new Uint8Array(fileBytes);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        out[file.name] = merged;
      }
    };
    file.start();
  });
  unzipper.register(UnzipInflate);

  const CHUNK_SIZE = 65_536;
  for (let off = 0; off < zipBytes.byteLength; off += CHUNK_SIZE) {
    const end = Math.min(zipBytes.byteLength, off + CHUNK_SIZE);
    unzipper.push(zipBytes.subarray(off, end), end === zipBytes.byteLength);
    if (guardErr !== null) throw guardErr;
  }
  if (guardErr !== null) throw guardErr;
  return out;
}

function xmlEscape(raw: string): string {
  // Strip illegal XML 1.0 control characters before escaping entities.
  const clean = raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeWinAnsi(raw: string): string {
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25AA]/g, '*')
    .replace(/\u00A0/g, ' ')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const safe = sanitizeWinAnsi(text).replace(/\s+/g, ' ').trim();
  if (safe.length === 0) return [''];
  const words = safe.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const candidate = cur.length > 0 ? `${cur} ${w}` : w;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      cur = candidate;
    } else {
      if (cur.length > 0) lines.push(cur);
      if (font.widthOfTextAtSize(w, size) <= maxWidth) {
        cur = w;
      } else {
        // Hard-break extra-long tokens cleanly so drawText never overflows page width.
        let part = '';
        for (const ch of w) {
          if (font.widthOfTextAtSize(part + ch, size) > maxWidth && part.length > 0) {
            lines.push(part);
            part = ch;
          } else {
            part += ch;
          }
        }
        cur = part;
      }
    }
  }
  if (cur.length > 0) lines.push(cur);
  return lines;
}

interface TextLineGroup {
  readonly y: number;
  readonly fontSize: number;
  readonly cells: readonly { x: number; text: string }[];
  readonly joined: string;
}

function groupPageItemsIntoLines(page: PositionedPdfPage): TextLineGroup[] {
  const sorted = [...page.items].sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 3.5) return dy;
    return a.x - b.x;
  });

  const groups: { y: number; fontSize: number; items: { x: number; width: number; fontSize: number; str: string }[] }[] = [];
  for (const it of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(last.y - it.y) <= Math.max(3.5, Math.min(last.fontSize, it.fontSize) * 0.45)) {
      last.items.push(it);
      last.fontSize = Math.max(last.fontSize, it.fontSize);
    } else {
      groups.push({ y: it.y, fontSize: it.fontSize, items: [it] });
    }
  }

  return groups.map((g) => {
    const lineItems = g.items.sort((a, b) => a.x - b.x);
    const cells: { x: number; text: string }[] = [];
    for (const item of lineItems) {
      const prev = cells[cells.length - 1];
      const gapThreshold = Math.max(10, item.fontSize * 0.9);
      if (prev && item.x - (prev.x + prev.text.length * item.fontSize * 0.48) < gapThreshold) {
        prev.text = `${prev.text} ${item.str}`.replace(/[ \t]+/g, ' ').trim();
      } else {
        cells.push({ x: item.x, text: item.str.trim() });
      }
    }
    const joined = lineItems.map((i) => i.str).join(' ').replace(/[ \t]+/g, ' ').trim();
    return { y: g.y, fontSize: g.fontSize, cells, joined };
  });
}

function buildDocxFromPages(pages: readonly PositionedPdfPage[]): { bytes: Uint8Array; paragraphs: number } {
  const allSizes = pages.flatMap((p) => p.items.map((i) => i.fontSize)).sort((a, b) => a - b);
  const bodySize = allSizes.length > 0 ? allSizes[Math.floor(allSizes.length * 0.5)]! : 11;

  const pXml: string[] = [];
  let paragraphs = 0;

  pages.forEach((page, pageIdx) => {
    if (pageIdx > 0) {
      pXml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }
    const lines = groupPageItemsIntoLines(page);
    for (const line of lines) {
      if (line.joined.length === 0) continue;
      paragraphs += 1;
      const ratio = line.fontSize / Math.max(1, bodySize);
      const isH1 = ratio >= 1.55;
      const isH2 = !isH1 && ratio >= 1.25;
      const style = isH1
        ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>'
        : isH2
          ? '<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>'
          : '';
      pXml.push(
        `<w:p>${style}<w:r><w:t xml:space="preserve">${xmlEscape(line.joined)}</w:t></w:r></w:p>`
      );
    }
  });

  if (pXml.length === 0) {
    pXml.push('<w:p><w:r><w:t>(No selectable text found in PDF.)</w:t></w:r></w:p>');
  }

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr><w:rPr><w:b/><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:before="180" w:after="80"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:style>
</w:styles>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${pXml.join('\n    ')}
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>`;

  const bytes = zipSync({
    '[Content_Types].xml': encoder.encode(contentTypes),
    '_rels/.rels': encoder.encode(rootRels),
    'word/_rels/document.xml.rels': encoder.encode(docRels),
    'word/styles.xml': encoder.encode(styles),
    'word/document.xml': encoder.encode(documentXml)
  });
  return { bytes, paragraphs };
}

export async function convertPdfToDocx(
  pdfBytes: Uint8Array,
  workerSrc: string,
  maxPages = 50
): Promise<{ bytes: Uint8Array; pages: number; paragraphs: number }> {
  const doc = await loadPdfDocumentLocal(pdfBytes, workerSrc);
  try {
    const pages = await doc.extractPositionedPages(maxPages);
    const built = buildDocxFromPages(pages);
    return { bytes: built.bytes, pages: pages.length, paragraphs: built.paragraphs };
  } finally {
    await doc.destroy();
  }
}

export function buildDocxFromPositionedPages(pages: readonly PositionedPdfPage[]): { bytes: Uint8Array; paragraphs: number } {
  return buildDocxFromPages(pages);
}

export function buildMarkdownFromPositionedPages(
  pages: readonly PositionedPdfPage[]
): { markdown: string; pages: number; headings: number } {
  const allSizes = pages.flatMap((p) => p.items.map((i) => i.fontSize)).sort((a, b) => a - b);
  const bodySize = allSizes.length > 0 ? allSizes[Math.floor(allSizes.length * 0.5)]! : 11;
  const sections: string[] = [];
  let headings = 0;

  pages.forEach((page, pageIdx) => {
    const lines = groupPageItemsIntoLines(page);
    const out: string[] = [];
    if (pageIdx > 0) out.push('---', '');

    let inTable = false;
    for (const line of lines) {
      if (line.joined.length === 0) continue;
      const ratio = line.fontSize / Math.max(1, bodySize);
      if (ratio >= 1.55) {
        if (inTable) { out.push(''); inTable = false; }
        headings += 1;
        out.push(`# ${line.joined}`, '');
      } else if (ratio >= 1.25) {
        if (inTable) { out.push(''); inTable = false; }
        headings += 1;
        out.push(`## ${line.joined}`, '');
      } else if (line.cells.length >= 2) {
        const escapedCells = line.cells.map((c) => c.text.replace(/\|/g, '\\|'));
        if (!inTable) {
          out.push(`| ${escapedCells.join(' | ')} |`);
          out.push(`| ${escapedCells.map(() => '---').join(' | ')} |`);
          inTable = true;
        } else {
          out.push(`| ${escapedCells.join(' | ')} |`);
        }
      } else {
        if (inTable) { out.push(''); inTable = false; }
        out.push(line.joined, '');
      }
    }
    sections.push(out.join('\n').trim());
  });

  const markdown = sections.filter(Boolean).join('\n\n') || '*(No selectable text found in PDF.)*';
  return { markdown: `${markdown}\n`, pages: pages.length, headings };
}

export async function convertPdfToMarkdown(
  pdfBytes: Uint8Array,
  workerSrc: string,
  maxPages = 50
): Promise<{ markdown: string; pages: number; headings: number }> {
  const doc = await loadPdfDocumentLocal(pdfBytes, workerSrc);
  try {
    const pages = await doc.extractPositionedPages(maxPages);
    return buildMarkdownFromPositionedPages(pages);
  } finally {
    await doc.destroy();
  }
}

function colIndexToLetters(idx: number): string {
  let n = idx + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function buildXlsxFromPositionedPages(pages: readonly PositionedPdfPage[]): { bytes: Uint8Array; sheets: number; rows: number } {
  const sheetRows: string[][][] = [];
  let totalRows = 0;

  for (const page of pages) {
    const lines = groupPageItemsIntoLines(page);
    const rows: string[][] = [];
    // Cluster x starts across the page into shared column buckets (24 pt tolerance).
    const allXs = lines.flatMap((l) => l.cells.map((c) => c.x)).sort((a, b) => a - b);
    const colAnchors: number[] = [];
    for (const x of allXs) {
      if (colAnchors.length === 0 || x - colAnchors[colAnchors.length - 1]! > 24) {
        colAnchors.push(x);
      }
    }
    const maxCols = Math.max(1, Math.min(colAnchors.length, 40));

    for (const line of lines) {
      const row = new Array<string>(maxCols).fill('');
      for (const cell of line.cells) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let ci = 0; ci < Math.min(colAnchors.length, maxCols); ci += 1) {
          const d = Math.abs(cell.x - colAnchors[ci]!);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = ci;
          }
        }
        row[bestIdx] = row[bestIdx] ? `${row[bestIdx]} ${cell.text}` : cell.text;
      }
      if (row.some((v) => v.length > 0)) {
        rows.push(row);
        totalRows += 1;
      }
    }
    sheetRows.push(rows.length > 0 ? rows : [['(No selectable text found on page)']]);
  }

  if (sheetRows.length === 0) {
    sheetRows.push([['(Empty PDF)']]);
  }

  const archive: Record<string, Uint8Array> = {};
  const sheetOverrides: string[] = [];
  const wbRelsEntries: string[] = [];
  const wbSheetsEntries: string[] = [];

  sheetRows.forEach((rows, idx) => {
    const num = idx + 1;
    sheetOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
    wbRelsEntries.push(
      `<Relationship Id="rId${num}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${num}.xml"/>`
    );
    wbSheetsEntries.push(`<sheet name="Page_${num}" sheetId="${num}" r:id="rId${num}"/>`);

    const rowXml = rows.map((row, ri) => {
      const rNum = ri + 1;
      const cellXml = row.map((val, ci) => {
        if (val.length === 0) return '';
        const ref = `${colIndexToLetters(ci)}${rNum}`;
        const trimmed = val.trim();
        const numVal = Number(trimmed.replace(/,/g, ''));
        if (/^-?\d{1,3}(?:,\d{3})*(?:\.\d+)?$|^-?\d+(?:\.\d+)?$/.test(trimmed) && Number.isFinite(numVal)) {
          return `<c r="${ref}"><v>${numVal}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(trimmed)}</t></is></c>`;
      }).filter(Boolean).join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    }).join('\n    ');

    archive[`xl/worksheets/sheet${num}.xml`] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    ${rowXml}
  </sheetData>
</worksheet>`);
  });

  archive['[Content_Types].xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  ${sheetOverrides.join('\n  ')}
</Types>`);

  archive['_rels/.rels'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);

  archive['xl/workbook.xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    ${wbSheetsEntries.join('\n    ')}
  </sheets>
</workbook>`);

  archive['xl/_rels/workbook.xml.rels'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelsEntries.join('\n  ')}
</Relationships>`);

  return { bytes: zipSync(archive), sheets: sheetRows.length, rows: totalRows };
}

export async function convertPdfToXlsx(
  pdfBytes: Uint8Array,
  workerSrc: string,
  maxPages = 50
): Promise<{ bytes: Uint8Array; sheets: number; rows: number }> {
  const doc = await loadPdfDocumentLocal(pdfBytes, workerSrc);
  try {
    const pages = await doc.extractPositionedPages(maxPages);
    return buildXlsxFromPositionedPages(pages);
  } finally {
    await doc.destroy();
  }
}

export function buildPptxFromSlidePngs(
  slides: readonly { pngBytes: Uint8Array; widthPx: number; heightPx: number }[]
): { bytes: Uint8Array; slides: number } {
  if (slides.length === 0) {
    throw new Error('No slide images supplied.');
  }
  const slideW = 12_192_000; // 13.333 in (16:9 widescreen EMU)
  const slideH = 6_858_000;  // 7.5 in EMU

  const archive: Record<string, Uint8Array> = {};
  const slideOverrides: string[] = [];
  const presRels: string[] = [];
  const sldIds: string[] = [];

  slides.forEach((slide, idx) => {
    const num = idx + 1;
    const aspect = slide.widthPx / Math.max(1, slide.heightPx);
    const targetAspect = slideW / slideH;
    let cx = slideW;
    let cy = Math.round(slideW / aspect);
    if (aspect < targetAspect) {
      cy = slideH;
      cx = Math.round(slideH * aspect);
    }
    const offX = Math.round((slideW - cx) / 2);
    const offY = Math.round((slideH - cy) / 2);

    archive[`ppt/media/slide${num}.png`] = slide.pngBytes;
    archive[`ppt/slides/slide${num}.xml`] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="2" name="Page ${num}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr><a:xfrm><a:off x="${offX}" y="${offY}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      </p:pic>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sld>`);
    archive[`ppt/slides/_rels/slide${num}.xml.rels`] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/slide${num}.png"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
</Relationships>`);
    slideOverrides.push(
      `<Override PartName="/ppt/slides/slide${num}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    );
    presRels.push(
      `<Relationship Id="rId${num + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${num}.xml"/>`
    );
    sldIds.push(`<p:sldId id="${255 + num}" r:id="rId${num + 2}"/>`);
  });

  archive['[Content_Types].xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  ${slideOverrides.join('\n  ')}
</Types>`);

  archive['_rels/.rels'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`);

  archive['ppt/presentation.xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>${sldIds.join('')}</p:sldIdLst>
  <p:sldSz cx="${slideW}" cy="${slideH}" type="screen16x9"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`);

  archive['ppt/_rels/presentation.xml.rels'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
  ${presRels.join('\n  ')}
</Relationships>`);

  archive['ppt/slideMasters/slideMaster1.xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>`);

  archive['ppt/slideMasters/_rels/slideMaster1.xml.rels'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`);

  archive['ppt/slideLayouts/slideLayout1.xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree></p:cSld>
  <p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>
</p:sldLayout>`);

  archive['ppt/slideLayouts/_rels/slideLayout1.xml.rels'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`);

  archive['ppt/theme/theme1.xml'] = encoder.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Chroniq">
  <a:themeElements>
    <a:clrScheme name="Chroniq">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1E293B"/></a:dk2><a:lt2><a:srgbClr val="F4F4F5"/></a:lt2>
      <a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="38BDF8"/></a:accent2>
      <a:accent3><a:srgbClr val="10B981"/></a:accent3><a:accent4><a:srgbClr val="F59E0B"/></a:accent4>
      <a:accent5><a:srgbClr val="6366F1"/></a:accent5><a:accent6><a:srgbClr val="EC4899"/></a:accent6>
      <a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="6366F1"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="Chroniq"><a:majorFont><a:latin typeface="Calibri"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
    <a:fmtScheme name="Chroniq"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>`);

  return { bytes: zipSync(archive), slides: slides.length };
}

export async function convertPdfToPptx(
  pdfBytes: Uint8Array,
  workerSrc: string,
  maxPages = 30
): Promise<{ bytes: Uint8Array; slides: number }> {
  const doc = await loadPdfDocumentLocal(pdfBytes, workerSrc);
  try {
    const limit = Math.min(doc.numPages, maxPages);
    const slides: { pngBytes: Uint8Array; widthPx: number; heightPx: number }[] = [];
    for (let i = 1; i <= limit; i += 1) {
      const canvas = await doc.renderPageToCanvas(i, 1.5);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas PNG export failed.'))), 'image/png');
      });
      slides.push({
        pngBytes: new Uint8Array(await blob.arrayBuffer()),
        widthPx: canvas.width,
        heightPx: canvas.height
      });
    }
    return buildPptxFromSlidePngs(slides);
  } finally {
    await doc.destroy();
  }
}

function unescapeXml(raw: string): string {
  return raw
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

function extractTagTexts(xml: string, localName: string): string[] {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${localName}>`, 'g');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1] ?? '');
  }
  return out;
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`);
  const m = re.exec(tag);
  return m?.[1] ?? null;
}

function isEmbeddableImage(name: string): 'png' | 'jpg' | null {
  const low = name.toLowerCase();
  if (low.endsWith('.png')) return 'png';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'jpg';
  return null;
}

async function embedImageIfSupported(doc: PDFDocument, data: Uint8Array, name: string) {
  const kind = isEmbeddableImage(name);
  if (kind === null) return null;
  try {
    return kind === 'png' ? await doc.embedPng(data) : await doc.embedJpg(data);
  } catch {
    return null;
  }
}

export async function convertDocxToPdf(
  docxBytes: Uint8Array
): Promise<{ bytes: Uint8Array; paragraphs: number; images: number }> {
  const entries = safeUnzipOffice(docxBytes);
  const docEntry = entries['word/document.xml'];
  if (docEntry === undefined) {
    throw new Error('Not a valid .docx archive (missing word/document.xml).');
  }
  const xml = decoder.decode(docEntry);
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const [pageW, pageH] = PageSizes.A4;
  const margin = 48;
  const maxWidth = pageW - margin * 2;
  let page: PDFPage = doc.addPage([pageW, pageH]);
  let y = pageH - margin;
  let paragraphs = 0;

  const ensureSpace = (needed: number): void => {
    if (y - needed < margin) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
  };

  // Walk paragraphs and simple tables cleanly via regex tokenizer (works identically in Node + Workers + Browser).
  const pBlocks = extractTagTexts(xml, 'p');
  for (const pInner of pBlocks) {
    const runs = extractTagTexts(pInner, 't').map(unescapeXml).join('').trim();
    const hasBreak = /<w:br\b[^>]*w:type=["']page["']/.test(pInner);
    if (hasBreak) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
    if (runs.length === 0) {
      y -= 8;
      continue;
    }
    paragraphs += 1;
    const isH1 = /w:pStyle[^>]*w:val=["']Heading1["']/i.test(pInner);
    const isH2 = !isH1 && /w:pStyle[^>]*w:val=["']Heading[23]["']/i.test(pInner);
    const isBold = isH1 || isH2 || /<w:b\b/.test(pInner);
    const size = isH1 ? 18 : isH2 ? 14 : 11;
    const useFont = isBold ? bold : font;
    const lineHeight = size * 1.42;

    if (isH1 || isH2) y -= 6;
    for (const line of wrapText(runs, useFont, size, maxWidth)) {
      ensureSpace(lineHeight);
      page.drawText(line, { x: margin, y: y - size, size, font: useFont, color: rgb(0.08, 0.1, 0.16) });
      y -= lineHeight;
    }
    y -= isH1 ? 6 : 4;
  }

  let images = 0;
  for (const [name, data] of Object.entries(entries)) {
    if (!name.startsWith('word/media/')) continue;
    const embedded = await embedImageIfSupported(doc, data, name);
    if (embedded === null) continue;
    images += 1;
    const scale = Math.min(maxWidth / embedded.width, 320 / embedded.height, 1);
    const iw = embedded.width * scale;
    const ih = embedded.height * scale;
    ensureSpace(ih + 12);
    page.drawImage(embedded, { x: margin, y: y - ih, width: iw, height: ih });
    y -= ih + 12;
  }

  if (paragraphs === 0 && images === 0) {
    page.drawText('(No readable text or PNG/JPEG media found inside DOCX.)', { x: margin, y: pageH - margin - 12, size: 11, font, color: rgb(0.25, 0.25, 0.3) });
  }

  return { bytes: await doc.save({ useObjectStreams: true }), paragraphs, images };
}

export async function convertPptxToPdf(
  pptxBytes: Uint8Array
): Promise<{ bytes: Uint8Array; slides: number; images: number }> {
  const entries = safeUnzipOffice(pptxBytes);
  const slideNames = Object.keys(entries)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(/slide(\d+)\.xml$/i.exec(a)?.[1] ?? 0);
      const nb = Number(/slide(\d+)\.xml$/i.exec(b)?.[1] ?? 0);
      return na - nb;
    });
  if (slideNames.length === 0) {
    throw new Error('Not a valid .pptx archive (no ppt/slides/slide*.xml found).');
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const slideW = 960; // 16:9 landscape
  const slideH = 540;
  let totalImages = 0;

  for (let i = 0; i < slideNames.length; i += 1) {
    const sName = slideNames[i]!;
    const xml = decoder.decode(entries[sName]!);
    const page = doc.addPage([slideW, slideH]);
    page.drawRectangle({ x: 0, y: 0, width: slideW, height: slideH, color: rgb(1, 1, 1) });

    // Extract referenced slide images via .rels if present.
    const relsPath = sName.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    const relsEntry = entries[relsPath];
    const imageTargets: string[] = [];
    if (relsEntry !== undefined) {
      const relXml = decoder.decode(relsEntry);
      const relMatches = relXml.match(/<Relationship\b[^>]*\/?>/gi) ?? [];
      for (const tag of relMatches) {
        const type = getAttr(tag, 'Type') ?? '';
        const target = getAttr(tag, 'Target') ?? '';
        if (type.includes('/image') && target.length > 0 && !/^https?:/i.test(target)) {
          const normalized = target.replace(/^(\.\.\/)+/, 'ppt/').replace(/^\/+/, '');
          if (entries[normalized] !== undefined) imageTargets.push(normalized);
        }
      }
    }

    const paragraphs = extractTagTexts(xml, 'p')
      .map((pXml) => extractTagTexts(pXml, 't').map(unescapeXml).join('').trim())
      .filter((s) => s.length > 0);

    // If slide has an image and no text (e.g. full-bleed rendered slide), draw it full-frame.
    if (paragraphs.length === 0 && imageTargets.length > 0) {
      const imgKey = imageTargets[0]!;
      const img = await embedImageIfSupported(doc, entries[imgKey]!, imgKey);
      if (img !== null) {
        totalImages += 1;
        const scale = Math.min(slideW / img.width, slideH / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        page.drawImage(img, { x: (slideW - w) / 2, y: (slideH - h) / 2, width: w, height: h });
        continue;
      }
    }

    const margin = 48;
    const textMaxW = imageTargets.length > 0 ? slideW * 0.56 : slideW - margin * 2;
    let y = slideH - margin;
    paragraphs.forEach((txt, pIdx) => {
      const isTitle = pIdx === 0;
      const size = isTitle ? 24 : 14;
      const f = isTitle ? bold : font;
      const lh = size * 1.4;
      for (const line of wrapText(txt, f, size, textMaxW)) {
        if (y - lh < margin) break;
        page.drawText(line, { x: margin, y: y - size, size, font: f, color: rgb(0.08, 0.1, 0.16) });
        y -= lh;
      }
      y -= isTitle ? 12 : 6;
    });

    if (imageTargets.length > 0) {
      const imgKey = imageTargets[0]!;
      const img = await embedImageIfSupported(doc, entries[imgKey]!, imgKey);
      if (img !== null) {
        totalImages += 1;
        const boxX = slideW * 0.62;
        const boxW = slideW - boxX - margin;
        const boxH = slideH - margin * 2;
        const scale = Math.min(boxW / img.width, boxH / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        page.drawImage(img, { x: boxX + (boxW - w) / 2, y: (slideH - h) / 2, width: w, height: h });
      }
    }

    page.drawText(`${i + 1} / ${slideNames.length}`, { x: slideW - 76, y: 20, size: 10, font, color: rgb(0.45, 0.48, 0.55) });
  }

  return { bytes: await doc.save({ useObjectStreams: true }), slides: slideNames.length, images: totalImages };
}

function colLettersToIndex(ref: string): number {
  const letters = /^[A-Z]+/i.exec(ref)?.[0]?.toUpperCase() ?? 'A';
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

export async function convertXlsxToPdf(
  xlsxBytes: Uint8Array
): Promise<{ bytes: Uint8Array; sheets: number; rows: number }> {
  const entries = safeUnzipOffice(xlsxBytes);
  const sheetPaths = Object.keys(entries)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = Number(/sheet(\d+)\.xml$/i.exec(a)?.[1] ?? 0);
      const nb = Number(/sheet(\d+)\.xml$/i.exec(b)?.[1] ?? 0);
      return na - nb;
    });
  if (sheetPaths.length === 0) {
    throw new Error('Not a valid .xlsx archive (no xl/worksheets/sheet*.xml found).');
  }

  // Load shared strings if present.
  const sharedStrings: string[] = [];
  const ssEntry = entries['xl/sharedStrings.xml'];
  if (ssEntry !== undefined) {
    const ssXml = decoder.decode(ssEntry);
    for (const si of extractTagTexts(ssXml, 'si')) {
      sharedStrings.push(extractTagTexts(si, 't').map(unescapeXml).join(''));
    }
  }

  // Optional sheet tab names from workbook.xml
  const wbEntry = entries['xl/workbook.xml'];
  const sheetTitles: string[] = [];
  if (wbEntry !== undefined) {
    const wbXml = decoder.decode(wbEntry);
    const matches = wbXml.match(/<(?:\w+:)?sheet\b[^>]*\/?>/gi) ?? [];
    for (const tag of matches) {
      sheetTitles.push(unescapeXml(getAttr(tag, 'name') ?? `Sheet ${sheetTitles.length + 1}`));
    }
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const [portW, portH] = PageSizes.A4;
  const pageW = portH; // Landscape A4 for tables
  const pageH = portW;
  const margin = 36;
  const usableW = pageW - margin * 2;
  let totalRows = 0;

  sheetPaths.forEach((sPath, sIdx) => {
    const xml = decoder.decode(entries[sPath]!);
    const rows: string[][] = [];
    let maxCols = 0;

    const rowMatches = xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/gi) ?? [];
    for (const rowXml of rowMatches.slice(0, 500)) {
      const cells: string[] = [];
      const cellMatches = rowXml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/gi) ?? [];
      for (const cXml of cellMatches) {
        const openTag = /^<c\b[^>]*>/.exec(cXml)?.[0] ?? cXml;
        const ref = getAttr(openTag, 'r') ?? 'A1';
        const cIdx = colLettersToIndex(ref);
        if (cIdx >= 20) continue;
        const cellType = getAttr(openTag, 't') ?? '';
        let val = '';
        if (cellType === 'inlineStr') {
          val = extractTagTexts(cXml, 't').map(unescapeXml).join('');
        } else if (cellType === 's') {
          const vStr = extractTagTexts(cXml, 'v')[0] ?? '';
          val = sharedStrings[Number(vStr)] ?? '';
        } else if (cellType === 'b') {
          val = (extractTagTexts(cXml, 'v')[0] ?? '0') === '1' ? 'TRUE' : 'FALSE';
        } else {
          val = unescapeXml(extractTagTexts(cXml, 'v')[0] ?? extractTagTexts(cXml, 't')[0] ?? '');
        }
        cells[cIdx] = val;
        maxCols = Math.max(maxCols, cIdx + 1);
      }
      if (cells.length > 0) {
        rows.push(cells);
        totalRows += 1;
      }
    }

    const colCount = Math.max(1, Math.min(maxCols, 20));
    const colW = usableW / colCount;
    const rowH = 18;
    const fontSize = Math.max(6.5, Math.min(9.5, colW / 9.5));

    const startNewPage = (titleSuffix = ''): { page: PDFPage; y: number } => {
      const p = doc.addPage([pageW, pageH]);
      const title = `${sanitizeWinAnsi(sheetTitles[sIdx] ?? `Sheet ${sIdx + 1}`)}${titleSuffix}`;
      p.drawText(title, { x: margin, y: pageH - margin - 12, size: 12, font: bold, color: rgb(0.08, 0.1, 0.16) });
      return { page: p, y: pageH - margin - 26 };
    };

    let { page, y } = startNewPage();
    rows.forEach((row, ri) => {
      if (y - rowH < margin) {
        ({ page, y } = startNewPage(' (cont.)'));
      }
      const isHeader = ri === 0;
      if (isHeader) {
        page.drawRectangle({ x: margin, y: y - rowH, width: usableW, height: rowH, color: rgb(0.92, 0.94, 0.97) });
      }
      for (let ci = 0; ci < colCount; ci += 1) {
        const x = margin + ci * colW;
        page.drawRectangle({ x, y: y - rowH, width: colW, height: rowH, borderColor: rgb(0.82, 0.84, 0.88), borderWidth: 0.5 });
        const rawText = sanitizeWinAnsi(row[ci] ?? '');
        const useFont = isHeader ? bold : font;
        let clipped = rawText;
        while (clipped.length > 0 && useFont.widthOfTextAtSize(clipped, fontSize) > colW - 6) {
          clipped = clipped.slice(0, -1);
        }
        if (clipped.length > 0) {
          page.drawText(clipped, { x: x + 3, y: y - rowH + 5, size: fontSize, font: useFont, color: rgb(0.1, 0.12, 0.18) });
        }
      }
      y -= rowH;
    });

    if (rows.length === 0) {
      page.drawText('(Sheet has no cached values.)', { x: margin, y: y - 16, size: 10, font, color: rgb(0.4, 0.42, 0.48) });
    }
  });

  return { bytes: await doc.save({ useObjectStreams: true }), sheets: sheetPaths.length, rows: totalRows };
}
