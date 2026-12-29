/**
 * Clean re-export of pdfjs-dist for offline same-origin PDF rasterization & text extraction.
 * Caller MUST set workerSrc to the self-hosted `${BASE_URL}wasm/pdf/pdf.worker.min.mjs`.
 */
export async function loadPdfDocumentLocal(
  pdfBytes: Uint8Array,
  workerSrc: string
): Promise<{
  numPages: number;
  renderPageToCanvas: (pageNum: number, scale: number) => Promise<HTMLCanvasElement>;
  extractAllText: (maxPages?: number) => Promise<string>;
  destroy: () => Promise<void>;
}> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  const copy = new Uint8Array(pdfBytes.byteLength);
  copy.set(pdfBytes);
  const task = pdfjs.getDocument({
    data: copy,
    useSystemFonts: true,
    useWorkerFetch: false,
    disableFontFace: false
  });
  const doc = await task.promise;

  return {
    numPages: doc.numPages,
    renderPageToCanvas: async (pageNum: number, scale = 1.5): Promise<HTMLCanvasElement> => {
      const page = await doc.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext('2d');
      if (ctx === null) throw new Error('Canvas 2D context unavailable.');
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      page.cleanup();
      return canvas;
    },
    extractAllText: async (maxPages = 50): Promise<string> => {
      const limit = Math.min(doc.numPages, maxPages);
      const parts: string[] = [];
      for (let i = 1; i <= limit; i += 1) {
        const page = await doc.getPage(i);
        const content = await page.getTextContent();
        const line = content.items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ')
          .replace(/[ \t]+/g, ' ')
          .trim();
        parts.push(`--- Page ${i} ---\n${line}`);
        page.cleanup();
      }
      return parts.join('\n\n');
    },
    destroy: async (): Promise<void> => {
      await task.destroy();
    }
  };
}
