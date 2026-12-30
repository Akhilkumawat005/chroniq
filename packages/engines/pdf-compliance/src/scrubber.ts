import { Unzip, UnzipInflate, zipSync, type Unzipped } from 'fflate';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, PDFStream } from 'pdf-lib';
import { MAX_DECOMPRESSED_BYTES } from '@workbench/core';

export interface ImageScrubResult {
  readonly bytes: Uint8Array;
  readonly format: 'jpeg' | 'png' | 'unsupported';
  readonly findings: readonly string[];
  readonly removedBytes: number;
  readonly trailingBytesRemoved: number;
}

/**
 * Strips EXIF/GPS/XMP/MakerNotes/IPTC/comments/MPF secondary images AND trailing bytes
 * past JPEG EOI (FF D9) without lossy pixel re-encoding.
 */
export function scrubJpegForensics(input: Uint8Array): ImageScrubResult {
  if (input.byteLength < 4 || input[0] !== 0xff || input[1] !== 0xd8) {
    return { bytes: input, format: 'unsupported', findings: [], removedBytes: 0, trailingBytesRemoved: 0 };
  }

  const out: Uint8Array[] = [input.subarray(0, 2)];
  const findings: string[] = [];
  let offset = 2;
  let trailingBytesRemoved = 0;

  while (offset < input.byteLength) {
    if (input[offset] !== 0xff) break;
    let markerPos = offset + 1;
    while (markerPos < input.byteLength && input[markerPos] === 0xff) {
      markerPos += 1;
    }
    const marker = input[markerPos];
    if (marker === undefined) break;

    // SOS (Start of Scan) — skip SOS header, then scan forward through entropy stream honoring
    // byte stuffing (FF 00) and restart markers (FF D0-D7) to stop at the FIRST real EOI (FF D9).
    if (marker === 0xda) {
      let scanStart = markerPos + 1;
      if (markerPos + 2 < input.byteLength) {
        const sosHeaderLen = ((input[markerPos + 1] ?? 0) << 8) | (input[markerPos + 2] ?? 0);
        if (sosHeaderLen >= 2 && markerPos + 1 + sosHeaderLen <= input.byteLength) {
          scanStart = markerPos + 1 + sosHeaderLen;
        }
      }
      let eoiPos = -1;
      for (let i = scanStart; i < input.byteLength - 1; i += 1) {
        if (input[i] !== 0xff) continue;
        while (i + 1 < input.byteLength && input[i + 1] === 0xff) {
          i += 1;
        }
        const next = input[i + 1];
        if (next === undefined) break;
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
          i += 1;
          continue;
        }
        if (next === 0xd9) {
          eoiPos = i + 2;
          break;
        }
      }
      if (eoiPos !== -1) {
        out.push(input.subarray(offset, eoiPos));
        trailingBytesRemoved = input.byteLength - eoiPos;
        if (trailingBytesRemoved > 0) {
          findings.push(`Stripped ${trailingBytesRemoved} trailing byte(s) after JPEG EOI (FF D9).`);
        }
      } else {
        out.push(input.subarray(offset));
      }
      offset = input.byteLength;
      break;
    }

    if (marker === 0xd9) {
      out.push(input.subarray(offset, markerPos + 1));
      trailingBytesRemoved = input.byteLength - (markerPos + 1);
      if (trailingBytesRemoved > 0) {
        findings.push(`Stripped ${trailingBytesRemoved} trailing byte(s) after JPEG EOI (FF D9).`);
      }
      break;
    }

    // Standalone markers without length field (RST0-RST7, TEM).
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(input.subarray(offset, markerPos + 1));
      offset = markerPos + 1;
      continue;
    }

    if (markerPos + 2 >= input.byteLength) break;
    const segLen = ((input[markerPos + 1] ?? 0) << 8) | (input[markerPos + 2] ?? 0);
    if (segLen < 2 || markerPos + 1 + segLen > input.byteLength) break;
    const segEnd = markerPos + 1 + segLen;
    const segData = input.subarray(markerPos + 3, segEnd);

    // APP1 (EXIF/GPS/XMP), APP2 MPF/FPXR, APP13 (IPTC/Photoshop), APP12 (Ducky), COM (0xFE)
    const headerAscii = new TextDecoder('latin1').decode(segData.subarray(0, 16));
    if (marker === 0xe1) {
      if (headerAscii.startsWith('Exif')) findings.push('Stripped APP1 EXIF / GPS / MakerNotes / thumbnail block.');
      else if (headerAscii.includes('http://') || headerAscii.includes('ns.adobe.com') || headerAscii.includes('xmp')) {
        findings.push('Stripped APP1 XMP metadata packet.');
      } else {
        findings.push('Stripped APP1 auxiliary metadata segment.');
      }
      offset = segEnd;
      continue;
    }
    if (marker === 0xe2 && headerAscii.startsWith('MPF')) {
      findings.push('Stripped APP2 MPF secondary image descriptor.');
      offset = segEnd;
      continue;
    }
    if (marker === 0xed || marker === 0xec || marker === 0xfe) {
      findings.push(`Stripped marker 0xFF${marker.toString(16).toUpperCase()} metadata/comment segment.`);
      offset = segEnd;
      continue;
    }

    out.push(input.subarray(offset, segEnd));
    offset = segEnd;
  }

  const totalLen = out.reduce((acc, chunk) => acc + chunk.byteLength, 0);
  const cleaned = new Uint8Array(totalLen);
  let pos = 0;
  for (const chunk of out) {
    cleaned.set(chunk, pos);
    pos += chunk.byteLength;
  }

  return {
    bytes: cleaned,
    format: 'jpeg',
    findings,
    removedBytes: Math.max(0, input.byteLength - cleaned.byteLength),
    trailingBytesRemoved
  };
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const STRIP_PNG_CHUNKS = new Set(['tEXt', 'zTXt', 'iTXt', 'eXIf', 'tIME']);

/**
 * Removes metadata chunks (tEXt, zTXt, iTXt, eXIf, tIME) from PNG while leaving pixels lossless.
 */
export function scrubPngForensics(input: Uint8Array): ImageScrubResult {
  if (input.byteLength < 8 || !PNG_SIG.every((b, idx) => input[idx] === b)) {
    return { bytes: input, format: 'unsupported', findings: [], removedBytes: 0, trailingBytesRemoved: 0 };
  }

  const chunks: Uint8Array[] = [input.subarray(0, 8)];
  const findings: string[] = [];
  let offset = 8;
  let trailingBytesRemoved = 0;

  while (offset + 12 <= input.byteLength) {
    const view = new DataView(input.buffer, input.byteOffset + offset, 4);
    const len = view.getUint32(0, false);
    const totalChunkLen = 12 + len;
    if (offset + totalChunkLen > input.byteLength) break;

    const type = new TextDecoder('ascii').decode(input.subarray(offset + 4, offset + 8));
    if (STRIP_PNG_CHUNKS.has(type)) {
      findings.push(`Stripped PNG ${type} metadata chunk (${len} B).`);
    } else {
      chunks.push(input.subarray(offset, offset + totalChunkLen));
    }
    offset += totalChunkLen;
    if (type === 'IEND') {
      trailingBytesRemoved = input.byteLength - offset;
      if (trailingBytesRemoved > 0) {
        findings.push(`Stripped ${trailingBytesRemoved} trailing byte(s) after PNG IEND.`);
      }
      break;
    }
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const cleaned = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    cleaned.set(c, pos);
    pos += c.byteLength;
  }

  return {
    bytes: cleaned,
    format: 'png',
    findings,
    removedBytes: Math.max(0, input.byteLength - cleaned.byteLength),
    trailingBytesRemoved
  };
}

export function scrubImageForensics(input: Uint8Array): ImageScrubResult {
  if (input.byteLength >= 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) {
    return scrubJpegForensics(input);
  }
  if (input.byteLength >= 8 && PNG_SIG.every((b, idx) => input[idx] === b)) {
    return scrubPngForensics(input);
  }
  return { bytes: input, format: 'unsupported', findings: [], removedBytes: 0, trailingBytesRemoved: 0 };
}

export interface PdfForensicReport {
  readonly eofRevisionCount: number;
  readonly hasInfoDict: boolean;
  readonly hasXmpPacket: boolean;
  readonly infoXmpMismatchSuspected: boolean;
  readonly hasJavaScript: boolean;
  readonly externalUriCount: number;
  readonly hasLaunchAction: boolean;
  readonly hasSubmitForm: boolean;
  readonly isEncrypted: boolean;
  readonly findings: readonly string[];
}

/**
 * Inventories PDF forensic risk indicators (revisions, Info/XMP mismatch, JS, external URIs).
 */
export function inspectPdfForensics(pdfBytes: Uint8Array): PdfForensicReport {
  const latin = new TextDecoder('latin1').decode(pdfBytes);
  const eofRevisionCount = (latin.match(/%%EOF/g) ?? []).length;
  const hasInfoDict = /\/Info\s+\d+\s+\d+\s+R/.test(latin) || /\/Author\s*\(|\/Creator\s*\(|\/Producer\s*\(/.test(latin);
  const hasXmpPacket = /<x:xmpmeta|\/Metadata\s+\d+\s+\d+\s+R/.test(latin);
  const hasJavaScript = /\/JavaScript\b|\/JS\s*[<(]/.test(latin);
  const externalUriMatches = latin.match(/\/URI\s*\(\s*https?:\/\//gi) ?? [];
  const hasLaunchAction = /\/Launch\b/.test(latin);
  const hasSubmitForm = /\/SubmitForm\b/.test(latin);
  const isEncrypted = /\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</.test(latin);

  const infoXmpMismatchSuspected = hasInfoDict && hasXmpPacket;
  const findings: string[] = [];
  if (eofRevisionCount > 1) {
    findings.push(`Incremental update history detected (${eofRevisionCount} %%EOF markers).`);
  }
  if (infoXmpMismatchSuspected) {
    findings.push('Both /Info dictionary and XMP metadata present — verify/strip for consistency.');
  }
  if (hasJavaScript) findings.push('Embedded /JavaScript action detected.');
  if (externalUriMatches.length > 0) findings.push(`${externalUriMatches.length} external /URI callback(s) found.`);
  if (hasLaunchAction) findings.push('External /Launch action detected.');
  if (hasSubmitForm) findings.push('Form exfiltration /SubmitForm action detected.');
  if (isEncrypted) findings.push('Document contains /Encrypt dictionary.');

  return {
    eofRevisionCount,
    hasInfoDict,
    hasXmpPacket,
    infoXmpMismatchSuspected,
    hasJavaScript,
    externalUriCount: externalUriMatches.length,
    hasLaunchAction,
    hasSubmitForm,
    isEncrypted,
    findings
  };
}

export interface OoxmlScrubResult {
  readonly bytes: Uint8Array;
  readonly skipped: boolean;
  readonly findings: readonly string[];
  readonly strippedEntries: readonly string[];
  readonly externalLinksNeutralized: number;
  readonly mediaFilesScrubbed: number;
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const;

const MINIMAL_CORE_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"></cp:coreProperties>';

const FORBIDDEN_ZIP_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isUnsafeZipPath(name: string): boolean {
  if (name.length === 0 || name.startsWith('/') || name.startsWith('\\') || name.includes('\\') || name.includes('\0')) {
    return true;
  }
  return name.split('/').some((seg) => seg === '..' || FORBIDDEN_ZIP_KEYS.has(seg));
}

function safeStreamingUnzip(
  archiveBytes: Uint8Array,
  maxTotalBytes: number,
  maxEntries = 10_000
): Unzipped {
  const result: Unzipped = Object.create(null) as Unzipped;
  const maxRatio = 250;
  let actualTotal = 0;
  let entryCount = 0;
  let streamError: Error | null = null;

  const unzipper = new Unzip();
  unzipper.register(UnzipInflate);
  unzipper.onfile = (file) => {
    if (streamError !== null) return;
    if (isUnsafeZipPath(file.name)) {
      streamError = new Error(`OOXML entry path rejected by security guard: "${file.name}".`);
      return;
    }
    entryCount += 1;
    if (entryCount > maxEntries) {
      streamError = new Error(`OOXML archive exceeded maximum entry limit (${maxEntries}).`);
      return;
    }
    const declared = file.originalSize ?? 0;
    if (declared < 0 || declared > maxTotalBytes) {
      streamError = new Error(`OOXML entry "${file.name}" exceeds ${Math.round(maxTotalBytes / (1024 * 1024))} MB RAM guard.`);
      return;
    }
    if (declared > 65_536 && archiveBytes.byteLength > 0 && declared / archiveBytes.byteLength > maxRatio) {
      streamError = new Error(`OOXML entry "${file.name}" triggered declared ZIP-bomb expansion ratio guard (>${maxRatio}x).`);
      return;
    }
    const chunks: Uint8Array[] = [];
    let entryBytes = 0;
    file.ondata = (err, data, final) => {
      if (streamError !== null) return;
      if (err !== null) {
        streamError = err;
        return;
      }
      entryBytes += data.byteLength;
      actualTotal += data.byteLength;
      if (actualTotal > maxTotalBytes) {
        chunks.length = 0;
        streamError = new Error(`OOXML inflated payload exceeded ${Math.round(maxTotalBytes / (1024 * 1024))} MB RAM guard at "${file.name}".`);
        return;
      }
      if (actualTotal > 65_536 && archiveBytes.byteLength > 0 && actualTotal / archiveBytes.byteLength > maxRatio) {
        chunks.length = 0;
        streamError = new Error(`OOXML entry "${file.name}" triggered ZIP-bomb expansion ratio guard (>${maxRatio}x).`);
        return;
      }
      chunks.push(data);
      if (final) {
        const merged = new Uint8Array(entryBytes);
        let pos = 0;
        for (let i = 0; i < chunks.length; i += 1) {
          const chunk = chunks[i]!;
          merged.set(chunk, pos);
          pos += chunk.byteLength;
          chunks[i] = new Uint8Array(0);
        }
        chunks.length = 0;
        result[file.name] = merged;
      }
    };
    file.start();
  };

  const sliceSize = 65_536;
  try {
    for (let offset = 0; offset < archiveBytes.byteLength; offset += sliceSize) {
      const end = Math.min(offset + sliceSize, archiveBytes.byteLength);
      unzipper.push(archiveBytes.subarray(offset, end), end >= archiveBytes.byteLength);
      if (streamError !== null) throw streamError;
    }
    if (archiveBytes.byteLength === 0) unzipper.push(archiveBytes, true);
  } catch (err) {
    if (streamError !== null) throw streamError;
    throw new Error(`Corrupt OOXML ZIP stream: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (streamError !== null) throw streamError;
  return result;
}

export interface PdfDeepScrubResult {
  readonly bytes: Uint8Array;
  readonly removedActions: readonly string[];
  readonly strippedInfoFields: boolean;
  readonly strippedXmp: boolean;
}

/**
 * Deeply scrubs PDF /Info (all keys, including custom keys), Catalog/page/XObject XMP /Metadata,
 * /PieceInfo, /Names/JavaScript, /Names/EmbeddedFiles, /AF, /OpenAction, /AA (Catalog/pages/AcroForm/Annots),
 * and dangerous annotation /A actions, then saves a fresh object-stream PDF.
 * Pair with repairPdfWithQpdf() in Zone B to collapse incremental update history (%%EOF -> 1).
 */
export async function scrubPdfDeep(pdfBytes: Uint8Array): Promise<PdfDeepScrubResult> {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const removedActions: string[] = [];
  let strippedXmp = false;
  let strippedInfoFields = false;

  // Delete ALL /Info dictionary entries (including custom keys like /Company).
  const infoRef = doc.context.trailerInfo.Info;
  if (infoRef !== undefined) {
    const infoDict = doc.context.lookupMaybe(infoRef, PDFDict);
    if (infoDict !== undefined) {
      for (const key of infoDict.keys()) {
        infoDict.delete(key);
        strippedInfoFields = true;
      }
    }
    delete doc.context.trailerInfo.Info;
    strippedInfoFields = true;
  }

  const stripDictKeys = (dict: PDFDict, label: string, keys: readonly string[]): void => {
    for (const k of keys) {
      const name = PDFName.of(k);
      if (!dict.has(name)) continue;
      dict.delete(name);
      if (k === 'Metadata') strippedXmp = true;
      else removedActions.push(`${label} /${k}`);
    }
  };

  const catalog = doc.catalog;
  stripDictKeys(catalog, 'Catalog', ['Metadata', 'OpenAction', 'AA', 'PieceInfo', 'AF']);

  const namesDict = catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
  if (namesDict !== undefined) {
    stripDictKeys(namesDict, 'Catalog /Names', ['JavaScript', 'EmbeddedFiles']);
  }

  const acroForm = catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (acroForm !== undefined) {
    stripDictKeys(acroForm, 'AcroForm', ['AA']);
    const fields = acroForm.lookupMaybe(PDFName.of('Fields'), PDFArray);
    if (fields !== undefined) {
      for (let fi = 0; fi < fields.size(); fi += 1) {
        const fd = doc.context.lookupMaybe(fields.get(fi), PDFDict);
        if (fd !== undefined) stripDictKeys(fd, `Field[${fi}]`, ['AA', 'A']);
      }
    }
  }

  const DANGEROUS_ACTIONS = new Set(['/JavaScript', '/Launch', '/SubmitForm', '/URI', '/ImportData', '/RichMediaExecute']);
  for (let i = 0; i < doc.getPageCount(); i += 1) {
    const page = doc.getPage(i);
    stripDictKeys(page.node, `Page ${i + 1}`, ['Metadata', 'AA', 'PieceInfo']);

    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (annots !== undefined) {
      for (let ai = 0; ai < annots.size(); ai += 1) {
        const ad = doc.context.lookupMaybe(annots.get(ai), PDFDict);
        if (ad === undefined) continue;
        stripDictKeys(ad, `Page ${i + 1} Annot[${ai}]`, ['AA', 'Metadata']);
        const actionDict = ad.lookupMaybe(PDFName.of('A'), PDFDict);
        if (actionDict !== undefined) {
          const s = actionDict.get(PDFName.of('S'))?.toString() ?? '';
          if (DANGEROUS_ACTIONS.has(s) || actionDict.has(PDFName.of('JS'))) {
            ad.delete(PDFName.of('A'));
            removedActions.push(`Page ${i + 1} Annot[${ai}] /A (${s || 'JS'})`);
          }
        }
      }
    }

    const resources = page.node.lookupMaybe(PDFName.of('Resources'), PDFDict);
    const xobjects = resources?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    if (xobjects !== undefined) {
      for (const xKey of xobjects.keys()) {
        const xo = xobjects.get(xKey);
        const resolved = xo instanceof PDFRef ? doc.context.lookup(xo) : xo;
        const xDict = resolved instanceof PDFStream
          ? resolved.dict
          : resolved instanceof PDFDict
            ? resolved
            : undefined;
        if (xDict !== undefined && xDict.has(PDFName.of('Metadata'))) {
          xDict.delete(PDFName.of('Metadata'));
          strippedXmp = true;
        }
      }
    }
  }

  const out = await doc.save({ useObjectStreams: true });
  return { bytes: out, removedActions, strippedInfoFields, strippedXmp };
}

/**
 * Deep Forensic OOXML Scrubber: strips docProps, thumbnails, comments, tracked changes,
 * rsids, pivot caches, external canary relationships, and embedded image EXIF/GPS/XMP.
 */
export function scrubOoxmlForensics(input: Uint8Array, maxDecompressedBytes = MAX_DECOMPRESSED_BYTES): OoxmlScrubResult {
  if (input.byteLength >= 8 && OLE2_MAGIC.every((b, i) => input[i] === b)) {
    return {
      bytes: input,
      skipped: true,
      findings: ['Encrypted OLE2 Office container skipped safely.'],
      strippedEntries: [],
      externalLinksNeutralized: 0,
      mediaFilesScrubbed: 0
    };
  }

  const entries = safeStreamingUnzip(input, maxDecompressedBytes);

  if (Object.keys(entries).some((k) => k.toLowerCase().startsWith('_xmlsignatures/'))) {
    return {
      bytes: input,
      skipped: true,
      findings: ['Digitally signed OOXML package (_xmlsignatures/) skipped to preserve signature.'],
      strippedEntries: [],
      externalLinksNeutralized: 0,
      mediaFilesScrubbed: 0
    };
  }

  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const out: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>;
  const strippedEntries: string[] = [];
  const findings: string[] = [];
  let externalLinksNeutralized = 0;
  let mediaFilesScrubbed = 0;

  for (const [name, data] of Object.entries(entries)) {
    const lower = name.toLowerCase();

    if (lower === 'docprops/core.xml') {
      out[name] = encoder.encode(MINIMAL_CORE_XML);
      findings.push('Cleared docProps/core.xml author/title/revision metadata.');
      continue;
    }
    if (
      lower === 'docprops/app.xml' ||
      lower === 'docprops/custom.xml' ||
      lower.startsWith('docprops/thumbnail.') ||
      lower.startsWith('word/comments') ||
      lower.startsWith('ppt/comments/') ||
      lower.startsWith('xl/comments') ||
      lower.startsWith('xl/threadedcomments/') ||
      lower.startsWith('xl/pivotcache/')
    ) {
      strippedEntries.push(name);
      findings.push(`Removed forensic artifact: ${name}`);
      continue;
    }

    if (lower.endsWith('.rels')) {
      const xml = decoder.decode(data);
      const patched = xml.replace(
        /<Relationship\b[^>]*\bTargetMode\s*=\s*(?:"External"|'External')[^>]*?(?:\/>|>[\s\S]*?<\/Relationship>)/gi,
        () => {
          externalLinksNeutralized += 1;
          return '';
        }
      );
      if (patched !== xml) {
        findings.push(`Neutralized external relationship canary URL(s) in ${name}.`);
      }
      out[name] = encoder.encode(patched);
      continue;
    }

    if (lower.endsWith('.xml')) {
      let xml = decoder.decode(data);
      const orig = xml;
      // Strip OOXML revision identifiers (rsids) and tracked deletion elements while unwrapping insertions.
      xml = xml.replace(/\s+w:rsid[A-Za-z]*="[0-9A-Fa-f]+"/g, '');
      xml = xml.replace(/<w:rsids[\s\S]*?<\/w:rsids>/g, '');
      xml = xml.replace(/<w:del\b[\s\S]*?<\/w:del>/g, '');
      xml = xml.replace(/<\/?w:ins\b[^>]*>/g, '');
      if (xml !== orig) {
        findings.push(`Scrubbed tracked changes / rsids from ${name}.`);
      }
      out[name] = encoder.encode(xml);
      continue;
    }

    if (
      lower.startsWith('word/media/') ||
      lower.startsWith('ppt/media/') ||
      lower.startsWith('xl/media/')
    ) {
      const scrubbed = scrubImageForensics(data);
      if (scrubbed.removedBytes > 0) {
        mediaFilesScrubbed += 1;
        findings.push(`Scrubbed ${scrubbed.removedBytes} B metadata from embedded ${name}.`);
      }
      out[name] = scrubbed.bytes;
      continue;
    }

    out[name] = data;
  }

  return {
    bytes: zipSync(out, { level: 6 }),
    skipped: false,
    findings,
    strippedEntries,
    externalLinksNeutralized,
    mediaFilesScrubbed
  };
}
