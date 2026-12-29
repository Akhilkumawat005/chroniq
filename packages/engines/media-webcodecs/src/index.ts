import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  FlacOutputFormat,
  Input,
  Mp3OutputFormat,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  WebMOutputFormat,
  canEncodeAudio,
  canEncodeVideo,
  type OutputFormat
} from 'mediabunny';
import { z } from 'zod';

export const mediaTransmuxConfigSchema = z.object({
  outputFormat: z.enum(['mp4', 'webm', 'mp3', 'flac']).default('mp4'),
  losslessTransmuxOnly: z.boolean().default(true),
  trimStartSec: z.number().min(0).optional(),
  trimEndSec: z.number().min(0).optional(),
  width: z.number().int().min(16).max(7680).optional(),
  height: z.number().int().min(16).max(4320).optional(),
  rotate: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0)
});

export type MediaTransmuxConfig = z.infer<typeof mediaTransmuxConfigSchema>;

export interface MediaCodecSupportSummary {
  readonly avcEncode: boolean;
  readonly vp9Encode: boolean;
  readonly aacEncode: boolean;
  readonly opusEncode: boolean;
}

/**
 * Probes real browser WebCodecs capabilities before running Mediabunny transforms.
 * Never falls back to 1x MediaRecorder canvas hacks and never requires crossOriginIsolated.
 */
export async function probeMediaWebCodecs(): Promise<MediaCodecSupportSummary> {
  const safeCheck = async (fn: () => Promise<boolean>): Promise<boolean> => {
    try {
      return await fn();
    } catch {
      return false;
    }
  };
  const [avcEncode, vp9Encode, aacEncode, opusEncode] = await Promise.all([
    safeCheck(() => canEncodeVideo('avc')),
    safeCheck(() => canEncodeVideo('vp9')),
    safeCheck(() => canEncodeAudio('aac')),
    safeCheck(() => canEncodeAudio('opus'))
  ]);
  return { avcEncode, vp9Encode, aacEncode, opusEncode };
}

function selectOutputFormat(fmt: MediaTransmuxConfig['outputFormat']): OutputFormat {
  switch (fmt) {
    case 'webm':
      return new WebMOutputFormat();
    case 'mp3':
      return new Mp3OutputFormat();
    case 'flac':
      return new FlacOutputFormat();
    case 'mp4':
    default:
      return new Mp4OutputFormat();
  }
}

async function ensureAudioEncoderExtension(fmt: MediaTransmuxConfig['outputFormat']): Promise<void> {
  if (fmt === 'mp3') {
    const mod = await import('@mediabunny/mp3-encoder');
    if (typeof mod.registerMp3Encoder === 'function') mod.registerMp3Encoder();
  } else if (fmt === 'flac') {
    const mod = await import('@mediabunny/flac-encoder');
    if (typeof mod.registerFlacEncoder === 'function') mod.registerFlacEncoder();
  } else if (fmt === 'mp4') {
    const mod = await import('@mediabunny/aac-encoder');
    if (typeof mod.registerAacEncoder === 'function') mod.registerAacEncoder();
  }
}

export interface MediaTransformResult {
  readonly bytes?: Uint8Array | undefined;
  readonly bytesWritten: number;
  readonly outputMime: string;
  readonly extension: string;
  readonly usedStreamTarget: boolean;
}

/**
 * Hardware-accelerated Mediabunny/WebCodecs media pipeline with lazy byte-range BlobSource
 * and optional StreamTarget writable stream so large videos never fill RAM.
 */
export async function convertMediaWithWebCodecs(
  file: Blob,
  config: MediaTransmuxConfig,
  onProgress?: (progress01: number) => void,
  streamWritable?: WritableStream<{ type: 'write'; data: Uint8Array; position: number }>
): Promise<MediaTransformResult> {
  await ensureAudioEncoderExtension(config.outputFormat);

  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(file)
  });

  let bytesWritten = 0;
  const bufferTarget = streamWritable === undefined ? new BufferTarget() : null;
  const target =
    streamWritable !== undefined
      ? new StreamTarget(streamWritable)
      : bufferTarget!;

  const output = new Output({
    format: selectOutputFormat(config.outputFormat),
    target
  });

  const trim =
    config.trimStartSec !== undefined || config.trimEndSec !== undefined
      ? {
          ...(config.trimStartSec !== undefined ? { start: config.trimStartSec } : {}),
          ...(config.trimEndSec !== undefined ? { end: config.trimEndSec } : {})
        }
      : undefined;

  const videoOpts = config.losslessTransmuxOnly
    ? undefined
    : {
        ...(config.width !== undefined ? { width: config.width } : {}),
        ...(config.height !== undefined ? { height: config.height } : {}),
        ...(config.rotate !== 0 ? { rotate: config.rotate } : {})
      };

  const conversion = await Conversion.init({
    input,
    output,
    ...(trim !== undefined ? { trim } : {}),
    ...(videoOpts !== undefined && Object.keys(videoOpts).length > 0 ? { video: videoOpts } : {})
  });

  if (!conversion.isValid) {
    const reasons = conversion.discardedTracks.map((d) => `${d.track.type}: ${d.reason}`).join('; ');
    throw new Error(`Mediabunny conversion cannot produce valid output (${reasons || 'unsupported codec'}).`);
  }

  if (onProgress !== undefined) {
    conversion.onProgress = (p) => onProgress(p);
  }

  await conversion.execute();

  const outBytes = bufferTarget?.buffer ? new Uint8Array(bufferTarget.buffer) : undefined;
  bytesWritten = outBytes?.byteLength ?? 0;
  const mimeMap: Record<MediaTransmuxConfig['outputFormat'], { mime: string; ext: string }> = {
    mp4: { mime: 'video/mp4', ext: 'mp4' },
    webm: { mime: 'video/webm', ext: 'webm' },
    mp3: { mime: 'audio/mpeg', ext: 'mp3' },
    flac: { mime: 'audio/flac', ext: 'flac' }
  };

  return {
    bytes: outBytes,
    bytesWritten,
    outputMime: mimeMap[config.outputFormat].mime,
    extension: mimeMap[config.outputFormat].ext,
    usedStreamTarget: streamWritable !== undefined
  };
}
