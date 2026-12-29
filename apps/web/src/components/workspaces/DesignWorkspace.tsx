import { Copy, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import {
  buildClampCss,
  buildPalette,
  contrastRatio,
  hexToRgb,
  rgbToCmyk,
  rgbToHsl
} from '../../lib/ops/design-ops.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

export default function DesignWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [fg, setFg] = useState('#38bdf8');
  const [bg, setBg] = useState('#070b14');
  const [palMode, setPalMode] = useState<'analogous' | 'complementary' | 'triadic' | 'shades'>('analogous');
  const [radius, setRadius] = useState(16);
  const [blur, setBlur] = useState(24);
  const [offsetY, setOffsetY] = useState(12);
  const [minPx, setMinPx] = useState(16);
  const [maxPx, setMaxPx] = useState(40);
  const [basePx, setBasePx] = useState(16);
  const [inputPx, setInputPx] = useState(24);
  const [scaleRatio, setScaleRatio] = useState(1.25);
  const [widthPx, setWidthPx] = useState(1920);
  const [heightPx, setHeightPx] = useState(1080);
  const [dpi, setDpi] = useState(300);
  const [gridCols, setGridCols] = useState(12);
  const [gutterPx, setGutterPx] = useState(24);
  const [fontInfo, setFontInfo] = useState('');
  const [blobSeed, setBlobSeed] = useState(3);
  const [copied, setCopied] = useState(false);

  const rgb = useMemo(() => hexToRgb(fg), [fg]);
  const hsl = useMemo(() => rgbToHsl(rgb), [rgb]);
  const cmyk = useMemo(() => rgbToCmyk(rgb), [rgb]);
  const ratio = useMemo(() => contrastRatio(fg, bg), [fg, bg]);
  const palette = useMemo(() => buildPalette(fg, palMode), [fg, palMode]);

  const cssSnippet = useMemo(() => {
    switch (p) {
      case 'radius': return `border-radius: ${radius}px;`;
      case 'shadow': return `box-shadow: 0 ${offsetY}px ${blur}px rgba(2, 6, 23, 0.35);\nborder-radius: ${radius}px;`;
      case 'text-shadow': return `text-shadow: 0 ${Math.round(offsetY / 3)}px ${Math.round(blur / 2)}px ${fg};`;
      case 'glass': return `background: rgba(255, 255, 255, 0.12);\nbackdrop-filter: blur(${Math.max(4, Math.round(blur / 2))}px);\nborder: 1px solid rgba(255, 255, 255, 0.2);\nborder-radius: ${radius}px;`;
      case 'gradient': return `background: linear-gradient(135deg, ${fg} 0%, ${bg} 100%);`;
      case 'pattern': return `background-image: linear-gradient(to right, rgba(56,189,248,0.14) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.14) 1px, transparent 1px);\nbackground-size: ${Math.max(12, radius * 2)}px ${Math.max(12, radius * 2)}px;`;
      case 'button': return `padding: 10px 20px;\nborder-radius: ${radius}px;\nbackground: ${fg};\ncolor: ${bg};\nfont-weight: 600;`;
      case 'blob': return `<svg viewBox="0 0 200 200"><path fill="${fg}" d="M${100 + blobSeed * 4},25 C155,20 185,70 175,115 C165,160 120,185 75,175 C30,165 15,115 28,72 C40,30 65,28 ${100 + blobSeed * 4},25 Z"/></svg>`;
      case 'clamp': return `font-size: ${buildClampCss(minPx, maxPx)};`;
      case 'px-rem': return `${inputPx}px = ${(inputPx / Math.max(1, basePx)).toFixed(4)}rem (base ${basePx}px)\nvw (1440px): ${((inputPx / 1440) * 100).toFixed(3)}vw`;
      case 'type-scale': return [-1, 0, 1, 2, 3, 4].map((step) => `step ${step}: ${(basePx * Math.pow(scaleRatio, step)).toFixed(2)}px (${((basePx * Math.pow(scaleRatio, step)) / 16).toFixed(3)}rem)`).join('\n');
      case 'grid': return `Columns: ${gridCols} | Gutter: ${gutterPx}px | Total container: ${widthPx}px\nColumn width: ${((widthPx - (gridCols - 1) * gutterPx) / Math.max(1, gridCols)).toFixed(2)}px`;
      case 'ratio': return `Input: ${widthPx}px\nMajor (÷1.618): ${(widthPx / 1.6180339887).toFixed(1)}px\nMinor: ${(widthPx - widthPx / 1.6180339887).toFixed(1)}px`;
      case 'aspect': {
        const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
        const g = gcd(Math.round(widthPx), Math.round(heightPx)) || 1;
        return `Dimensions: ${widthPx} × ${heightPx}px (${((widthPx * heightPx) / 1e6).toFixed(2)} MP)\nAspect Ratio: ${Math.round(widthPx / g)}:${Math.round(heightPx / g)}\nPrint @ ${dpi} DPI: ${(widthPx / dpi).toFixed(2)}″ × ${(heightPx / dpi).toFixed(2)}″`;
      }
      case 'font': return fontInfo || 'Drop a .ttf / .otf / .woff2 font file to inspect binary magic header, or pair Space Grotesk Variable + Noto Sans Variable + JetBrains Mono Variable.';
      default:
        return `HEX: ${fg}\nRGB: rgb(${rgb.r}, ${rgb.g}, ${rgb.b})\nHSL: hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)\nCMYK: cmyk(${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%)\nWCAG Contrast vs ${bg}: ${ratio.toFixed(2)}:1 (${ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'Fail'})`;
    }
  }, [p, fg, bg, radius, blur, offsetY, blobSeed, minPx, maxPx, inputPx, basePx, scaleRatio, gridCols, gutterPx, widthPx, heightPx, dpi, fontInfo, rgb, hsl, cmyk, ratio]);

  return (
    <WorkspaceFrame
      {...props}
      statusText={`WCAG ratio ${ratio.toFixed(2)}:1 · zero inline CSS`}
      headerActions={
        <button
          type="button"
          onClick={() => { void navigator.clipboard?.writeText(cssSnippet); setCopied(true); window.setTimeout(() => setCopied(false), 1200); }}
          className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
        >
          <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy CSS'}
        </button>
      }
    >
      <div className="cq-panel grid grid-cols-1 gap-5 rounded-2xl p-4 sm:p-5 lg:grid-cols-2">
        <div className="space-y-4 text-xs">
          <div className="flex flex-wrap gap-4">
            <label className="space-y-1">
              <span className="cq-text-dim block font-mono uppercase">Foreground / Primary</span>
              <div className="flex items-center gap-2">
                <input type="color" value={fg} onChange={(e) => setFg(e.target.value)} />
                <input type="text" value={fg} onChange={(e) => setFg(e.target.value)} className="cq-well w-24 rounded-lg px-2 py-1 font-mono" />
              </div>
            </label>
            <label className="space-y-1">
              <span className="cq-text-dim block font-mono uppercase">Background / End</span>
              <div className="flex items-center gap-2">
                <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} />
                <input type="text" value={bg} onChange={(e) => setBg(e.target.value)} className="cq-well w-24 rounded-lg px-2 py-1 font-mono" />
              </div>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span>Radius / Grid: <strong>{radius}px</strong></span>
              <input type="range" min={0} max={48} value={radius} onChange={(e) => setRadius(Number(e.target.value))} className="w-full" />
            </label>
            <label className="space-y-1">
              <span>Blur: <strong>{blur}px</strong></span>
              <input type="range" min={0} max={64} value={blur} onChange={(e) => setBlur(Number(e.target.value))} className="w-full" />
            </label>
            <label className="space-y-1">
              <span>Offset Y: <strong>{offsetY}px</strong></span>
              <input type="range" min={0} max={40} value={offsetY} onChange={(e) => setOffsetY(Number(e.target.value))} className="w-full" />
            </label>
            <label className="space-y-1">
              <span>Blob Shape Seed: <strong>{blobSeed}</strong></span>
              <input type="range" min={-8} max={12} value={blobSeed} onChange={(e) => setBlobSeed(Number(e.target.value))} className="w-full" />
            </label>
          </div>

          {(p === 'clamp' || p === 'px-rem' || p === 'type-scale' || p === 'grid' || p === 'ratio' || p === 'aspect') && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1"><span className="cq-text-dim">Width / Min / Px</span><input type="number" value={p === 'clamp' ? minPx : p === 'px-rem' ? inputPx : widthPx} onChange={(e) => { const v = Number(e.target.value); if (p === 'clamp') setMinPx(v); else if (p === 'px-rem') setInputPx(v); else setWidthPx(v); }} className="cq-well w-full rounded-lg px-2 py-1.5 font-mono" /></label>
              <label className="space-y-1"><span className="cq-text-dim">Height / Max / Base</span><input type="number" value={p === 'clamp' ? maxPx : p === 'px-rem' ? basePx : heightPx} onChange={(e) => { const v = Number(e.target.value); if (p === 'clamp') setMaxPx(v); else if (p === 'px-rem') setBasePx(v); else setHeightPx(v); }} className="cq-well w-full rounded-lg px-2 py-1.5 font-mono" /></label>
              <label className="space-y-1"><span className="cq-text-dim">Cols / Ratio / DPI</span><input type="number" step="0.05" value={p === 'type-scale' ? scaleRatio : p === 'aspect' ? dpi : gridCols} onChange={(e) => { const v = Number(e.target.value); if (p === 'type-scale') setScaleRatio(v); else if (p === 'aspect') setDpi(v); else setGridCols(v); }} className="cq-well w-full rounded-lg px-2 py-1.5 font-mono" /></label>
              <label className="space-y-1"><span className="cq-text-dim">Gutter (px)</span><input type="number" value={gutterPx} onChange={(e) => setGutterPx(Number(e.target.value))} className="cq-well w-full rounded-lg px-2 py-1.5 font-mono" /></label>
            </div>
          )}

          {p === 'palette' && (
            <div className="flex flex-wrap gap-1.5">
              {(['analogous', 'complementary', 'triadic', 'shades'] as const).map((m) => (
                <button key={m} type="button" onClick={() => setPalMode(m)} className={`rounded-lg px-2.5 py-1 capitalize ${palMode === m ? 'cq-chip-brand' : 'cq-btn-ghost'}`}>{m}</button>
              ))}
            </div>
          )}

          {p === 'font' && (
            <div>
              <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-3 py-2 font-medium">
                <Upload className="h-3.5 w-3.5" /> Inspect Local Font File
              </button>
              <input ref={fileRef} type="file" accept=".ttf,.otf,.woff,.woff2" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                void f.slice(0, 16).arrayBuffer().then((ab) => {
                  const hex = Array.from(new Uint8Array(ab), (b) => b.toString(16).padStart(2, '0')).join(' ');
                  setFontInfo(`File: ${f.name}\nSize: ${f.size} bytes\nHeader Magic: ${hex}`);
                });
              }} />
            </div>
          )}
        </div>

        {/* Pure SVG Preview (Strictly Zero Inline Style!) */}
        <div className="space-y-3">
          <svg viewBox="0 0 420 180" className="w-full rounded-xl border cq-divider">
            <defs>
              <linearGradient id="cq-dsn-grad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={fg} />
                <stop offset="100%" stopColor={bg} />
              </linearGradient>
            </defs>
            {p === 'palette' ? (
              palette.map((hex, i) => (
                <g key={`${hex}-${i}`}>
                  <rect x={i * 84} y={0} width={84} height={150} fill={hex} />
                  <text x={i * 84 + 42} y={170} textAnchor="middle" fill="#94a3b8" fontFamily="monospace" fontSize={12}>{hex}</text>
                </g>
              ))
            ) : p === 'blob' ? (
              <>
                <rect width="420" height="180" fill={bg} />
                <path fill={fg} d={`M${210 + blobSeed * 4},24 C275,20 315,65 305,105 C295,148 250,168 190,158 C135,148 115,108 128,68 C142,28 170,28 ${210 + blobSeed * 4},24 Z`} />
              </>
            ) : p === 'gradient' ? (
              <rect width="420" height="180" rx={radius} fill="url(#cq-dsn-grad)" />
            ) : (
              <>
                <rect width="420" height="180" fill={bg} />
                <rect x="85" y="34" width="250" height="112" rx={Math.min(radius, 48)} fill={fg} />
                <text x="210" y="96" textAnchor="middle" fill={bg} fontFamily="sans-serif" fontWeight="700" fontSize="24">
                  Aa · {ratio.toFixed(2)}:1
                </text>
              </>
            )}
          </svg>
          <pre className="cq-panel-elevated overflow-auto rounded-xl p-3 font-mono text-xs">{cssSnippet}</pre>
        </div>
      </div>
    </WorkspaceFrame>
  );
}
