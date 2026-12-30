import { Copy, Download, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { isolateBridge } from '../../lib/isolate-bridge.ts';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import {
  computeStatistics,
  flattenJson,
  formatXml,
  generateMockRecords,
  inferJsonSchema,
  jsonToTypeScript,
  jsonToYaml,
  parseCsv,
  queryJsonPath,
  rowsToSqlInserts,
  serializeCsv,
  simpleYamlToJson,
  sortJsonKeys,
  unflattenJson
} from '../../lib/ops/data-ops.ts';
import { computeLineDiff } from '../../lib/ops/text-ops.ts';
import { WorkspaceFrame } from './WorkspaceFrame.tsx';

interface Props {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly volatileRamOnly?: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (t: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
}

const SAMPLE_JSON = JSON.stringify(
  {
    service: 'chroniq',
    local: true,
    items: [
      { id: 1, name: 'MozJPEG', ms: 12 },
      { id: 2, name: 'OxiPNG', ms: 28 },
      { id: 3, name: 'WebP', ms: 19 }
    ]
  },
  null,
  2
);
const SAMPLE_CSV = 'name,latency_ms,tier\nMozJPEG,12,1\nOxiPNG,28,1\nWebP,19,1\nAVIF,64,1\nArgon2id,95,0';
const SAMPLE_XML = '<workbench name="Chroniq"><engine id="1">pdf.merge</engine><engine id="2">crypto.aes.gcm</engine></workbench>';
const SAMPLE_YAML = 'service: chroniq\nisolated: true\ncodecs:\n  - mozjpeg\n  - oxipng\n  - webp';

function downloadText(content: string, filename: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DataStudioWorkspace(props: Props) {
  const { tool } = props;
  const isCsv = tool.preset.startsWith('csv-') || tool.preset === 'tsv-to-csv';
  const isXml = tool.preset === 'xml-format';
  const isYaml = tool.preset === 'yaml-json';
  const isStats = tool.preset === 'stats';
  const isMock = tool.preset.startsWith('mock-');
  const isParquet = tool.preset === 'parquet';

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [text, setText] = useState(
    isCsv ? SAMPLE_CSV : isXml ? SAMPLE_XML : isYaml ? SAMPLE_YAML : isStats ? '12, 18, 22, 24, 29, 31, 45, 92' : SAMPLE_JSON
  );
  const [textB, setTextB] = useState(SAMPLE_JSON.replace('28', '34'));
  const [jsonPath, setJsonPath] = useState('$.items[*].name');
  const [indent, setIndent] = useState<number>(2);
  const [delimOut, setDelimOut] = useState<string>(';');
  const [filterText, setFilterText] = useState('');
  const [mockCount, setMockCount] = useState(8);
  const [parquetInfo, setParquetInfo] = useState<string>('');
  const [status, setStatus] = useState('Ready — parsed strictly in memory');
  const [copied, setCopied] = useState(false);

  const computed = useMemo((): { ok: boolean; out: string; rows?: string[][] } => {
    try {
      const p = tool.preset;
      if (isMock) {
        const recs = generateMockRecords(mockCount);
        if (p === 'mock-csv') {
          const headers = Object.keys(recs[0] ?? {});
          const body = recs.map((r) => headers.map((h) => String(r[h] ?? '')));
          return { ok: true, out: serializeCsv([headers, ...body]), rows: [headers, ...body] };
        }
        return { ok: true, out: JSON.stringify(recs, null, 2) };
      }
      if (isStats) {
        const nums = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number).filter(Number.isFinite);
        const s = computeStatistics(nums);
        return { ok: true, out: s ? JSON.stringify(s, null, 2) : 'Enter comma or newline separated numbers.' };
      }
      if (isXml) {
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        const err = doc.querySelector('parsererror');
        if (err) return { ok: false, out: err.textContent ?? 'Invalid XML syntax.' };
        return { ok: true, out: formatXml(text) };
      }
      if (isYaml) {
        const t = text.trim();
        if (t.startsWith('{') || t.startsWith('[')) {
          return { ok: true, out: jsonToYaml(JSON.parse(t)) };
        }
        return { ok: true, out: JSON.stringify(simpleYamlToJson(t), null, 2) };
      }
      if (isCsv) {
        const delimIn = p === 'tsv-to-csv' ? '\t' : ',';
        const rows = parseCsv(text, delimIn);
        if (rows.length === 0) return { ok: true, out: '' };
        const header = rows[0]!;
        const body = rows.slice(1);
        if (p === 'csv-to-json') {
          const objs = body.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
          return { ok: true, out: JSON.stringify(objs, null, 2), rows };
        }
        if (p === 'csv-to-sql') return { ok: true, out: rowsToSqlInserts('imported_rows', header, body), rows };
        if (p === 'csv-to-tsv') return { ok: true, out: serializeCsv(rows, '\t'), rows };
        if (p === 'tsv-to-csv') return { ok: true, out: serializeCsv(rows, ','), rows };
        if (p === 'csv-delim') return { ok: true, out: serializeCsv(rows, delimOut), rows };
        if (p === 'csv-dedupe') {
          const seen = new Set<string>();
          const unique = body.filter((r) => {
            const k = JSON.stringify(r);
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
          return { ok: true, out: serializeCsv([header, ...unique]), rows: [header, ...unique] };
        }
        if (p === 'csv-clean') {
          const cleaned = rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c.length > 0));
          return { ok: true, out: serializeCsv(cleaned), rows: cleaned };
        }
        if (p === 'csv-filter') {
          const q = filterText.trim().toLowerCase();
          const filtered = q ? body.filter((r) => r.some((c) => c.toLowerCase().includes(q))) : body;
          const sorted = [...filtered].sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));
          return { ok: true, out: serializeCsv([header, ...sorted]), rows: [header, ...sorted] };
        }
        if (p === 'csv-merge') {
          const merged = [
            [`${header[0] ?? 'col1'}_${header[1] ?? 'col2'}`, ...header.slice(2)],
            ...body.map((r) => [`${r[0] ?? ''} ${r[1] ?? ''}`.trim(), ...r.slice(2)])
          ];
          return { ok: true, out: serializeCsv(merged), rows: merged };
        }
        if (p === 'csv-split') {
          const split = [
            [`${header[0] ?? 'col'}_a`, `${header[0] ?? 'col'}_b`, ...header.slice(1)],
            ...body.map((r) => {
              const parts = (r[0] ?? '').split(/\s+/);
              return [parts[0] ?? '', parts.slice(1).join(' '), ...r.slice(1)];
            })
          ];
          return { ok: true, out: serializeCsv(split), rows: split };
        }
        if (p === 'csv-stats') {
          const mismatched = body.filter((r) => r.length !== header.length).length;
          const missing = body.reduce((acc, r) => acc + r.filter((c) => c.trim() === '').length, 0);
          return {
            ok: true,
            out: JSON.stringify({ columns: header.length, rows: body.length, mismatchedRows: mismatched, emptyCells: missing, headers: header }, null, 2),
            rows
          };
        }
        return { ok: true, out: serializeCsv(rows), rows };
      }

      // JSON tools
      if (p === 'json-escape') return { ok: true, out: JSON.stringify(text) };
      if (p === 'json-unescape') return { ok: true, out: String(JSON.parse(text)) };
      const parsed = JSON.parse(text) as unknown;
      if (p === 'json-minify') return { ok: true, out: JSON.stringify(parsed) };
      if (p === 'json-sort') return { ok: true, out: JSON.stringify(sortJsonKeys(parsed), null, indent) };
      if (p === 'json-flatten') return { ok: true, out: JSON.stringify(flattenJson(parsed), null, indent) };
      if (p === 'json-unflatten') return { ok: true, out: JSON.stringify(unflattenJson(parsed as Record<string, unknown>), null, indent) };
      if (p === 'json-path') return { ok: true, out: JSON.stringify(queryJsonPath(parsed, jsonPath), null, indent) };
      if (p === 'json-schema') return { ok: true, out: JSON.stringify({ draft: '2020-12', ...inferJsonSchema(parsed) }, null, indent) };
      if (p === 'json-to-ts') return { ok: true, out: jsonToTypeScript(parsed, 'ChroniqRecord') };
      if (p === 'json-to-csv' || p === 'json-to-sql') {
        const arr = Array.isArray(parsed) ? parsed : (parsed as Record<string, unknown>).items;
        const rowsObj = Array.isArray(arr) ? (arr as Record<string, unknown>[]) : [parsed as Record<string, unknown>];
        const headers = Array.from(new Set(rowsObj.flatMap((r) => Object.keys(r ?? {}))));
        const matrix = rowsObj.map((r) => headers.map((h) => r?.[h]));
        return {
          ok: true,
          out: p === 'json-to-csv' ? serializeCsv([headers, ...matrix.map((r) => r.map((v) => String(v ?? '')))]) : rowsToSqlInserts('records', headers, matrix)
        };
      }
      return { ok: true, out: JSON.stringify(parsed, null, indent) };
    } catch (err) {
      return { ok: false, out: err instanceof Error ? err.message : String(err) };
    }
  }, [tool.preset, text, indent, jsonPath, delimOut, filterText, mockCount, isCsv, isXml, isYaml, isStats, isMock]);

  const diffRows = useMemo(
    () => (tool.preset === 'json-diff' ? computeLineDiff(text, textB) : []),
    [tool.preset, text, textB]
  );

  const chartBars = useMemo(() => {
    if (tool.preset !== 'csv-chart' || !computed.rows || computed.rows.length < 2) return [];
    const body = computed.rows.slice(1).slice(0, 12);
    const items = body.map((r) => ({ label: r[0] ?? '', value: Number(r[1]) || 0 }));
    const max = Math.max(1, ...items.map((x) => x.value));
    return items.map((x) => ({ ...x, pct: Math.max(4, Math.round((x.value / max) * 140)) }));
  }, [tool.preset, computed.rows]);

  const copyOut = (): void => {
    void navigator.clipboard?.writeText(computed.out).then(() => {
      setCopied(true);
      setStatus('Copied result to clipboard');
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <WorkspaceFrame
      {...props}
      statusText={computed.ok ? status : `Parse Error: ${computed.out}`}
      headerActions={
        <div className="flex gap-2">
          <button
            type="button"
            onClick={copyOut}
            className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
          >
            <Copy className="h-3.5 w-3.5" /> {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => downloadText(computed.out, `${tool.slug}.txt`, 'text/plain')}
            className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> Export
          </button>
        </div>
      }
    >
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5">
        {isParquet ? (
          <div className="space-y-3">
            <div className="cq-dashed-frame flex flex-col items-center justify-center gap-3 rounded-xl p-10 text-center">
              <Upload className="cq-text-soft h-6 w-6" />
              <p className="text-sm font-semibold">Drop or choose a local .parquet file</p>
              <p className="cq-text-dim text-xs">Powered by Hyparquet (&lt;70 KB) — reads schemas &amp; rows locally.</p>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="cq-btn-brand rounded-lg px-4 py-2 text-xs font-semibold"
              >
                Choose .parquet file
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".parquet"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  void f.arrayBuffer().then(async (ab) => {
                    const res = await isolateBridge.runWorker(
                      'pdf-ooxml',
                      'data.parquet.preview',
                      { id: `pq-${Date.now()}`, mimeType: 'application/octet-stream', byteLength: ab.byteLength, filename: f.name, buffer: ab, volatile: props.volatileRamOnly === true, metadata: {} },
                      {},
                      props.volatileRamOnly === true,
                      `pq-job-${Date.now()}`
                    );
                    const previewText = res.output.buffer ? new TextDecoder().decode(res.output.buffer) : '{}';
                    setParquetInfo(previewText);
                    setStatus(`Inspected ${f.name} in Zone B worker (${String(res.output.metadata.numRows ?? '?')} rows)`);
                  }).catch((err: unknown) => {
                    setParquetInfo(err instanceof Error ? err.message : String(err));
                  });
                }}
              />
            </div>
            {parquetInfo && (
              <pre className="cq-panel-elevated overflow-auto rounded-xl p-4 font-mono text-xs">{parquetInfo}</pre>
            )}
          </div>
        ) : (
          <>
            {/* Tool-specific controls */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {!isCsv && !isXml && !isYaml && !isStats && !isMock && (
                <>
                  <button
                    type="button"
                    data-testid="json-beautify-btn"
                    onClick={() => { if (computed.ok) { setText(computed.out); setStatus('Formatted JSON'); } }}
                    className="cq-btn-brand rounded-lg px-3 py-1.5 font-semibold"
                  >
                    Apply Format
                  </button>
                  <button
                    type="button"
                    data-testid="json-sample-btn"
                    onClick={() => { setText(SAMPLE_JSON); setStatus('Loaded sample JSON'); }}
                    className="cq-btn-ghost rounded-lg px-3 py-1.5 font-medium"
                  >
                    Sample
                  </button>
                  <button type="button" onClick={() => setIndent(indent === 2 ? 4 : 2)} className="cq-btn-ghost rounded-lg px-3 py-1.5 font-mono">
                    Indent: {indent}sp
                  </button>
                </>
              )}
              {tool.preset === 'json-path' && (
                <input
                  type="text"
                  value={jsonPath}
                  onChange={(e) => setJsonPath(e.target.value)}
                  className="cq-well min-w-52 rounded-lg px-3 py-1.5 font-mono text-xs outline-none"
                  aria-label="JSONPath expression"
                />
              )}
              {tool.preset === 'csv-delim' && (
                <select value={delimOut} onChange={(e) => setDelimOut(e.target.value)} className="cq-well rounded-lg px-2 py-1.5 text-xs">
                  <option value=";">Semicolon (;)</option>
                  <option value="\t">Tab</option>
                  <option value="|">Pipe (|)</option>
                  <option value=",">Comma (,)</option>
                </select>
              )}
              {tool.preset === 'csv-filter' && (
                <input
                  type="text"
                  value={filterText}
                  onChange={(e) => setFilterText(e.target.value)}
                  placeholder="Filter rows..."
                  className="cq-well rounded-lg px-3 py-1.5 text-xs outline-none"
                />
              )}
              {isMock && (
                <label className="flex items-center gap-2">
                  <span>Rows: <strong>{mockCount}</strong></span>
                  <input type="range" min={1} max={50} value={mockCount} onChange={(e) => setMockCount(Number(e.target.value))} />
                </label>
              )}
            </div>

            {tool.preset === 'json-diff' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} className="cq-well rounded-xl p-3 font-mono text-xs outline-none" />
                  <textarea value={textB} onChange={(e) => setTextB(e.target.value)} rows={8} className="cq-well rounded-xl p-3 font-mono text-xs outline-none" />
                </div>
                <div className="cq-panel-elevated overflow-auto rounded-xl p-3 font-mono text-xs">
                  {diffRows.map((r) => (
                    <div key={r.line} className={`grid grid-cols-[2rem_1fr_1fr] gap-2 px-1 py-0.5 ${r.kind !== 'same' ? 'cq-warn-box rounded' : ''}`}>
                      <span>{r.line}</span>
                      <span className="truncate">{r.left}</span>
                      <span className="truncate">{r.right}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {!isMock && (
                  <textarea
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    rows={12}
                    data-testid="json-editor"
                    aria-label="Data input"
                    className="cq-well cq-editor-tall rounded-xl p-3 font-mono text-xs leading-relaxed outline-none"
                  />
                )}
                <pre
                  className={`cq-panel-elevated cq-editor-tall overflow-auto whitespace-pre-wrap rounded-xl p-3 font-mono text-xs ${
                    computed.ok ? '' : 'cq-danger-box'
                  } ${isMock ? 'lg:col-span-2' : ''}`}
                >
                  {computed.out}
                </pre>
              </div>
            )}

            {chartBars.length > 0 && (
              <div className="cq-panel-elevated rounded-xl p-4">
                <div className="mb-2 font-mono text-[11px] uppercase tracking-wider cq-text-dim">SVG Bar Chart</div>
                <svg viewBox="0 0 600 180" className="w-full">
                  {chartBars.map((bar, idx) => {
                    const step = 580 / chartBars.length;
                    const x = 14 + idx * step;
                    return (
                      <g key={`${bar.label}-${idx}`}>
                        <rect x={x} y={155 - bar.pct} width={Math.max(14, step - 12)} height={bar.pct} rx={4} fill="#38bdf8" />
                        <text x={x + Math.max(7, (step - 12) / 2)} y={172} textAnchor="middle" fill="#94a3b8" fontSize={10}>
                          {bar.label.slice(0, 8)}
                        </text>
                        <text x={x + Math.max(7, (step - 12) / 2)} y={149 - bar.pct} textAnchor="middle" fill="#e2e8f0" fontSize={10}>
                          {bar.value}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}

            {computed.rows && computed.rows.length > 0 && (
              <div className="overflow-auto rounded-xl border cq-divider">
                <table className="w-full text-start font-mono text-xs">
                  <thead className="cq-well">
                    <tr>
                      {computed.rows[0]!.map((h, i) => (
                        <th key={i} className="px-3 py-2 font-semibold">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {computed.rows.slice(1, 20).map((row, ri) => (
                      <tr key={ri} className="border-t cq-divider">
                        {row.map((cell, ci) => (
                          <td key={ci} className="px-3 py-1.5 cq-text-soft">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </WorkspaceFrame>
  );
}
