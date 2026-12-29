/**
 * Pure Web Audio PCM DSP & 16-bit WAV encoder (zero external deps, zero server uploads).
 */

export function encodePcmWav(buffer: AudioBuffer): Uint8Array {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const dataBytes = numFrames * numChannels * bytesPerSample;
  const out = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(out);
  const writeStr = (off: number, s: string): void => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  const channels = Array.from({ length: numChannels }, (_, c) => buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numFrames; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      const sample = Math.max(-1, Math.min(1, channels[c]![i] ?? 0));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Uint8Array(out);
}

export type AudioDspOp = 'normalize' | 'gain' | 'fade' | 'reverse' | 'mono' | 'trim' | 'speed' | 'silence';

export function processAudioSamples(
  src: AudioBuffer,
  op: AudioDspOp,
  param: { gainPct: number; trimStartPct: number; trimEndPct: number; speed: number; fadeSec: number }
): { samples: Float32Array[]; sampleRate: number } {
  const chCount = op === 'mono' ? 1 : src.numberOfChannels;
  let channels: Float32Array[] = [];
  if (op === 'mono') {
    const mono = new Float32Array(src.length);
    for (let c = 0; c < src.numberOfChannels; c += 1) {
      const d = src.getChannelData(c);
      for (let i = 0; i < src.length; i += 1) mono[i] = mono[i]! + d[i]! / src.numberOfChannels;
    }
    channels = [mono];
  } else {
    channels = Array.from({ length: chCount }, (_, c) => new Float32Array(src.getChannelData(c)));
  }

  if (op === 'trim') {
    const s = Math.floor((Math.max(0, param.trimStartPct) / 100) * src.length);
    const e = Math.max(s + 1, Math.floor((Math.min(100, param.trimEndPct) / 100) * src.length));
    channels = channels.map((ch) => ch.slice(s, e));
  } else if (op === 'reverse') {
    channels.forEach((ch) => ch.reverse());
  } else if (op === 'normalize') {
    let peak = 0;
    for (const ch of channels) for (let i = 0; i < ch.length; i += 1) peak = Math.max(peak, Math.abs(ch[i]!));
    if (peak > 1e-6) {
      const scale = 0.98 / peak;
      for (const ch of channels) for (let i = 0; i < ch.length; i += 1) ch[i] = ch[i]! * scale;
    }
  } else if (op === 'gain') {
    const scale = param.gainPct / 100;
    for (const ch of channels) for (let i = 0; i < ch.length; i += 1) ch[i] = Math.max(-1, Math.min(1, ch[i]! * scale));
  } else if (op === 'fade') {
    const fadeLen = Math.min(Math.floor(channels[0]!.length / 2), Math.floor(param.fadeSec * src.sampleRate));
    for (const ch of channels) {
      for (let i = 0; i < fadeLen; i += 1) {
        const g = i / Math.max(1, fadeLen);
        ch[i] = ch[i]! * g;
        ch[ch.length - 1 - i] = ch[ch.length - 1 - i]! * g;
      }
    }
  } else if (op === 'speed') {
    const rate = Math.max(0.25, Math.min(4, param.speed));
    channels = channels.map((ch) => {
      const outLen = Math.max(1, Math.floor(ch.length / rate));
      const out = new Float32Array(outLen);
      for (let i = 0; i < outLen; i += 1) {
        const idx = i * rate;
        const lo = Math.floor(idx);
        const hi = Math.min(ch.length - 1, lo + 1);
        const frac = idx - lo;
        out[i] = ch[lo]! * (1 - frac) + ch[hi]! * frac;
      }
      return out;
    });
  } else if (op === 'silence') {
    const len = channels[0]!.length;
    const thresh = 0.01;
    let first = 0;
    let last = len - 1;
    while (first < len && channels.every((ch) => Math.abs(ch[first]!) < thresh)) first += 1;
    while (last > first && channels.every((ch) => Math.abs(ch[last]!) < thresh)) last -= 1;
    channels = channels.map((ch) => ch.slice(first, Math.max(first + 1, last + 1)));
  }

  return { samples: channels, sampleRate: src.sampleRate };
}
