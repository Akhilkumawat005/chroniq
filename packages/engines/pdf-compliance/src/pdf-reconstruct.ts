import { PDFDocument } from 'pdf-lib';

export interface ReconstructedPageInput {
  readonly imageBytes: Uint8Array;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly widthPt: number;
  readonly heightPt: number;
}

/**
 * Permissive high-assurance Sanitize-by-Reconstruction PDF builder:
 * Creates a brand-new PDF from flattened/redacted raster page images with zero residual
 * text objects, annotations, JavaScript, XMP, /Info metadata, or incremental update history.
 * (No AGPL MuPDF dependency required.)
 */
export async function rebuildSanitizedPdf(
  pages: readonly ReconstructedPageInput[]
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new Error('Cannot reconstruct PDF with zero pages.');
  }
  const fresh = await PDFDocument.create({ updateMetadata: false });
  fresh.setTitle('');
  fresh.setAuthor('');
  fresh.setSubject('');
  fresh.setKeywords([]);
  fresh.setProducer('');
  fresh.setCreator('');

  for (const pageInput of pages) {
    const embedded =
      pageInput.mimeType === 'image/png'
        ? await fresh.embedPng(pageInput.imageBytes)
        : await fresh.embedJpg(pageInput.imageBytes);
    const page = fresh.addPage([pageInput.widthPt, pageInput.heightPt]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pageInput.widthPt,
      height: pageInput.heightPt
    });
  }

  return fresh.save({ useObjectStreams: true, addDefaultPage: false });
}
