import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { encodeCode39Bits, encodeEan13Bars, encodeQrMatrix } from '../../lib/ops/qr-barcode.ts';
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

const CARD_DIMS: Readonly<Record<string, { w: number; h: number; label: string }>> = {
  'card-og': { w: 1200, h: 630, label: 'OG / LinkedIn Post' },
  'card-ig': { w: 1080, h: 1080, label: 'Square Post' },
  'card-story': { w: 1080, h: 1920, label: 'Story / Reel' },
  'card-li-banner': { w: 1584, h: 396, label: 'Profile Banner' },
  'card-x-banner': { w: 1500, h: 500, label: 'Header Banner' },
  'card-yt-banner': { w: 2560, h: 1440, label: 'Channel Banner' },
  'card-yt-thumb': { w: 1280, h: 720, label: 'Thumbnail 16:9' },
  'card-avatar': { w: 512, h: 512, label: 'Avatar Square' }
};

function downloadSvg(svgMarkup: string, name: string): void {
  const url = URL.createObjectURL(new Blob([svgMarkup], { type: 'image/svg+xml' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function SocialQrWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;

  const [payload, setPayload] = useState(
    p === 'ean13' ? '590123412345' : p === 'code39' ? 'CHRONIQ-2026' : p === 'wifi-qr' ? 'MyNetwork' : 'http://127.0.0.1:4179'
  );
  const [wifiPass, setWifiPass] = useState('example-passphrase');
  const [vcardName, setVcardName] = useState('Chroniq User');
  const [cardTitle, setCardTitle] = useState('Zero-Upload Browser Studio');
  const [cardAccent, setCardAccent] = useState('#38bdf8');
  const [cardBg, setCardBg] = useState('#070b14');

  const qrContent = useMemo(() => {
    if (p === 'wifi-qr') return `WIFI:T:WPA;S:${payload};P:${wifiPass};;`;
    if (p === 'vcard-qr') return `BEGIN:VCARD\nVERSION:3.0\nFN:${vcardName}\nURL:${payload}\nEND:VCARD`;
    return payload;
  }, [p, payload, wifiPass, vcardName]);

  const qrData = useMemo(() => {
    if (!['qr', 'wifi-qr', 'vcard-qr'].includes(p)) return null;
    try {
      return { ok: true as const, matrix: encodeQrMatrix(qrContent) };
    } catch (err) {
      return { ok: false as const, error: err instanceof Error ? err.message : String(err) };
    }
  }, [p, qrContent]);

  const eanData = useMemo(() => (p === 'ean13' ? encodeEan13Bars(payload) : null), [p, payload]);
  const c39Bits = useMemo(() => (p === 'code39' ? encodeCode39Bits(payload) : null), [p, payload]);
  const cardSpec = CARD_DIMS[p];

  const exportQrSvg = (): void => {
    if (!qrData?.ok) return;
    const { size, modules } = qrData.matrix;
    const rects = modules.map((dark, idx) =>
      dark ? `<rect x="${(idx % size) + 2}" y="${Math.floor(idx / size) + 2}" width="1" height="1"/>` : ''
    ).join('');
    downloadSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 4} ${size + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#0f172a">${rects}</g></svg>`, `${tool.slug}.svg`);
  };

  return (
    <WorkspaceFrame
      {...props}
      statusText="100% offline SVG encoder — zero external QR/barcode APIs"
      headerActions={
        qrData?.ok && (
          <button type="button" onClick={exportQrSvg} className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
            <Download className="h-3.5 w-3.5" /> Export SVG
          </button>
        )
      }
    >
      <div className="cq-panel space-y-5 rounded-2xl p-4 sm:p-5 text-xs">
        {qrData !== null && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_auto] items-start">
            <div className="space-y-3">
              <input type="text" value={payload} onChange={(e) => setPayload(e.target.value)} className="cq-well w-full rounded-lg px-3 py-2 font-mono" aria-label="QR payload" />
              {p === 'wifi-qr' && <input type="text" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder="Wi-Fi Password" className="cq-well w-full rounded-lg px-3 py-2 font-mono" />}
              {p === 'vcard-qr' && <input type="text" value={vcardName} onChange={(e) => setVcardName(e.target.value)} placeholder="Full Name" className="cq-well w-full rounded-lg px-3 py-2" />}
              <p className="cq-text-dim">ISO/IEC 18004 Byte Mode · ECC Level M · Versions 1–6 (up to 106 UTF-8 bytes).</p>
              {!qrData.ok && <div className="cq-danger-box rounded-lg p-2">{qrData.error}</div>}
            </div>
            {qrData.ok && (
              <svg viewBox={`0 0 ${qrData.matrix.size + 4} ${qrData.matrix.size + 4}`} shapeRendering="crispEdges" className="cq-qr-svg" data-testid="qr-svg-output">
                <rect width="100%" height="100%" fill="#ffffff" />
                {qrData.matrix.modules.map((dark, idx) =>
                  dark ? (
                    <rect
                      key={idx}
                      x={(idx % qrData.matrix.size) + 2}
                      y={Math.floor(idx / qrData.matrix.size) + 2}
                      width={1}
                      height={1}
                      fill="#0f172a"
                    />
                  ) : null
                )}
              </svg>
            )}
          </div>
        )}

        {(eanData !== null || c39Bits !== null) && (
          <div className="space-y-3">
            <input type="text" value={payload} onChange={(e) => setPayload(e.target.value)} className="cq-well w-full max-w-sm rounded-lg px-3 py-2 font-mono" />
            <svg viewBox={`0 0 ${(eanData?.bits.length ?? c39Bits?.length ?? 10) + 12} 60`} shapeRendering="crispEdges" className="cq-barcode-svg">
              <rect width="100%" height="100%" fill="#ffffff" />
              {Array.from(eanData?.bits ?? c39Bits ?? '').map((bit, i) =>
                bit === '1' ? <rect key={i} x={i + 6} y={4} width={1} height={42} fill="#0f172a" /> : null
              )}
              <text x="50%" y="56" textAnchor="middle" fill="#0f172a" fontFamily="monospace" fontSize="8">
                {eanData?.code ?? payload.toUpperCase()}
              </text>
            </svg>
          </div>
        )}

        {p === 'qr-scan' && (
          <div className="cq-warn-box rounded-xl p-4 leading-relaxed">
            <strong>Runtime Probe:</strong> Browser native <code>BarcodeDetector</code> API is{' '}
            {typeof window !== 'undefined' && 'BarcodeDetector' in window ? 'available on this browser.' : 'unavailable in this engine (Chromium/Android supported).'}
          </div>
        )}

        {cardSpec !== undefined && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <input type="text" value={cardTitle} onChange={(e) => setCardTitle(e.target.value)} className="cq-well flex-1 min-w-52 rounded-lg px-3 py-2" />
              <input type="color" value={cardAccent} onChange={(e) => setCardAccent(e.target.value)} aria-label="Accent color" />
              <input type="color" value={cardBg} onChange={(e) => setCardBg(e.target.value)} aria-label="Background color" />
              <button
                type="button"
                onClick={() => {
                  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cardSpec.w} ${cardSpec.h}" width="${cardSpec.w}" height="${cardSpec.h}"><rect width="100%" height="100%" fill="${cardBg}"/><rect x="64" y="64" width="12" height="${cardSpec.h - 128}" rx="6" fill="${cardAccent}"/><text x="110" y="${cardSpec.h / 2}" fill="#f8fafc" font-family="sans-serif" font-weight="700" font-size="${Math.round(Math.min(cardSpec.w, cardSpec.h) * 0.085)}">${cardTitle.replace(/[<>&]/g, '')}</text><text x="110" y="${cardSpec.h / 2 + 56}" fill="${cardAccent}" font-family="monospace" font-size="28">CHRONIQ · ${cardSpec.w}×${cardSpec.h}</text></svg>`;
                  downloadSvg(svg, `${tool.slug}.svg`);
                }}
                className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold"
              >
                <Download className="h-3.5 w-3.5" /> Export {cardSpec.w}×{cardSpec.h} SVG
              </button>
            </div>
            <svg viewBox={`0 0 ${cardSpec.w} ${cardSpec.h}`} className="cq-canvas-preview border cq-divider">
              <rect width={cardSpec.w} height={cardSpec.h} fill={cardBg} />
              <rect x={64} y={64} width={12} height={Math.max(40, cardSpec.h - 128)} rx={6} fill={cardAccent} />
              <text x={110} y={cardSpec.h / 2} fill="#f8fafc" fontFamily="sans-serif" fontWeight="700" fontSize={Math.round(Math.min(cardSpec.w, cardSpec.h) * 0.085)}>
                {cardTitle}
              </text>
              <text x={110} y={cardSpec.h / 2 + 56} fill={cardAccent} fontFamily="monospace" fontSize={28}>
                {cardSpec.label} · {cardSpec.w}×{cardSpec.h}
              </text>
            </svg>
          </div>
        )}
      </div>
    </WorkspaceFrame>
  );
}
