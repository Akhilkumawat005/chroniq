import { ArrowDown, ArrowUp, Download, Trash2, Upload } from 'lucide-react';
import { PDFDocument, PageSizes, StandardFonts, degrees, rgb } from 'pdf-lib';
import { useRef, useState } from 'react';
import { compressImageWasm } from '@workbench/engine-compress';
import {
  convertPdfToDocx,
  convertPdfToMarkdown,
  convertPdfToPptx,
  convertPdfToXlsx,
  loadPdfDocumentLocal
} from '@workbench/engine-pdf-compliance';
import { computeLineDiff, type DiffRow } from '../../lib/ops/text-ops.ts';
import { PdfCanvasEditor, PdfFormsEditor, ScanToPdfPanel } from './PdfInteractiveTools.tsx';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { isolateBridge } from '../../lib/isolate-bridge.ts';
import { formatBytes } from '../../lib/pack-manager.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly volatileRamOnly: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

function downloadBytes(bytes: Uint8Array, name: string, mime = 'application/pdf'): void {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const url = URL.createObjectURL(new Blob([ab], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseIndices(spec: string, total: number): number[] {
  const out: number[] = [];
  for (const part of spec.split(',')) {
    const t = part.trim();
    if (!t) continue;
    if (t.includes('-')) {
      const [s, e] = t.split('-').map(Number);
      if (Number.isInteger(s) && Number.isInteger(e)) {
        for (let i = Math.max(1, s!); i <= Math.min(total, e!); i += 1) out.push(i - 1);
      }
    } else {
      const p = Number(t);
      if (Number.isInteger(p) && p >= 1 && p <= total) out.push(p - 1);
    }
  }
  return out;
}

export default function PdfStudioWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [files, setFiles] = useState<{ name: string; bytes: Uint8Array; pages: number; type: string }[]>([]);
  const [rangeSpec, setRangeSpec] = useState('1');
  const [oddEven, setOddEven] = useState<'odd' | 'even'>('odd');
  const [rotateDeg, setRotateDeg] = useState<90 | 180 | 270>(90);
  const [stampText, setStampText] = useState(p === 'bates' ? 'CASE' : p === 'date-stamp' ? new Date().toISOString().slice(0, 10) : 'CONFIDENTIAL');
  const [paperSize, setPaperSize] = useState<'A4' | 'Letter' | 'Legal'>('A4');
  const [password, setPassword] = useState('');
  const [plainInput, setPlainInput] = useState(
    tool.slug === 'html-to-pdf'
      ? '<h1>Chroniq Report</h1>\n<p>Rendered cleanly offline via safe DOMParser with zero external URL requests.</p>\n<ul><li>Styled headings</li><li>Bullet lists</li><li>Multi-page pagination</li></ul>'
      : '# Chroniq Document\n\nGenerated 100% locally in your browser without server uploads.\n\n## Highlights\n- Styled headings\n- Multi-page pagination'
  );
  const [report, setReport] = useState('');
  const [compareRows, setCompareRows] = useState<DiffRow[]>([]);
  const [status, setStatus] = useState(p === 'merge' ? 'Drop PDFs to merge' : p === 'compare' ? 'Select 2 PDFs to compare' : `Ready for ${tool.name}`);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUpload = async (list: FileList | null): Promise<void> => {
    if (!list || list.length === 0) return;
    setError(null); setReport(''); setCompareRows([]);
    const next: { name: string; bytes: Uint8Array; pages: number; type: string }[] = [];
    for (const f of Array.from(list)) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let pages = 1;
      if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
        try {
          const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
          pages = doc.getPageCount();
        } catch { pages = 0; }
      }
      next.push({ name: f.name, bytes, pages, type: f.type || 'application/octet-stream' });
    }
    setFiles((prev) => (p === 'merge' || p === 'images-to-pdf' || p === 'compare' ? [...prev, ...next] : next));
    setStatus(`Loaded ${next.length} file(s) locally`);
  };

  const runAction = async (): Promise<void> => {
    setBusy(true); setError(null);
    try {
      if (p === 'text-to-pdf') {
        const doc = await PDFDocument.create();
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const bold = await doc.embedFont(StandardFonts.HelveticaBold);
        const [pageW, pageH] = PageSizes.A4;
        const margin = 48;
        const maxWidth = pageW - margin * 2;
        let page = doc.addPage([pageW, pageH]);
        let y = pageH - margin;

        const cleanLine = (s: string): string => s
          .replace(/[\u2018\u2019]/g, "'")
          .replace(/[\u201C\u201D]/g, '"')
          .replace(/[\u2013\u2014]/g, '-')
          .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ');

        const drawBlock = (text: string, size: number, useBold: boolean, gapAfter = 6): void => {
          const f = useBold ? bold : font;
          const words = cleanLine(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
          const lines: string[] = [];
          let cur = '';
          for (const w of words) {
            const cand = cur ? `${cur} ${w}` : w;
            if (f.widthOfTextAtSize(cand, size) <= maxWidth) {
              cur = cand;
            } else {
              if (cur) lines.push(cur);
              if (f.widthOfTextAtSize(w, size) <= maxWidth) {
                cur = w;
              } else {
                // Hard-break extra-long tokens cleanly so drawText never overflows page width.
                let rest = w;
                while (rest.length > 0) {
                  let lo = 1;
                  let hi = rest.length;
                  while (lo < hi) {
                    const mid = (lo + hi + 1) >> 1;
                    if (f.widthOfTextAtSize(rest.slice(0, mid), size) <= maxWidth) lo = mid;
                    else hi = mid - 1;
                  }
                  lines.push(rest.slice(0, lo));
                  rest = rest.slice(lo);
                }
                cur = '';
              }
            }
          }
          if (cur) lines.push(cur);
          if (lines.length === 0) { y -= size * 0.8; return; }
          const lh = size * 1.4;
          for (const ln of lines) {
            if (y - lh < margin) {
              page = doc.addPage([pageW, pageH]);
              y = pageH - margin;
            }
            page.drawText(ln, { x: margin, y: y - size, size, font: f, color: rgb(0.08, 0.1, 0.18) });
            y -= lh;
          }
          y -= gapAfter;
        };

        const stripInlineMd = (s: string): string => s
          .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\*([^*]+)\*/g, '$1')
          .replace(/`([^`]+)`/g, '$1');

        if (tool.slug === 'html-to-pdf') {
          const parsed = new DOMParser().parseFromString(plainInput, 'text/html');
          const BLOCK_SEL = 'h1, h2, h3, p, li, blockquote, pre';
          const nodes = Array.from(parsed.body.querySelectorAll(BLOCK_SEL)).filter(
            (el) => el.querySelector(BLOCK_SEL) === null
          );
          if (nodes.length === 0) {
            for (const line of (parsed.body.textContent ?? '').split(/\r?\n/)) drawBlock(line, 11, false, 3);
          } else {
            nodes.forEach((el) => {
              const tag = el.tagName.toLowerCase();
              const txt = el.textContent ?? '';
              if (tag === 'h1') drawBlock(txt, 19, true, 8);
              else if (tag === 'h2') drawBlock(txt, 15, true, 6);
              else if (tag === 'h3') drawBlock(txt, 13, true, 5);
              else if (tag === 'li') drawBlock(`* ${txt}`, 11, false, 3);
              else drawBlock(txt, 11, false, 5);
            });
          }
        } else if (tool.slug === 'markdown-to-pdf') {
          for (const raw of plainInput.split(/\r?\n/)) {
            if (raw.startsWith('### ')) drawBlock(stripInlineMd(raw.slice(4)), 13, true, 5);
            else if (raw.startsWith('## ')) drawBlock(stripInlineMd(raw.slice(3)), 15, true, 6);
            else if (raw.startsWith('# ')) drawBlock(stripInlineMd(raw.slice(2)), 19, true, 8);
            else if (raw.startsWith('- ') || raw.startsWith('* ')) drawBlock(`* ${stripInlineMd(raw.slice(2))}`, 11, false, 3);
            else drawBlock(stripInlineMd(raw), 11, false, 4);
          }
        } else {
          for (const raw of plainInput.split(/\r?\n/)) drawBlock(raw, 11, false, 3);
        }

        const out = await doc.save({ useObjectStreams: true });
        downloadBytes(out, `${tool.slug}.pdf`);
        setStatus(`Exported ${doc.getPageCount()}-page PDF (${formatBytes(out.byteLength)}) locally`);
        return;
      }

      const first = files[0];
      if (!first) { setError('Please select a file first.'); return; }

      if (p === 'unlock') {
        const pw = password;
        setPassword('');
        const base = import.meta.env.BASE_URL || '/';
        const wasmRes = await fetch(`${base}wasm/pdf/qpdf.wasm`);
        if (!wasmRes.ok) throw new Error(`Failed to load local qpdf.wasm (${wasmRes.status}).`);
        const wasmBinary = await wasmRes.arrayBuffer();
        const ab = new ArrayBuffer(first.bytes.byteLength);
        new Uint8Array(ab).set(first.bytes);
        const res = await isolateBridge.runWorker(
          'pdf-ooxml',
          'pdf.decrypt.qpdf',
          { id: `unlock-${Date.now()}`, mimeType: 'application/pdf', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          { password: pw, wasmBinary },
          props.volatileRamOnly,
          `unlock-job-${Date.now()}`
        );
        setReport(JSON.stringify(res.output.metadata, null, 2));
        setStatus(`Unlocked PDF via qpdf-wasm (${res.metrics.durationMs} ms)`);
        if (res.output.buffer) {
          downloadBytes(new Uint8Array(res.output.buffer), res.output.filename);
        }
        return;
      }

      if (p === 'repair') {
        const base = import.meta.env.BASE_URL || '/';
        const wasmRes = await fetch(`${base}wasm/pdf/qpdf.wasm`);
        if (!wasmRes.ok) throw new Error(`Failed to load local qpdf.wasm (${wasmRes.status}).`);
        const wasmBinary = await wasmRes.arrayBuffer();
        const ab = new ArrayBuffer(first.bytes.byteLength);
        new Uint8Array(ab).set(first.bytes);
        const res = await isolateBridge.runWorker(
          'pdf-ooxml',
          'pdf.repair.qpdf',
          { id: `repair-${Date.now()}`, mimeType: 'application/pdf', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          { wasmBinary },
          props.volatileRamOnly,
          `repair-job-${Date.now()}`
        );
        setReport(JSON.stringify({ ...res.output.metadata, warnings: res.warnings }, null, 2));
        setStatus(`Repaired PDF via qpdf-wasm (${res.metrics.durationMs} ms)`);
        if (res.output.buffer) {
          downloadBytes(new Uint8Array(res.output.buffer), res.output.filename);
        }
        return;
      }

      if (p === 'pdf-to-markdown') {
        const base = import.meta.env.BASE_URL || '/';
        const stem = first.name.replace(/\.pdf$/i, '') || 'document';
        const out = await convertPdfToMarkdown(first.bytes, `${base}wasm/pdf/pdf.worker.min.mjs`);
        setReport(out.markdown);
        downloadBytes(new TextEncoder().encode(out.markdown), `${stem}.md`, 'text/markdown');
        setStatus(`Exported Markdown (${out.pages} page(s), ${out.headings} heading(s))`);
        return;
      }

      if (p === 'compare') {
        if (files.length < 2) { setError('Add 2 PDFs to compare side-by-side.'); return; }
        const base = import.meta.env.BASE_URL || '/';
        const workerSrc = `${base}wasm/pdf/pdf.worker.min.mjs`;
        const docA = await loadPdfDocumentLocal(files[0]!.bytes, workerSrc);
        const docB = await loadPdfDocumentLocal(files[1]!.bytes, workerSrc);
        try {
          const [textA, textB] = await Promise.all([docA.extractAllText(50), docB.extractAllText(50)]);
          const diff = computeLineDiff(textA, textB);
          const changed = diff.filter((r) => r.kind !== 'same').length;
          setCompareRows(diff.slice(0, 400));
          setReport(JSON.stringify({
            fileA: { name: files[0]!.name, pages: docA.numPages, bytes: files[0]!.bytes.byteLength },
            fileB: { name: files[1]!.name, pages: docB.numPages, bytes: files[1]!.bytes.byteLength },
            pageDelta: docB.numPages - docA.numPages,
            byteDelta: files[1]!.bytes.byteLength - files[0]!.bytes.byteLength,
            changedLines: changed,
            totalLines: diff.length
          }, null, 2));
          setStatus(`Compared 2 PDFs: ${changed} differing line(s) across ${Math.max(docA.numPages, docB.numPages)} page(s)`);
        } finally {
          await Promise.all([docA.destroy(), docB.destroy()]);
        }
        return;
      }

      if (p === 'pdf-to-docx' || p === 'pdf-to-pptx' || p === 'pdf-to-xlsx') {
        const base = import.meta.env.BASE_URL || '/';
        const workerSrc = `${base}wasm/pdf/pdf.worker.min.mjs`;
        const stem = first.name.replace(/\.pdf$/i, '') || 'document';
        if (p === 'pdf-to-docx') {
          const out = await convertPdfToDocx(first.bytes, workerSrc);
          downloadBytes(out.bytes, `${stem}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
          setReport(JSON.stringify({ output: `${stem}.docx`, pages: out.pages, paragraphs: out.paragraphs, bytes: out.bytes.byteLength }, null, 2));
          setStatus(`Exported editable DOCX (${out.paragraphs} paragraphs, ${formatBytes(out.bytes.byteLength)})`);
        } else if (p === 'pdf-to-pptx') {
          const out = await convertPdfToPptx(first.bytes, workerSrc);
          downloadBytes(out.bytes, `${stem}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
          setReport(JSON.stringify({ output: `${stem}.pptx`, slides: out.slides, bytes: out.bytes.byteLength, mode: '16:9 image-backed slides' }, null, 2));
          setStatus(`Exported ${out.slides}-slide PPTX (${formatBytes(out.bytes.byteLength)})`);
        } else {
          const out = await convertPdfToXlsx(first.bytes, workerSrc);
          downloadBytes(out.bytes, `${stem}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          setReport(JSON.stringify({ output: `${stem}.xlsx`, sheets: out.sheets, rows: out.rows, bytes: out.bytes.byteLength }, null, 2));
          setStatus(`Exported XLSX workbook (${out.sheets} sheet(s), ${out.rows} rows)`);
        }
        return;
      }

      if (p === 'docx-to-pdf' || p === 'pptx-to-pdf' || p === 'xlsx-to-pdf') {
        const nodeId = p === 'docx-to-pdf' ? 'office.docx.toPdf' : p === 'pptx-to-pdf' ? 'office.pptx.toPdf' : 'office.xlsx.toPdf';
        const ab = new ArrayBuffer(first.bytes.byteLength);
        new Uint8Array(ab).set(first.bytes);
        const res = await isolateBridge.runWorker(
          'pdf-ooxml',
          nodeId,
          { id: `off-${Date.now()}`, mimeType: 'application/octet-stream', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          {},
          props.volatileRamOnly,
          `off-job-${Date.now()}`
        );
        setReport(JSON.stringify({ ...res.output.metadata, warnings: res.warnings }, null, 2));
        if (res.output.buffer) {
          downloadBytes(new Uint8Array(res.output.buffer), res.output.filename, 'application/pdf');
        }
        setStatus(`Converted ${first.name} → PDF in Zone B worker (${res.metrics.durationMs} ms)`);
        return;
      }

      if (p === 'to-images') {
        const base = import.meta.env.BASE_URL || '/';
        const doc = await loadPdfDocumentLocal(first.bytes, `${base}wasm/pdf/pdf.worker.min.mjs`);
        try {
          const targetFmt =
            tool.slug === 'pdf-to-jpg' ? 'jpeg' : tool.slug === 'pdf-to-webp' ? 'webp' : 'oxipng';
          const ext = targetFmt === 'jpeg' ? 'jpg' : targetFmt === 'webp' ? 'webp' : 'png';
          const limit = Math.min(doc.numPages, 10);
          for (let i = 1; i <= limit; i += 1) {
            const canvas = await doc.renderPageToCanvas(i, 1.5);
            try {
              const ctx = canvas.getContext('2d');
              if (!ctx) throw new Error('Canvas 2D context unavailable.');
              if (targetFmt === 'oxipng') {
                const blob = await new Promise<Blob>((resolve, reject) => {
                  canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed.'))), 'image/png');
                });
                const rawPng = new Uint8Array(await blob.arrayBuffer());
                const encoded = await compressImageWasm(rawPng, 'image/png', { format: 'oxipng', quality: 100, oxipngLevel: 2 });
                downloadBytes(encoded.bytes, `${first.name.replace(/\.pdf$/i, '')}-page-${i}.png`, 'image/png');
              } else {
                const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const encoded = await compressImageWasm(new Uint8Array(0), 'image/raw', { format: targetFmt, quality: 86 }, pixels);
                downloadBytes(encoded.bytes, `${first.name.replace(/\.pdf$/i, '')}-page-${i}.${ext}`, encoded.mimeType);
              }
            } finally {
              canvas.width = 0;
              canvas.height = 0;
            }
          }
          setReport(JSON.stringify({ pagesExported: limit, totalPages: doc.numPages, format: ext, encoder: targetFmt === 'jpeg' ? 'MozJPEG WASM' : targetFmt === 'webp' ? 'libwebp WASM' : 'OxiPNG WASM' }, null, 2));
          setStatus(`Rendered and encoded ${limit} page(s) as ${ext.toUpperCase()} via local WASM codec`);
        } finally {
          await doc.destroy();
        }
        return;
      }

      if (p === 'images-to-pdf') {
        const doc = await PDFDocument.create();
        for (const item of files) {
          const b = item.bytes;
          const isPng = b.byteLength >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
          const isJpg = b.byteLength >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
          if (!isPng && !isJpg) {
            throw new Error(`"${item.name}" is not a valid PNG or JPEG (magic-byte check failed).`);
          }
          const img = isPng ? await doc.embedPng(b) : await doc.embedJpg(b);
          const page = doc.addPage([img.width, img.height]);
          page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }
        const out = await doc.save({ useObjectStreams: true });
        downloadBytes(out, 'images-bundle.pdf');
        setStatus(`Built ${files.length}-page PDF (${formatBytes(out.byteLength)})`);
        return;
      }

      if (p === 'scrub') {
        const base = import.meta.env.BASE_URL || '/';
        let wasmBinary: ArrayBuffer | undefined;
        try {
          const wasmRes = await fetch(`${base}wasm/pdf/qpdf.wasm`);
          if (wasmRes.ok) wasmBinary = await wasmRes.arrayBuffer();
        } catch { /* fall back to pdf-lib deep scrub only */ }
        const ab = new ArrayBuffer(first.bytes.byteLength);
        new Uint8Array(ab).set(first.bytes);
        const res = await isolateBridge.runWorker(
          'pdf-ooxml',
          'pdf.scrub.deep',
          { id: `scrub-${Date.now()}`, mimeType: 'application/pdf', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          wasmBinary ? { wasmBinary } : {},
          props.volatileRamOnly,
          `scrub-job-${Date.now()}`
        );
        setReport(JSON.stringify({ ...res.output.metadata, warnings: res.warnings }, null, 2));
        if (res.output.buffer) downloadBytes(new Uint8Array(res.output.buffer), res.output.filename);
        setStatus(`Deep-scrubbed PDF metadata, XMP & actions in Zone B (${res.metrics.durationMs} ms)`);
        return;
      }

      if (p === 'resize') {
        const ab = new ArrayBuffer(first.bytes.byteLength);
        new Uint8Array(ab).set(first.bytes);
        const res = await isolateBridge.runWorker(
          'pdf-ooxml',
          'pdf.resize',
          { id: `resize-${Date.now()}`, mimeType: 'application/pdf', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          { paperSize },
          props.volatileRamOnly,
          `resize-job-${Date.now()}`
        );
        setReport(JSON.stringify(res.output.metadata, null, 2));
        if (res.output.buffer) downloadBytes(new Uint8Array(res.output.buffer), res.output.filename);
        setStatus(`Resized & scaled PDF pages to ${paperSize} in Zone B (${res.metrics.durationMs} ms)`);
        return;
      }

      if (p === 'encrypt' || p === 'sign' || p === 'compress' || p === 'forensics' || p === 'redact') {
        const pw = password;
        setPassword('');
        const workerKind = p === 'forensics' || p === 'redact' ? 'forensics' : 'pdf-ooxml';
        const nodeId =
          p === 'encrypt' ? 'pdf.encrypt.aes256'
            : p === 'sign' ? 'pdf.sign.incremental'
              : p === 'compress' ? 'compress.pdf.target_size'
                : 'forensics.pdf.inspect';
        const ab = new ArrayBuffer(first.bytes.byteLength);
        new Uint8Array(ab).set(first.bytes);
        const res = await isolateBridge.runWorker(
          workerKind,
          nodeId,
          { id: `pdf-${Date.now()}`, mimeType: 'application/pdf', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          p === 'encrypt' ? { password: pw } : p === 'sign' ? { commonName: stampText || 'Chroniq User' } : {},
          props.volatileRamOnly,
          `pdf-job-${Date.now()}`
        );
        setReport(JSON.stringify(res.output.metadata, null, 2));
        setStatus(`Zone B worker completed (${res.metrics.durationMs} ms)`);
        if (res.output.buffer && p !== 'forensics' && p !== 'redact') {
          downloadBytes(new Uint8Array(res.output.buffer), res.output.filename);
        }
        return;
      }

      if (p === 'merge') {
        if (files.length < 2) { setError('Add at least 2 PDFs to merge.'); return; }
        const merged = await PDFDocument.create();
        for (const f of files) {
          const src = await PDFDocument.load(f.bytes);
          const pages = await merged.copyPages(src, src.getPageIndices());
          pages.forEach((pg) => merged.addPage(pg));
        }
        const out = await merged.save({ useObjectStreams: true });
        downloadBytes(out, 'chroniq-merged.pdf');
        setStatus(`Merged ${merged.getPageCount()} pages (${formatBytes(out.byteLength)})`);
        return;
      }

      if (p === 'to-text') {
        const base = import.meta.env.BASE_URL || '/';
        const doc = await loadPdfDocumentLocal(first.bytes, `${base}wasm/pdf/pdf.worker.min.mjs`);
        try {
          const text = await doc.extractAllText(50);
          const words = text.split(/\s+/).filter(Boolean).length;
          if (tool.slug === 'pdf-to-html') {
            const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            setReport(`<article>\n<pre>${esc}</pre>\n</article>`);
          } else if (tool.slug === 'pdf-word-counter') {
            setReport(`Pages: ${doc.numPages}\nWords: ${words}\nCharacters: ${text.length}\n\n${text.slice(0, 1200)}`);
          } else {
            setReport(text);
          }
          setStatus(`Extracted ${words} word(s) across ${Math.min(doc.numPages, 50)} page(s) via local PDF.js`);
        } finally {
          await doc.destroy();
        }
        return;
      }

      if (p === 'inspect') {
        const doc = await PDFDocument.load(first.bytes, { ignoreEncryption: true });
        const header = new TextDecoder().decode(first.bytes.slice(0, 10));
        const info = {
          filename: first.name,
          bytes: first.bytes.byteLength,
          header,
          pages: doc.getPageCount(),
          dimensions: doc.getPages().slice(0, 10).map((pg, i) => ({ page: i + 1, ...pg.getSize(), angle: pg.getRotation().angle }))
        };
        setReport(JSON.stringify(info, null, 2));
        setStatus(`Inspected ${doc.getPageCount()} page(s)`);
        return;
      }

      const doc = await PDFDocument.load(first.bytes);
      const count = doc.getPageCount();
      if (p === 'nup') {
        const outDoc = await PDFDocument.create();
        const [sheetW, sheetH] = PageSizes.A4;
        const srcPages = doc.getPages();
        for (let i = 0; i < srcPages.length; i += 2) {
          const sheet = outDoc.addPage([sheetH, sheetW]); // Landscape A4 holding 2 pages side-by-side
          const left = await outDoc.embedPage(srcPages[i]!);
          const halfW = sheetH / 2 - 24;
          const availH = sheetW - 36;
          const ls = Math.min(halfW / left.width, availH / left.height);
          sheet.drawPage(left, { x: 16, y: (sheetW - left.height * ls) / 2, width: left.width * ls, height: left.height * ls });
          const rightSrc = srcPages[i + 1];
          if (rightSrc !== undefined) {
            const right = await outDoc.embedPage(rightSrc);
            const rs = Math.min(halfW / right.width, availH / right.height);
            sheet.drawPage(right, { x: sheetH / 2 + 8, y: (sheetW - right.height * rs) / 2, width: right.width * rs, height: right.height * rs });
          }
        }
        const out = await outDoc.save({ useObjectStreams: true });
        downloadBytes(out, `2up-${first.name}`);
        setStatus(`Imposed ${count} page(s) into ${outDoc.getPageCount()} 2-up landscape sheet(s)`);
        return;
      }
      if (p === 'split' || p === 'odd-even' || p === 'delete' || p === 'reorder' || p === 'reverse' || p === 'duplicate') {
        let idx: number[];
        if (p === 'odd-even') idx = doc.getPageIndices().filter((i) => (oddEven === 'odd' ? i % 2 === 0 : i % 2 === 1));
        else if (p === 'delete') { const del = new Set(parseIndices(rangeSpec, count)); idx = doc.getPageIndices().filter((i) => !del.has(i)); }
        else if (p === 'reverse') idx = doc.getPageIndices().reverse();
        else if (p === 'duplicate') idx = doc.getPageIndices().flatMap((i) => [i, i]);
        else idx = parseIndices(rangeSpec, count);
        if (idx.length === 0) throw new Error('No pages matched selection.');
        const outDoc = await PDFDocument.create();
        const copied = await outDoc.copyPages(doc, idx);
        copied.forEach((pg) => outDoc.addPage(pg));
        const out = await outDoc.save({ useObjectStreams: true });
        downloadBytes(out, `${tool.slug}-${first.name}`);
        setStatus(`Saved ${copied.length} page(s) (${formatBytes(out.byteLength)})`);
        return;
      }

      const font = await doc.embedFont(StandardFonts.HelveticaBold);
      doc.getPages().forEach((pg, idx) => {
        const { width, height } = pg.getSize();
        if (p === 'rotate') pg.setRotation(degrees((pg.getRotation().angle + rotateDeg) % 360));
        if (p === 'crop') pg.setCropBox(24, 24, Math.max(50, width - 48), Math.max(50, height - 48));
        if (p === 'watermark') {
          pg.drawText(stampText || 'CHRONIQ', { x: width * 0.14, y: height * 0.45, size: Math.max(20, width * 0.06), font, color: rgb(0.4, 0.45, 0.55), opacity: 0.25, rotate: degrees(35) });
        }
        if (p === 'header-footer' || p === 'date-stamp') {
          pg.drawText(stampText, { x: 36, y: 20, size: 10, font, color: rgb(0.25, 0.3, 0.4) });
        }
        if (p === 'page-numbers') {
          pg.drawText(`${idx + 1} / ${count}`, { x: width / 2 - 14, y: 18, size: 10, font, color: rgb(0.25, 0.3, 0.4) });
        }
        if (p === 'bates') {
          pg.drawText(`${stampText || 'CASE'}-${String(idx + 1).padStart(4, '0')}`, { x: width - 110, y: 18, size: 10, font, color: rgb(0.15, 0.2, 0.3) });
        }
      });
      if (p === 'scrub') {
        doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setCreator(''); doc.setProducer(''); doc.setKeywords([]);
      }
      if (p === 'flatten') {
        try { doc.getForm().flatten(); } catch { /* No interactive fields */ }
      }
      const out = await doc.save({ useObjectStreams: true });
      downloadBytes(out, `${tool.slug}-${first.name}`);
      setStatus(`Processed ${count} page(s) (${formatBytes(out.byteLength)})`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <WorkspaceFrame {...props} statusText={status}>
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5 text-xs">
        {['pdf-to-docx', 'pdf-to-pptx', 'pdf-to-xlsx', 'docx-to-pdf', 'pptx-to-pdf', 'xlsx-to-pdf'].includes(p) && (
          <div className="cq-warn-box rounded-xl p-3 leading-relaxed">
            <strong>Offline Best-Effort Converter:</strong>{' '}
            {p === 'pdf-to-pptx'
              ? 'Renders every PDF page as a crisp 16:9 image slide inside a real .pptx file (exact look, non-editable text).'
              : p === 'pdf-to-docx'
                ? 'Extracts editable paragraphs, headings & page breaks into a real .docx. Complex magazine columns/vector art are simplified compared to server-side LibreOffice.'
                : p === 'pdf-to-xlsx'
                  ? 'Clusters x/y text coordinates into spreadsheet columns/rows inside a real .xlsx. Best for clean digital PDF tables (not scanned photos).'
                  : 'Converts OOXML text, headings, cached values, and embedded PNG/JPEG media directly in the browser with a 250 MB ZIP-bomb guard. Pixel-exact MS Office layout pagination still requires desktop/server LibreOffice.'}
          </div>
        )}

        {p === 'scan' ? (
          <ScanToPdfPanel onStatus={setStatus} onError={setError} />
        ) : p === 'text-to-pdf' ? (
          <textarea rows={9} value={plainInput} onChange={(e) => setPlainInput(e.target.value)} aria-label="Document source text" className="cq-well w-full rounded-xl p-3 font-mono" />
        ) : (
          <div
            onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                void handleUpload(e.dataTransfer.files);
              }
            }}
            className="cq-dashed-frame flex flex-col items-center justify-center gap-3 rounded-xl p-8 text-center"
          >
            <Upload className="cq-text-soft h-6 w-6" />
            <p className="text-sm font-semibold">
              {p === 'merge'
                ? 'Drop PDFs to merge'
                : p === 'compare'
                  ? 'Select 2 PDFs to compare side-by-side'
                  : p === 'images-to-pdf'
                  ? 'Drop PNG/JPEG images'
                  : p === 'docx-to-pdf'
                    ? 'Select a local Word (.docx) file'
                    : p === 'pptx-to-pdf'
                      ? 'Select a local PowerPoint (.pptx) file'
                      : p === 'xlsx-to-pdf'
                        ? 'Select a local Excel (.xlsx) file'
                        : 'Select a local PDF document'}
            </p>
            <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand rounded-lg px-4 py-2 font-semibold">
              Browse Files
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple={p === 'merge' || p === 'images-to-pdf' || p === 'compare'}
              accept={
                p === 'images-to-pdf'
                  ? 'image/png,image/jpeg'
                  : p === 'docx-to-pdf'
                    ? '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                    : p === 'pptx-to-pdf'
                      ? '.pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation'
                      : p === 'xlsx-to-pdf'
                        ? '.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                        : 'application/pdf'
              }
              className="hidden"
              onChange={(e) => void handleUpload(e.target.files)}
            />
          </div>
        )}

        {files.length > 0 && (
          <ul className="space-y-1.5">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="cq-well flex items-center justify-between gap-2 rounded-lg px-3 py-2">
                <span className="truncate font-semibold">{f.name} <span className="cq-text-dim font-mono">({f.pages}p · {formatBytes(f.bytes.byteLength)})</span></span>
                <div className="flex gap-1">
                  {i > 0 && <button type="button" className="flex h-7 w-7 items-center justify-center rounded hover:opacity-75" onClick={() => setFiles((prev) => { const n = [...prev]; [n[i - 1], n[i]] = [n[i]!, n[i - 1]!]; return n; })} aria-label="Move up"><ArrowUp className="h-3.5 w-3.5" /></button>}
                  {i < files.length - 1 && <button type="button" className="flex h-7 w-7 items-center justify-center rounded hover:opacity-75" onClick={() => setFiles((prev) => { const n = [...prev]; [n[i + 1], n[i]] = [n[i]!, n[i + 1]!]; return n; })} aria-label="Move down"><ArrowDown className="h-3.5 w-3.5" /></button>}
                  <button type="button" className="flex h-7 w-7 items-center justify-center rounded hover:opacity-75" onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))} aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {(p === 'edit' || p === 'redact') && files[0] !== undefined && (
          <PdfCanvasEditor
            mode={p}
            file={files[0]}
            onStatus={setStatus}
            onError={setError}
          />
        )}

        {p === 'forms' && files[0] !== undefined && (
          <PdfFormsEditor
            file={files[0]}
            onStatus={setStatus}
            onError={setError}
          />
        )}

        {p !== 'scan' && !(p === 'edit' || p === 'redact' || p === 'forms') && (
        <div className="flex flex-wrap items-center gap-3">
          {(p === 'split' || p === 'delete' || p === 'reorder') && (
            <input type="text" value={rangeSpec} onChange={(e) => setRangeSpec(e.target.value)} aria-label="Page range selection" placeholder="e.g. 1-3, 5" className="cq-well w-40 rounded-lg px-3 py-2 font-mono" />
          )}
          {p === 'odd-even' && (
            <select value={oddEven} onChange={(e) => setOddEven(e.target.value as 'odd' | 'even')} aria-label="Odd or even pages" className="cq-well rounded-lg px-3 py-2">
              <option value="odd">Odd pages (1,3,5…)</option>
              <option value="even">Even pages (2,4,6…)</option>
            </select>
          )}
          {p === 'rotate' && (
            <select value={rotateDeg} onChange={(e) => setRotateDeg(Number(e.target.value) as 90 | 180 | 270)} aria-label="Rotation angle" className="cq-well rounded-lg px-3 py-2">
              <option value={90}>90° CW</option>
              <option value={180}>180°</option>
              <option value={270}>270° CW</option>
            </select>
          )}
          {p === 'resize' && (
            <select value={paperSize} onChange={(e) => setPaperSize(e.target.value as 'A4' | 'Letter' | 'Legal')} aria-label="Target paper size" className="cq-well rounded-lg px-3 py-2">
              <option>A4</option><option>Letter</option><option>Legal</option>
            </select>
          )}
          {(p === 'watermark' || p === 'header-footer' || p === 'bates' || p === 'date-stamp' || p === 'sign') && (
            <input type="text" value={stampText} onChange={(e) => setStampText(e.target.value)} aria-label="Stamp, prefix, or signer name" placeholder="Stamp / prefix / signer" className="cq-well w-52 rounded-lg px-3 py-2" />
          )}
          {(p === 'encrypt' || p === 'unlock') && (
            <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="PDF password" placeholder={p === 'unlock' ? 'Current PDF password (cleared on submit)' : 'AES-256 password (cleared on submit)'} className="cq-well w-64 rounded-lg px-3 py-2" />
          )}
          <button type="button" disabled={busy} onClick={() => void runAction()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
            <Download className="h-3.5 w-3.5" /> {busy ? 'Working…' : `Run ${tool.name}`}
          </button>
        </div>
        )}

        {error && <div role="alert" className="cq-danger-box rounded-xl p-3">{error}</div>}
        {compareRows.length > 0 && (
          <div className="cq-panel-elevated max-h-96 overflow-auto rounded-xl p-3 font-mono text-[11px]" data-testid="pdf-compare-diff">
            {compareRows.map((r) => (
              <div
                key={r.line}
                className={`grid grid-cols-[2.5rem_1fr_1fr] gap-2 rounded px-1.5 py-0.5 ${
                  r.kind === 'added' ? 'cq-ok-pill' : r.kind === 'removed' ? 'cq-danger-box' : r.kind === 'changed' ? 'cq-warn-box' : ''
                }`}
              >
                <span className="opacity-60">{r.line}</span>
                <span className="truncate">{r.left}</span>
                <span className="truncate">{r.right}</span>
              </div>
            ))}
          </div>
        )}
        {report && <pre className="cq-panel-elevated overflow-auto rounded-xl p-4 font-mono text-[11px]">{report}</pre>}
      </div>
    </WorkspaceFrame>
  );
}
