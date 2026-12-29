import { QrCode, Radio, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  buildOpticalMatrix,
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
  const matrix = useMemo(
    () => buildOpticalMatrix(activeFrame?.encoded ?? roomCode, 21),
    [activeFrame?.encoded, roomCode]
  );

  if (!open) return null;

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
            <Radio className="h-4 w-4 text-teal-500" />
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
            Animated Optical QR
          </button>
          <button
            type="button"
            onClick={() => setMode('webrtc')}
            className={`flex-1 rounded-lg px-3 py-2 text-xs font-medium ${mode === 'webrtc' ? 'wb-accent' : 'wb-surface-muted'}`}
          >
            <Radio className="mr-1.5 inline h-3.5 w-3.5" />
            WebRTC PairDrop
          </button>
        </div>

        {mode === 'optical' ? (
          <div className="space-y-3 text-xs">
            <p className="wb-text-muted leading-relaxed">
              100% air-gapped handoff: encodes checksummed <code>WBQ1:</code> frames locally with zero network signaling.
            </p>
            <textarea
              rows={2}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              aria-label="Optical QR payload text"
              className="wb-surface-muted w-full rounded-lg p-2 font-mono text-xs outline-none"
            />
            <div className="wb-surface-muted flex flex-col items-center rounded-xl p-4">
              <svg
                viewBox="0 0 21 21"
                width="168"
                height="168"
                role="img"
                aria-label={`Optical transfer frame ${activeFrame?.index ?? 1} of ${frames.length || 1}`}
                className="rounded bg-white p-1"
              >
                {matrix.map((filled, idx) =>
                  filled ? (
                    <rect
                      key={idx}
                      x={idx % 21}
                      y={Math.floor(idx / 21)}
                      width="1"
                      height="1"
                      fill="#0f172a"
                    />
                  ) : null
                )}
              </svg>
              <div className="mt-2 font-mono text-[11px]">
                Frame {activeFrame?.index ?? 1}/{frames.length || 1} · SHA-256:{' '}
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
              <strong>Zero-Default-Server Policy:</strong> No remote signaling or STUN/TURN server is contacted automatically. Supply your own LAN WebSocket signaling endpoint to establish DTLS/SRTP + ECDH P-256 AES-256-GCM peer transfer. Zone B file processing stays locked at <code>connect-src 'none'</code>.
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
