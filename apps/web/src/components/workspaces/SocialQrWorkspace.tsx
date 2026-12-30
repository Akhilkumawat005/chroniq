import { Download, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { encodeCode39Bits, encodeEan13Bars, encodeQrMatrix, qrMatrixToSvgPath } from '../../lib/ops/qr-barcode.ts';
import { escapeVcardField, escapeVcardUrl, escapeWifiField, escapeXmlAttr, safeHexColor } from '../../lib/ops/sanitize.ts';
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

  const defaultUrl =
    typeof window !== 'undefined' && window.location.href.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : 'http://127.0.0.1:4179/';
  const [payload, setPayload] = useState(
    p === 'ean13' ? '590123412345' : p === 'code39' ? 'CHRONIQ-2026' : p === 'wifi-qr' ? 'MyNetwork' : p === 'vcard-qr' ? defaultUrl : defaultUrl
  );
  const [wifiPass, setWifiPass] = useState('example-passphrase');
  const [vcardName, setVcardName] = useState('Chroniq User');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [scanResult, setScanResult] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [cardTitle, setCardTitle] = useState('Zero-Upload Browser Studio');
  const [cardAccent, setCardAccent] = useState('#38bdf8');
  const [cardBg, setCardBg] = useState('#070b14');

  const qrContent = useMemo(() => {
    if (p === 'wifi-qr') return `WIFI:T:WPA;S:${escapeWifiField(payload)};P:${escapeWifiField(wifiPass)};;`;
    if (p === 'vcard-qr') return `BEGIN:VCARD\nVERSION:3.0\nFN:${escapeVcardField(vcardName)}\nURL:${escapeVcardUrl(payload)}\nEND:VCARD`;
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

  const eanResult = useMemo(() => {
    if (p !== 'ean13') return null;
    try { return { ok: true as const, data: encodeEan13Bars(payload) }; }
    catch (err) { return { ok: false as const, error: err instanceof Error ? err.message : String(err) }; }
  }, [p, payload]);
  const c39Result = useMemo(() => {
    if (p !== 'code39') return null;
    try { return { ok: true as const, bits: encodeCode39Bits(payload) }; }
    catch (err) { return { ok: false as const, error: err instanceof Error ? err.message : String(err) }; }
  }, [p, payload]);
  const eanData = eanResult?.ok ? eanResult.data : null;
  const c39Bits = c39Result?.ok ? c39Result.bits : null;
  const barcodeError = eanResult?.ok === false ? eanResult.error : c39Result?.ok === false ? c39Result.error : null;
  const cardSpec = CARD_DIMS[p];

  const exportQrSvg = (): void => {
    if (!qrData?.ok) return;
    const { size } = qrData.matrix;
    const pathD = qrMatrixToSvgPath(qrData.matrix, 4);
    downloadSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 8} ${size + 8}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/><path d="${pathD}" fill="#000000"/></svg>`, `${tool.slug}.svg`);
  };

  const exportBarcodeSvg = (): void => {
    const bits = eanData?.bits ?? c39Bits;
    if (!bits) return;
    const rects = Array.from(bits)
      .map((bit, i) => (bit === '1' ? `<rect x="${i + 6}" y="4" width="1" height="42" fill="#0f172a"/>` : ''))
      .join('');
    const label = escapeXmlAttr(eanData?.code ?? payload.toUpperCase());
    downloadSvg(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bits.length + 12} 60" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#ffffff"/>${rects}<text x="50%" y="56" text-anchor="middle" fill="#0f172a" font-family="monospace" font-size="8">${label}</text></svg>`, `${tool.slug}.svg`);
  };

  return (
    <WorkspaceFrame
      {...props}
      statusText="100% offline SVG encoder — zero external QR/barcode APIs"
      headerActions={
        qrData?.ok ? (
          <button type="button" onClick={exportQrSvg} className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
            <Download className="h-3.5 w-3.5" /> Export SVG
          </button>
        ) : (eanData !== null || c39Bits !== null) ? (
          <button type="button" onClick={exportBarcodeSvg} className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold">
            <Download className="h-3.5 w-3.5" /> Export SVG
          </button>
        ) : null
      }
    >
      <div className="cq-panel space-y-5 rounded-2xl p-4 sm:p-5 text-xs">
        {qrData !== null && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-[1fr_auto] items-start">
            <div className="space-y-3">
              <input type="text" value={payload} onChange={(e) => setPayload(e.target.value)} placeholder="Enter a link or text" className="cq-well w-full rounded-lg px-3 py-2 font-mono" aria-label="QR payload" />
              {p === 'wifi-qr' && <input type="text" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} aria-label="Wi-Fi password" placeholder="Wi-Fi Password" className="cq-well w-full rounded-lg px-3 py-2 font-mono" />}
              {p === 'vcard-qr' && <input type="text" value={vcardName} onChange={(e) => setVcardName(e.target.value)} aria-label="Full name" placeholder="Full Name" className="cq-well w-full rounded-lg px-3 py-2" />}
              {p === 'qr' && (
                <p className={/^https?:\/\/\S+$/i.test(payload.trim()) ? 'font-medium text-emerald-700 dark:text-emerald-400' : 'cq-text-dim'}>
                  {/^https?:\/\/\S+$/i.test(payload.trim())
                    ? 'Clickable link — phones will offer to open it directly.'
                    : 'Plain text — start with https:// to make it a clickable link on phones.'}
                </p>
              )}
              <p className="cq-text-dim">ISO/IEC 18004 Byte Mode · ECC Level M · Versions 1–10 (up to 213 UTF-8 bytes) · Auto best mask.</p>
              {!qrData.ok && <div className="cq-danger-box rounded-lg p-2">{qrData.error}</div>}
            </div>
            {qrData.ok && (
              <svg viewBox={`0 0 ${qrData.matrix.size + 8} ${qrData.matrix.size + 8}`} shapeRendering="crispEdges" className="cq-qr-svg" data-testid="qr-svg-output">
                <rect width="100%" height="100%" fill="#ffffff" />
                <path d={qrMatrixToSvgPath(qrData.matrix, 4)} fill="#000000" />
              </svg>
            )}
          </div>
        )}

        {(eanResult !== null || c39Result !== null) && (
          <div className="space-y-3">
            <input type="text" value={payload} onChange={(e) => setPayload(e.target.value)} aria-label="Barcode value" className="cq-well w-full max-w-sm rounded-lg px-3 py-2 font-mono" />
            {barcodeError && <div role="alert" className="cq-danger-box rounded-lg p-2">{barcodeError}</div>}
            {(eanData !== null || c39Bits !== null) && (
              <svg viewBox={`0 0 ${(eanData?.bits.length ?? c39Bits?.length ?? 10) + 12} 60`} shapeRendering="crispEdges" className="cq-barcode-svg">
                <rect width="100%" height="100%" fill="#ffffff" />
                {Array.from(eanData?.bits ?? c39Bits ?? '').map((bit, i) =>
                  bit === '1' ? <rect key={i} x={i + 6} y={4} width={1} height={42} fill="#0f172a" /> : null
                )}
                <text x="50%" y="56" textAnchor="middle" fill="#0f172a" fontFamily="monospace" fontSize="8">
                  {eanData?.code ?? payload.toUpperCase()}
                </text>
              </svg>
            )}
          </div>
        )}

        {p === 'qr-scan' && (
          <div className="space-y-3">
            <div className="cq-dashed-frame flex flex-col items-center gap-3 rounded-xl p-6 text-center">
              <Upload className="cq-text-soft h-6 w-6" />
              <p className="text-sm font-semibold">Upload a QR image to decode locally</p>
              <p className="cq-text-dim max-w-md">
                Native browser <code>BarcodeDetector</code> API is{' '}
                {typeof window !== 'undefined' && 'BarcodeDetector' in window ? 'available on this browser.' : 'unavailable in this engine (Chromium/Android/macOS supported). For air-gapped WBQ1 frames, use Send → Multi-Frame → Receive.'}
              </p>
              <button
                type="button"
                disabled={typeof window === 'undefined' || !('BarcodeDetector' in window)}
                onClick={() => fileRef.current?.click()}
                className="cq-btn-brand rounded-lg px-4 py-2 font-semibold disabled:opacity-45"
              >
                Choose QR Image
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setScanError(null);
                  setScanResult('');
                  void (async () => {
                    try {
                      const Detector = (window as unknown as {
                        BarcodeDetector?: new (opts: { formats: string[] }) => {
                          detect: (src: ImageBitmap) => Promise<{ rawValue: string }[]>;
                        };
                      }).BarcodeDetector;
                      if (!Detector) throw new Error('BarcodeDetector API is not available in this browser.');
                      const bmp = await createImageBitmap(f);
                      try {
                        const hits = await new Detector({ formats: ['qr_code'] }).detect(bmp);
                        setScanResult(hits.length > 0 ? hits.map((h) => h.rawValue).join('\n') : 'No QR code detected in image.');
                      } finally {
                        bmp.close();
                      }
                    } catch (err) {
                      setScanError(err instanceof Error ? err.message : String(err));
                    }
                  })();
                }}
              />
            </div>
            {scanError && <div role="alert" className="cq-danger-box rounded-xl p-3">{scanError}</div>}
            {scanResult && <pre className="cq-panel-elevated rounded-xl p-4 font-mono text-xs whitespace-pre-wrap break-all">{scanResult}</pre>}
          </div>
        )}

        {cardSpec !== undefined && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <input type="text" value={cardTitle} onChange={(e) => setCardTitle(e.target.value)} aria-label="Social card title" className="cq-well flex-1 min-w-52 rounded-lg px-3 py-2" />
              <input type="color" value={cardAccent} onChange={(e) => setCardAccent(e.target.value)} aria-label="Accent color" />
              <input type="color" value={cardBg} onChange={(e) => setCardBg(e.target.value)} aria-label="Background color" />
              <button
                type="button"
                onClick={() => {
                  const bg = safeHexColor(cardBg, '#070b14');
                  const acc = safeHexColor(cardAccent, '#38bdf8');
                  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cardSpec.w} ${cardSpec.h}" width="${cardSpec.w}" height="${cardSpec.h}"><rect width="100%" height="100%" fill="${bg}"/><rect x="64" y="64" width="12" height="${Math.max(40, cardSpec.h - 128)}" rx="6" fill="${acc}"/><text x="110" y="${cardSpec.h / 2}" fill="#f8fafc" font-family="sans-serif" font-weight="700" font-size="${Math.round(Math.min(cardSpec.w, cardSpec.h) * 0.085)}">${escapeXmlAttr(cardTitle)}</text><text x="110" y="${cardSpec.h / 2 + 56}" fill="${acc}" font-family="monospace" font-size="28">${escapeXmlAttr(cardSpec.label)} · ${cardSpec.w}×${cardSpec.h}</text></svg>`;
                  downloadSvg(svg, `${tool.slug}.svg`);
                }}
                className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold"
              >
                <Download className="h-3.5 w-3.5" /> Export {cardSpec.w}×{cardSpec.h} SVG
              </button>
            </div>
            <svg viewBox={`0 0 ${cardSpec.w} ${cardSpec.h}`} className="cq-canvas-preview border cq-divider">
              <rect width={cardSpec.w} height={cardSpec.h} fill={safeHexColor(cardBg, '#070b14')} />
              <rect x={64} y={64} width={12} height={Math.max(40, cardSpec.h - 128)} rx={6} fill={safeHexColor(cardAccent, '#38bdf8')} />
              <text x={110} y={cardSpec.h / 2} fill="#f8fafc" fontFamily="sans-serif" fontWeight="700" fontSize={Math.round(Math.min(cardSpec.w, cardSpec.h) * 0.085)}>
                {cardTitle}
              </text>
              <text x={110} y={cardSpec.h / 2 + 56} fill={safeHexColor(cardAccent, '#38bdf8')} fontFamily="monospace" fontSize={28}>
                {cardSpec.label} · {cardSpec.w}×{cardSpec.h}
              </text>
            </svg>
          </div>
        )}
      </div>
    </WorkspaceFrame>
  );
}
