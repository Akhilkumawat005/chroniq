/**
 * Converts sensitive strings (passwords, keys, tokens) immediately into mutable
 * Uint8Array bytes so callers can explicitly .fill(0) them in a finally block.
 */
export function textToSecretBytes(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

/**
 * Overwrites one or more mutable byte buffers with zeroes.
 */
export function zeroize(...buffers: (Uint8Array | ArrayBuffer | WebAssembly.Memory | null | undefined)[]): void {
  for (const buf of buffers) {
    if (buf === null || buf === undefined) continue;
    if (buf instanceof Uint8Array) {
      buf.fill(0);
    } else if (buf instanceof ArrayBuffer) {
      new Uint8Array(buf).fill(0);
    } else if (typeof WebAssembly !== 'undefined' && buf instanceof WebAssembly.Memory) {
      new Uint8Array(buf.buffer).fill(0);
    }
  }
}

/**
 * Tracks ephemeral sensitive buffers for deterministic .fill(0) wiping on job
 * completion, abort, tab lock, or volatile RAM-only purge.
 */
export class VolatileArena {
  private readonly tracked = new Set<Uint8Array | ArrayBuffer>();

  track<T extends Uint8Array | ArrayBuffer>(buffer: T): T {
    this.tracked.add(buffer);
    return buffer;
  }

  get trackedCount(): number {
    return this.tracked.size;
  }

  wipeAll(): number {
    let bytesWiped = 0;
    for (const buf of this.tracked) {
      if (buf instanceof Uint8Array) {
        bytesWiped += buf.byteLength;
        buf.fill(0);
      } else {
        bytesWiped += buf.byteLength;
        new Uint8Array(buf).fill(0);
      }
    }
    this.tracked.clear();
    return bytesWiped;
  }
}

export function randomBytes(length: number): Uint8Array {
  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError('randomBytes length must be a non-negative integer');
  }
  const out = new Uint8Array(length);
  if (length > 0) {
    crypto.getRandomValues(out);
  }
  return out;
}

export async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  try {
    const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
    return new Uint8Array(digest);
  } finally {
    zeroize(copy);
  }
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await sha256Bytes(data);
  let hex = '';
  for (let i = 0; i < digest.length; i += 1) {
    const b = digest[i];
    if (b !== undefined) {
      hex += b.toString(16).padStart(2, '0');
    }
  }
  return hex;
}

/**
 * Computes Shannon entropy (0.0 to 8.0 bits/byte) to highlight compressed/encrypted data.
 */
export function shannonEntropy(data: Uint8Array): number {
  if (data.length === 0) return 0;
  const freq = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 1) {
    const b = data[i];
    if (b !== undefined) {
      freq[b] = (freq[b] ?? 0) + 1;
    }
  }
  let entropy = 0;
  const len = data.length;
  for (let i = 0; i < 256; i += 1) {
    const count = freq[i] ?? 0;
    if (count === 0) continue;
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return Number(entropy.toFixed(4));
}
