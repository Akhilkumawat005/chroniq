export interface ProtobufField {
  readonly fieldNumber: number;
  readonly wireType: number;
  readonly wireTypeName: 'varint' | 'fixed64' | 'length-delimited' | 'fixed32';
  readonly value: string | number | boolean | readonly ProtobufField[];
  readonly guessedType: string;
}

function readVarint(bytes: Uint8Array, start: number): { value: bigint; next: number } {
  let result = 0n;
  let shift = 0n;
  let pos = start;
  for (let i = 0; i < 10; i += 1) {
    const byte = bytes[pos];
    if (byte === undefined) {
      throw new Error('Truncated varint in Protobuf payload');
    }
    pos += 1;
    result |= BigInt(byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result, next: pos };
    }
    shift += 7n;
  }
  throw new Error('Malformed varint (>10 bytes) in Protobuf payload');
}

function bytesToHex(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += 1) {
    const b = bytes[i];
    if (b !== undefined) out.push(b.toString(16).padStart(2, '0'));
  }
  return out.join(' ');
}

function tryUtf8Printable(bytes: Uint8Array): string | null {
  if (bytes.byteLength === 0) return '';
  try {
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    for (let i = 0; i < decoded.length; i += 1) {
      const code = decoded.charCodeAt(i);
      if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) {
        return null;
      }
    }
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Schema-less Protobuf wire-format decoder with strict depth and bounds guards.
 */
export function decodeProtobufWire(
  bytes: Uint8Array,
  depth = 0,
  maxDepth = 10
): readonly ProtobufField[] {
  if (depth > maxDepth) {
    throw new Error(`Protobuf nesting depth exceeded maximum (${maxDepth})`);
  }
  const fields: ProtobufField[] = [];
  let pos = 0;

  while (pos < bytes.byteLength) {
    const tagRes = readVarint(bytes, pos);
    pos = tagRes.next;
    const fieldNumber = Number(tagRes.value >> 3n);
    const wireType = Number(tagRes.value & 0x7n);
    if (fieldNumber <= 0) {
      throw new Error(`Invalid Protobuf field number: ${fieldNumber}`);
    }

    if (wireType === 0) {
      const v = readVarint(bytes, pos);
      pos = v.next;
      fields.push({
        fieldNumber,
        wireType,
        wireTypeName: 'varint',
        value: v.value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(v.value) : v.value.toString(),
        guessedType: 'uint64 / int64 / bool'
      });
    } else if (wireType === 1) {
      if (pos + 8 > bytes.byteLength) throw new Error('Truncated 64-bit fixed field');
      const view = new DataView(bytes.buffer, bytes.byteOffset + pos, 8);
      fields.push({
        fieldNumber,
        wireType,
        wireTypeName: 'fixed64',
        value: `${view.getBigUint64(0, true).toString()} (double: ${view.getFloat64(0, true)})`,
        guessedType: 'fixed64 / double'
      });
      pos += 8;
    } else if (wireType === 2) {
      const lenRes = readVarint(bytes, pos);
      pos = lenRes.next;
      const len = Number(lenRes.value);
      if (len < 0 || pos + len > bytes.byteLength) {
        throw new Error(`Truncated length-delimited field ${fieldNumber} (declared ${len} B)`);
      }
      const slice = bytes.subarray(pos, pos + len);
      pos += len;

      const text = tryUtf8Printable(slice);
      if (text !== null) {
        fields.push({
          fieldNumber,
          wireType,
          wireTypeName: 'length-delimited',
          value: text,
          guessedType: 'string'
        });
      } else {
        try {
          const nested = decodeProtobufWire(slice, depth + 1, maxDepth);
          if (nested.length > 0) {
            fields.push({
              fieldNumber,
              wireType,
              wireTypeName: 'length-delimited',
              value: nested,
              guessedType: 'nested-message'
            });
            continue;
          }
        } catch {
          // Not a nested protobuf message; display hex bytes.
        }
        fields.push({
          fieldNumber,
          wireType,
          wireTypeName: 'length-delimited',
          value: bytesToHex(slice),
          guessedType: 'bytes'
        });
      }
    } else if (wireType === 5) {
      if (pos + 4 > bytes.byteLength) throw new Error('Truncated 32-bit fixed field');
      const view = new DataView(bytes.buffer, bytes.byteOffset + pos, 4);
      fields.push({
        fieldNumber,
        wireType,
        wireTypeName: 'fixed32',
        value: `${view.getUint32(0, true)} (float: ${view.getFloat32(0, true)})`,
        guessedType: 'fixed32 / float'
      });
      pos += 4;
    } else {
      throw new Error(`Unsupported Protobuf wire type: ${wireType}`);
    }
  }

  return fields;
}
