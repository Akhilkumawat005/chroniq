import { Film, KeyRound, ShieldCheck, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import type { NodeResult } from '@workbench/core';
import { probeMediaWebCodecs, type MediaCodecSupportSummary } from '@workbench/engine-media-webcodecs';
import { isolateBridge } from '../lib/isolate-bridge.ts';
import { formatBytes } from '../lib/pack-manager.ts';

interface StudioWorkbenchProps {
  readonly initialTab?: 'har' | 'image-scrub' | 'pdf-crypto' | 'digests' | 'media-probe';
  readonly volatileRamOnly: boolean;
}

const SAMPLE_HAR = JSON.stringify(
  {
    log: {
      entries: [
        {
          request: {
            method: 'POST',
            url: 'http://127.0.0.1:8080/api/auth?api_key=sk-demoSecretKey1234567890&user=alex',
            headers: [
              { name: 'Authorization', value: 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signatureABCDEF12345' },
              { name: 'Cookie', value: 'session_id=top-secret-cookie-value' },
              { name: 'Accept', value: 'application/json' }
            ],
            cookies: [{ name: 'session_id', value: 'top-secret-cookie-value' }],
            postData: { text: '{"password":"correct-horse-battery-staple"}' }
          },
          response: {
            status: 200,
            headers: [{ name: 'Set-Cookie', value: 'refresh=secret-refresh-token' }],
            cookies: [],
            content: { text: '{"ok":true}' }
          }
        }
      ]
    }
  },
  null,
  2
);

function buildSampleJpegWithMetadata(): Uint8Array {
  // Minimal valid JPEG SOI + APP1 EXIF + COM comment + SOS/entropy + EOI + trailing payload bytes.
  const exifBody = new TextEncoder().encode('Exif\0\0GPS_LAT=26.9124,LON=75.7873');
  const exifLen = exifBody.byteLength + 2;
  const comBody = new TextEncoder().encode('CameraSerial=SN-999999');
  const comLen = comBody.byteLength + 2;
  const trailing = new TextEncoder().encode('HIDDEN_TRAILING_SECRET_AFTER_EOI');
  const header = new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe1, (exifLen >> 8) & 0xff, exifLen & 0xff, ...exifBody,
    0xff, 0xfe, (comLen >> 8) & 0xff, comLen & 0xff, ...comBody,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0xaa, 0x55,
    0xff, 0xd9,
    ...trailing
  ]);
  return header;
}

interface DiffLine {
  readonly lineNumber: number;
  readonly kind: string;
  readonly before: string;
  readonly after: string;
}

export function StudioWorkbench({ initialTab = 'har', volatileRamOnly }: StudioWorkbenchProps) {
  const [tab, setTab] = useState(initialTab);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<NodeResult | null>(null);
  const [harDiffLines, setHarDiffLines] = useState<readonly DiffLine[]>([]);
  const [digestText, setDigestText] = useState('chroniq-offline-verification');
  const [pdfPassword, setPdfPassword] = useState('');
  const [mediaCaps, setMediaCaps] = useState<MediaCodecSupportSummary | null>(null);
  const [sliderValue, setSliderValue] = useState(50);

  const runZoneB = async (
    workerKind: 'forensics' | 'pdf-ooxml',
    nodeId: string,
    bytes: Uint8Array,
    filename: string,
    mimeType: string,
    config: Record<string, unknown> = {}
  ): Promise<NodeResult | null> => {
    setBusy(true);
    setError(null);
    try {
      const ab = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(ab).set(bytes);
      const res = await isolateBridge.runWorker(
        workerKind,
        nodeId,
        {
          id: `studio-${Date.now()}`,
          mimeType: mimeType as 'application/octet-stream',
          byteLength: ab.byteLength,
          filename,
          buffer: ab,
          volatile: volatileRamOnly,
          metadata: {}
        },
        config,
        volatileRamOnly,
        `studio-job-${Date.now()}`
      );
      setLastResult(res);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleSanitizeSampleHar = async (): Promise<void> => {
    const res = await runZoneB(
      'forensics',
      'forensics.har.sanitize',
      new TextEncoder().encode(SAMPLE_HAR),
      'capture.har',
      'application/json'
    );
    if (res?.output.buffer !== undefined) {
      const parsed = JSON.parse(new TextDecoder().decode(res.output.buffer)) as {
        diffLines?: DiffLine[];
      };
      setHarDiffLines(parsed.diffLines ?? []);
    }
  };

  const handleScrubSampleJpeg = async (): Promise<void> => {
    await runZoneB(
      'forensics',
      'forensics.image.scrub',
      buildSampleJpegWithMetadata(),
      'photo-with-gps.jpg',
      'image/jpeg'
    );
  };

  const handleHashInput = async (): Promise<void> => {
    await runZoneB(
      'forensics',
      'crypto.hash.multi',
      new TextEncoder().encode(digestText),
      'payload.txt',
      'text/plain'
    );
  };

  const handlePdfAction = async (file: File, mode: 'inspect' | 'scrub' | 'encrypt' | 'sign'): Promise<void> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (mode === 'inspect') {
      await runZoneB('forensics', 'forensics.pdf.inspect', bytes, file.name, 'application/pdf');
    } else if (mode === 'scrub') {
      const base = import.meta.env.BASE_URL || '/';
      let wasmBinary: ArrayBuffer | undefined;
      try {
        const wr = await fetch(`${base}wasm/pdf/qpdf.wasm`);
        if (wr.ok) wasmBinary = await wr.arrayBuffer();
      } catch { /* pdf-lib deep scrub still runs */ }
      const res = await runZoneB('pdf-ooxml', 'pdf.scrub.deep', bytes, file.name, 'application/pdf', wasmBinary ? { wasmBinary } : {});
      if (res?.output.buffer) {
        const url = URL.createObjectURL(new Blob([res.output.buffer], { type: 'application/pdf' }));
        const a = document.createElement('a'); a.href = url; a.download = res.output.filename; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } else if (mode === 'encrypt') {
      const pw = pdfPassword;
      setPdfPassword('');
      await runZoneB('pdf-ooxml', 'pdf.encrypt.aes256', bytes, file.name, 'application/pdf', {
        password: pw
      });
    } else {
      await runZoneB('pdf-ooxml', 'pdf.sign.incremental', bytes, file.name, 'application/pdf', {
        commonName: 'Chroniq User'
      });
    }
  };

  const tabs = [
    { id: 'har', label: 'HAR Sanitizer & Diff', icon: ShieldCheck },
    { id: 'image-scrub', label: 'EXIF / EOI Scrubber', icon: Sparkles },
    { id: 'digests', label: 'SHA / BLAKE3 Digests', icon: KeyRound },
    { id: 'pdf-crypto', label: 'PDF AES-256 / Sign', icon: Upload },
    { id: 'media-probe', label: 'WebCodecs Probe', icon: Film }
  ] as const;

  return (
    <section className="space-y-4" data-testid="studio-workbench">
      <div className="wb-surface rounded-2xl p-5">
        <h1 className="text-xl font-semibold tracking-tight">Pro Studios</h1>
        <p className="wb-text-muted mt-1 text-sm">
          Every operation below runs inside Zone B (<code>connect-src 'none'</code>) Dedicated Web Workers. Zero uploads, zero weak shims.
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setError(null);
                  setLastResult(null);
                }}
                data-testid={`studio-tab-${t.id}`}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  tab === t.id ? 'wb-accent' : 'wb-surface-muted'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="wb-surface rounded-2xl p-5 space-y-4">
        {tab === 'har' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                Strips Cookies, Authorization headers, JWTs, API keys, URL secrets, and POST bodies with side-by-side diff.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSanitizeSampleHar()}
                data-testid="run-har-sample"
                className="wb-accent rounded-lg px-4 py-2 text-xs font-semibold"
              >
                {busy ? 'Sanitizing…' : 'Sanitize Sample HAR'}
              </button>
            </div>
            {harDiffLines.length > 0 && (
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2" data-testid="har-diff-view">
                <div className="wb-surface-muted overflow-auto rounded-xl p-3 text-[11px]">
                  <div className="mb-1.5 font-semibold">Before (Raw Capture)</div>
                  {harDiffLines.map((line) => (
                    <pre
                      key={`b-${line.lineNumber}`}
                      className={line.kind !== 'same' ? 'wb-danger-soft rounded px-1' : ''}
                    >
                      {String(line.lineNumber).padStart(2, ' ')} {line.before}
                    </pre>
                  ))}
                </div>
                <div className="wb-surface-muted overflow-auto rounded-xl p-3 text-[11px]">
                  <div className="mb-1.5 font-semibold">After (Sanitized Safe Output)</div>
                  {harDiffLines.map((line) => (
                    <pre
                      key={`a-${line.lineNumber}`}
                      className={line.kind !== 'same' ? 'wb-accent-soft rounded px-1' : ''}
                    >
                      {String(line.lineNumber).padStart(2, ' ')} {line.after}
                    </pre>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'image-scrub' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium">
                Removes JPEG APP1 EXIF/GPS/XMP, APP2 MPF, COM comments, and trailing bytes past EOI (<code>FF D9</code>) without lossy re-encoding.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleScrubSampleJpeg()}
                data-testid="run-jpeg-scrub-sample"
                className="wb-accent rounded-lg px-4 py-2 text-xs font-semibold"
              >
                {busy ? 'Scrubbing…' : 'Scrub Sample JPEG (GPS + Trailing Bytes)'}
              </button>
            </div>
            <div className="wb-surface-muted rounded-xl p-3 text-xs">
              <label className="flex items-center justify-between gap-3">
                <span>Split-Screen Byte Delta Inspection Ratio</span>
                <span className="font-mono">{sliderValue}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                value={sliderValue}
                onChange={(e) => setSliderValue(Number(e.target.value))}
                className="mt-2 w-full"
                aria-label="Before and after split comparison slider"
              />
            </div>
          </div>
        )}

        {tab === 'digests' && (
          <div className="space-y-3">
            <textarea
              value={digestText}
              onChange={(e) => setDigestText(e.target.value)}
              rows={3}
              aria-label="Digest input text"
              className="wb-surface-muted w-full rounded-xl p-3 font-mono text-xs outline-none"
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleHashInput()}
              data-testid="run-hash-multi"
              className="wb-accent rounded-lg px-4 py-2 text-xs font-semibold"
            >
              Compute Real SHA-256 / SHA-512 / BLAKE3
            </button>
          </div>
        )}

        {tab === 'pdf-crypto' && (
          <div className="space-y-3 text-xs">
            <p className="text-sm font-medium">
              PDF 2.0 AES-256 locking (<code>V=5/R=6</code>, RC4 banned), incremental PKCS#7 signing, and deep forensic metadata inventory.
            </p>
            <input
              type="password"
              autoComplete="off"
              aria-label="PDF AES-256 password"
              value={pdfPassword}
              onChange={(e) => setPdfPassword(e.target.value)}
              placeholder="AES-256 password (cleared immediately on submit)"
              className="wb-surface-muted w-full max-w-sm rounded-lg px-3 py-2 text-xs outline-none"
            />
            <div className="flex flex-wrap gap-2">
              <label className="wb-accent inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 font-semibold">
                <span>Inspect PDF Forensics</span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handlePdfAction(f, 'inspect');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="wb-surface-muted inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 font-semibold">
                <span>Scrub &amp; Download PDF</span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handlePdfAction(f, 'scrub');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="wb-surface-muted inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 font-semibold">
                <span>Encrypt AES-256</span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handlePdfAction(f, 'encrypt');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="wb-surface-muted inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 font-semibold">
                <span>Sign PKCS#7 Incremental</span>
                <input
                  type="file"
                  accept="application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handlePdfAction(f, 'sign');
                    e.target.value = '';
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {tab === 'media-probe' && (
          <div className="space-y-3">
            <p className="text-sm font-medium">
              Mediabunny (MPL-2.0) + native WebCodecs probe — zero 1x <code>MediaRecorder</code> hacks, zero GPL <code>ffmpeg.wasm</code> default bundle.
            </p>
            <button
              type="button"
              onClick={() => void probeMediaWebCodecs().then(setMediaCaps)}
              className="wb-accent rounded-lg px-4 py-2 text-xs font-semibold"
            >
              Probe WebCodecs Hardware Support
            </button>
            {mediaCaps !== null && (
              <pre className="wb-surface-muted rounded-xl p-3 text-xs">
                {JSON.stringify(mediaCaps, null, 2)}
              </pre>
            )}
          </div>
        )}

        {error !== null && (
          <div role="alert" className="wb-danger-soft rounded-xl p-3 text-xs">
            {error}
          </div>
        )}

        {lastResult !== null && (
          <div data-testid="studio-result" className="wb-accent-soft rounded-xl p-3 text-xs">
            <div className="font-semibold">
              {lastResult.output.filename} · {formatBytes(lastResult.metrics.inputBytes)} →{' '}
              {formatBytes(lastResult.metrics.outputBytes)} ({lastResult.metrics.durationMs} ms)
            </div>
            <dl className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] sm:grid-cols-2">
              {Object.entries(lastResult.output.metadata).map(([k, v]) => (
                <div key={k} className="truncate">
                  <span className="opacity-70">{k}:</span> {String(v)}
                </div>
              ))}
            </dl>
          </div>
        )}
      </div>
    </section>
  );
}
