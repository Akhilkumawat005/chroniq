import { QrCode, Radio, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildScannableOpticalQr,
  encodeOpticalQrFrames,
  type OpticalQrFrame
} from '../lib/optical-qr.ts';

interface P2pDropDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function P2pDropDrawer({ open, onClose }: P2pDropDrawerProps) {
  const [mode, setMode] = useState<'optical' | 'webrtc'>('optical');
  const [payloadText, setPayloadText] = useState('Chroniq Air-Gap Drop Payload');
  const [frames, setFrames] = useState<readonly OpticalQrFrame[]>([]);
  const [frameIndex, setFrameIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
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
    if (!playing || frames.length <= 1) return;
    const id = window.setInterval(() => {
      setFrameIndex((i) => (i + 1) % frames.length);
    }, 650);
    return () => window.clearInterval(id);
  }, [playing, frames.length]);

  const activeFrame = frames[frameIndex];
  const qrResult = useMemo(() => {
    const text = activeFrame?.encoded ?? roomCode;
    try {
      return { qr: buildScannableOpticalQr(text), error: null as string | null };
    } catch (err) {
      return { qr: null, error: err instanceof Error ? err.message : String(err) };
    }
  }, [activeFrame?.encoded, roomCode]);

  if (!open) return null;

  const qrSize = qrResult.qr?.size ?? 21;
  const quiet = 4;
  const viewSize = qrSize + quiet * 2;

  return (
    <div className="wb-backdrop fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="P2P Phone Drop drawer"
        className="wb-surface flex h-full w-full max-w-md flex-col gap-4 overflow-y-auto border-y-0 border-r-0 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wb-border flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 text-blue-500" />
            <h2 className="text-base font-semibold">Send to Phone</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close P2P drop drawer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('optical')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium ${mode === 'optical' ? 'wb-accent' : 'wb-surface-muted'}`}
          >
            <QrCode className="mr-1.5 inline h-3.5 w-3.5" />
            Scannable Optical QR
          </button>
          <button
            type="button"
            onClick={() => setMode('webrtc')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium ${mode === 'webrtc' ? 'wb-accent' : 'wb-surface-muted'}`}
          >
            <Radio className="mr-1.5 inline h-3.5 w-3.5" />
            WebRTC Transfer
          </button>
        </div>

        {mode === 'optical' ? (
          <div className="space-y-3 text-xs">
            <p className="wb-text-muted leading-relaxed">
              100% air-gapped handoff: generates real scannable ISO/IEC 18004 QR frames (checksummed <code>WBQ1:</code> chunks, 48 bytes per frame) locally with zero network signaling.
            </p>
            <textarea
              rows={2}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              aria-label="Optical QR payload text"
              className="wb-surface-muted w-full rounded-lg p-2 font-mono text-xs outline-none"
            />
            <div className="wb-surface-muted flex flex-col items-center rounded-xl p-4">
              {qrResult.qr !== null ? (
                <svg
                  viewBox={`0 0 ${viewSize} ${viewSize}`}
                  width="196"
                  height="196"
                  shapeRendering="crispEdges"
                  role="img"
                  data-testid="optical-qr-svg"
                  aria-label={`Scannable QR transfer frame ${activeFrame?.index ?? 1} of ${frames.length || 1}`}
                  className="rounded-lg bg-white"
                >
                  <rect x="0" y="0" width={viewSize} height={viewSize} fill="#ffffff" />
                  {qrResult.qr.modules.map((filled, idx) =>
                    filled ? (
                      <rect
                        key={idx}
                        x={(idx % qrSize) + quiet}
                        y={Math.floor(idx / qrSize) + quiet}
                        width="1"
                        height="1"
                        fill="#09090b"
                      />
                    ) : null
                  )}
                </svg>
              ) : (
                <div className="wb-danger-soft rounded-lg p-3 text-center">
                  {qrResult.error}
                </div>
              )}
              <div className="mt-2 font-mono text-[11px]">
                Frame {activeFrame?.index ?? 1}/{frames.length || 1} · QR v{qrResult.qr?.version ?? '-'} · SHA-256:{' '}
                {activeFrame?.checksum8 ?? '--------'}
              </div>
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
            </div>
            {activeFrame !== undefined && (
              <code className="wb-surface-muted block break-all rounded-lg p-2 text-[10px]">
                {activeFrame.encoded}
              </code>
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
  );
}
