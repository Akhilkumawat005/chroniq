import { QrCode, Radio, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildScannableOpticalQr,
  decodeOpticalQrFrames,
  encodeOpticalQrFrames,
  type OpticalQrFrame
} from '../lib/optical-qr.ts';
import { qrMatrixToSvgPath } from '../lib/ops/qr-barcode.ts';
import { useDialogA11y } from '../lib/useDialogA11y.ts';

interface P2pDropDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function P2pDropDrawer({ open, onClose }: P2pDropDrawerProps) {
  const defaultPageUrl =
    typeof window !== 'undefined' && window.location.href.startsWith('http')
      ? `${window.location.origin}${window.location.pathname}`
      : 'http://127.0.0.1:4179/';
  const [mode, setMode] = useState<'plain' | 'optical' | 'webrtc'>('plain');
  const [payloadText, setPayloadText] = useState(defaultPageUrl);
  const [frames, setFrames] = useState<readonly OpticalQrFrame[]>([]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [receiveInput, setReceiveInput] = useState('');
  const [decodedText, setDecodedText] = useState<string | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const dialogRef = useDialogA11y(open, onClose);
  const [signalingUrl, setSignalingUrl] = useState('');
  const [roomCode] = useState(() => {
    const buf = crypto.getRandomValues(new Uint8Array(4));
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  });

  useEffect(() => {
    if (!open || mode !== 'optical') return;
    void encodeOpticalQrFrames(new TextEncoder().encode(payloadText), 48).then((res) => {
      setFrames(res);
      setFrameIndex(0);
    });
  }, [open, mode, payloadText]);

  useEffect(() => {
    if (!playing || mode !== 'optical' || frames.length <= 1) return;
    const id = window.setInterval(() => {
      setFrameIndex((i) => (i + 1) % frames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [playing, mode, frames.length]);

  const activeFrame = frames[frameIndex];
  const isClickableUrl = /^https?:\/\/\S+$/i.test(payloadText.trim());
  const qrPayload = mode === 'plain' ? payloadText.trim() : (activeFrame?.encoded ?? roomCode);

  const qrResult = useMemo(() => {
    if (qrPayload.length === 0) return { qr: null, path: '', error: 'Enter text or a link to generate a QR code.' };
    try {
      const qr = buildScannableOpticalQr(qrPayload);
      return { qr, path: qrMatrixToSvgPath(qr, 4), error: null as string | null };
    } catch (err) {
      return { qr: null, path: '', error: err instanceof Error ? err.message : String(err) };
    }
  }, [qrPayload]);

  const handleDecodeFrames = async (): Promise<void> => {
    setDecodeError(null);
    setDecodedText(null);
    const lines = receiveInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    try {
      const bytes = await decodeOpticalQrFrames(lines);
      setDecodedText(new TextDecoder().decode(bytes));
    } catch (err) {
      setDecodeError(err instanceof Error ? err.message : String(err));
    }
  };

  if (!open) return null;

  const qrSize = qrResult.qr?.size ?? 21;
  const viewSize = qrSize + 8;

  return (
    <div className="wb-backdrop fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div ref={dialogRef} className="flex h-full w-full max-w-md">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="P2P Phone Drop drawer"
        className="wb-surface flex h-full w-full flex-col gap-4 overflow-y-auto border-y-0 border-ie-0 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wb-border flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-blue-500" />
            <h2 className="text-base font-semibold">Send to Phone</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close P2P drop drawer" className="inline-flex h-8 w-8 items-center justify-center rounded-lg cq-btn-ghost">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            data-testid="qr-mode-plain"
            onClick={() => { setPlaying(false); setMode('plain'); }}
            className={`rounded-lg px-2 py-2 text-[11px] font-medium ${mode === 'plain' ? 'wb-accent' : 'wb-surface-muted'}`}
          >
            <QrCode className="mr-1 inline h-3.5 w-3.5" />
            Text / Link
          </button>
          <button
            type="button"
            data-testid="qr-mode-optical"
            onClick={() => setMode('optical')}
            className={`rounded-lg px-2 py-2 text-[11px] font-medium ${mode === 'optical' ? 'wb-accent' : 'wb-surface-muted'}`}
          >
            Multi-Frame
          </button>
          <button
            type="button"
            data-testid="qr-mode-webrtc"
            onClick={() => { setPlaying(false); setMode('webrtc'); }}
            className={`rounded-lg px-2 py-2 text-[11px] font-medium ${mode === 'webrtc' ? 'wb-accent' : 'wb-surface-muted'}`}
          >
            WebRTC LAN
          </button>
        </div>

        {mode === 'plain' || mode === 'optical' ? (
          <div className="space-y-3 text-xs">
            <p className="wb-text-muted leading-relaxed">
              {mode === 'plain'
                ? 'Scan directly with any iPhone, Android, or Google Lens camera — encodes your exact text or link (ISO/IEC 18004, ECC M, up to 213 UTF-8 bytes).'
                : 'Splits larger payloads into checksummed WBQ1: frames (48 bytes each) for air-gapped transfer. Paste scanned frames below to verify and decode.'}
            </p>
            <textarea
              rows={2}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              placeholder="Enter a link or text"
              aria-label="Optical QR payload text"
              className="wb-surface-muted w-full rounded-lg p-2 font-mono text-xs outline-none"
            />
            {mode === 'plain' && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className={isClickableUrl ? 'text-emerald-500 font-medium' : 'wb-text-muted'}>
                  {isClickableUrl
                    ? 'Clickable link — phones will offer to open it'
                    : 'Plain text — start with https:// for a clickable link'}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPayloadText(defaultPageUrl)}
                    className="wb-surface-muted inline-flex h-7 items-center rounded px-2.5 hover:opacity-90"
                  >
                    This page
                  </button>
                  <button
                    type="button"
                    onClick={() => setPayloadText('')}
                    className="wb-surface-muted inline-flex h-7 items-center rounded px-2.5 hover:opacity-90"
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
            <div className="wb-surface-muted flex flex-col items-center rounded-xl p-4">
              {qrResult.qr !== null ? (
                <svg
                  viewBox={`0 0 ${viewSize} ${viewSize}`}
                  width="224"
                  height="224"
                  shapeRendering="crispEdges"
                  role="img"
                  data-testid="optical-qr-svg"
                  aria-label={
                    mode === 'plain'
                      ? 'Scannable QR code'
                      : `Scannable QR transfer frame ${activeFrame?.index ?? 1} of ${frames.length || 1}`
                  }
                  className="rounded-lg bg-white"
                >
                  <rect x="0" y="0" width={viewSize} height={viewSize} fill="#ffffff" />
                  <path d={qrResult.path} fill="#000000" />
                </svg>
              ) : (
                <div className="wb-danger-soft rounded-lg p-3 text-center">
                  {qrResult.error}
                </div>
              )}
              <div className="mt-2 font-mono text-[11px]">
                {mode === 'plain'
                  ? `QR v${qrResult.qr?.version ?? '-'} · ${new TextEncoder().encode(payloadText).byteLength} / 213 bytes`
                  : `Frame ${activeFrame?.index ?? 1}/${frames.length || 1} · QR v${qrResult.qr?.version ?? '-'} · SHA-256: ${activeFrame?.checksum8 ?? '--------'}`}
              </div>
              {mode === 'plain' && qrResult.qr === null && (
                <button
                  type="button"
                  onClick={() => setMode('optical')}
                  className="wb-accent mt-2 rounded px-3 py-1 font-medium"
                >
                  Switch to Multi-Frame (WBQ1)
                </button>
              )}
              {mode === 'optical' && (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPlaying((p) => !p)}
                    className="wb-accent rounded px-3 py-1 font-medium"
                  >
                    {playing ? 'Pause Stream' : 'Animate Frames'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setFrameIndex((i) => (i + 1) % Math.max(1, frames.length))}
                    className="wb-surface rounded px-3 py-1 font-medium"
                  >
                    Next Frame
                  </button>
                </div>
              )}
            </div>

            {mode === 'optical' && (
              <>
                {activeFrame !== undefined && (
                  <code className="wb-surface-muted block break-all rounded-lg p-2 text-[10px]">
                    {activeFrame.encoded}
                  </code>
                )}
                <div className="wb-surface-muted space-y-2 rounded-xl p-3">
                  <div className="font-semibold">Receive / Decode WBQ1 Frames</div>
                  <textarea
                    rows={2}
                    value={receiveInput}
                    onChange={(e) => setReceiveInput(e.target.value)}
                    placeholder="Paste scanned WBQ1:... frames (one per line)"
                    aria-label="Paste scanned WBQ1 frames"
                    className="wb-surface w-full rounded-lg p-2 font-mono text-[10px] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleDecodeFrames()}
                    className="wb-accent rounded px-3 py-1 font-medium"
                  >
                    Verify &amp; Decode
                  </button>
                  {decodedText !== null && (
                    <div className="wb-local-pill rounded-lg p-2 font-mono text-[11px] break-words">
                      {decodedText}
                    </div>
                  )}
                  {decodeError !== null && (
                    <div className="wb-danger-soft rounded-lg p-2">{decodeError}</div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <div className="space-y-3 text-xs leading-relaxed">
            <div className="wb-surface-muted rounded-xl p-3">
              <div className="font-semibold">Ephemeral Pairing Code</div>
              <div className="mt-1 font-mono text-lg tracking-widest" data-testid="p2p-room-code">
                {roomCode}
              </div>
            </div>
            <label className="block space-y-1">
              <span className="font-medium">Self-Hosted Signaling URL (Optional LAN Only)</span>
              <input
                type="text"
                value={signalingUrl}
                onChange={(e) => setSignalingUrl(e.target.value)}
                placeholder="ws://127.0.0.1:8787/signal"
                className="wb-surface-muted w-full rounded-lg px-3 py-2 font-mono text-xs outline-none"
              />
            </label>
            <div className="wb-warn-soft rounded-xl p-3">
              <strong>Zero-Default-Server Policy:</strong> No remote signaling or STUN/TURN server is contacted automatically. Supply your own LAN WebSocket signaling endpoint to establish encrypted peer transfer. The file processor stays locked at <code>connect-src 'none'</code>.
            </div>
          </div>
        )}
      </aside>
      </div>
    </div>
  );
}
