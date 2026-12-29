import { encryptPDF } from '@pdfsmaller/pdf-encrypt';
import { textToSecretBytes, zeroize } from '@workbench/core';

export interface PdfAes256Options {
  readonly userPassword: string;
  readonly ownerPassword?: string | undefined;
  readonly allowPrinting?: boolean | undefined;
  readonly allowCopying?: boolean | undefined;
  readonly allowModifying?: boolean | undefined;
  readonly allowAnnotating?: boolean | undefined;
  readonly allowFillingForms?: boolean | undefined;
  readonly allowExtraction?: boolean | undefined;
  readonly allowAssembly?: boolean | undefined;
}

/**
 * Encrypts a PDF using PDF 2.0 AES-256 (V=5, R=6) via MIT @pdfsmaller/pdf-encrypt.
 * Legacy RC4-only encryption (@pdfsmaller/pdf-encrypt-lite) is strictly forbidden.
 */
export async function encryptPdfAes256(
  pdfBytes: Uint8Array,
  options: PdfAes256Options
): Promise<Uint8Array> {
  if (options.userPassword.length === 0) {
    throw new Error('AES-256 PDF password must be non-empty.');
  }
  const secretUser = textToSecretBytes(options.userPassword);
  const secretOwner = textToSecretBytes(options.ownerPassword ?? options.userPassword);
  try {
    // Note: JS strings are immutable; callers should clear UI password fields immediately.
    const decoder = new TextDecoder();
    return await encryptPDF(pdfBytes, decoder.decode(secretUser), {
      ownerPassword: decoder.decode(secretOwner),
      algorithm: 'AES-256',
      allowPrinting: options.allowPrinting ?? true,
      allowCopying: options.allowCopying ?? false,
      allowModifying: options.allowModifying ?? false,
      allowAnnotating: options.allowAnnotating ?? false,
      allowFillingForms: options.allowFillingForms ?? true,
      allowExtraction: options.allowExtraction ?? false,
      allowAssembly: options.allowAssembly ?? false,
      allowHighQualityPrint: options.allowPrinting ?? true
    });
  } finally {
    zeroize(secretUser, secretOwner);
  }
}
