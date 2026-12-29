import { AudioLines, Cpu, ImageMinus, ScanText, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  formatSrt,
  formatWebVtt,
  validateSubtitleTiming,
  type SubtitleSegment
} from '@workbench/engine-transcribe';
import { isolateBridge } from '../lib/isolate-bridge.ts';

interface AiStudioPanelProps {
  readonly volatileRamOnly: boolean;
  readonly onOpenPackManager: () => void;
}

const SAMPLE_PII_PROMPT = [
  'Please review this invoice summary for alex.rivera@acme-demo.test (phone 415-555-0199).',
  'SSN: 123-45-6789 | Card: 4111 1111 1111 1111 | IBAN: GB82 WEST 1234 5698 7654 32',
  'Debug token: sk-demoSecretApiKey9876543210 | Server IP: 10.24.18.92'
].join('\n');

const INITIAL_SUBTITLES: readonly SubtitleSegment[] = [
  { id: 1, startSec: 0, endSec: 2.8, text: 'Welcome to Chroniq offline transcription.' },
  { id: 2, startSec: 3.0, endSec: 6.4, text: 'Audio stays on-device with Moonshine or Whisper ONNX.' }
];

export function AiStudioPanel({ volatileRamOnly, onOpenPackManager }: AiStudioPanelProps) {
  const [tab, setTab] = useState<'pii' | 'bg' | 'ocr' | 'asr'>('pii');
  const [promptText, setPromptText] = useState(SAMPLE_PII_PROMPT);
  const [anonymized, setAnonymized] = useState('');
  const [llmReply, setLlmReply] = useState('');
  const [rehydrated, setRehydrated] = useState('');
  const [leakPassed, setLeakPassed] = useState<boolean | null>(null);
  const [vaultMeta, setVaultMeta] = useState<{ tokenCount: number; ivHex: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bgSlider, setBgSlider] = useState(50);

  const [segments, setSegments] = useState<readonly SubtitleSegment[]>(INITIAL_SUBTITLES);
  const [subFormat, setSubFormat] = useState<'srt' | 'vtt'>('srt');
  const subtitleIssues = useMemo(() => validateSubtitleTiming(segments), [segments]);
  const subtitleOutput = useMemo(
    () => (subFormat === 'srt' ? formatSrt(segments) : formatWebVtt(segments)),
    [segments, subFormat]
  );

  const runPiiAnonymize = async (): Promise<void> => {
    setError(null);
    const enc = new TextEncoder().encode(promptText);
    const ab = new ArrayBuffer(enc.byteLength);
    new Uint8Array(ab).set(enc);
    try {
      const res = await isolateBridge.runWorker(
        'pii',
        'ai.pii.anonymize',
        {
          id: `pii-${Date.now()}`,
          mimeType: 'text/plain',
          byteLength: ab.byteLength,
          filename: 'prompt.txt',
          buffer: ab,
          volatile: volatileRamOnly,
          metadata: {}
        },
        {},
        volatileRamOnly,
        `pii-anon-${Date.now()}`
      );
      if (res.output.buffer !== undefined) {
        const parsed = JSON.parse(new TextDecoder().decode(res.output.buffer)) as {
          anonymizedText: string;
          leakCheckPassed: boolean;
          vault: { tokenCount: number; ivHex: string };
        };
        setAnonymized(parsed.anonymizedText);
        setLeakPassed(parsed.leakCheckPassed);
        setVaultMeta({ tokenCount: parsed.vault.tokenCount, ivHex: parsed.vault.ivHex });
        setLlmReply(
          `Reviewed request for [EMAIL_1] ([PHONE_1]). Confirmed card [CREDIT_CARD_1] and IBAN [IBAN_1]. Rotate [API_KEY_1] immediately.`
        );
        setRehydrated('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runPiiRehydrate = async (): Promise<void> => {
    setError(null);
    const enc = new TextEncoder().encode(llmReply);
    const ab = new ArrayBuffer(enc.byteLength);
    new Uint8Array(ab).set(enc);
    try {
      const res = await isolateBridge.runWorker(
        'pii',
        'ai.pii.rehydrate',
        {
          id: `rehyd-${Date.now()}`,
          mimeType: 'text/plain',
          byteLength: ab.byteLength,
          filename: 'reply.txt',
          buffer: ab,
          volatile: volatileRamOnly,
          metadata: {}
        },
        {},
        volatileRamOnly,
        `pii-rehyd-${Date.now()}`
      );
      if (res.output.buffer !== undefined) {
        const parsed = JSON.parse(new TextDecoder().decode(res.output.buffer)) as {
          restoredText: string;
        };
        setRehydrated(parsed.restoredText);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const tabs = [
    { id: 'pii', label: 'Pre-LLM PII Firewall', icon: ShieldCheck },
    { id: 'bg', label: 'BEN2 BG Removal', icon: ImageMinus },
    { id: 'ocr', label: 'Multi-Engine OCR', icon: ScanText },
    { id: 'asr', label: 'Whisper / Moonshine SRT', icon: AudioLines }
  ] as const;

  return (
    <section className="space-y-4" data-testid="ai-studio-panel">
      <div className="wb-surface rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Phase 3 On-Device AI Packs (Tier 2)</h1>
            <p className="wb-text-muted mt-1 text-sm">
              Zero auto-download. All ONNX/WebGPU models are gated behind the Offline Pack Manager with two-step WebGPU → WASM fallback and mandatory <code>dispose()</code> cleanup.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPackManager}
            className="wb-surface-muted inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
          >
            <Cpu className="h-3.5 w-3.5" />
            <span>Manage AI Packs</span>
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                data-testid={`ai-tab-${t.id}`}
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
        {tab === 'pii' && (
          <div className="space-y-3 text-xs">
            <p className="text-sm font-medium">
              Hybrid regex (SSN, Luhn cards, IBAN mod-97, JWT, API keys, email, phone, IPv4) + optional GLiNER v2.1+ NER + <strong>AES-256-GCM local token vault</strong> inside Zone B.
            </p>
            <textarea
              rows={4}
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
              aria-label="Prompt text to anonymize"
              className="wb-surface-muted w-full rounded-xl p-3 font-mono text-xs outline-none"
            />
            <button
              type="button"
              onClick={() => void runPiiAnonymize()}
              data-testid="run-pii-anonymize"
              className="wb-accent rounded-lg px-4 py-2 font-semibold"
            >
              Anonymize & Seal AES-256-GCM Vault
            </button>

            {anonymized.length > 0 && (
              <div className="space-y-3 pt-2">
                <div
                  data-testid="pii-anonymized-output"
                  className="wb-accent-soft rounded-xl p-3"
                >
                  <div className="mb-1 flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span>
                      Safe Prompt (Leak Check: {leakPassed ? 'PASS — 0 raw secrets' : 'FAIL'})
                    </span>
                    <span className="font-mono text-[10px]">
                      Vault: {vaultMeta?.tokenCount ?? 0} tokens · AES-256-GCM IV {vaultMeta?.ivHex.slice(0, 12)}…
                    </span>
                  </div>
                  <pre className="whitespace-pre-wrap font-mono text-[11px]">{anonymized}</pre>
                </div>

                <div>
                  <label className="mb-1 block font-semibold">Paste LLM Response to Rehydrate Locally</label>
                  <textarea
                    rows={3}
                    value={llmReply}
                    onChange={(e) => setLlmReply(e.target.value)}
                    aria-label="LLM response to rehydrate"
                    className="wb-surface-muted w-full rounded-xl p-3 font-mono text-xs outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void runPiiRehydrate()}
                    data-testid="run-pii-rehydrate"
                    className="wb-surface-muted mt-2 rounded-lg px-4 py-2 font-semibold"
                  >
                    1-Click Rehydrate Response Locally
                  </button>
                </div>

                {rehydrated.length > 0 && (
                  <div data-testid="pii-rehydrated-output" className="wb-surface-muted rounded-xl p-3">
                    <div className="mb-1 font-semibold">Rehydrated Output (Restored On-Device)</div>
                    <pre className="whitespace-pre-wrap font-mono text-[11px]">{rehydrated}</pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {tab === 'bg' && (
          <div className="space-y-3 text-xs">
            <div className="wb-warn-soft rounded-xl p-3 leading-relaxed">
              <strong>Pack Not Installed (Opt-In Only):</strong> BEN2 Background Removal (<code>onnx-community/BEN2-ONNX</code>, MIT, ~219 MiB fp16) never auto-downloads and refuses corner-pixel flood-fill shortcuts. Install it from the Offline Pack Manager to enable inference.
            </div>
            <div className="wb-checkerboard flex h-32 items-center justify-center rounded-xl border wb-border">
              <span className="wb-surface rounded-lg px-3 py-1.5 font-medium">
                Alpha-Checkerboard Comparison Canvas ({bgSlider}% split)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={bgSlider}
              onChange={(e) => setBgSlider(Number(e.target.value))}
              aria-label="Background removal alpha split slider"
              className="w-full"
            />
          </div>
        )}

        {tab === 'ocr' && (
          <div className="space-y-3 text-xs leading-relaxed">
            <div className="wb-surface-muted rounded-xl p-3">
              <strong>Default:</strong> PaddleOCR (<code>PP-OCRv5</code> / <code>PP-OCRv6</code> ONNX, WebGPU → WASM CPU fallback) — opt-in Tier 2 pack (~160 MB).
            </div>
            <div className="wb-surface-muted rounded-xl p-3">
              <strong>Data Saver / 100+ Scripts Fallback:</strong> Self-hosted <code>tesseract.js@7.0.0</code> (~4.3 MB trained data per script, zero jsDelivr CDN). Outputs chain directly into <code>embedSearchableTextLayer()</code> for Sanitize-by-Reconstruction PDFs.
            </div>
          </div>
        )}

        {tab === 'asr' && (
          <div className="space-y-3 text-xs">
            <div className="wb-warn-soft rounded-xl p-3">
              <strong>Model Gate:</strong> Moonshine / Whisper ONNX (~190 MB MIT) is opt-in only. Edit & export <code>.srt</code> / <code>.vtt</code> cues below.
            </div>
            <div className="space-y-2">
              {segments.map((seg, i) => (
                <div key={seg.id} className="wb-surface-muted flex flex-wrap items-center gap-2 rounded-lg p-2">
                  <span className="font-mono font-semibold">#{seg.id}</span>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={seg.startSec}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setSegments((prev) => prev.map((s, idx) => (idx === i ? { ...s, startSec: val } : s)));
                    }}
                    className="wb-surface w-20 rounded px-2 py-1 font-mono"
                    aria-label={`Cue ${seg.id} start seconds`}
                  />
                  <span>→</span>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={seg.endSec}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setSegments((prev) => prev.map((s, idx) => (idx === i ? { ...s, endSec: val } : s)));
                    }}
                    className="wb-surface w-20 rounded px-2 py-1 font-mono"
                    aria-label={`Cue ${seg.id} end seconds`}
                  />
                  <input
                    type="text"
                    value={seg.text}
                    onChange={(e) => {
                      const text = e.target.value;
                      setSegments((prev) => prev.map((s, idx) => (idx === i ? { ...s, text } : s)));
                    }}
                    className="wb-surface min-w-48 flex-1 rounded px-2 py-1"
                    aria-label={`Cue ${seg.id} text`}
                  />
                </div>
              ))}
            </div>
            {subtitleIssues.length > 0 && (
              <div className="wb-danger-soft rounded-lg p-2">{subtitleIssues.join(' ')}</div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setSubFormat('srt')}
                className={`rounded px-3 py-1 font-medium ${subFormat === 'srt' ? 'wb-accent' : 'wb-surface-muted'}`}
              >
                SRT
              </button>
              <button
                type="button"
                onClick={() => setSubFormat('vtt')}
                className={`rounded px-3 py-1 font-medium ${subFormat === 'vtt' ? 'wb-accent' : 'wb-surface-muted'}`}
              >
                WebVTT
              </button>
            </div>
            <pre data-testid="subtitle-preview" className="wb-surface-muted overflow-auto rounded-xl p-3 font-mono text-[11px]">
              {subtitleOutput}
            </pre>
          </div>
        )}

        {error !== null && (
          <div role="alert" className="wb-danger-soft rounded-xl p-3 text-xs">
            {error}
          </div>
        )}
      </div>
    </section>
  );
}
