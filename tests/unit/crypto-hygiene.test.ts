import { describe, expect, it } from 'vitest';
import {
  VolatileArena,
  randomBytes,
  sha256Hex,
  shannonEntropy,
  textToSecretBytes,
  zeroize
} from '@workbench/core';

describe('crypto hygiene utilities', () => {
  it('computes RFC SHA-256 test vectors via Web Crypto', async () => {
    expect(await sha256Hex(new Uint8Array(0))).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
    expect(await sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );
  });

  it('zeroizes sensitive Uint8Array and VolatileArena buffers with 0x00', () => {
    const secret = textToSecretBytes('super-secret-passphrase');
    const arena = new VolatileArena();
    arena.track(secret);
    expect(secret.some((b) => b !== 0)).toBe(true);

    const wiped = arena.wipeAll();
    expect(wiped).toBe(secret.byteLength);
    expect(secret.every((b) => b === 0)).toBe(true);
    expect(arena.trackedCount).toBe(0);

    const buf = new Uint8Array([9, 8, 7, 6]);
    zeroize(buf.buffer);
    expect(buf.every((b) => b === 0)).toBe(true);
  });

  it('computes Shannon entropy accurately for constant and uniform inputs', () => {
    expect(shannonEntropy(new Uint8Array(0))).toBe(0);
    expect(shannonEntropy(new Uint8Array(100).fill(0x41))).toBe(0);
    const uniform = new Uint8Array(256);
    for (let i = 0; i < 256; i += 1) uniform[i] = i;
    expect(shannonEntropy(uniform)).toBe(8);
    expect(randomBytes(16).byteLength).toBe(16);
  });
});
