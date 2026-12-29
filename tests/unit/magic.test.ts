import { describe, expect, it } from 'vitest';
import { detectMagicBytes } from '@workbench/core';

describe('detectMagicBytes', () => {
  it('detects PNG magic header accurately', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const res = detectMagicBytes(png, 'photo.png');
    expect(res.mimeType).toBe('image/png');
    expect(res.confidence).toBe('magic');
    expect(res.extensionMismatch).toBe(false);
  });

  it('flags spoofed extension mismatch when PNG is renamed to .pdf', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const res = detectMagicBytes(png, 'contract.pdf');
    expect(res.mimeType).toBe('image/png');
    expect(res.extensionMismatch).toBe(true);
  });

  it('detects PDF, JPEG, WebP, Parquet, and OOXML signatures', () => {
    expect(detectMagicBytes(new TextEncoder().encode('%PDF-1.7'), 'a.pdf').mimeType).toBe('application/pdf');
    expect(detectMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), 'b.jpg').mimeType).toBe('image/jpeg');
    expect(detectMagicBytes(new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBP'), 'c.webp').mimeType).toBe('image/webp');
    expect(detectMagicBytes(new TextEncoder().encode('PAR1\x00\x00\x00\x00'), 'd.parquet').mimeType).toBe('application/x-parquet');
    const docxHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new TextEncoder().encode('word/document.xml')]);
    expect(detectMagicBytes(docxHeader, 'report.docx').mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  });

  it('handles zero-byte and corrupt binary buffers gracefully', () => {
    expect(detectMagicBytes(new Uint8Array(0), 'empty.bin').mimeType).toBe('application/octet-stream');
    const corrupt = new Uint8Array([0xff, 0x00, 0xfe, 0x00, 0x80]);
    expect(detectMagicBytes(corrupt, 'garbage.txt').mimeType).toBe('application/octet-stream');
  });
});
