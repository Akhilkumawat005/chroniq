import { Camera, Download, Play, Square, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { encodePcmWav, processAudioSamples, type AudioDspOp } from '../../lib/ops/audio-ops.ts';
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

const DSP_OPS = new Set<string>(['normalize', 'gain', 'fade', 'reverse', 'mono', 'trim', 'speed', 'silence']);

export default function MediaAudioWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const synthCtxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);

  const [freq, setFreq] = useState(440);
  const [bpm, setBpm] = useState(120);
  const [playing, setPlaying] = useState(false);
  const [gainPct, setGainPct] = useState(120);
  const [speed, setSpeed] = useState(1.25);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [info, setInfo] = useState('');
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [status, setStatus] = useState('Pure Web Audio & local frame inspection — zero server upload');

  const timerRef = useRef<number | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);
  const videoUrlRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      try { oscRef.current?.stop(); } catch { /* Already stopped */ }
      void synthCtxRef.current?.close();
      try { recorderRef.current?.stop(); } catch { /* Already stopped */ }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    };
  }, []);

  const stopCapture = (): void => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (liveVideoRef.current) liveVideoRef.current.srcObject = null;
    setCapturing(false);
  };

  const startCapture = async (): Promise<void> => {
    setCaptureError(null);
    stopCapture();
    try {
      const md = navigator.mediaDevices;
      if (!md) throw new Error('MediaDevices API is unavailable in this browser.');
      let stream: MediaStream;
      if (p === 'screen-rec') {
        stream = await md.getDisplayMedia({ video: true, audio: true });
      } else if (p === 'voice-rec') {
        stream = await md.getUserMedia({ audio: true });
      } else {
        stream = await md.getUserMedia({ video: true, audio: tool.slug === 'webcam-recorder' });
      }
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      setCapturing(true);
      if (liveVideoRef.current && p !== 'voice-rec') {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play();
      }
      if (tool.slug !== 'webcam-photo') {
        chunksRef.current = [];
        const mime = p === 'voice-rec' ? 'audio/webm' : 'video/webm';
        const rec = MediaRecorder.isTypeSupported(mime)
          ? new MediaRecorder(stream, { mimeType: mime })
          : new MediaRecorder(stream);
        rec.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        rec.onstop = () => {
          if (chunksRef.current.length === 0) return;
          const blob = new Blob(chunksRef.current, { type: rec.mimeType || mime });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${tool.slug}.webm`;
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          setStatus(`Saved local recording (${blob.size} bytes)`);
        };
        rec.start();
        recorderRef.current = rec;
        setStatus(`Recording ${tool.name} locally — zero upload`);
      } else {
        setStatus('Live camera ready — click Capture Photo');
      }
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : String(err));
      setCapturing(false);
    }
  };

  const snapWebcamPhoto = (): void => {
    const vid = liveVideoRef.current;
    if (!vid || vid.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'webcam-photo.png';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Captured ${vid.videoWidth}×${vid.videoHeight} PNG photo locally`);
    }, 'image/png');
  };

  const stopSynth = (): void => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try { oscRef.current?.stop(); } catch { /* Already stopped */ }
    oscRef.current = null;
    void synthCtxRef.current?.close();
    synthCtxRef.current = null;
    setPlaying(false);
  };

  const playTone = (hz = freq): void => {
    stopSynth();
    const ctx = new AudioContext();
    synthCtxRef.current = ctx;

    if (p === 'noise') {
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      const gain = ctx.createGain();
      src.buffer = buf;
      src.loop = true;
      gain.gain.value = 0.08;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start();
      setPlaying(true);
      setStatus('Playing white noise locally');
      return;
    }

    if (p === 'binaural') {
      const merger = ctx.createChannelMerger(2);
      const gain = ctx.createGain();
      gain.gain.value = 0.1;
      const left = ctx.createOscillator();
      const right = ctx.createOscillator();
      left.frequency.value = hz;
      right.frequency.value = hz + 10;
      left.connect(merger, 0, 0);
      right.connect(merger, 0, 1);
      merger.connect(gain);
      gain.connect(ctx.destination);
      left.start();
      right.start();
      oscRef.current = left;
      setPlaying(true);
      setStatus(`Playing stereo binaural beat (${hz} Hz L / ${hz + 10} Hz R)`);
      return;
    }

    if (p === 'metronome') {
      const beatMs = Math.max(250, Math.round(60000 / bpm));
      const click = (): void => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.frequency.value = 960;
        g.gain.setValueAtTime(0.18, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.07);
      };
      click();
      timerRef.current = window.setInterval(click, beatMs);
      setPlaying(true);
      setStatus(`Metronome running at ${bpm} BPM`);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.setValueAtTime(p === 'sweep' ? 120 : hz, ctx.currentTime);
    if (p === 'sweep') {
      osc.frequency.exponentialRampToValueAtTime(4000, ctx.currentTime + 4);
    }
    osc.type = 'sine';
    gain.gain.value = 0.14;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    oscRef.current = osc;
    setPlaying(true);
    setStatus(p === 'sweep' ? 'Playing 120 Hz → 4 kHz frequency sweep' : `Playing ${hz} Hz pure sine wave locally`);
  };

  const playDtmfPair = (lowHz: number, highHz: number, keyLabel: string): void => {
    stopSynth();
    const ctx = new AudioContext();
    synthCtxRef.current = ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0.1;
    const oscLow = ctx.createOscillator();
    const oscHigh = ctx.createOscillator();
    oscLow.frequency.value = lowHz;
    oscHigh.frequency.value = highHz;
    oscLow.connect(gain);
    oscHigh.connect(gain);
    gain.connect(ctx.destination);
    oscLow.start();
    oscHigh.start();
    oscLow.stop(ctx.currentTime + 0.25);
    oscHigh.stop(ctx.currentTime + 0.25);
    oscRef.current = oscLow;
    setStatus(`Played DTMF "${keyLabel}" (${lowHz} Hz + ${highHz} Hz)`);
  };

  const handleAudioFile = async (f: File): Promise<void> => {
    setCaptureError(null);
    const ab = await f.arrayBuffer();
    const ctx = new AudioContext();
    try {
      const buf = await ctx.decodeAudioData(ab.slice(0));
      const ch0 = buf.getChannelData(0);
      const bars = 80;
      const step = Math.max(1, Math.floor(ch0.length / bars));
      const vals: number[] = [];
      for (let i = 0; i < bars; i += 1) {
        let max = 0;
        for (let j = 0; j < step; j += 1) max = Math.max(max, Math.abs(ch0[i * step + j] ?? 0));
        vals.push(Math.round(max * 100));
      }
      setPeaks(vals);
      setInfo(`${f.name} · ${buf.duration.toFixed(2)}s · ${buf.sampleRate} Hz · ${buf.numberOfChannels}ch`);

      if (DSP_OPS.has(p)) {
        const res = processAudioSamples(buf, p as AudioDspOp, { gainPct, trimStartPct: 10, trimEndPct: 90, speed, fadeSec: 0.6 });
        const outCtx = new OfflineAudioContext(res.samples.length, res.samples[0]!.length, res.sampleRate);
        const outBuf = outCtx.createBuffer(res.samples.length, res.samples[0]!.length, res.sampleRate);
        res.samples.forEach((ch, idx) => {
          const copy = new Float32Array(ch.length);
          copy.set(ch);
          outBuf.copyToChannel(copy, idx);
        });
        const wav = encodePcmWav(outBuf);
        const wavAb = new ArrayBuffer(wav.byteLength);
        new Uint8Array(wavAb).set(wav);
        const url = URL.createObjectURL(new Blob([wavAb], { type: 'audio/wav' }));
        const a = document.createElement('a'); a.href = url; a.download = `${tool.slug}.wav`; a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        setStatus(`Exported processed lossless 16-bit WAV (${wav.byteLength} B)`);
      }
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : String(err));
    } finally {
      await ctx.close();
    }
  };

  const captureVideoFrame = (): void => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `frame-${vid.currentTime.toFixed(2)}s.png`; a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatus(`Captured ${vid.videoWidth}×${vid.videoHeight} PNG frame`);
    }, 'image/png');
  };

  const isSynth = ['tone', 'noise', 'binaural', 'sweep', 'dtmf', 'metronome'].includes(p);
  const isCapture = ['voice-rec', 'screen-rec', 'webcam'].includes(p);
  const isVideo = p === 'video-inspect';

  return (
    <WorkspaceFrame {...props} statusText={status}>
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5 text-xs">
        {isSynth ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              {p === 'metronome' ? (
                <label className="flex items-center gap-2">BPM: <strong>{bpm}</strong><input type="range" min={40} max={220} value={bpm} onChange={(e) => setBpm(Number(e.target.value))} /></label>
              ) : (
                <label className="flex items-center gap-2">Frequency: <strong>{freq} Hz</strong><input type="range" min={80} max={2000} value={freq} onChange={(e) => setFreq(Number(e.target.value))} /></label>
              )}
              <button type="button" onClick={() => (playing ? stopSynth() : playTone(p === 'metronome' ? 880 : freq))} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                {playing ? <><Square className="h-3.5 w-3.5" /> Stop</> : <><Play className="h-3.5 w-3.5" /> Play</>}
              </button>
            </div>
            {p === 'dtmf' && (
              <div className="grid max-w-xs grid-cols-3 gap-2">
                {([
                  ['1', 697, 1209], ['2', 697, 1336], ['3', 697, 1477],
                  ['4', 770, 1209], ['5', 770, 1336], ['6', 770, 1477],
                  ['7', 852, 1209], ['8', 852, 1336], ['9', 852, 1477],
                  ['*', 941, 1209], ['0', 941, 1336], ['#', 941, 1477]
                ] as const).map(([label, low, high]) => (
                  <button key={label} type="button" onClick={() => playDtmfPair(low, high, label)} aria-label={`DTMF ${label}`} className="cq-btn-ghost rounded-lg py-3 font-mono font-bold">
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : isCapture ? (
          <div className="space-y-3">
            <p className="cq-text-dim leading-relaxed">
              Starts only when you click the button below. Streams stay strictly inside this tab and download directly to your device.
            </p>
            <div className="flex flex-wrap gap-2">
              {!capturing ? (
                <button type="button" onClick={() => void startCapture()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                  <Play className="h-3.5 w-3.5" />
                  {tool.slug === 'webcam-photo' ? 'Open Camera' : p === 'screen-rec' ? 'Start Screen Recording' : p === 'voice-rec' ? 'Start Mic Recording' : 'Start Webcam Recording'}
                </button>
              ) : (
                <>
                  {tool.slug === 'webcam-photo' && (
                    <button type="button" onClick={snapWebcamPhoto} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                      <Camera className="h-3.5 w-3.5" /> Capture PNG Photo
                    </button>
                  )}
                  <button type="button" onClick={stopCapture} className="cq-btn-ghost inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                    <Square className="h-3.5 w-3.5" /> {tool.slug === 'webcam-photo' ? 'Close Camera' : 'Stop & Download'}
                  </button>
                </>
              )}
            </div>
            {p !== 'voice-rec' && (
              <video ref={liveVideoRef} autoPlay muted playsInline className={capturing ? 'cq-canvas-preview' : 'hidden'} />
            )}
            {captureError && <div role="alert" className="cq-danger-box rounded-xl p-3">{captureError}</div>}
          </div>
        ) : isVideo ? (
          <div className="space-y-3">
            <div className="cq-dashed-frame flex flex-col items-center gap-3 rounded-xl p-6 text-center">
              <p className="text-sm font-semibold">Select a local video (MP4/WebM/MOV) to inspect &amp; grab frames</p>
              <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                <Upload className="h-3.5 w-3.5" /> Choose Video
              </button>
              <input ref={fileRef} type="file" accept="video/*" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
                const nextUrl = URL.createObjectURL(f);
                videoUrlRef.current = nextUrl;
                setVideoUrl(nextUrl);
                setStatus(`Loaded ${f.name} locally`);
              }} />
            </div>
            {videoUrl && (
              <div className="space-y-2">
                <video ref={videoRef} src={videoUrl} controls className="cq-canvas-preview" />
                <div>
                  <button type="button" onClick={captureVideoFrame} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                    <Camera className="h-3.5 w-3.5" /> Capture PNG Frame at Current Time
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              {p === 'gain' && <label className="flex items-center gap-2">Gain: <strong>{gainPct}%</strong><input type="range" min={10} max={250} value={gainPct} onChange={(e) => setGainPct(Number(e.target.value))} /></label>}
              {p === 'speed' && <label className="flex items-center gap-2">Rate: <strong>{speed}×</strong><input type="range" min={0.5} max={2.5} step={0.25} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} /></label>}
            </div>
            <div className="cq-dashed-frame flex flex-col items-center gap-3 rounded-xl p-8 text-center">
              <Upload className="cq-text-soft h-6 w-6" />
              <p className="text-sm font-semibold">Drop an audio clip to inspect &amp; export processed 16-bit WAV</p>
              <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
                <Download className="h-3.5 w-3.5" /> Choose Audio File
              </button>
              <input ref={fileRef} type="file" accept="audio/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAudioFile(f); }} />
            </div>
            {captureError && <div role="alert" className="cq-danger-box rounded-xl p-3">{captureError}</div>}
            {info && <div className="cq-well rounded-lg px-3 py-2 font-mono">{info}</div>}
            {peaks.length > 0 && (
              <svg viewBox="0 0 800 120" className="w-full rounded-xl border cq-divider bg-slate-950">
                {peaks.map((amp, i) => (
                  <rect key={i} x={i * 10 + 2} y={60 - Math.max(2, amp * 0.5)} width={6} height={Math.max(4, amp)} rx={2} fill="#38bdf8" />
                ))}
              </svg>
            )}
          </div>
        )}
      </div>
    </WorkspaceFrame>
  );
}
