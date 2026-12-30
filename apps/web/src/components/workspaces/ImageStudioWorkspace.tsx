import { Copy, Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { compressImageWasm, type ImageTargetFormat } from '@workbench/engine-compress';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { isolateBridge } from '../../lib/isolate-bridge.ts';
import {
  applyImageFilter,
  extractDominantColors,
  imageToAscii,
  type ImageFilterPreset
} from '../../lib/ops/image-ops.ts';
import { sanitizeSvgMarkup } from '../../lib/ops/sanitize.ts';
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

const FILTER_PRESETS = new Set<string>([
  'grayscale', 'sepia', 'invert', 'blur', 'sharpen', 'emboss', 'edge', 'pixelate',
  'posterize', 'threshold', 'duotone', 'colorize', 'gamma', 'hue-shift', 'halftone',
  'grain', 'solarize', 'vignette', 'sketch', 'green-screen', 'white-bg',
  'protanopia', 'deuteranopia', 'tritanopia'
]);

function downloadBytes(bytes: Uint8Array, name: string, mime: string): void {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const url = URL.createObjectURL(new Blob([ab], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildSampleGpsJpeg(): Uint8Array {
  const exifBody = new TextEncoder().encode('Exif\0\0GPS_LAT=26.9124,LON=75.7873');
  const comBody = new TextEncoder().encode('CameraSerial=CHQ-DEMO-01');
  const tail = new TextEncoder().encode('TRAILING_BYTES_AFTER_EOI');
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe1, 0x00, exifBody.byteLength + 2, ...exifBody,
    0xff, 0xfe, 0x00, comBody.byteLength + 2, ...comBody,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0x55,
    0xff, 0xd9,
    ...tail
  ]);
}

export default function ImageStudioWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [file, setFile] = useState<{ name: string; type: string; bytes: Uint8Array } | null>(null);
  const [extraFiles, setExtraFiles] = useState<{ name: string; type: string; bytes: Uint8Array }[]>([]);
  const [format, setFormat] = useState<ImageTargetFormat>(p === 'to-png' ? 'oxipng' : p === 'to-webp' ? 'webp' : 'jpeg');
  const [quality, setQuality] = useState(78);
  const [intensity, setIntensity] = useState(55);
  const [overlayText, setOverlayText] = useState('CHRONIQ');
  const [scalePct, setScalePct] = useState(100);
  const [filterName, setFilterName] = useState<ImageFilterPreset>(
    FILTER_PRESETS.has(p) ? (p as ImageFilterPreset) : 'none'
  );
  const [svgText, setSvgText] = useState('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><!-- comment --><rect width="120" height="120" rx="20" fill="#0284c7"/><circle cx="60" cy="60" r="32" fill="#e0f2fe"/></svg>');
  const [textOut, setTextOut] = useState('');
  const [swatches, setSwatches] = useState<string[]>([]);
  const [previewMeta, setPreviewMeta] = useState('');
  const [status, setStatus] = useState('Drop an image or test a sample right in your browser');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const renderPixels = async (
    raw: Uint8Array,
    mime: string,
    activeFilter: ImageFilterPreset,
    activeIntensity: number,
    activeScale: number,
    caption: string
  ): Promise<ImageData> => {
    const ab = new ArrayBuffer(raw.byteLength);
    new Uint8Array(ab).set(raw);
    const bmp = await createImageBitmap(new Blob([ab], { type: mime }));
    try {
    const w = Math.max(1, Math.round((bmp.width * activeScale) / 100));
    const h = Math.max(1, Math.round((bmp.height * activeScale) / 100));
    const canvas = canvasRef.current ?? document.createElement('canvas');
    const isMockup = p === 'mockup-browser' || p === 'mockup-laptop' || p === 'mockup-phone';
    if (p === 'crop') {
      const cw = Math.max(1, Math.round(w * 0.8));
      const ch = Math.max(1, Math.round(h * 0.8));
      canvas.width = cw;
      canvas.height = ch;
    } else if (isMockup) {
      const padX = p === 'mockup-phone' ? 28 : 36;
      const topBar = p === 'mockup-phone' ? 42 : 44;
      const bottomPad = p === 'mockup-laptop' ? 56 : p === 'mockup-phone' ? 36 : 24;
      canvas.width = w + padX * 2;
      canvas.height = h + topBar + bottomPad;
    } else {
      canvas.width = w;
      canvas.height = p === 'caption' ? h + 48 : h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable.');

    if (p === 'crop') {
      ctx.drawImage(bmp, bmp.width * 0.1, bmp.height * 0.1, bmp.width * 0.8, bmp.height * 0.8, 0, 0, canvas.width, canvas.height);
    } else if (isMockup) {
      const padX = p === 'mockup-phone' ? 28 : 36;
      const topBar = p === 'mockup-phone' ? 42 : 44;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(padX - 10, topBar - 30, w + 20, h + 40, p === 'mockup-phone' ? 28 : 14);
      ctx.fill();
      if (p === 'mockup-phone') {
        ctx.fillStyle = '#020617';
        ctx.beginPath();
        ctx.roundRect(canvas.width / 2 - 42, 18, 84, 14, 7);
        ctx.fill();
      } else {
        ['#fb7185', '#fbbf24', '#34d399'].forEach((col, idx) => {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(padX + 12 + idx * 18, topBar - 14, 5, 0, Math.PI * 2);
          ctx.fill();
        });
      }
      ctx.drawImage(bmp, padX, topBar, w, h);
      if (p === 'mockup-laptop') {
        ctx.fillStyle = '#334155';
        ctx.beginPath();
        ctx.roundRect(12, topBar + h + 16, canvas.width - 24, 18, 9);
        ctx.fill();
      }
    } else if (p === 'circle-crop') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(bmp, 0, 0, w, h);
      ctx.restore();
    } else if (p === 'rounded') {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(0, 0, w, h, Math.min(w, h) * 0.14);
      ctx.clip();
      ctx.drawImage(bmp, 0, 0, w, h);
      ctx.restore();
    } else if (p === 'flip') {
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(bmp, 0, 0, w, h);
      ctx.restore();
    } else if (p === 'rotate') {
      canvas.width = h; canvas.height = w;
      ctx.save();
      ctx.translate(h / 2, w / 2);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
      ctx.restore();
    } else {
      ctx.drawImage(bmp, 0, 0, w, h);
    }

    if (p === 'watermark' || p === 'meme' || p === 'caption') {
      ctx.fillStyle = p === 'caption' ? '#0f172a' : 'rgba(15,23,42,0.45)';
      if (p === 'caption') ctx.fillRect(0, h, w, 48);
      ctx.fillStyle = '#f8fafc';
      ctx.font = `bold ${Math.max(16, Math.round(w * 0.05))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(caption || 'CHRONIQ', canvas.width / 2, p === 'caption' ? h + 30 : canvas.height - 24);
    }
    if (p === 'redact') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(canvas.width * 0.15, canvas.height * 0.35, canvas.width * 0.7, canvas.height * 0.22);
    }
    if (p === 'border') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(8, Math.round(w * 0.04));
      ctx.strokeRect(0, 0, canvas.width, canvas.height);
    }

    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let filtered = activeFilter === 'none' ? imgData : applyImageFilter(imgData, activeFilter, activeIntensity);
    if (p === 'compare') {
      const orig = new ImageData(new Uint8ClampedArray(imgData.data), imgData.width, imgData.height);
      const splitData = new ImageData(new Uint8ClampedArray(filtered.data), filtered.width, filtered.height);
      const splitX = Math.floor(imgData.width * (activeIntensity / 100));
      for (let y = 0; y < imgData.height; y += 1) {
        for (let x = 0; x < splitX; x += 1) {
          const i = (y * imgData.width + x) * 4;
          splitData.data[i] = orig.data[i]!;
          splitData.data[i + 1] = orig.data[i + 1]!;
          splitData.data[i + 2] = orig.data[i + 2]!;
          splitData.data[i + 3] = orig.data[i + 3]!;
        }
      }
      filtered = splitData;
    }
    ctx.putImageData(filtered, 0, 0);
    if (p === 'compare') {
      const splitX = Math.floor(canvas.width * (activeIntensity / 100));
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(splitX - 1, 0, 2, canvas.height);
    }
    setPreviewMeta(`${canvas.width} × ${canvas.height}px (${((canvas.width * canvas.height) / 1e6).toFixed(2)} MP) · ${formatBytes(raw.byteLength)}`);
    return filtered;
    } finally {
      bmp.close();
    }
  };

  const renderStitched = async (list: { name: string; type: string; bytes: Uint8Array }[]): Promise<void> => {
    const bitmaps = await Promise.all(list.map(async (item) => {
      const ab = new ArrayBuffer(item.bytes.byteLength);
      new Uint8Array(ab).set(item.bytes);
      return createImageBitmap(new Blob([ab], { type: item.type }));
    }));
    const canvas = canvasRef.current ?? document.createElement('canvas');
    const vertical = p === 'stitch-v';
    canvas.width = vertical ? Math.max(...bitmaps.map((b) => b.width)) : bitmaps.reduce((s, b) => s + b.width, 0);
    canvas.height = vertical ? bitmaps.reduce((s, b) => s + b.height, 0) : Math.max(...bitmaps.map((b) => b.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable.');
    let offset = 0;
    for (const bmp of bitmaps) {
      ctx.drawImage(bmp, vertical ? 0 : offset, vertical ? offset : 0);
      offset += vertical ? bmp.height : bmp.width;
      bmp.close();
    }
    setPreviewMeta(`Stitched ${bitmaps.length} images → ${canvas.width} × ${canvas.height}px`);
    setStatus(`Stitched ${bitmaps.length} images locally (${vertical ? 'vertical' : 'horizontal'})`);
  };

  const runSplitDownload = async (): Promise<void> => {
    const canvas = canvasRef.current;
    if (!canvas || !file) return;
    const halfW = Math.max(1, Math.floor(canvas.width / 2));
    for (const [label, sx] of [['left', 0], ['right', halfW]] as const) {
      const part = document.createElement('canvas');
      part.width = halfW;
      part.height = canvas.height;
      const pctx = part.getContext('2d');
      if (!pctx) continue;
      pctx.drawImage(canvas, sx, 0, halfW, canvas.height, 0, 0, halfW, canvas.height);
      const blob = await new Promise<Blob>((resolve, reject) => part.toBlob((b) => (b ? resolve(b) : reject(new Error('Split failed'))), 'image/png'));
      downloadBytes(new Uint8Array(await blob.arrayBuffer()), `${file.name.replace(/\.[^.]+$/, '')}-${label}.png`, 'image/png');
    }
    setStatus('Exported left and right PNG halves');
  };

  const handleFilePick = async (f: File): Promise<void> => {
    setError(null); setTextOut(''); setSwatches([]);
    const bytes = new Uint8Array(await f.arrayBuffer());
    const mime = f.type || 'image/png';
    setFile({ name: f.name, type: mime, bytes });
    if (p === 'compress' || p === 'batch-compress') {
      if (mime.includes('png')) setFormat('oxipng');
      else if (mime.includes('webp')) setFormat('webp');
      else if (mime.includes('jpeg') || mime.includes('jpg')) setFormat('jpeg');
    }
    setStatus(`Loaded ${f.name} (${formatBytes(bytes.byteLength)})`);
    try {
      const data = await renderPixels(bytes, mime, filterName, intensity, scalePct, overlayText);
      if (p === 'palette') setSwatches(extractDominantColors(data, 6));
      if (p === 'ascii') setTextOut(imageToAscii(data, 72));
      if (p === 'base64') {
        let bin = '';
        for (let i = 0; i < Math.min(bytes.byteLength, 200_000); i += 1) bin += String.fromCharCode(bytes[i]!);
        setTextOut(`data:${mime};base64,${btoa(bin)}`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runWasmCompress = async (): Promise<void> => {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const queue = (p === 'batch-compress' || p === 'batch-convert') && extraFiles.length > 0 ? extraFiles : [file];
      const hasVisualTransform = ['crop', 'circle-crop', 'rounded', 'flip', 'rotate', 'watermark', 'meme', 'caption', 'redact', 'border', 'compare', 'mockup-browser', 'mockup-laptop', 'mockup-phone'].includes(p) || filterName !== 'none' || scalePct !== 100;
      let savedTotal = 0;
      let keptOriginal = false;
      for (const item of queue) {
        if (format === 'oxipng' && hasVisualTransform && canvasRef.current !== null) {
          await renderPixels(item.bytes, item.type, filterName, intensity, scalePct, overlayText);
          const pngBlob = await new Promise<Blob>((resolve, reject) =>
            canvasRef.current!.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png')
          );
          const rawPng = new Uint8Array(await pngBlob.arrayBuffer());
          const opt = await compressImageWasm(rawPng, 'image/png', { format: 'oxipng', quality: 100, oxipngLevel: 2 });
          if (opt.guardTriggered) keptOriginal = true;
          const base = item.name.replace(/\.[^.]+$/, '');
          downloadBytes(opt.bytes, `${base}-chroniq.png`, 'image/png');
          savedTotal += opt.bytes.byteLength;
          continue;
        }
        const pixels = format !== 'oxipng'
          ? await renderPixels(item.bytes, item.type, filterName, intensity, scalePct, overlayText)
          : undefined;
        const result = await compressImageWasm(
          item.bytes,
          item.type,
          { format, quality, oxipngLevel: 2 },
          pixels
        );
        if (result.guardTriggered) keptOriginal = true;
        const ext = format === 'oxipng' ? 'png' : format === 'jpeg' ? 'jpg' : format;
        const base = item.name.replace(/\.[^.]+$/, '');
        downloadBytes(result.bytes, `${base}-chroniq.${ext}`, result.mimeType);
        savedTotal += result.bytes.byteLength;
      }
      setStatus(
        queue.length > 1
          ? `Processed ${queue.length} image(s) → ${formatBytes(savedTotal)} total`
          : `${formatBytes(file.bytes.byteLength)} → ${formatBytes(savedTotal)}${keptOriginal ? ' (no-bloat guard kept original)' : ''}`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runExifScrub = async (useSample: boolean): Promise<void> => {
    setBusy(true); setError(null);
    try {
      const bytes = useSample ? buildSampleGpsJpeg() : file?.bytes;
      const name = useSample ? 'sample-gps.jpg' : (file?.name ?? 'photo.jpg');
      const mime = useSample ? 'image/jpeg' : (file?.type === 'image/png' ? 'image/png' : 'image/jpeg');
      if (!bytes) return;
      const ab = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(ab).set(bytes);
      const res = await isolateBridge.runWorker(
        'forensics',
        'forensics.image.scrub',
        { id: `img-${Date.now()}`, mimeType: mime, byteLength: ab.byteLength, filename: name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
        {},
        props.volatileRamOnly,
        `scrub-${Date.now()}`
      );
      const out = res.output.buffer ? new Uint8Array(res.output.buffer) : new Uint8Array(0);
      setTextOut(JSON.stringify(res.output.metadata, null, 2));
      setStatus(`Scrubbed in Zone B: ${formatBytes(res.metrics.inputBytes)} → ${formatBytes(res.metrics.outputBytes)}`);
      if (!useSample && out.byteLength > 0) downloadBytes(out, `clean-${name}`, res.output.mimeType || mime);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const isSvg = p === 'svg';
  const isTextFav = p === 'text-favicon' || p === 'placeholder';

  return (
    <WorkspaceFrame {...props} statusText={status}>
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5 text-xs">
        {isSvg ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <textarea rows={9} value={svgText} onChange={(e) => setSvgText(e.target.value)} aria-label="SVG markup input" className="cq-well rounded-xl p-3 font-mono" />
            <div className="space-y-3">
              <pre className="cq-panel-elevated overflow-auto rounded-xl p-3 font-mono text-[11px]">
                {(() => {
                  try { return sanitizeSvgMarkup(svgText); } catch (err) { return `Error: ${err instanceof Error ? err.message : String(err)}`; }
                })()}
              </pre>
              <button
                type="button"
                onClick={() => {
                  try {
                    setError(null);
                    const safe = sanitizeSvgMarkup(svgText);
                    downloadBytes(new TextEncoder().encode(safe), 'optimized.svg', 'image/svg+xml');
                    setStatus(`Downloaded sanitized SVG (${formatBytes(safe.length)})`);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : String(err));
                  }
                }}
                className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold"
              >
                <Download className="h-3.5 w-3.5" /> Download Clean SVG
              </button>
            </div>
          </div>
        ) : isTextFav ? (
          <div className="flex flex-wrap items-center gap-5">
            <input type="text" value={overlayText} onChange={(e) => setOverlayText(e.target.value)} aria-label="Favicon initials" className="cq-well w-48 rounded-lg px-3 py-2 font-mono" />
            <svg viewBox="0 0 128 128" className="h-28 w-28 rounded-2xl border cq-divider">
              <rect width="128" height="128" rx="24" fill="#070b14" />
              <text x="64" y="80" textAnchor="middle" fill="#38bdf8" fontFamily="sans-serif" fontWeight="700" fontSize="54">
                {overlayText.slice(0, 2).toUpperCase() || 'CQ'}
              </text>
            </svg>
            <button
              type="button"
              onClick={() => {
                const escaped = ((overlayText.slice(0, 2) || 'CQ').toUpperCase())
                  .replace(/&/g, '&amp;')
                  .replace(/</g, '&lt;')
                  .replace(/>/g, '&gt;')
                  .replace(/"/g, '&quot;')
                  .replace(/'/g, '&#39;');
                const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><rect width="128" height="128" rx="24" fill="#070b14"/><text x="64" y="80" text-anchor="middle" fill="#38bdf8" font-family="sans-serif" font-weight="700" font-size="54">${escaped}</text></svg>`;
                downloadBytes(new TextEncoder().encode(svg), 'favicon.svg', 'image/svg+xml');
              }}
              className="cq-btn-brand rounded-lg px-4 py-2 font-semibold"
            >
              Export SVG Icon
            </button>
          </div>
        ) : (
          <>
            <div
              onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFilePick(dropped);
              }}
              className="cq-dashed-frame flex flex-wrap items-center justify-between gap-3 rounded-xl p-5"
            >
              <div>
                <p className="text-sm font-semibold">{file ? file.name : 'Choose or drop a local image (PNG, JPEG, WebP, AVIF)'}</p>
                <p className="cq-text-dim">{previewMeta || 'WASM codecs (MozJPEG, OxiPNG, WebP, AVIF) with monotonic no-bloat guard.'}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                  <Upload className="h-3.5 w-3.5" /> Select Image
                </button>
                {(p === 'exif-scrub' || p === 'metadata') && (
                  <button type="button" disabled={busy} onClick={() => void runExifScrub(true)} className="cq-btn-ghost rounded-lg px-3 py-2 font-medium">
                    Test Sample GPS JPEG
                  </button>
                )}
              </div>
              <input
                ref={fileRef}
                type="file"
                multiple={p === 'stitch-h' || p === 'stitch-v' || p === 'batch-compress' || p === 'batch-convert'}
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  if (list.length === 0) return;
                  if ((p === 'stitch-h' || p === 'stitch-v') && list.length > 1) {
                    void Promise.all(list.map(async (f) => ({ name: f.name, type: f.type || 'image/png', bytes: new Uint8Array(await f.arrayBuffer()) }))).then((loaded) => {
                      setFile(loaded[0]!);
                      setExtraFiles(loaded);
                      void renderStitched(loaded);
                    }).catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
                  } else if ((p === 'batch-compress' || p === 'batch-convert') && list.length > 1) {
                    void Promise.all(list.map(async (f) => ({ name: f.name, type: f.type || 'image/png', bytes: new Uint8Array(await f.arrayBuffer()) }))).then((loaded) => {
                      setExtraFiles(loaded);
                      void handleFilePick(list[0]!);
                      setStatus(`Queued ${loaded.length} images for batch ${format.toUpperCase()} export`);
                    });
                  } else {
                    setExtraFiles([]);
                    void handleFilePick(list[0]!);
                  }
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                <span className="cq-text-dim">Format:</span>
                <select value={format} onChange={(e) => setFormat(e.target.value as ImageTargetFormat)} className="cq-well rounded-lg px-2 py-1.5">
                  <option value="jpeg">MozJPEG</option>
                  <option value="oxipng">OxiPNG (Lossless)</option>
                  <option value="webp">WebP (Sharp YUV)</option>
                  <option value="avif">AVIF (Lazy)</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <span className="cq-text-dim">Quality: <strong>{quality}</strong></span>
                <input type="range" min={10} max={98} value={quality} onChange={(e) => setQuality(Number(e.target.value))} />
              </label>
              <label className="flex items-center gap-2">
                <span className="cq-text-dim">Filter:</span>
                <select value={filterName} onChange={(e) => {
                  const nf = e.target.value as ImageFilterPreset;
                  setFilterName(nf);
                  if (file) void renderPixels(file.bytes, file.type, nf, intensity, scalePct, overlayText);
                }} className="cq-well rounded-lg px-2 py-1.5">
                  {['none', ...Array.from(FILTER_PRESETS)].map((fn) => <option key={fn} value={fn}>{fn}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-2">
                <span className="cq-text-dim">Scale: <strong>{scalePct}%</strong></span>
                <input type="range" min={10} max={200} value={scalePct} onChange={(e) => {
                  const s = Number(e.target.value); setScalePct(s);
                  if (file) void renderPixels(file.bytes, file.type, filterName, intensity, s, overlayText);
                }} />
              </label>
              <label className="flex items-center gap-2">
                <span className="cq-text-dim">Strength: <strong>{intensity}</strong></span>
                <input type="range" min={10} max={100} value={intensity} onChange={(e) => {
                  const v = Number(e.target.value); setIntensity(v);
                  if (file) void renderPixels(file.bytes, file.type, filterName, v, scalePct, overlayText);
                }} />
              </label>
              {(p === 'watermark' || p === 'meme' || p === 'caption') && (
                <input type="text" value={overlayText} onChange={(e) => {
                  setOverlayText(e.target.value);
                  if (file) void renderPixels(file.bytes, file.type, filterName, intensity, scalePct, e.target.value);
                }} className="cq-well rounded-lg px-2 py-1.5" placeholder="Overlay text" />
              )}
              {file && (
                <>
                  <button type="button" disabled={busy} onClick={() => void runWasmCompress()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                    <Download className="h-3.5 w-3.5" /> {busy ? 'Encoding WASM…' : `Export WASM ${format.toUpperCase()}`}
                  </button>
                  {p === 'split' && (
                    <button type="button" disabled={busy} onClick={() => void runSplitDownload()} className="cq-btn-ghost rounded-lg px-3 py-2 font-semibold">
                      Download Left / Right Halves
                    </button>
                  )}
                  {(p === 'exif-scrub' || p === 'metadata') && (
                    <button type="button" disabled={busy} onClick={() => void runExifScrub(false)} className="cq-btn-ghost rounded-lg px-3 py-2 font-semibold">
                      Scrub Metadata Only
                    </button>
                  )}
                </>
              )}
            </div>

            <div className={file ? 'cq-checkerboard flex justify-center rounded-xl p-4' : 'hidden'}>
              <canvas ref={canvasRef} className="cq-canvas-preview" />
            </div>

            {swatches.length > 0 && (
              <svg viewBox="0 0 480 72" className="w-full rounded-xl border cq-divider">
                {swatches.map((hex, i) => (
                  <g key={`${hex}-${i}`}>
                    <rect x={i * 80} y={0} width={80} height={48} fill={hex} />
                    <rect x={i * 80} y={48} width={80} height={24} fill="#ffffff" />
                    <text x={i * 80 + 40} y={64} textAnchor="middle" fill="#1e293b" fontFamily="monospace" fontSize={11}>{hex}</text>
                  </g>
                ))}
              </svg>
            )}

            {textOut && (
              <div className="space-y-2">
                <button type="button" onClick={() => void navigator.clipboard?.writeText(textOut)} className="cq-btn-ghost inline-flex items-center gap-1 rounded-lg px-2.5 py-1">
                  <Copy className="h-3 w-3" /> Copy Output
                </button>
                <pre className="cq-panel-elevated max-h-72 overflow-auto rounded-xl p-3 font-mono text-[11px]">{textOut}</pre>
              </div>
            )}
          </>
        )}

        {error && <div role="alert" className="cq-danger-box rounded-xl p-3">{error}</div>}
      </div>
    </WorkspaceFrame>
  );
}
