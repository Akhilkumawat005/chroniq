import type { MediaPortType } from '../pipeline/types.ts';

export interface MagicDetectionResult {
  readonly mimeType: MediaPortType;
  readonly label: string;
  readonly extension: string;
  readonly confidence: 'magic' | 'heuristic' | 'fallback';
  readonly extensionMismatch: boolean;
  readonly signatureHex: string;
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (offset + length > bytes.length) return '';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    const b = bytes[offset + i];
    if (b === undefined) break;
    out += String.fromCharCode(b);
  }
  return out;
}

function startsWith(bytes: Uint8Array, pattern: readonly number[]): boolean {
  if (bytes.length < pattern.length) return false;
  for (let i = 0; i < pattern.length; i += 1) {
    if (bytes[i] !== pattern[i]) return false;
  }
  return true;
}

function bytesToHex(bytes: Uint8Array, maxBytes = 12): string {
  const len = Math.min(bytes.length, maxBytes);
  const parts: string[] = [];
  for (let i = 0; i < len; i += 1) {
    const b = bytes[i];
    if (b !== undefined) {
      parts.push(b.toString(16).padStart(2, '0'));
    }
  }
  return parts.join(' ');
}

function getFileExtension(filename: string | undefined): string {
  if (filename === undefined) return '';
  const idx = filename.lastIndexOf('.');
  if (idx <= 0 || idx === filename.length - 1) return '';
  return filename.slice(idx + 1).toLowerCase();
}

function containsAscii(bytes: Uint8Array, needle: string): boolean {
  const needleLen = needle.length;
  if (needleLen === 0 || bytes.length < needleLen) return false;
  const first = needle.charCodeAt(0);
  const limit = bytes.length - needleLen;
  for (let i = 0; i <= limit; i += 1) {
    if (bytes[i] !== first) continue;
    let matched = true;
    for (let j = 1; j < needleLen; j += 1) {
      if (bytes[i + j] !== needle.charCodeAt(j)) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

const MIME_ALLOWED_EXTENSIONS: Readonly<Record<string, readonly string[]>> = {
  'image/png': ['png'],
  'image/jpeg': ['jpg', 'jpeg', 'jpe'],
  'image/webp': ['webp'],
  'image/avif': ['avif'],
  'image/gif': ['gif'],
  'image/bmp': ['bmp'],
  'application/pdf': ['pdf'],
  'application/zip': ['zip', 'docx', 'pptx', 'xlsx', 'jar', 'epub', 'odt'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': ['pptx'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['xlsx'],
  'application/gzip': ['gz', 'tgz'],
  'video/mp4': ['mp4', 'm4v', 'm4a'],
  'video/quicktime': ['mov', 'qt'],
  'video/webm': ['webm', 'mkv'],
  'audio/wav': ['wav'],
  'audio/flac': ['flac'],
  'audio/mpeg': ['mp3'],
  'application/x-parquet': ['parquet'],
  'application/x-sqlite3': ['sqlite', 'sqlite3', 'db'],
  'application/json': ['json', 'har', 'jsonl'],
  'text/csv': ['csv', 'tsv'],
  'text/plain': ['txt', 'md', 'log', 'srt', 'vtt', 'csv', 'json', 'typ', 'tex']
};

function makeResult(
  mimeType: MediaPortType,
  label: string,
  extension: string,
  confidence: 'magic' | 'heuristic' | 'fallback',
  bytes: Uint8Array,
  filename?: string
): MagicDetectionResult {
  const actualExt = getFileExtension(filename);
  const allowed = MIME_ALLOWED_EXTENSIONS[mimeType];
  const extensionMismatch =
    confidence === 'magic' &&
    actualExt.length > 0 &&
    allowed !== undefined &&
    !allowed.includes(actualExt);
  return {
    mimeType,
    label,
    extension,
    confidence,
    extensionMismatch,
    signatureHex: bytesToHex(bytes)
  };
}

/**
 * Inspects header magic bytes (never trusting file extensions alone) and flags
 * mismatches indicative of renamed or spoofed files.
 */
export function detectMagicBytes(
  headerBytes: Uint8Array,
  filename?: string
): MagicDetectionResult {
  if (headerBytes.length === 0) {
    return makeResult('application/octet-stream', 'Empty Binary', 'bin', 'fallback', headerBytes, filename);
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(headerBytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return makeResult('image/png', 'PNG Image', 'png', 'magic', headerBytes, filename);
  }
  // JPEG: FF D8 FF
  if (startsWith(headerBytes, [0xff, 0xd8, 0xff])) {
    return makeResult('image/jpeg', 'JPEG Image', 'jpg', 'magic', headerBytes, filename);
  }
  // GIF: GIF87a / GIF89a
  if (startsWith(headerBytes, [0x47, 0x49, 0x46, 0x38]) && (headerBytes[4] === 0x37 || headerBytes[4] === 0x39)) {
    return makeResult('image/gif', 'GIF Image', 'gif', 'magic', headerBytes, filename);
  }
  // BMP: BM
  if (startsWith(headerBytes, [0x42, 0x4d])) {
    return makeResult('image/bmp', 'BMP Image', 'bmp', 'magic', headerBytes, filename);
  }
  // RIFF container (WebP / WAV)
  if (asciiAt(headerBytes, 0, 4) === 'RIFF' && headerBytes.length >= 12) {
    const form = asciiAt(headerBytes, 8, 4);
    if (form === 'WEBP') {
      return makeResult('image/webp', 'WebP Image', 'webp', 'magic', headerBytes, filename);
    }
    if (form === 'WAVE') {
      return makeResult('audio/wav', 'WAV Audio', 'wav', 'magic', headerBytes, filename);
    }
  }
  // ISO BMFF (AVIF / MP4 / QuickTime MOV)
  if (asciiAt(headerBytes, 4, 4) === 'ftyp' && headerBytes.length >= 12) {
    const brand = asciiAt(headerBytes, 8, 4);
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return makeResult('image/avif', 'AVIF Image', 'avif', 'magic', headerBytes, filename);
    }
    if (brand === 'qt  ') {
      return makeResult('video/quicktime', 'QuickTime MOV', 'mov', 'magic', headerBytes, filename);
    }
    return makeResult('video/mp4', 'MP4 Media', 'mp4', 'magic', headerBytes, filename);
  }
  // PDF: %PDF-
  if (asciiAt(headerBytes, 0, 5) === '%PDF-') {
    return makeResult('application/pdf', 'PDF Document', 'pdf', 'magic', headerBytes, filename);
  }
  // WebM / Matroska: 1A 45 DF A3
  if (startsWith(headerBytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    return makeResult('video/webm', 'WebM / Matroska Video', 'webm', 'magic', headerBytes, filename);
  }
  // FLAC: fLaC
  if (asciiAt(headerBytes, 0, 4) === 'fLaC') {
    return makeResult('audio/flac', 'FLAC Audio', 'flac', 'magic', headerBytes, filename);
  }
  // MP3 (ID3 tag or frame sync FF FB / FF F3 / FF F2)
  if (
    asciiAt(headerBytes, 0, 3) === 'ID3' ||
    startsWith(headerBytes, [0xff, 0xfb]) ||
    startsWith(headerBytes, [0xff, 0xf3]) ||
    startsWith(headerBytes, [0xff, 0xf2])
  ) {
    return makeResult('audio/mpeg', 'MP3 Audio', 'mp3', 'magic', headerBytes, filename);
  }
  // Apache Parquet: PAR1
  if (asciiAt(headerBytes, 0, 4) === 'PAR1') {
    return makeResult('application/x-parquet', 'Apache Parquet', 'parquet', 'magic', headerBytes, filename);
  }
  // SQLite 3
  if (asciiAt(headerBytes, 0, 15) === 'SQLite format 3') {
    return makeResult('application/x-sqlite3', 'SQLite 3 Database', 'sqlite', 'magic', headerBytes, filename);
  }
  // GZIP: 1F 8B
  if (startsWith(headerBytes, [0x1f, 0x8b])) {
    return makeResult('application/gzip', 'GZIP Archive', 'gz', 'magic', headerBytes, filename);
  }
  // ZIP / OOXML (PK\x03\x04 or empty PK\x05\x06)
  if (
    startsWith(headerBytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(headerBytes, [0x50, 0x4b, 0x05, 0x06])
  ) {
    if (containsAscii(headerBytes, 'word/')) {
      return makeResult(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Word Document (DOCX)',
        'docx',
        'magic',
        headerBytes,
        filename
      );
    }
    if (containsAscii(headerBytes, 'ppt/')) {
      return makeResult(
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'PowerPoint Deck (PPTX)',
        'pptx',
        'magic',
        headerBytes,
        filename
      );
    }
    if (containsAscii(headerBytes, 'xl/')) {
      return makeResult(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Excel Workbook (XLSX)',
        'xlsx',
        'magic',
        headerBytes,
        filename
      );
    }
    return makeResult('application/zip', 'ZIP Archive', 'zip', 'magic', headerBytes, filename);
  }

  // Heuristic check for UTF-8 text / JSON / CSV (no null bytes in sample)
  const sample = headerBytes.subarray(0, Math.min(headerBytes.length, 4096));
  const hasNull = sample.includes(0);
  if (!hasNull) {
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(sample).trimStart();
      if (text.startsWith('{') || text.startsWith('[')) {
        return makeResult('application/json', 'JSON Data', 'json', 'heuristic', headerBytes, filename);
      }
      const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
      if (firstLine.includes(',') && getFileExtension(filename) === 'csv') {
        return makeResult('text/csv', 'CSV Table', 'csv', 'heuristic', headerBytes, filename);
      }
      return makeResult('text/plain', 'UTF-8 Text', 'txt', 'heuristic', headerBytes, filename);
    } catch {
      // Fall through to binary fallback if invalid UTF-8.
    }
  }

  return makeResult('application/octet-stream', 'Binary Stream', 'bin', 'fallback', headerBytes, filename);
}
