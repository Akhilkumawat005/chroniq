import { sha256Bytes, zeroize } from '@workbench/core';

// Minimal DER/ASN.1 encoder utilities for self-contained local X.509 & PKCS#7/CMS SignedData.
function encodeLength(len: number): Uint8Array {
  if (len < 0x80) return new Uint8Array([len]);
  const bytes: number[] = [];
  let v = len;
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v >>>= 8;
  }
  return new Uint8Array([0x80 | bytes.length, ...bytes]);
}

function concatBytes(...chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  return out;
}

function der(tag: number, ...contents: readonly Uint8Array[]): Uint8Array {
  const body = concatBytes(...contents);
  return concatBytes(new Uint8Array([tag]), encodeLength(body.byteLength), body);
}

const seq = (...c: readonly Uint8Array[]): Uint8Array => der(0x30, ...c);
const set = (...c: readonly Uint8Array[]): Uint8Array => der(0x31, ...c);
const ctx = (num: number, ...c: readonly Uint8Array[]): Uint8Array => der(0xa0 | num, ...c);
const oid = (bytes: readonly number[]): Uint8Array => der(0x06, new Uint8Array(bytes));
const nullVal = (): Uint8Array => new Uint8Array([0x05, 0x00]);
const utf8 = (s: string): Uint8Array => der(0x0c, new TextEncoder().encode(s));
const intBytes = (raw: Uint8Array): Uint8Array => {
  const needsZero = (raw[0] ?? 0) >= 0x80;
  return der(0x02, needsZero ? concatBytes(new Uint8Array([0]), raw) : raw);
};
const bitString = (raw: Uint8Array): Uint8Array =>
  der(0x03, concatBytes(new Uint8Array([0]), raw));
const octetString = (raw: Uint8Array): Uint8Array => der(0x04, raw);

function utcTime(date: Date): Uint8Array {
  const pad = (n: number): string => String(n).padStart(2, '0');
  const s =
    pad(date.getUTCFullYear() % 100) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z';
  return der(0x17, new TextEncoder().encode(s));
}

// Well-known OID encodings
const OID_CN = [0x55, 0x04, 0x03];
const OID_SHA256 = [0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01];
const OID_RSA_ENC = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01];
const OID_SHA256_RSA = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b];
const OID_DATA = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01];
const OID_SIGNED_DATA = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02];
const OID_CONTENT_TYPE = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x03];
const OID_SIGNING_TIME = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x05];
const OID_MESSAGE_DIGEST = [0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x09, 0x04];

export interface LocalSignerIdentity {
  readonly commonName: string;
  readonly certificateDer: Uint8Array;
  readonly serialDer: Uint8Array;
  readonly privateKey: CryptoKey;
}

export async function generateLocalSignerIdentity(commonName: string): Promise<LocalSignerIdentity> {
  const keyPair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256'
    },
    false, // non-extractable private key inside Web Crypto
    ['sign', 'verify']
  );

  const spkiDer = new Uint8Array(await crypto.subtle.exportKey('spki', keyPair.publicKey));
  const serialDer = crypto.getRandomValues(new Uint8Array(12));
  serialDer[0] = (serialDer[0] ?? 1) & 0x7f;

  const now = new Date();
  const nextYear = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000);
  const nameDer = seq(set(seq(oid(OID_CN), utf8(commonName || 'Chroniq Signer'))));
  const sigAlg = seq(oid(OID_SHA256_RSA), nullVal());

  const tbs = seq(
    ctx(0, intBytes(new Uint8Array([2]))), // X.509 v3
    intBytes(serialDer),
    sigAlg,
    nameDer, // issuer == subject (self-signed local identity)
    seq(utcTime(now), utcTime(nextYear)),
    nameDer,
    spkiDer
  );

  const tbsCopy = new ArrayBuffer(tbs.byteLength);
  new Uint8Array(tbsCopy).set(tbs);
  const sigBytes = new Uint8Array(
    await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, keyPair.privateKey, tbsCopy)
  );
  const certificateDer = seq(tbs, sigAlg, bitString(sigBytes));

  return {
    commonName,
    certificateDer,
    serialDer,
    privateKey: keyPair.privateKey
  };
}

async function buildCmsDetachedSignature(
  rangeBytes: Uint8Array,
  identity: LocalSignerIdentity
): Promise<Uint8Array> {
  const digest = await sha256Bytes(rangeBytes);
  const now = new Date();
  const nameDer = seq(set(seq(oid(OID_CN), utf8(identity.commonName || 'Chroniq Signer'))));

  const signedAttrsList = [
    seq(oid(OID_CONTENT_TYPE), set(oid(OID_DATA))),
    seq(oid(OID_SIGNING_TIME), set(utcTime(now))),
    seq(oid(OID_MESSAGE_DIGEST), set(octetString(digest)))
  ];
  const signedAttrsForHash = set(...signedAttrsList);
  const signedAttrsForWire = ctx(0, ...signedAttrsList);

  const attrCopy = new ArrayBuffer(signedAttrsForHash.byteLength);
  new Uint8Array(attrCopy).set(signedAttrsForHash);
  const signature = new Uint8Array(
    await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, identity.privateKey, attrCopy)
  );

  const signerInfo = seq(
    intBytes(new Uint8Array([1])), // CMS version 1 (issuerAndSerialNumber)
    seq(nameDer, intBytes(identity.serialDer)),
    seq(oid(OID_SHA256), nullVal()),
    signedAttrsForWire,
    seq(oid(OID_RSA_ENC), nullVal()),
    octetString(signature)
  );

  const signedData = seq(
    intBytes(new Uint8Array([1])),
    set(seq(oid(OID_SHA256), nullVal())),
    seq(oid(OID_DATA)),
    ctx(0, identity.certificateDer),
    set(signerInfo)
  );

  return seq(oid(OID_SIGNED_DATA), ctx(0, signedData));
}

export interface PdfSignOptions {
  readonly identity: LocalSignerIdentity;
  readonly reason?: string | undefined;
  readonly location?: string | undefined;
  /** Optional RFC 3161 TSA endpoint — disabled under connect-src 'none' isolated execution. */
  readonly rfc3161TsaUrl?: string | undefined;
}

export interface PdfSignResult {
  readonly bytes: Uint8Array;
  readonly byteRange: readonly [number, number, number, number];
  readonly cmsDerLength: number;
  readonly certificateSha256Hex: string;
}

const RESERVED_HEX_LEN = 8192; // 4096 bytes DER CMS signature reservation

/**
 * Appends a byte-perfect incremental PDF update containing a PKCS#7/CMS detached signature
 * (/SubFilter /adbe.pkcs7.detached) covering the exact /ByteRange excluding /Contents.
 * Preserves original PDF bytes verbatim (does NOT rewrite prior objects).
 */
export async function signPdfIncremental(
  originalPdf: Uint8Array,
  options: PdfSignOptions
): Promise<PdfSignResult> {
  if (options.rfc3161TsaUrl !== undefined && options.rfc3161TsaUrl.length > 0) {
    throw new Error(
      'RFC 3161 TSA timestamping is disabled inside connect-src none isolated processing. Export offline or configure an explicit user-triggered TSA relay.'
    );
  }

  const latin = new TextDecoder('latin1').decode(originalPdf);
  const startXrefMatch = /startxref\s+(\d+)/g;
  let lastStartXref = 0;
  let m: RegExpExecArray | null;
  while ((m = startXrefMatch.exec(latin)) !== null) {
    lastStartXref = Number(m[1] ?? 0);
  }
  const sizeMatch = /\/Size\s+(\d+)/g;
  let maxSize = 1;
  while ((m = sizeMatch.exec(latin)) !== null) {
    const val = Number(m[1] ?? 0);
    if (val > maxSize) maxSize = val;
  }
  const rootRe = /\/Root\s+(\d+\s+\d+\s+R)/g;
  let rootRef = '1 0 R';
  while ((m = rootRe.exec(latin)) !== null) {
    if (m[1]) rootRef = m[1];
  }

  const encodePdfString = (raw: string): string => {
    const cleaned = raw.replace(/[\r\n]/g, ' ');
    let ascii = true;
    for (let i = 0; i < cleaned.length; i += 1) {
      if (cleaned.charCodeAt(i) > 0x7e || cleaned.charCodeAt(i) < 0x20) {
        ascii = false;
        break;
      }
    }
    if (ascii) return `(${cleaned.replace(/[()\\]/g, '\\$&')})`;
    // UTF-16BE with BOM per ISO 32000-1 Section 7.9.2.2
    let hex = 'FEFF';
    for (let i = 0; i < cleaned.length; i += 1) {
      hex += cleaned.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
    }
    return `<${hex}>`;
  };

  const sigObjNum = maxSize;
  const newSize = sigObjNum + 1;
  const reason = encodePdfString(options.reason ?? 'Digitally signed offline by Chroniq');
  const location = encodePdfString(options.location ?? 'Local Browser');
  const byteRangePlaceholder = '[0000000000 0000000000 0000000000 0000000000]';
  const contentsPlaceholder = `<${'0'.repeat(RESERVED_HEX_LEN)}>`;

  const enc = new TextEncoder();
  const baseOffset = originalPdf.byteLength;
  const sigObjText =
    `\n${sigObjNum} 0 obj\n` +
    `<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached ` +
    `/ByteRange ${byteRangePlaceholder} ` +
    `/Reason ${reason} /Location ${location} ` +
    `/Contents ${contentsPlaceholder} >>\nendobj\n`;
  const sigObjBytes = enc.encode(sigObjText);
  const sigObjOffset = baseOffset + 1;
  const xrefOffset = baseOffset + sigObjBytes.byteLength;
  const xrefText =
    `xref\n${sigObjNum} 1\n` +
    `${String(sigObjOffset).padStart(10, '0')} 00000 n \n` +
    `trailer\n<< /Size ${newSize} /Root ${rootRef} /Prev ${lastStartXref} >>\n` +
    `startxref\n${xrefOffset}\n%%EOF\n`;

  const combined = concatBytes(originalPdf, sigObjBytes, enc.encode(xrefText));
  const combinedLatin = new TextDecoder('latin1').decode(combined);

  const contentsStartToken = '/Contents <';
  const contentsIdx = combinedLatin.indexOf(contentsStartToken, baseOffset);
  if (contentsIdx === -1) {
    throw new Error('Failed to locate /Contents placeholder in incremental PDF signature block.');
  }
  const hexStart = contentsIdx + contentsStartToken.length;
  const offset1 = hexStart - 1; // byte index of '<'
  const offset2 = hexStart + RESERVED_HEX_LEN + 1; // byte index immediately after '>'
  const len2 = combined.byteLength - offset2;
  const byteRange: readonly [number, number, number, number] = [0, offset1, offset2, len2];

  const brReplacement = `[${byteRange[0]} ${byteRange[1]} ${byteRange[2]} ${byteRange[3]}]`.padEnd(
    byteRangePlaceholder.length,
    ' '
  );
  const brIdx = combinedLatin.indexOf(byteRangePlaceholder, baseOffset);
  combined.set(enc.encode(brReplacement), brIdx);

  const signedSpan = concatBytes(
    combined.subarray(byteRange[0], byteRange[0] + byteRange[1]),
    combined.subarray(byteRange[2], byteRange[2] + byteRange[3])
  );
  try {
    const cmsDer = await buildCmsDetachedSignature(signedSpan, options.identity);
    if (cmsDer.byteLength * 2 > RESERVED_HEX_LEN) {
      throw new Error(`CMS signature (${cmsDer.byteLength} B) exceeds reserved /Contents slot.`);
    }
    const cmsHex = Array.from(cmsDer, (b) => b.toString(16).padStart(2, '0'))
      .join('')
      .padEnd(RESERVED_HEX_LEN, '0');
    combined.set(enc.encode(cmsHex), hexStart);

    const certHash = await sha256Bytes(options.identity.certificateDer);
    const certSha256Hex = Array.from(certHash, (b) => b.toString(16).padStart(2, '0')).join('');

    return {
      bytes: combined,
      byteRange,
      cmsDerLength: cmsDer.byteLength,
      certificateSha256Hex: certSha256Hex
    };
  } finally {
    zeroize(signedSpan);
  }
}
