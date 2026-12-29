import { Camera, Download, Plus, Trash2 } from 'lucide-react';
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  PageSizes,
  StandardFonts,
  rgb
} from 'pdf-lib';
import { useEffect, useRef, useState } from 'react';
import { loadPdfDocumentLocal } from '@workbench/engine-pdf-compliance';
import { formatBytes } from '../../lib/pack-manager.ts';

function downloadBytes(bytes: Uint8Array, name: string, mime = 'application/pdf'): void {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const url = URL.createObjectURL(new Blob([ab], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface OverlayItem {
  readonly id: number;
  readonly kind: 'text' | 'rect' | 'redact';
  /** Normalized 0..1 coordinates relative to rendered page preview. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly text?: string;
  readonly fontSize?: number;
  readonly colorHex?: string;
}

function hexToPdfRgb(hex: string) {
  const h = hex.replace('#', '').padEnd(6, '0');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  return rgb(Number.isFinite(r) ? r : 0.1, Number.isFinite(g) ? g : 0.1, Number.isFinite(b) ? b : 0.2);
}

function sanitizeAscii(raw: string): string {
  return raw.replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');
}

interface CanvasOverlayProps {
  readonly mode: 'edit' | 'redact';
  readonly file: { name: string; bytes: Uint8Array };
  readonly onStatus: (msg: string) => void;
  readonly onError: (msg: string | null) => void;
}

/** Real interactive PDF page canvas editor (`edit`) & Sanitize-by-Reconstruction blackout (`redact`). */
export function PdfCanvasEditor({ mode, file, onStatus, onError }: CanvasOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [numPages, setNumPages] = useState(1);
  const [baseImg, setBaseImg] = useState<ImageData | null>(null);
  const [overlays, setOverlays] = useState<OverlayItem[]>([]);
  const [toolKind, setToolKind] = useState<'text' | 'rect' | 'redact'>(mode === 'redact' ? 'redact' : 'text');
  const [textInput, setTextInput] = useState('Approved locally');
  const [fontSize, setFontSize] = useState(18);
  const [colorHex, setColorHex] = useState('#2563eb');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setOverlays([]);
    onError(null);
    const base = import.meta.env.BASE_URL || '/';
    void (async () => {
      try {
        const doc = await loadPdfDocumentLocal(file.bytes, `${base}wasm/pdf/pdf.worker.min.mjs`);
        try {
          if (cancelled) return;
          setNumPages(doc.numPages);
          const safePage = Math.max(1, Math.min(pageNum, doc.numPages));
          const rendered = await doc.renderPageToCanvas(safePage, 1.4);
          if (cancelled) return;
          const target = canvasRef.current;
          if (!target) return;
          target.width = rendered.width;
          target.height = rendered.height;
          const ctx = target.getContext('2d');
          if (!ctx) return;
          ctx.drawImage(rendered, 0, 0);
          setBaseImg(ctx.getImageData(0, 0, target.width, target.height));
          onStatus(`Rendered page ${safePage} of ${doc.numPages} — click or drag on the page`);
        } finally {
          await doc.destroy();
        }
      } catch (err) {
        if (!cancelled) onError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => { cancelled = true; };
  }, [file, pageNum]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !baseImg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(baseImg, 0, 0);
    for (const ov of overlays) {
      const px = ov.x * canvas.width;
      const py = ov.y * canvas.height;
      const pw = ov.w * canvas.width;
      const ph = ov.h * canvas.height;
      if (ov.kind === 'redact') {
        ctx.fillStyle = '#000000';
        ctx.fillRect(px, py, pw, ph);
      } else if (ov.kind === 'rect') {
        ctx.strokeStyle = ov.colorHex ?? '#2563eb';
        ctx.lineWidth = 3;
        ctx.strokeRect(px, py, pw, ph);
      } else if (ov.kind === 'text') {
        ctx.fillStyle = ov.colorHex ?? '#2563eb';
        ctx.font = `bold ${(ov.fontSize ?? 18) * 1.4}px sans-serif`;
        ctx.fillText(ov.text ?? '', px, py + (ov.fontSize ?? 18) * 1.4);
      }
    }
  }, [baseImg, overlays]);

  const toNorm = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width))),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)))
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const pt = toNorm(e.clientX, e.clientY);
    if (toolKind === 'text' && mode === 'edit') {
      setOverlays((prev) => [
        ...prev,
        { id: Date.now(), kind: 'text', x: pt.x, y: pt.y, w: 0, h: 0, text: textInput, fontSize, colorHex }
      ]);
      return;
    }
    dragStartRef.current = pt;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>): void => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    if (!start) return;
    const end = toNorm(e.clientX, e.clientY);
    const x = Math.min(start.x, end.x);
    const y = Math.min(start.y, end.y);
    const w = Math.abs(end.x - start.x);
    const h = Math.abs(end.y - start.y);
    if (w < 0.01 && h < 0.01) return;
    setOverlays((prev) => [
      ...prev,
      { id: Date.now(), kind: mode === 'redact' ? 'redact' : 'rect', x, y, w, h, colorHex }
    ]);
  };

  const exportResult = async (): Promise<void> => {
    setBusy(true);
    onError(null);
    try {
      if (mode === 'redact') {
        // High-assurance Sanitize-by-Reconstruction: burn black boxes into PNG pixels so hidden text is permanently destroyed.
        const base = import.meta.env.BASE_URL || '/';
        const srcDoc = await loadPdfDocumentLocal(file.bytes, `${base}wasm/pdf/pdf.worker.min.mjs`);
        const outDoc = await PDFDocument.create();
        try {
          for (let i = 1; i <= srcDoc.numPages; i += 1) {
            const pgCanvas = await srcDoc.renderPageToCanvas(i, 1.8);
            const pctx = pgCanvas.getContext('2d');
            if (pctx && i === pageNum) {
              pctx.fillStyle = '#000000';
              for (const ov of overlays) {
                pctx.fillRect(ov.x * pgCanvas.width, ov.y * pgCanvas.height, ov.w * pgCanvas.width, ov.h * pgCanvas.height);
              }
            }
            const blob = await new Promise<Blob>((resolve, reject) =>
              pgCanvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png')
            );
            const png = await outDoc.embedPng(new Uint8Array(await blob.arrayBuffer()));
            const p = outDoc.addPage([pgCanvas.width / 1.8, pgCanvas.height / 1.8]);
            p.drawImage(png, { x: 0, y: 0, width: p.getWidth(), height: p.getHeight() });
          }
        } finally {
          await srcDoc.destroy();
        }
        const bytes = await outDoc.save({ useObjectStreams: true });
        downloadBytes(bytes, `redacted-${file.name}`);
        onStatus(`Exported permanently redacted PDF (${formatBytes(bytes.byteLength)}, ${overlays.length} box(es) burned into pixels)`);
      } else {
        const doc = await PDFDocument.load(file.bytes);
        const font = await doc.embedFont(StandardFonts.HelveticaBold);
        const pg = doc.getPage(Math.max(0, Math.min(pageNum - 1, doc.getPageCount() - 1)));
        const { width, height } = pg.getSize();
        for (const ov of overlays) {
          if (ov.kind === 'text') {
            const sz = ov.fontSize ?? 18;
            pg.drawText(sanitizeAscii(ov.text ?? ''), {
              x: ov.x * width,
              y: height - ov.y * height - sz,
              size: sz,
              font,
              color: hexToPdfRgb(ov.colorHex ?? '#2563eb')
            });
          } else if (ov.kind === 'rect') {
            pg.drawRectangle({
              x: ov.x * width,
              y: height - (ov.y + ov.h) * height,
              width: ov.w * width,
              height: ov.h * height,
              borderColor: hexToPdfRgb(ov.colorHex ?? '#2563eb'),
              borderWidth: 2
            });
          }
        }
        const bytes = await doc.save({ useObjectStreams: true });
        downloadBytes(bytes, `edited-${file.name}`);
        onStatus(`Saved edited PDF (${overlays.length} annotation(s), ${formatBytes(bytes.byteLength)})`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3" data-testid={`pdf-canvas-${mode}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {mode === 'edit' ? (
          <>
            <button type="button" onClick={() => setToolKind('text')} className={`rounded-lg px-2.5 py-1.5 font-medium ${toolKind === 'text' ? 'cq-chip-brand' : 'cq-btn-ghost'}`}>
              Add Text
            </button>
            <button type="button" onClick={() => setToolKind('rect')} className={`rounded-lg px-2.5 py-1.5 font-medium ${toolKind === 'rect' ? 'cq-chip-brand' : 'cq-btn-ghost'}`}>
              Draw Box
            </button>
            <input type="text" value={textInput} onChange={(e) => setTextInput(e.target.value)} aria-label="Annotation text" className="cq-well w-44 rounded-lg px-2.5 py-1.5" />
            <input type="number" min={8} max={72} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value) || 16)} aria-label="Font size" className="cq-well w-16 rounded-lg px-2 py-1.5 font-mono" />
            <input type="color" value={colorHex} onChange={(e) => setColorHex(e.target.value)} aria-label="Annotation color" />
          </>
        ) : (
          <span className="cq-warn-box rounded-lg px-3 py-1.5">
            Drag to draw blackout boxes. Export permanently flattens pages to pixels so hidden underlying text is destroyed.
          </span>
        )}
        <button
          type="button"
          onClick={() => setOverlays((prev) => prev.slice(0, -1))}
          disabled={overlays.length === 0}
          className="cq-btn-ghost rounded-lg px-2.5 py-1.5 disabled:opacity-40"
        >
          Undo ({overlays.length})
        </button>
        {numPages > 1 && (
          <label className="flex items-center gap-1 font-mono">
            Page
            <input type="number" min={1} max={numPages} value={pageNum} onChange={(e) => setPageNum(Math.max(1, Math.min(numPages, Number(e.target.value) || 1)))} className="cq-well w-14 rounded px-2 py-1" />
            / {numPages}
          </label>
        )}
        <button
          type="button"
          onClick={() => setOverlays((prev) => [...prev, { id: Date.now(), kind: mode === 'redact' ? 'redact' : 'rect', x: 0.1, y: 0.1, w: 0.35, h: 0.1, colorHex }])}
          className="cq-btn-ghost rounded-lg px-2.5 py-1.5"
        >
          {mode === 'redact' ? '+ Sample Box' : '+ Sample Rect'}
        </button>
        <button type="button" disabled={busy} onClick={() => void exportResult()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold">
          <Download className="h-3.5 w-3.5" /> {busy ? 'Exporting…' : mode === 'redact' ? 'Export Redacted PDF' : 'Export Edited PDF'}
        </button>
      </div>
      <div className="cq-checkerboard overflow-auto rounded-xl p-3 text-center">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          className="cq-canvas-preview mx-auto cursor-crosshair border cq-divider bg-white"
        />
      </div>
    </div>
  );
}

interface FormFieldEntry {
  readonly name: string;
  readonly type: 'text' | 'checkbox' | 'dropdown' | 'radio' | 'other';
  value: string | boolean;
  readonly options?: readonly string[];
}

export function PdfFormsEditor({
  file,
  onStatus,
  onError
}: {
  readonly file: { name: string; bytes: Uint8Array };
  readonly onStatus: (msg: string) => void;
  readonly onError: (msg: string | null) => void;
}) {
  const [fields, setFields] = useState<FormFieldEntry[]>([]);
  const [flattenOnSave, setFlattenOnSave] = useState(false);
  const [newFieldName, setNewFieldName] = useState('signature_name');
  const [newFieldType, setNewFieldType] = useState<'text' | 'checkbox'>('text');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      onError(null);
      try {
        const doc = await PDFDocument.load(file.bytes);
        const form = doc.getForm();
        const found: FormFieldEntry[] = form.getFields().map((f) => {
          const name = f.getName();
          if (f instanceof PDFTextField) return { name, type: 'text', value: f.getText() ?? '' };
          if (f instanceof PDFCheckBox) return { name, type: 'checkbox', value: f.isChecked() };
          if (f instanceof PDFDropdown) return { name, type: 'dropdown', value: f.getSelected()[0] ?? '', options: f.getOptions() };
          if (f instanceof PDFOptionList) return { name, type: 'dropdown', value: f.getSelected()[0] ?? '', options: f.getOptions() };
          if (f instanceof PDFRadioGroup) return { name, type: 'radio', value: f.getSelected() ?? '', options: f.getOptions() };
          return { name, type: 'other', value: '' };
        });
        setFields(found);
        onStatus(`Detected ${found.length} AcroForm field(s) in ${file.name}`);
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err));
      }
    })();
  }, [file]);

  const savePdf = async (addNew = false): Promise<void> => {
    setBusy(true);
    onError(null);
    try {
      const doc = await PDFDocument.load(file.bytes);
      const form = doc.getForm();
      for (const f of fields) {
        try {
          if (f.type === 'text') form.getTextField(f.name).setText(String(f.value));
          else if (f.type === 'checkbox') {
            if (f.value === true) form.getCheckBox(f.name).check();
            else form.getCheckBox(f.name).uncheck();
          } else if (f.type === 'dropdown' && String(f.value)) {
            form.getDropdown(f.name).select(String(f.value));
          } else if (f.type === 'radio' && String(f.value)) {
            form.getRadioGroup(f.name).select(String(f.value));
          }
        } catch { /* field mismatch */ }
      }
      if (addNew && newFieldName.trim().length > 0) {
        const pg = doc.getPage(0);
        const name = newFieldName.trim();
        const yPos = Math.max(40, pg.getHeight() - 100 - fields.length * 38);
        if (newFieldType === 'checkbox') {
          const cb = form.createCheckBox(name);
          cb.addToPage(pg, { x: 48, y: yPos, width: 18, height: 18 });
        } else {
          const tf = form.createTextField(name);
          tf.setText('');
          tf.addToPage(pg, { x: 48, y: yPos, width: 220, height: 26 });
        }
        setFields((prev) => [...prev, { name, type: newFieldType, value: newFieldType === 'checkbox' ? false : '' }]);
      }
      if (flattenOnSave && !addNew) form.flatten();
      const bytes = await doc.save({ useObjectStreams: true });
      downloadBytes(bytes, `${addNew ? 'form-' : flattenOnSave ? 'filled-flat-' : 'filled-'}${file.name}`);
      onStatus(addNew ? `Added fillable field "${newFieldName.trim()}" and downloaded PDF` : `Saved PDF form (${formatBytes(bytes.byteLength)})`);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 text-xs" data-testid="pdf-forms-editor">
      <div className="flex flex-wrap items-center gap-2">
        <input type="text" value={newFieldName} onChange={(e) => setNewFieldName(e.target.value)} placeholder="New field name" className="cq-well w-44 rounded-lg px-2.5 py-1.5 font-mono" />
        <select value={newFieldType} onChange={(e) => setNewFieldType(e.target.value as 'text' | 'checkbox')} className="cq-well rounded-lg px-2 py-1.5">
          <option value="text">Text Field</option>
          <option value="checkbox">Checkbox</option>
        </select>
        <button type="button" disabled={busy} onClick={() => void savePdf(true)} className="cq-btn-ghost inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium">
          <Plus className="h-3.5 w-3.5" /> Add Field &amp; Export
        </button>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={flattenOnSave} onChange={(e) => setFlattenOnSave(e.target.checked)} />
          Flatten on save
        </label>
        <button type="button" disabled={busy} onClick={() => void savePdf(false)} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 font-semibold">
          <Download className="h-3.5 w-3.5" /> Save Filled PDF
        </button>
      </div>
      {fields.length === 0 ? (
        <div className="cq-well rounded-xl p-4 cq-text-dim">No existing form fields found in this PDF — use &quot;Add Field &amp; Export&quot; above to create fillable text fields or checkboxes.</div>
      ) : (
        <ul className="space-y-2">
          {fields.map((f, idx) => (
            <li key={`${f.name}-${idx}`} className="cq-well flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2">
              <span className="font-mono font-semibold">{f.name} <span className="cq-text-dim">({f.type})</span></span>
              {f.type === 'checkbox' ? (
                <input
                  type="checkbox"
                  checked={f.value === true}
                  onChange={(e) => setFields((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.checked } : it)))}
                />
              ) : f.options && f.options.length > 0 ? (
                <select
                  value={String(f.value)}
                  onChange={(e) => setFields((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)))}
                  className="cq-panel rounded px-2 py-1"
                >
                  <option value="">(Select)</option>
                  {f.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                </select>
              ) : (
                <input
                  type="text"
                  value={String(f.value)}
                  onChange={(e) => setFields((prev) => prev.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)))}
                  className="cq-panel w-56 rounded px-2 py-1"
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ScanToPdfPanel({
  onStatus,
  onError
}: {
  readonly onStatus: (msg: string) => void;
  readonly onError: (msg: string | null) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [enhanceBw, setEnhanceBw] = useState(true);
  const [snaps, setSnaps] = useState<{ id: number; png: Uint8Array; previewUrl: string }[]>([]);

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    snaps.forEach((s) => URL.revokeObjectURL(s.previewUrl));
  }, []);

  const startCam = async (): Promise<void> => {
    onError(null);
    try {
      const md = navigator.mediaDevices;
      if (!md) throw new Error('Camera API unavailable in this browser.');
      const stream = await md.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play();
      }
      setCameraOn(true);
      onStatus('Camera ready — tap Capture Scan Page');
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  };

  const stopCam = (): void => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOn(false);
  };

  const addCanvasScan = async (source: HTMLCanvasElement): Promise<void> => {
    if (enhanceBw) {
      const ctx = source.getContext('2d');
      if (ctx) {
        const img = ctx.getImageData(0, 0, source.width, source.height);
        for (let i = 0; i < img.data.length; i += 4) {
          const lum = 0.299 * img.data[i]! + 0.587 * img.data[i + 1]! + 0.114 * img.data[i + 2]!;
          const v = Math.min(255, Math.max(0, (lum - 128) * 1.4 + 145));
          img.data[i] = v;
          img.data[i + 1] = v;
          img.data[i + 2] = v;
        }
        ctx.putImageData(img, 0, 0);
      }
    }
    const blob = await new Promise<Blob>((resolve, reject) =>
      source.toBlob((b) => (b ? resolve(b) : reject(new Error('Scan capture failed'))), 'image/png')
    );
    const png = new Uint8Array(await blob.arrayBuffer());
    setSnaps((prev) => [...prev, { id: Date.now() + prev.length, png, previewUrl: URL.createObjectURL(blob) }]);
    onStatus(`Added scan page #${snaps.length + 1}`);
  };

  const snapFromCamera = async (): Promise<void> => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    await addCanvasScan(c);
  };

  const addFromFiles = async (files: FileList | null): Promise<void> => {
    if (!files) return;
    for (const f of Array.from(files)) {
      const bmp = await createImageBitmap(f);
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0);
        await addCanvasScan(c);
      }
      bmp.close();
    }
  };

  const buildPdf = async (): Promise<void> => {
    if (snaps.length === 0) {
      onError('Capture or choose at least 1 scan image first.');
      return;
    }
    const doc = await PDFDocument.create();
    const [a4w, a4h] = PageSizes.A4;
    for (const s of snaps) {
      const img = await doc.embedPng(s.png);
      const p = doc.addPage([a4w, a4h]);
      const scale = Math.min((a4w - 32) / img.width, (a4h - 32) / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      p.drawImage(img, { x: (a4w - w) / 2, y: (a4h - h) / 2, width: w, height: h });
    }
    const bytes = await doc.save({ useObjectStreams: true });
    downloadBytes(bytes, 'scanned-document.pdf');
    onStatus(`Exported ${snaps.length}-page scanned PDF (${formatBytes(bytes.byteLength)})`);
  };

  return (
    <div className="space-y-3 text-xs" data-testid="scan-to-pdf-panel">
      <div className="flex flex-wrap items-center gap-2">
        {!cameraOn ? (
          <button type="button" onClick={() => void startCam()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold">
            <Camera className="h-3.5 w-3.5" /> Open Camera
          </button>
        ) : (
          <>
            <button type="button" onClick={() => void snapFromCamera()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold">
              <Camera className="h-3.5 w-3.5" /> Capture Scan Page
            </button>
            <button type="button" onClick={stopCam} className="cq-btn-ghost rounded-lg px-3 py-2 font-medium">Close Camera</button>
          </>
        )}
        <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-ghost rounded-lg px-3 py-2 font-medium">
          Add Photo(s)
        </button>
        <input ref={fileRef} type="file" multiple accept="image/*" className="hidden" onChange={(e) => void addFromFiles(e.target.files)} />
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={enhanceBw} onChange={(e) => setEnhanceBw(e.target.checked)} />
          Document contrast boost
        </label>
        <button type="button" disabled={snaps.length === 0} onClick={() => void buildPdf()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold disabled:opacity-45">
          <Download className="h-3.5 w-3.5" /> Export PDF ({snaps.length})
        </button>
      </div>
      <video ref={videoRef} autoPlay muted playsInline className={cameraOn ? 'cq-canvas-preview max-h-80 rounded-xl border cq-divider' : 'hidden'} />
      {snaps.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {snaps.map((s, i) => (
            <div key={s.id} className="cq-well relative rounded-xl p-2">
              <img src={s.previewUrl} alt={`Scan page ${i + 1}`} className="w-full rounded-lg object-contain" />
              <div className="mt-1 flex items-center justify-between font-mono text-[10px]">
                <span>Page {i + 1}</span>
                <button type="button" onClick={() => setSnaps((prev) => prev.filter((x) => x.id !== s.id))} aria-label={`Remove scan page ${i + 1}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
