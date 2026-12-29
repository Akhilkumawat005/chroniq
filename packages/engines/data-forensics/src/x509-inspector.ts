import { sha256Hex } from '@workbench/core';

interface DerTlv {
  readonly tag: number;
  readonly headerLen: number;
  readonly valueOffset: number;
  readonly valueLength: number;
  readonly endOffset: number;
}

function readTlv(bytes: Uint8Array, offset: number): DerTlv {
  const tag = bytes[offset];
  const lenByte = bytes[offset + 1];
  if (tag === undefined || lenByte === undefined) {
    throw new Error('Truncated ASN.1 DER TLV');
  }
  let valueLength = lenByte;
  let headerLen = 2;
  if ((lenByte & 0x80) !== 0) {
    const octets = lenByte & 0x7f;
    if (octets === 0 || octets > 4 || offset + 2 + octets > bytes.byteLength) {
      throw new Error('Invalid ASN.1 DER length encoding');
    }
    valueLength = 0;
    for (let i = 0; i < octets; i += 1) {
      valueLength = valueLength * 256 + (bytes[offset + 2 + i] ?? 0);
      if (valueLength > bytes.byteLength) {
        throw new Error('ASN.1 DER length exceeds input buffer');
      }
    }
    headerLen = 2 + octets;
  }
  const valueOffset = offset + headerLen;
  const endOffset = valueOffset + valueLength;
  if (endOffset > bytes.byteLength) {
    throw new Error('ASN.1 DER value exceeds input buffer');
  }
  return { tag, headerLen, valueOffset, valueLength, endOffset };
}

function readChildren(bytes: Uint8Array, tlv: DerTlv): readonly DerTlv[] {
  const kids: DerTlv[] = [];
  let pos = tlv.valueOffset;
  while (pos < tlv.endOffset) {
    const child = readTlv(bytes, pos);
    kids.push(child);
    pos = child.endOffset;
  }
  return kids;
}

function decodeOid(bytes: Uint8Array, tlv: DerTlv): string {
  const slice = bytes.subarray(tlv.valueOffset, tlv.endOffset);
  if (slice.length === 0) return '';
  const first = slice[0] ?? 0;
  const parts: string[] = [String(Math.floor(first / 40)), String(first % 40)];
  let acc = 0n;
  for (let i = 1; i < slice.length; i += 1) {
    const b = slice[i] ?? 0;
    acc = (acc << 7n) | BigInt(b & 0x7f);
    if ((b & 0x80) === 0) {
      parts.push(acc.toString());
      acc = 0n;
    }
  }
  return parts.join('.');
}

const OID_NAMES: Readonly<Record<string, string>> = {
  '2.5.4.3': 'CN',
  '2.5.4.6': 'C',
  '2.5.4.7': 'L',
  '2.5.4.8': 'ST',
  '2.5.4.10': 'O',
  '2.5.4.11': 'OU',
  '1.2.840.113549.1.1.1': 'RSA',
  '1.2.840.113549.1.1.11': 'sha256WithRSAEncryption',
  '1.2.840.113549.1.1.12': 'sha384WithRSAEncryption',
  '1.2.840.113549.1.1.13': 'sha512WithRSAEncryption',
  '1.2.840.10045.2.1': 'id-ecPublicKey',
  '1.2.840.10045.4.3.2': 'ecdsa-with-SHA256'
};

function decodeName(bytes: Uint8Array, nameTlv: DerTlv): string {
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const parts: string[] = [];
  for (const rdn of readChildren(bytes, nameTlv)) {
    for (const attr of readChildren(bytes, rdn)) {
      const pair = readChildren(bytes, attr);
      if (pair.length < 2) continue;
      const oidTlv = pair[0]!;
      const valTlv = pair[1]!;
      const oid = decodeOid(bytes, oidTlv);
      const label = OID_NAMES[oid] ?? oid;
      const val = decoder.decode(bytes.subarray(valTlv.valueOffset, valTlv.endOffset));
      parts.push(`${label}=${val}`);
    }
  }
  return parts.join(', ');
}

function decodeDerTime(bytes: Uint8Array, tlv: DerTlv): string {
  const s = new TextDecoder('ascii').decode(bytes.subarray(tlv.valueOffset, tlv.endOffset));
  if (tlv.tag === 0x17 && s.length >= 13) {
    const yy = Number(s.slice(0, 2));
    const year = yy >= 50 ? 1900 + yy : 2000 + yy;
    return `${year}-${s.slice(2, 4)}-${s.slice(4, 6)}T${s.slice(6, 8)}:${s.slice(8, 10)}:${s.slice(10, 12)}Z`;
  }
  if (tlv.tag === 0x18 && s.length >= 15) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`;
  }
  return s;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(':');
}

export function pemToDer(pemOrDer: string | Uint8Array): Uint8Array {
  if (pemOrDer instanceof Uint8Array) return pemOrDer;
  const cleaned = pemOrDer
    .replace(/-----BEGIN [^-]+-----/g, '')
    .replace(/-----END [^-]+-----/g, '')
    .replace(/\s+/g, '');
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

export interface X509CertSummary {
  readonly version: number;
  readonly serialHex: string;
  readonly signatureAlgorithm: string;
  readonly issuer: string;
  readonly subject: string;
  readonly notBefore: string;
  readonly notAfter: string;
  readonly isExpired: boolean;
  readonly publicKeyAlgorithm: string;
  readonly sha256Fingerprint: string;
}

/**
 * Pure offline X.509 DER/PEM certificate inspector powered by ASN.1 parsing + Web Crypto SHA-256.
 */
export async function inspectX509Certificate(input: string | Uint8Array): Promise<X509CertSummary> {
  const der = pemToDer(input);
  const cert = readTlv(der, 0);
  if (cert.tag !== 0x30) throw new Error('Invalid X.509 certificate: outer tag is not SEQUENCE');
  const top = readChildren(der, cert);
  if (top.length < 3) throw new Error('Invalid X.509 certificate structure');

  const tbsKids = readChildren(der, top[0]!);
  let idx = 0;
  let version = 1;
  if (tbsKids[0]?.tag === 0xa0) {
    const verInner = readTlv(der, tbsKids[0].valueOffset);
    version = (der[verInner.valueOffset] ?? 0) + 1;
    idx = 1;
  }

  const serialTlv = tbsKids[idx++];
  const sigAlgTlv = tbsKids[idx++];
  const issuerTlv = tbsKids[idx++];
  const validityTlv = tbsKids[idx++];
  const subjectTlv = tbsKids[idx++];
  const spkiTlv = tbsKids[idx++];

  if (!serialTlv || !sigAlgTlv || !issuerTlv || !validityTlv || !subjectTlv || !spkiTlv) {
    throw new Error('Incomplete X.509 TBSCertificate fields');
  }

  const sigOidTlv = readChildren(der, sigAlgTlv)[0];
  const sigOid = sigOidTlv ? decodeOid(der, sigOidTlv) : 'unknown';
  const validityKids = readChildren(der, validityTlv);
  const notBefore = validityKids[0] ? decodeDerTime(der, validityKids[0]) : '';
  const notAfter = validityKids[1] ? decodeDerTime(der, validityKids[1]) : '';
  const spkiAlgTlv = readChildren(der, spkiTlv)[0];
  const spkiOidTlv = spkiAlgTlv ? readChildren(der, spkiAlgTlv)[0] : undefined;
  const spkiOid = spkiOidTlv ? decodeOid(der, spkiOidTlv) : 'unknown';

  const fp = await sha256Hex(der);
  const expired = notAfter.length > 0 ? Date.parse(notAfter) < Date.now() : false;

  return {
    version,
    serialHex: toHex(der.subarray(serialTlv.valueOffset, serialTlv.endOffset)),
    signatureAlgorithm: OID_NAMES[sigOid] ?? sigOid,
    issuer: decodeName(der, issuerTlv),
    subject: decodeName(der, subjectTlv),
    notBefore,
    notAfter,
    isExpired: expired,
    publicKeyAlgorithm: OID_NAMES[spkiOid] ?? spkiOid,
    sha256Fingerprint: fp
  };
}
