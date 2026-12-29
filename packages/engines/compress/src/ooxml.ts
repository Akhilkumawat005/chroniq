import { zipSync, type Unzipped } from 'fflate';
import {
  assertUnzippedTotalBytes,
  enforceMonotonicNoBloat,
  hasOoxmlSignatures,
  isOle2Encrypted,
  safeUnzip
} from './guards.ts';
import type { GuardTrigger } from '@workbench/core';

export type MediaOptimizerFn = (
  bytes: Uint8Array,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  entryName: string
) => Promise<Uint8Array>;

export interface OoxmlCompressResult {
  readonly bytes: Uint8Array;
  readonly guardTriggered?: GuardTrigger | undefined;
  readonly mediaEntriesFound: number;
  readonly mediaEntriesOptimized: number;
  readonly formulasPreserved: number;
  readonly warnings: readonly string[];
  readonly totalDecompressedBytes: number;
}

function mediaMimeFromPath(name: string): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const lower = name.toLowerCase();
  const isMediaFolder =
    lower.startsWith('word/media/') ||
    lower.startsWith('ppt/media/') ||
    lower.startsWith('xl/media/');
  if (!isMediaFolder) return null;
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

function countExcelFormulas(entries: Unzipped): number {
  let count = 0;
  const decoder = new TextDecoder('utf-8', { fatal: false });
  for (const [name, data] of Object.entries(entries)) {
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) continue;
    const xml = decoder.decode(data);
    const matches = xml.match(/<f(?:\s[^>]*)?>[\s\S]*?<\/f>/g);
    if (matches !== null) count += matches.length;
  }
  return count;
}

/**
 * Native OOXML (.docx, .pptx, .xlsx) in-place media compressor.
 * Preserves ALL XML, styles, slides, relationships, and Excel formulas verbatim.
 * Auto-skips encrypted OLE2 containers and digitally signed _xmlsignatures/ packages.
 */
export async function compressOoxml(
  inputBytes: Uint8Array,
  optimizeImage: MediaOptimizerFn,
  zipLevel: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 = 6
): Promise<OoxmlCompressResult> {
  if (isOle2Encrypted(inputBytes)) {
    return {
      bytes: inputBytes,
      guardTriggered: 'ole2-skip',
      mediaEntriesFound: 0,
      mediaEntriesOptimized: 0,
      formulasPreserved: 0,
      warnings: ['Skipped encrypted OLE2 Office container — file returned unchanged.'],
      totalDecompressedBytes: 0
    };
  }

  const entries = safeUnzip(inputBytes);
  const totalDecompressedBytes = assertUnzippedTotalBytes(entries);
  const formulasPreserved = countExcelFormulas(entries);

  if (hasOoxmlSignatures(entries)) {
    return {
      bytes: inputBytes,
      guardTriggered: 'signature-skip',
      mediaEntriesFound: 0,
      mediaEntriesOptimized: 0,
      formulasPreserved,
      warnings: ['Skipped digitally signed OOXML package (_xmlsignatures/ detected) to preserve signature validity.'],
      totalDecompressedBytes
    };
  }

  const warnings: string[] = [];
  let mediaEntriesFound = 0;
  let mediaEntriesOptimized = 0;
  const outputEntries: Record<string, Uint8Array> = {};

  for (const [name, data] of Object.entries(entries)) {
    const mediaMime = mediaMimeFromPath(name);
    if (mediaMime === null) {
      // Preserve XML, formulas, relationships, fonts, and charts byte-for-byte.
      outputEntries[name] = data;
      continue;
    }
    mediaEntriesFound += 1;
    try {
      const candidate = await optimizeImage(data, mediaMime, name);
      const guarded = enforceMonotonicNoBloat(data, candidate);
      outputEntries[name] = guarded.bytes;
      if (guarded.guardTriggered === undefined) {
        mediaEntriesOptimized += 1;
      }
    } catch (err) {
      outputEntries[name] = data;
      warnings.push(`Left "${name}" untouched: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const rezipped = zipSync(outputEntries, { level: zipLevel });
  const finalGuard = enforceMonotonicNoBloat(inputBytes, rezipped);

  return {
    bytes: finalGuard.bytes,
    guardTriggered: finalGuard.guardTriggered,
    mediaEntriesFound,
    mediaEntriesOptimized,
    formulasPreserved,
    warnings,
    totalDecompressedBytes
  };
}
