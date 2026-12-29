import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import {
  assertPackInstalled,
  resolveAiExecutionProvider,
  type AiExecutionProvider
} from '@workbench/engine-ai-shared';
import { z } from 'zod';

export const PADDLE_OCR_PACK_ID = 'ai-paddle-ocr';
export const TESSERACT_FALLBACK_PACK_ID = 'ai-tesseract-lite';

export const ocrConfigSchema = z.object({
  preferEngine: z.enum(['auto', 'paddle', 'tesseract']).default('auto'),
  language: z.string().min(2).max(16).default('eng'),
  dataSaver: z.boolean().default(false)
});

export interface OcrBox {
  readonly text: string;
  readonly x: number; // PDF pt or px
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly confidence: number; // 0..100
}

export interface PageOcrResult {
  readonly pageIndex: number;
  readonly pageWidth: number;
  readonly pageHeight: number;
  readonly boxes: readonly OcrBox[];
}

export interface OcrBackendChoice {
  readonly engine: 'paddleocr-onnx' | 'tesseract-js';
  readonly provider: AiExecutionProvider;
  readonly selfHostedBaseUrl: string;
}

/**
 * Selects PaddleOCR (PP-OCRv5/v6 ONNX) on WebGPU/CPU when installed and not in Data Saver,
 * falling back to lightweight self-hosted Tesseract.js (~4.3 MB trained data per script).
 */
export async function selectOcrBackend(
  installedPackIds: readonly string[],
  options: { preferEngine?: 'auto' | 'paddle' | 'tesseract'; dataSaver?: boolean } = {}
): Promise<OcrBackendChoice> {
  const prefer = options.preferEngine ?? 'auto';
  const hasPaddle = installedPackIds.includes(PADDLE_OCR_PACK_ID);
  const hasTesseract = installedPackIds.includes(TESSERACT_FALLBACK_PACK_ID);

  if (prefer === 'paddle' || (prefer === 'auto' && !options.dataSaver && hasPaddle)) {
    assertPackInstalled(PADDLE_OCR_PACK_ID, installedPackIds, 'PaddleOCR PP-OCRv5/v6');
    const prov = await resolveAiExecutionProvider();
    return {
      engine: 'paddleocr-onnx',
      provider: prov.provider,
      selfHostedBaseUrl: '/packs/models/paddleocr/'
    };
  }

  if (hasTesseract || prefer === 'tesseract') {
    assertPackInstalled(TESSERACT_FALLBACK_PACK_ID, installedPackIds, 'Tesseract.js Offline (~4.3 MB)');
    return {
      engine: 'tesseract-js',
      provider: 'wasm',
      selfHostedBaseUrl: '/packs/tessdata/'
    };
  }

  // Neither pack is installed — fail closed with explicit Offline Pack Manager guidance.
  assertPackInstalled(PADDLE_OCR_PACK_ID, installedPackIds, 'PaddleOCR PP-OCRv5/v6 (or Tesseract Fallback)');
  throw new Error('Unreachable');
}

/**
 * Embeds an invisible searchable OCR text layer (opacity: 0) into a PDF so
 * Sanitize-by-Reconstruction outputs remain selectable and searchable offline.
 */
export async function embedSearchableTextLayer(
  pdfBytes: Uint8Array,
  pagesOcr: readonly PageOcrResult[]
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();

  for (const ocrPage of pagesOcr) {
    const page = pages[ocrPage.pageIndex];
    if (page === undefined) continue;
    const { width: pdfW, height: pdfH } = page.getSize();
    const scaleX = ocrPage.pageWidth > 0 ? pdfW / ocrPage.pageWidth : 1;
    const scaleY = ocrPage.pageHeight > 0 ? pdfH / ocrPage.pageHeight : 1;

    for (const box of ocrPage.boxes) {
      const cleaned = box.text.replace(/[^\x20-\x7E]/g, ' ').trim();
      if (cleaned.length === 0) continue;
      const fontSize = Math.max(4, Math.min(48, box.height * scaleY * 0.85));
      const x = box.x * scaleX;
      // Flip top-down OCR pixel Y into bottom-up PDF coordinate space.
      const y = Math.max(0, pdfH - (box.y + box.height) * scaleY);
      page.drawText(cleaned, {
        x,
        y,
        size: fontSize,
        font,
        color: rgb(0, 0, 0),
        opacity: 0
      });
    }
  }

  return doc.save({ useObjectStreams: true, addDefaultPage: false });
}
