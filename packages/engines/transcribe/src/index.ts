import { assertPackInstalled, resolveAiExecutionProvider, type AiExecutionProvider } from '@workbench/engine-ai-shared';
import { z } from 'zod';

export const MOONSHINE_PACK_META = {
  packId: 'ai-moonshine-asr',
  modelFamily: 'Moonshine (English / Streaming) or Whisper ONNX',
  sizeBytes: 199_229_440,
  license: 'MIT',
  autoInstall: false
} as const;

export const subtitleSegmentSchema = z.object({
  id: z.number().int().min(1),
  startSec: z.number().min(0),
  endSec: z.number().min(0),
  text: z.string()
});

export type SubtitleSegment = z.infer<typeof subtitleSegmentSchema>;

function formatTimestamp(seconds: number, decimalSep: ',' | '.'): string {
  const clamped = Math.max(0, seconds);
  const totalMs = Math.round(clamped * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return (
    `${String(h).padStart(2, '0')}:` +
    `${String(m).padStart(2, '0')}:` +
    `${String(s).padStart(2, '0')}` +
    `${decimalSep}${String(ms).padStart(3, '0')}`
  );
}

export function formatSrt(segments: readonly SubtitleSegment[]): string {
  return segments
    .map(
      (seg, idx) =>
        `${idx + 1}\n${formatTimestamp(seg.startSec, ',')} --> ${formatTimestamp(seg.endSec, ',')}\n${seg.text.trim()}\n`
    )
    .join('\n');
}

export function formatWebVtt(segments: readonly SubtitleSegment[]): string {
  const body = segments
    .map(
      (seg) =>
        `${formatTimestamp(seg.startSec, '.')} --> ${formatTimestamp(seg.endSec, '.')}\n${seg.text.trim()}\n`
    )
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function parseSrt(srt: string): readonly SubtitleSegment[] {
  const blocks = srt.replace(/\r\n/g, '\n').trim().split(/\n{2,}/);
  const out: SubtitleSegment[] = [];
  const timeRe = /^(\d{2}):(\d{2}):(\d{2}),(\d{3})\s+-->\s+(\d{2}):(\d{2}):(\d{2}),(\d{3})$/;

  const toSec = (h: string, m: string, s: string, ms: string): number =>
    Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(ms) / 1000;

  for (let i = 0; i < blocks.length; i += 1) {
    const lines = (blocks[i] ?? '').split('\n');
    const timeLineIdx = lines[0]?.includes('-->') ? 0 : 1;
    const match = timeRe.exec((lines[timeLineIdx] ?? '').trim());
    if (match === null) continue;
    const startSec = toSec(match[1]!, match[2]!, match[3]!, match[4]!);
    const endSec = toSec(match[5]!, match[6]!, match[7]!, match[8]!);
    const text = lines.slice(timeLineIdx + 1).join('\n').trim();
    out.push({ id: out.length + 1, startSec, endSec, text });
  }
  return out;
}

export function validateSubtitleTiming(segments: readonly SubtitleSegment[]): readonly string[] {
  const issues: string[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i]!;
    if (seg.endSec <= seg.startSec) {
      issues.push(`Cue #${seg.id}: end time must be greater than start time.`);
    }
    const prev = segments[i - 1];
    if (prev !== undefined && seg.startSec < prev.endSec) {
      issues.push(`Cue #${seg.id}: overlaps previous cue #${prev.id}.`);
    }
  }
  return issues;
}

export async function prepareTranscriptionProvider(
  installedPackIds: readonly string[]
): Promise<{ readonly provider: AiExecutionProvider; readonly modelBasePath: string }> {
  assertPackInstalled(
    MOONSHINE_PACK_META.packId,
    installedPackIds,
    'Moonshine Audio Transcription'
  );
  const sel = await resolveAiExecutionProvider();
  return {
    provider: sel.provider,
    modelBasePath: '/packs/models/moonshine/'
  };
}
