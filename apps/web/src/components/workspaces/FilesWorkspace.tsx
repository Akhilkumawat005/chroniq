import { Download, Upload } from 'lucide-react';
import { zipSync } from 'fflate';
import { useRef, useState } from 'react';
import { detectMagicBytes, sha256Hex } from '@workbench/core';
import { safeUnzip } from '@workbench/engine-compress';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import { isolateBridge } from '../../lib/isolate-bridge.ts';
import { formatBytes } from '../../lib/pack-manager.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly volatileRamOnly: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

function downloadBytes(bytes: Uint8Array, name: string, mime = 'application/zip'): void {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  const url = URL.createObjectURL(new Blob([ab], { type: mime }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function toHexDump(bytes: Uint8Array, maxBytes = 512): string {
  const view = bytes.subarray(0, maxBytes);
  const lines: string[] = [];
  for (let off = 0; off < view.length; off += 16) {
    const chunk = view.subarray(off, off + 16);
    const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47, ' ');
    const ascii = Array.from(chunk, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.')).join('');
    lines.push(`${off.toString(16).padStart(6, '0')}  ${hex}  |${ascii}|`);
  }
  return lines.join('\n');
}

export default function FilesWorkspace(props: Props) {
  const { tool } = props;
  const p = tool.preset;
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [prefix, setPrefix] = useState('chroniq-');
  const [output, setOutput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('250 MB ZIP-bomb RAM guard active');

  const handleFiles = async (list: FileList | null): Promise<void> => {
    if (!list || list.length === 0) return;
    setError(null); setOutput('');
    const items = Array.from(list);
    try {
      if (p === 'zip-create' || p === 'rename') {
        const archive: Record<string, Uint8Array> = {};
        for (const f of items) {
          const name = p === 'rename' ? `${prefix}${f.name}` : f.name;
          archive[name] = new Uint8Array(await f.arrayBuffer());
        }
        const zipped = zipSync(archive);
        downloadBytes(zipped, p === 'rename' ? 'renamed-bundle.zip' : 'chroniq-archive.zip');
        setStatus(`Bundled ${items.length} file(s) → ${formatBytes(zipped.byteLength)}`);
        setOutput(Object.keys(archive).join('\n'));
        return;
      }

      if (p === 'dupes' || p === 'compare' || p === 'sizes') {
        const rows = await Promise.all(items.map(async (f) => {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const hash = await sha256Hex(bytes);
          return { name: f.name, bytes: bytes.byteLength, sha256: hash };
        }));
        const counts = new Map<string, number>();
        rows.forEach((r) => counts.set(r.sha256, (counts.get(r.sha256) ?? 0) + 1));
        setOutput(JSON.stringify(rows.map((r) => ({ ...r, duplicate: (counts.get(r.sha256) ?? 0) > 1 })), null, 2));
        setStatus(`Analyzed ${rows.length} file(s)`);
        return;
      }

      const first = items[0]!;
      const bytes = new Uint8Array(await first.arrayBuffer());

      if (p === 'zip-inspect') {
        const entries = safeUnzip(bytes);
        setOutput(Object.entries(entries).map(([name, data]) => `${name} (${formatBytes(data.byteLength)})`).join('\n'));
        setStatus(`Safely listed ${Object.keys(entries).length} entries`);
        return;
      }

      if (p === 'hex') {
        setOutput(toHexDump(bytes, 1024));
        setStatus(`Showing first 1024 bytes of ${first.name} (${formatBytes(bytes.byteLength)})`);
        return;
      }

      if (p === 'ooxml-scrub' || p === 'ooxml-compress') {
        const ab = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(ab).set(bytes);
        const nodeId = p === 'ooxml-compress' ? 'compress.ooxml.media' : 'forensics.ooxml.scrub';
        const workerKind = p === 'ooxml-compress' ? 'pdf-ooxml' : 'forensics';
        const res = await isolateBridge.runWorker(
          workerKind,
          nodeId,
          { id: `arc-${Date.now()}`, mimeType: 'application/octet-stream', byteLength: ab.byteLength, filename: first.name, buffer: ab, volatile: props.volatileRamOnly, metadata: {} },
          {},
          props.volatileRamOnly,
          `arc-job-${Date.now()}`
        );
        setOutput(JSON.stringify(res.output.metadata, null, 2));
        setStatus(`Zone B completed: ${formatBytes(res.metrics.inputBytes)} → ${formatBytes(res.metrics.outputBytes)}`);
        if (res.output.buffer) downloadBytes(new Uint8Array(res.output.buffer), res.output.filename, first.type || 'application/octet-stream');
        return;
      }

      const magic = detectMagicBytes(bytes, first.name);
      const hash = await sha256Hex(bytes);
      setOutput(JSON.stringify({ filename: first.name, bytes: bytes.byteLength, detected: magic, sha256: hash }, null, 2));
      setStatus(`Detected ${magic.mimeType} via magic bytes`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <WorkspaceFrame {...props} statusText={status}>
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5 text-xs">
        {p === 'rename' && (
          <label className="flex items-center gap-2">
            <span className="cq-text-dim">Filename prefix:</span>
            <input type="text" value={prefix} onChange={(e) => setPrefix(e.target.value)} className="cq-well w-48 rounded-lg px-3 py-1.5 font-mono" />
          </label>
        )}
        <div
          onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              void handleFiles(e.dataTransfer.files);
            }
          }}
          className="cq-dashed-frame flex flex-col items-center justify-center gap-3 rounded-xl p-10 text-center"
        >
          <Upload className="cq-text-soft h-6 w-6" />
          <p className="text-sm font-semibold">Select local file(s) for {tool.name}</p>
          <button type="button" onClick={() => fileRef.current?.click()} className="cq-btn-brand inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold">
            <Download className="h-3.5 w-3.5" /> Choose File(s)
          </button>
          <input ref={fileRef} type="file" multiple={['zip-create', 'rename', 'dupes', 'compare', 'sizes'].includes(p)} className="hidden" onChange={(e) => void handleFiles(e.target.files)} />
        </div>
        {error && <div role="alert" className="cq-danger-box rounded-xl p-3">{error}</div>}
        {output && <pre className="cq-panel-elevated max-h-96 overflow-auto rounded-xl p-4 font-mono text-[11px]">{output}</pre>}
      </div>
    </WorkspaceFrame>
  );
}
