import { Copy, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { shannonEntropy } from '@workbench/core';
import type { ChroniqTool } from '../../data/catalog-full.ts';
import {
  analyzeText,
  cleanLines,
  computeLineDiff,
  convertCase,
  extractMarkdownLinks,
  extractMarkdownToc,
  extractTokens,
  findDuplicateWords,
  findRepeatedPhrases,
  generateLorem,
  markdownToSafeHtml,
  stylizeText,
  visualizeWhitespace,
  type CaseKind,
  type ExtractKind,
  type FancyStyle,
  type LineCleanOp
} from '../../lib/ops/text-ops.ts';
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

const SAMPLE_TEXT = `# Chroniq Local Notes\n\nReach us at ops@chroniq-demo.test or check http://127.0.0.1:4179/docs.\nPhone: 415-555-0142 | Tags: #privacy #localFirst | Handle: @chroniq_app\nNumbers: 2048, 3.14, 42.\nDuplicate check: local local stream worker stream worker.`;

const CASE_BUTTONS: readonly { id: CaseKind; label: string }[] = [
  { id: 'upper', label: 'UPPER' }, { id: 'lower', label: 'lower' }, { id: 'title', label: 'Title Case' },
  { id: 'sentence', label: 'Sentence' }, { id: 'camel', label: 'camelCase' }, { id: 'pascal', label: 'PascalCase' },
  { id: 'snake', label: 'snake_case' }, { id: 'kebab', label: 'kebab-case' }, { id: 'constant', label: 'CONSTANT' },
  { id: 'dot', label: 'dot.case' }, { id: 'path', label: 'path/case' }, { id: 'slug', label: 'url-slug' }
];

const CLEAN_BUTTONS: readonly { id: LineCleanOp; label: string }[] = [
  { id: 'trim', label: 'Trim' }, { id: 'dedupe', label: 'Dedupe' }, { id: 'remove-empty', label: 'Drop Empty' },
  { id: 'collapse-spaces', label: 'Collapse Spaces' }, { id: 'sort-asc', label: 'Sort A–Z' }, { id: 'sort-desc', label: 'Sort Z–A' },
  { id: 'reverse', label: 'Reverse' }, { id: 'shuffle', label: 'Shuffle' }, { id: 'number-lines', label: 'Line #' },
  { id: 'single-line', label: 'Join 1 Line' }, { id: 'smart-quotes', label: 'Smart Quotes' }, { id: 'strip-html', label: 'Strip HTML' }
];

const STYLE_BUTTONS: readonly { id: FancyStyle; label: string }[] = [
  { id: 'bold', label: '𝐁𝐨𝐥𝐝' }, { id: 'italic', label: '𝐼𝑡𝑎𝑙𝑖𝑐' }, { id: 'cursive', label: '𝓢𝓬𝓻𝓲𝓹𝓽' },
  { id: 'bubble', label: 'Ⓑⓤⓑⓑⓛⓔ' }, { id: 'strike', label: 'S̶t̶r̶i̶k̶e̶' }, { id: 'smallcaps', label: 'sᴍᴀʟʟ ᴄᴀᴘs' },
  { id: 'upsidedown', label: 'uʍop-ǝpᴉsdn' }, { id: 'plain', label: 'Plain' }
];

export default function TextWorkspace(props: Props) {
  const { tool } = props;
  const [input, setInput] = useState(tool.preset === 'lorem' ? '' : SAMPLE_TEXT);
  const [inputB, setInputB] = useState(`${SAMPLE_TEXT}\nAdded local revision line.`);
  const [findStr, setFindStr] = useState('local');
  const [replaceStr, setReplaceStr] = useState(tool.id === 'text-redactor' ? '[REDACTED]' : 'offline');
  const [loremCount, setLoremCount] = useState(3);
  const [status, setStatus] = useState('Ready — runs locally in memory');
  const [copied, setCopied] = useState(false);

  const metrics = useMemo(() => analyzeText(input), [input]);
  const entropy = useMemo(
    () => (input.length === 0 ? 0 : shannonEntropy(new TextEncoder().encode(input))),
    [input]
  );

  const output = useMemo(() => {
    const p = tool.preset;
    if (p.startsWith('case-')) return convertCase(input, p.slice(5) as CaseKind);
    if (p.startsWith('style-')) return stylizeText(input, p.slice(6) as FancyStyle);
    if (p.startsWith('clean-')) return cleanLines(input, p.slice(6) as LineCleanOp);
    if (p.startsWith('ext-')) return extractTokens(input, p.slice(4) as ExtractKind).join('\n') || '(No matches found)';
    if (p === 'find-replace') return findStr ? input.split(findStr).join(replaceStr) : input;
    if (p === 'dupes') return findDuplicateWords(input).map((d) => `${d.word}: ${d.count}`).join('\n') || 'No duplicates found.';
    if (p === 'phrases') return findRepeatedPhrases(input, 2).map((d) => `"${d.phrase}": ${d.count}`).join('\n') || 'No repeated phrases.';
    if (p === 'ws-viz') return visualizeWhitespace(input);
    if (p === 'lorem') return generateLorem(loremCount);
    if (p === 'md-toc') return extractMarkdownToc(input);
    if (p === 'md-links') return extractMarkdownLinks(input).map((l) => `${l.text} -> ${l.href}`).join('\n') || 'No Markdown links found.';
    if (p === 'md-html' || p === 'md-preview') return markdownToSafeHtml(input);
    if (p === 'char-limits') {
      const limits = [
        ['X / Twitter', 280], ['Threads', 500], ['Bluesky', 300], ['Instagram Caption', 2200], ['LinkedIn Post', 3000]
      ] as const;
      return limits.map(([name, lim]) => `${name}: ${input.length}/${lim} (${lim - input.length >= 0 ? `${lim - input.length} left` : `${input.length - lim} over`})`).join('\n');
    }
    if (p === 'caption') {
      const tags = extractTokens(input, 'hashtags').map((h) => h.toLowerCase());
      const body = input
        .replace(/#[a-zA-Z0-9_]+/g, '')
        .replace(/[ \t]+$/gm, '')
        .replace(/\r?\n{3,}/g, '\n\n')
        .trim();
      return tags.length > 0 ? `${body}\n\n${tags.join(' ')}` : body;
    }
    if (p === 'hashtags') return extractTokens(input, 'hashtags').map((h) => h.toLowerCase()).join(' ') || 'No #hashtags detected.';
    if (p === 'thread') {
      const words = input.trim().split(/\s+/).filter(Boolean);
      const chunks: string[] = [];
      let cur = '';
      for (const w of words) {
        if ((cur ? `${cur} ${w}` : w).length > 265) {
          chunks.push(cur);
          cur = w;
        } else {
          cur = cur ? `${cur} ${w}` : w;
        }
      }
      if (cur) chunks.push(cur);
      return chunks.map((c, i) => `[${i + 1}/${chunks.length}] ${c}`).join('\n\n');
    }
    return input;
  }, [tool.preset, input, findStr, replaceStr, loremCount]);

  const diffRows = useMemo(
    () => (tool.preset === 'diff' ? computeLineDiff(input, inputB) : []),
    [tool.preset, input, inputB]
  );

  const copyText = (val: string): void => {
    void navigator.clipboard?.writeText(val).then(() => {
      setCopied(true);
      setStatus('Copied output to clipboard');
      window.setTimeout(() => setCopied(false), 1200);
    });
  };

  return (
    <WorkspaceFrame
      {...props}
      statusText={status}
      headerActions={
        <button
          type="button"
          onClick={() => copyText(output)}
          className="cq-btn-brand inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold"
        >
          <Copy className="h-3.5 w-3.5" />
          <span>{copied ? 'Copied' : 'Copy Output'}</span>
        </button>
      }
    >
      <div className="cq-panel space-y-4 rounded-2xl p-4 sm:p-5">
        {/* Live Metrics Ribbon */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {[
            ['Words', metrics.words],
            ['Chars', metrics.chars],
            ['No Space', metrics.charsNoSpaces],
            ['Lines', metrics.lines],
            ['Sentences', metrics.sentences],
            ['Read (min)', metrics.readingMinutes],
            ['Entropy', `${entropy.toFixed(2)} b/B`]
          ].map(([label, val]) => (
            <div key={String(label)} className="cq-well rounded-xl px-3 py-2">
              <div className="cq-text-dim text-[10px] uppercase tracking-wider">{label}</div>
              <div className="font-mono text-sm font-bold cq-tabular">{val}</div>
            </div>
          ))}
        </div>

        {/* Preset Action Bars */}
        {tool.preset.startsWith('case-') && (
          <div className="flex flex-wrap gap-1.5">
            {CASE_BUTTONS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => { setInput(convertCase(input, b.id)); setStatus(`Applied ${b.label}`); }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${tool.preset === `case-${b.id}` ? 'cq-chip-brand' : 'cq-btn-ghost'}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}

        {tool.preset.startsWith('clean-') && (
          <div className="flex flex-wrap gap-1.5">
            {CLEAN_BUTTONS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => { setInput(cleanLines(input, b.id)); setStatus(`Applied ${b.label}`); }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${tool.preset === `clean-${b.id}` ? 'cq-chip-brand' : 'cq-btn-ghost'}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}

        {tool.preset.startsWith('style-') && (
          <div className="flex flex-wrap gap-1.5">
            {STYLE_BUTTONS.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => { setInput(stylizeText(input, b.id)); setStatus(`Applied ${b.label}`); }}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${tool.preset === `style-${b.id}` ? 'cq-chip-brand' : 'cq-btn-ghost'}`}
              >
                {b.label}
              </button>
            ))}
          </div>
        )}

        {tool.preset === 'find-replace' && (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="text"
              value={findStr}
              onChange={(e) => setFindStr(e.target.value)}
              placeholder="Find text..."
              className="cq-well rounded-lg px-3 py-2 font-mono text-xs outline-none"
            />
            <input
              type="text"
              value={replaceStr}
              onChange={(e) => setReplaceStr(e.target.value)}
              placeholder="Replace with..."
              className="cq-well rounded-lg px-3 py-2 font-mono text-xs outline-none"
            />
          </div>
        )}

        {tool.preset === 'lorem' && (
          <div className="flex items-center gap-3 text-xs">
            <label htmlFor="lorem-p">Paragraphs: <strong>{loremCount}</strong></label>
            <input id="lorem-p" type="range" min={1} max={12} value={loremCount} onChange={(e) => setLoremCount(Number(e.target.value))} />
          </div>
        )}

        {tool.preset === 'diff' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                rows={7}
                aria-label="Original text"
                className="cq-well rounded-xl p-3 font-mono text-xs outline-none"
              />
              <textarea
                value={inputB}
                onChange={(e) => setInputB(e.target.value)}
                rows={7}
                aria-label="Modified text"
                className="cq-well rounded-xl p-3 font-mono text-xs outline-none"
              />
            </div>
            <div className="cq-panel-elevated overflow-auto rounded-xl p-3 font-mono text-xs">
              {diffRows.map((r) => (
                <div
                  key={r.line}
                  className={`grid grid-cols-[2.5rem_1fr_1fr] gap-2 rounded px-1.5 py-0.5 ${
                    r.kind === 'added' ? 'cq-ok-pill' : r.kind === 'removed' ? 'cq-danger-box' : r.kind === 'changed' ? 'cq-warn-box' : ''
                  }`}
                >
                  <span className="opacity-60">{r.line}</span>
                  <span className="truncate">{r.left}</span>
                  <span className="truncate">{r.right}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] cq-text-dim">
                <span className="font-mono uppercase tracking-wider">Input</span>
                <button type="button" onClick={() => setInput('')} className="inline-flex items-center gap-1 hover:underline">
                  <RotateCcw className="h-3 w-3" /> Clear
                </button>
              </div>
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                rows={12}
                aria-label="Text input"
                className="cq-well cq-editor-tall w-full rounded-xl p-3 font-mono text-xs leading-relaxed outline-none"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] cq-text-dim">
                <span className="font-mono uppercase tracking-wider">Live Output</span>
                <span>{output.length} chars</span>
              </div>
              <pre
                data-testid="text-workspace-output"
                className="cq-panel-elevated cq-editor-tall overflow-auto whitespace-pre-wrap break-words rounded-xl p-3 font-mono text-xs leading-relaxed"
              >
                {output}
              </pre>
            </div>
          </div>
        )}
      </div>
    </WorkspaceFrame>
  );
}
