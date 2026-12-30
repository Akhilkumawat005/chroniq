import {
  ArrowRight,
  ArrowUpRight,
  ClipboardPaste,
  GitBranch,
  HardDrive,
  Lock,
  Search,
  ShieldCheck,
  Star,
  Upload
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HistoryRecord } from '@workbench/core';
import {
  CATEGORIES,
  TOOLS,
  getPopularTools,
  getToolsByCategory,
  searchTools,
  type CategoryId,
  type ChroniqTool
} from '../data/catalog-full.ts';
import type { IsolationProbeResult } from '../lib/isolate-bridge.ts';
import { formatBytes } from '../lib/pack-manager.ts';
import { FamilyIcon } from './FamilyIcon.tsx';

interface ChroniqHomeProps {
  readonly onPickFile: () => void;
  readonly onPasteClipboard: () => void;
  readonly onOpenTool: (tool: ChroniqTool) => void;
  readonly onSelectCategory: (cat: CategoryId) => void;
  readonly onOpenCatalog: () => void;
  readonly onOpenPipeline: () => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPacks: () => void;
  readonly onOpenPresets: () => void;
  readonly favoriteIds: readonly string[];
  readonly history: readonly HistoryRecord[];
  readonly volatileRamOnly: boolean;
  readonly isolationResult: IsolationProbeResult | null;
}

export function ChroniqHome(props: ChroniqHomeProps) {
  const [heroQuery, setHeroQuery] = useState('');
  const [showcaseTab, setShowcaseTab] = useState<'featured' | CategoryId>('featured');

  const liveMatches = useMemo(
    () => (heroQuery.trim().length > 0 ? searchTools(heroQuery, 8) : []),
    [heroQuery]
  );

  const visibleTools = useMemo(() => {
    if (showcaseTab === 'featured') return getPopularTools().slice(0, 15);
    return getToolsByCategory(showcaseTab).slice(0, 12);
  }, [showcaseTab]);

  const favoriteTools = useMemo(
    () => TOOLS.filter((t) => props.favoriteIds.includes(t.id)),
    [props.favoriteIds]
  );

  const verified = props.isolationResult?.cspViolationCaptured === true;

  return (
    <div className="cq-hero-band pb-16" data-testid="home-page">
      <div className="mx-auto max-w-6xl space-y-14 px-4 pt-12 sm:px-6 sm:pt-16">
        {/* Refined Centered Hero */}
        <section className="mx-auto max-w-2xl space-y-6 text-center">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={props.onOpenIsolation}
              className="cq-ok-pill inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium"
            >
              <span className="cq-ok-dot" />
              <span>
                {verified
                  ? 'Privacy verified · Files never leave your device'
                  : `100% private · ${TOOLS.length} browser tools · No uploads`}
              </span>
            </button>
          </div>

          <h1 className="text-4xl font-semibold leading-[1.08] tracking-tight sm:text-[54px]">
            Work with files privately.
          </h1>

          <p className="cq-text-soft mx-auto max-w-xl text-sm leading-relaxed sm:text-base">
            Imaging, PDFs, Office documents, structured data, cryptography, audio DSP, calculators, and opt-in on-device AI — executed directly inside your browser.
          </p>

          {/* Elevated Command Search */}
          <div className="relative mx-auto max-w-xl text-start">
            <div className="cq-search-bar flex items-center gap-3 rounded-xl px-4 py-2.5">
              <Search className="h-4 w-4 shrink-0 cq-text-dim" aria-hidden="true" />
              <input
                type="text"
                value={heroQuery}
                onChange={(e) => setHeroQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && liveMatches[0] !== undefined) {
                    props.onOpenTool(liveMatches[0]);
                  }
                }}
                placeholder={`Search ${TOOLS.length} tools — pdf merge, qr, emi, har, pii...`}
                aria-label={`Search ${TOOLS.length} Chroniq tools`}
                aria-expanded={liveMatches.length > 0}
                data-testid="hero-search-input"
                className="h-8 w-full bg-transparent text-sm outline-none"
              />
              <button
                type="button"
                onClick={props.onOpenCatalog}
                className="cq-btn-brand inline-flex h-8 shrink-0 items-center rounded-lg px-3.5 text-xs font-medium whitespace-nowrap"
              >
                Browse all
              </button>
            </div>

            {liveMatches.length > 0 && (
              <div
                role="listbox"
                aria-label="Matching tools"
                data-testid="hero-search-results"
                className="cq-panel absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-xl p-1.5 shadow-2xl"
              >
                {liveMatches.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="option"
                    aria-selected="false"
                    onClick={() => {
                      setHeroQuery('');
                      props.onOpenTool(t);
                    }}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-start transition hover:bg-zinc-500/10"
                  >
                    <FamilyIcon category={t.category} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{t.name}</div>
                      <div className="cq-text-dim truncate text-xs">{t.description}</div>
                    </div>
                    <ArrowUpRight className="cq-text-dim h-3.5 w-3.5 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quiet Action Row (No Loud Dashed Banner) */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
            <button
              type="button"
              onClick={props.onPickFile}
              className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 font-medium"
            >
              <Upload className="h-3.5 w-3.5 cq-text-dim" />
              <span>Open file</span>
            </button>
            <button
              type="button"
              onClick={props.onPasteClipboard}
              className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 font-medium"
            >
              <ClipboardPaste className="h-3.5 w-3.5 cq-text-dim" />
              <span>Paste</span>
            </button>
            <button
              type="button"
              onClick={props.onOpenPipeline}
              className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 font-medium"
            >
              <GitBranch className="h-3.5 w-3.5 cq-text-dim" />
              <span>Build workflow</span>
            </button>
            <button
              type="button"
              onClick={props.onOpenPresets}
              className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 font-medium"
            >
              <span>Quick presets</span>
            </button>
          </div>
        </section>

        {/* Curated Quick-Launch Grid with Wrapped Tabs (Zero Scrollbar!) */}
        <section className="space-y-5" aria-labelledby="quick-launch-heading">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="quick-launch-heading" className="text-xl font-semibold">
                Quick launch
              </h2>
              <p className="cq-text-soft mt-0.5 text-sm">
                Pick a workflow or filter by family. Everything runs locally.
              </p>
            </div>
            <button
              type="button"
              onClick={props.onOpenCatalog}
              className="cq-text-soft inline-flex min-h-7 items-center gap-1 px-1 text-xs font-medium hover:text-current"
            >
              <span>All {TOOLS.length} tools</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter tools by family">
            <button
              type="button"
              role="tab"
              aria-selected={showcaseTab === 'featured'}
              onClick={() => setShowcaseTab('featured')}
              className={`h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap ${
                showcaseTab === 'featured' ? 'cq-btn-brand' : 'cq-btn-ghost'
              }`}
            >
              Featured
            </button>
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={showcaseTab === cat.id}
                onClick={() => setShowcaseTab(cat.id)}
                className={`h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap ${
                  showcaseTab === cat.id ? 'cq-btn-brand' : 'cq-btn-ghost'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleTools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                onClick={() => props.onOpenTool(tool)}
                data-testid={`quick-${tool.id}`}
                className="cq-panel cq-hover-card flex flex-col justify-between gap-4 rounded-xl p-4 text-start"
              >
                <div className="flex items-start gap-3">
                  <FamilyIcon category={tool.category} size="md" />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="truncate text-sm font-semibold">{tool.name}</h3>
                      {tool.tier > 0 && (
                        <span className="cq-well shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] cq-text-dim">
                          {tool.tier === 2 ? 'AI Pack' : 'WASM'}
                        </span>
                      )}
                    </div>
                    <p className="cq-text-soft line-clamp-2 text-xs leading-relaxed">
                      {tool.description}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* 12 Tool Families Directory Grid */}
        <section className="space-y-4" aria-labelledby="families-heading">
          <div>
            <h2 id="families-heading" className="text-xl font-semibold">
              Explore by family
            </h2>
            <p className="cq-text-soft mt-0.5 text-sm">
              Every tool runs directly on your device, organized into twelve categories.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {CATEGORIES.map((cat) => {
              const count = getToolsByCategory(cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => props.onSelectCategory(cat.id)}
                  data-testid={`cat-card-${cat.id}`}
                  className="cq-panel cq-hover-card flex items-start justify-between gap-3 rounded-xl p-4 text-start"
                >
                  <div className="min-w-0 space-y-2">
                    <FamilyIcon category={cat.id} size="md" />
                    <div>
                      <h3 className="text-sm font-semibold">{cat.name}</h3>
                      <p className="cq-text-dim mt-0.5 line-clamp-2 text-xs leading-snug">
                        {cat.summary}
                      </p>
                    </div>
                  </div>
                  <span className="cq-text-dim shrink-0 font-mono text-xs font-medium cq-tabular">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Workspace Activity Row */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Workspace activity">
          <div className="cq-panel rounded-xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Pinned tools</h2>
              <span className="cq-text-dim font-mono text-xs">{favoriteTools.length}</span>
            </div>
            {favoriteTools.length === 0 ? (
              <div className="cq-dashed-frame flex h-24 items-center justify-center gap-2 rounded-lg text-xs cq-text-dim">
                <Star className="h-3.5 w-3.5" />
                <span>Pin any tool inside its header to keep it here.</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {favoriteTools.slice(0, 6).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => props.onOpenTool(t)}
                    className="cq-well cq-hover-card truncate rounded-lg px-3 py-2 text-start text-xs font-medium"
                  >
                    {t.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="cq-panel rounded-xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Recent local runs</h2>
              <span className="cq-text-dim font-mono text-xs">
                {props.volatileRamOnly ? 'Paused' : props.history.length}
              </span>
            </div>
            {props.volatileRamOnly || props.history.length === 0 ? (
              <div className="cq-dashed-frame flex h-24 items-center justify-center rounded-lg px-4 text-center text-xs cq-text-dim">
                {props.volatileRamOnly
                  ? 'History writes are disabled in Volatile RAM-Only Mode.'
                  : 'Files you process locally are listed here on this device.'}
              </div>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {props.history.slice(0, 4).map((h) => (
                  <li key={h.id} className="cq-well flex items-center justify-between rounded-lg px-3 py-2">
                    <span className="truncate font-medium">{h.filename}</span>
                    <span className="cq-text-dim shrink-0 font-mono">{formatBytes(h.byteLength)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Plain-English Trust Cards */}
        <section className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Privacy guarantees">
          <button
            type="button"
            onClick={props.onOpenIsolation}
            className="cq-panel cq-hover-card flex flex-col gap-2.5 rounded-xl p-5 text-start"
          >
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            <h3 className="text-sm font-semibold">No file uploads</h3>
            <p className="cq-text-soft text-xs leading-relaxed">
              Your files are processed inside your browser and never sent to any server. Run a quick privacy test anytime.
            </p>
          </button>

          <div className="cq-panel flex flex-col gap-2.5 rounded-xl p-5">
            <Lock className="h-4 w-4 cq-text-soft" />
            <h3 className="text-sm font-semibold">Works with large files &amp; leaves no trace</h3>
            <p className="cq-text-soft text-xs leading-relaxed">
              Handles big documents and media smoothly, with an optional Private Mode that saves nothing and clears memory on exit.
            </p>
          </div>

          <button
            type="button"
            onClick={props.onOpenPacks}
            className="cq-panel cq-hover-card flex flex-col gap-2.5 rounded-xl p-5 text-start"
          >
            <HardDrive className="h-4 w-4 cq-text-soft" />
            <h3 className="text-sm font-semibold">Fast to load &amp; works offline</h3>
            <p className="cq-text-soft text-xs leading-relaxed">
              Core tools open instantly and keep working without internet. Extra AI downloads only start when you choose them.
            </p>
          </button>
        </section>
      </div>
    </div>
  );
}
