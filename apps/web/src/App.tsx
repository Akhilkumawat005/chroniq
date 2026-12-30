import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DualModeStorageManager,
  decodeRecipeFragment,
  encodeRecipeFragment,
  executeRecipe,
  probeRuntimeCapabilities,
  type ArtifactRef,
  type HistoryRecord,
  type QuotaSnapshot,
  type RecipeAST,
  type RecipeExecutionReport,
  type RuntimeCapabilities,
  type StageSnapshot
} from '@workbench/core';
import { AiStudioPanel } from './components/AiStudioPanel.tsx';
import { ChroniqCatalog } from './components/ChroniqCatalog.tsx';
import { ChroniqFooter } from './components/ChroniqFooter.tsx';
import { ChroniqHome } from './components/ChroniqHome.tsx';
import { ChroniqTopNav, type NavTab } from './components/ChroniqTopNav.tsx';
import { CommandPalette, type PaletteCommand } from './components/CommandPalette.tsx';
import { DropOverlay } from './components/DropOverlay.tsx';
import { P2pDropDrawer } from './components/P2pDropDrawer.tsx';
import { PackManagerDrawer } from './components/PackManagerDrawer.tsx';
import { PresetDirectory, type PresetRouteEntry } from './components/PresetDirectory.tsx';
import { RecipeBuilder } from './components/RecipeBuilder.tsx';
import { StudioWorkbench } from './components/StudioPanels.tsx';
import { VerifyIsolationDrawer } from './components/VerifyIsolationDrawer.tsx';
import { WebCliDrawer } from './components/WebCliDrawer.tsx';
import { DEFAULT_RECIPE, createPhase1Registry } from './data/catalog.ts';
import {
  CATEGORY_BY_ID,
  TOOL_BY_ID,
  TOOL_BY_SLUG,
  TOOLS,
  type CategoryId,
  type ChroniqTool
} from './data/catalog-full.ts';
import { isolateBridge, type IsolationProbeResult } from './lib/isolate-bridge.ts';
import { registerLaunchQueueConsumer } from './lib/launch-queue.ts';
import { formatBytes } from './lib/pack-manager.ts';
import { registerServiceWorker } from './lib/sw-register.ts';

// Lazy-loaded parametric studio workspaces (keeps initial Home bundle fast!)
const ImageStudioWorkspace = lazy(() => import('./components/workspaces/ImageStudioWorkspace.tsx'));
const PdfStudioWorkspace = lazy(() => import('./components/workspaces/PdfStudioWorkspace.tsx'));
const DataStudioWorkspace = lazy(() => import('./components/workspaces/DataStudioWorkspace.tsx'));
const DeveloperWorkspace = lazy(() => import('./components/workspaces/DeveloperWorkspace.tsx'));
const TextWorkspace = lazy(() => import('./components/workspaces/TextWorkspace.tsx'));
const DesignWorkspace = lazy(() => import('./components/workspaces/DesignWorkspace.tsx'));
const FilesWorkspace = lazy(() => import('./components/workspaces/FilesWorkspace.tsx'));
const CalculatorFinanceWorkspace = lazy(() => import('./components/workspaces/CalculatorFinanceWorkspace.tsx'));
const SecurityCryptoWorkspace = lazy(() => import('./components/workspaces/SecurityCryptoWorkspace.tsx'));
const MediaAudioWorkspace = lazy(() => import('./components/workspaces/MediaAudioWorkspace.tsx'));
const SocialQrWorkspace = lazy(() => import('./components/workspaces/SocialQrWorkspace.tsx'));

const FAV_STORAGE_KEY = 'chroniq_favorites_v2';
const APP_BASE = import.meta.env.BASE_URL || '/';

function buildAppPath(slug = ''): string {
  const clean = slug.replace(/^\/+|\/+$/g, '');
  return clean.length > 0 ? `${APP_BASE}${clean}` : APP_BASE;
}

function readCurrentSlug(): string {
  const raw = window.location.pathname;
  const rel = raw.startsWith(APP_BASE) ? raw.slice(APP_BASE.length) : raw;
  return rel.replace(/^\/+|\/+$/g, '');
}

function createSyntheticSamplePng(): File {
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82
  ]);
  return new File([pngBytes], 'sample-pixel.png', { type: 'image/png' });
}

function readInitialFavorites(): string[] {
  try {
    const raw = localStorage.getItem(FAV_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function App() {
  const registry = useMemo(() => createPhase1Registry(), []);
  const storageRef = useRef<DualModeStorageManager | null>(null);
  if (storageRef.current === null) {
    storageRef.current = new DualModeStorageManager({
      createOpfsWorker: () =>
        new Worker(new URL('../../../packages/core/src/storage/opfs.worker.ts', import.meta.url), {
          type: 'module'
        })
    });
  }

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isolateFrameRef = useRef<HTMLIFrameElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [activeCategory, setActiveCategory] = useState<CategoryId | null>(null);
  const [activeToolId, setActiveToolId] = useState<string | null>(null);
  const [studioTab, setStudioTab] = useState<'har' | 'image-scrub' | 'pdf-crypto' | 'digests' | 'media-probe'>('har');
  const [theme, setTheme] = useState<'light' | 'dark'>('dark');
  const [volatileRamOnly, setVolatileRamOnly] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>(readInitialFavorites);

  const [commandOpen, setCommandOpen] = useState(false);
  const [cliOpen, setCliOpen] = useState(false);
  const [isolationOpen, setIsolationOpen] = useState(false);
  const [packsOpen, setPacksOpen] = useState(false);
  const [p2pOpen, setP2pOpen] = useState(false);

  const [capabilities, setCapabilities] = useState<RuntimeCapabilities | null>(null);
  const [quota, setQuota] = useState<QuotaSnapshot | null>(null);
  const [history, setHistory] = useState<readonly HistoryRecord[]>([]);
  const [isolationResult, setIsolationResult] = useState<IsolationProbeResult | null>(null);

  const [recipe, setRecipe] = useState<RecipeAST>(() => {
    try {
      if (window.location.hash.startsWith('#recipe=')) {
        return decodeRecipeFragment(window.location.hash, registry);
      }
    } catch {
      // Ignore invalid fragment.
    }
    return DEFAULT_RECIPE;
  });

  const [inputFile, setInputFile] = useState<ArtifactRef | null>(null);
  const [running, setRunning] = useState(false);
  const [progressPercent, setProgressPercent] = useState(0);
  const [progressLabel, setProgressLabel] = useState('');
  const [report, setReport] = useState<RecipeExecutionReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    const iframe = isolateFrameRef.current;
    if (iframe !== null) isolateBridge.attach(iframe);
    return () => isolateBridge.detach();
  }, []);

  const openTool = useCallback((tool: ChroniqTool): void => {
    setActiveCategory(tool.category);
    setActiveToolId(tool.id);
    window.history.replaceState(null, '', buildAppPath(tool.slug));
    window.scrollTo({ top: 0, behavior: 'auto' });

    if (tool.workspace === 'pipeline') setActiveTab('pipeline');
    else if (tool.workspace === 'ai') setActiveTab('ai');
    else if (tool.workspace === 'p2p') setP2pOpen(true);
    else if (tool.workspace === 'studio') {
      if (tool.preset === 'har' || tool.preset === 'image-scrub' || tool.preset === 'pdf-crypto' || tool.preset === 'digests' || tool.preset === 'media-probe') {
        setStudioTab(tool.preset);
      }
      setActiveTab('studios');
    } else {
      setActiveTab('tool');
    }
  }, []);

  useEffect(() => {
    void registerServiceWorker();
    void probeRuntimeCapabilities().then(setCapabilities);
    void storageRef.current?.getQuotaSnapshot().then(setQuota);
    void storageRef.current?.metadata.listHistory().then(setHistory).catch(() => {});
    void storageRef.current?.sweepStaleSessions().catch(() => {});

    const slug = readCurrentSlug();
    const matched = TOOL_BY_SLUG[slug];
    if (matched !== undefined) openTool(matched);

    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((v) => !v);
      }
    };
    const onHashChange = (): void => {
      if (!window.location.hash.startsWith('#recipe=')) return;
      try {
        setRecipe(decodeRecipeFragment(window.location.hash, registry));
        setActiveTab('pipeline');
        setStatusNotice('Loaded recipe from #recipe= URL fragment.');
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
    };
    const onPageHide = (): void => {
      storageRef.current?.wipeVolatile();
      void storageRef.current?.sweepCurrentSession();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('pagehide', onPageHide);
      storageRef.current?.dispose();
    };
  }, [registry, openTool]);

  const handleToggleFavorite = (toolId: string): void => {
    setFavoriteIds((prev) => {
      const next = prev.includes(toolId) ? prev.filter((id) => id !== toolId) : [...prev, toolId];
      if (!volatileRamOnly) {
        try {
          storageRef.current?.setPreference(FAV_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Denied while volatile.
        }
      }
      return next;
    });
  };

  const ingestFiles = useCallback(
    async (files: FileList | readonly File[]): Promise<void> => {
      const file = files[0];
      if (file === undefined) return;
      setError(null);
      setReport(null);
      const buffer = await file.arrayBuffer();
      if (volatileRamOnly) storageRef.current?.volatileArena.track(buffer);
      setInputFile({
        id: `in-${Date.now()}`,
        mimeType: (file.type || 'application/octet-stream') as ArtifactRef['mimeType'],
        byteLength: buffer.byteLength,
        filename: file.name || 'unnamed.bin',
        buffer,
        volatile: volatileRamOnly,
        metadata: {}
      });
      setActiveTab('pipeline');
      setStatusNotice(`Loaded "${file.name}" (${formatBytes(buffer.byteLength)}) into Recipe Builder.`);
    },
    [volatileRamOnly]
  );

  useEffect(() => {
    registerLaunchQueueConsumer((launched) => {
      const files = launched.map((l) => l.file);
      if (files.length > 0) void ingestFiles(files);
    });
  }, [ingestFiles]);

  const handlePasteTrigger = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.length > 0) await ingestFiles([new File([text], 'pasted.txt', { type: 'text/plain' })]);
    } catch {
      setStatusNotice('Press Ctrl+V anywhere to paste files or text.');
    }
  };

  const shareFragment = useMemo(() => {
    try { return encodeRecipeFragment(recipe); } catch { return '#recipe='; }
  }, [recipe]);

  const handleToggleVolatile = useCallback((): void => {
    const next = !volatileRamOnly;
    // Zeroize active owned buffers in React state before switching mode.
    if (inputFile?.buffer !== undefined) {
      new Uint8Array(inputFile.buffer).fill(0);
    }
    if (report !== null) {
      for (const stage of report.stages) {
        if (stage.artifact.buffer !== undefined) {
          new Uint8Array(stage.artifact.buffer).fill(0);
        }
      }
    }
    const wiped = storageRef.current?.wipeVolatile() ?? 0;
    storageRef.current?.setVolatileRamOnly(next);
    isolateBridge.disposeAll();
    setVolatileRamOnly(next);
    setInputFile(null);
    setReport(null);
    if (next) {
      setHistory([]);
      setStatusNotice(`Volatile RAM-Only Mode ON — zero OPFS/IDB/localStorage/Cache writes; wiped ${formatBytes(wiped)} tracked RAM and cleared worker vaults.`);
    } else {
      setStatusNotice(`Volatile RAM-Only Mode OFF — wiped ${formatBytes(wiped)} tracked RAM and cleared worker vaults.`);
    }
  }, [volatileRamOnly, inputFile, report]);

  const handleRunProbe = async (): Promise<void> => {
    setIsolationResult(await isolateBridge.runIsolationProbe());
  };

  const handleRunRecipe = async (): Promise<void> => {
    if (inputFile === null) return;
    setError(null); setRunning(true); setProgressPercent(5); setProgressLabel('Starting Zone B isolated workers…');
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const caps = capabilities ?? (await probeRuntimeCapabilities());
      const res = await executeRecipe({
        recipe, input: inputFile, registry, capabilities: caps, volatileRamOnly, signal: controller.signal,
        onProgress: (ev) => { setProgressPercent(ev.percent); setProgressLabel(ev.phase); }
      });
      setReport(res); setProgressPercent(100); setProgressLabel('Completed');
      if (!volatileRamOnly) {
        const entry: HistoryRecord = { id: res.jobId, nodeId: recipe.steps[0]?.nodeId ?? 'recipe', filename: inputFile.filename, byteLength: inputFile.byteLength, timestamp: Date.now() };
        await storageRef.current?.metadata.recordHistory(entry).catch(() => {});
        setHistory((prev) => [entry, ...prev].slice(0, 20));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false); abortRef.current = null;
    }
  };

  const handleShareRecipe = (): void => {
    window.history.replaceState(null, '', shareFragment);
    void navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setShareFeedback('Fragment Updated');
    window.setTimeout(() => setShareFeedback(null), 1800);
  };

  const handleDownloadOutput = (artifact: ArtifactRef): void => {
    if (artifact.buffer === undefined) return;
    const url = URL.createObjectURL(new Blob([artifact.buffer], { type: artifact.mimeType }));
    const a = document.createElement('a'); a.href = url; a.download = artifact.filename; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleChainOutput = (stage: StageSnapshot): void => {
    setInputFile({ ...stage.artifact, volatile: volatileRamOnly });
    setStatusNotice(`Chained Stage "${stage.nodeLabel}" output as next recipe input.`);
  };

  const handleLaunchPreset = (preset: PresetRouteEntry): void => {
    const matchedTool = TOOL_BY_SLUG[preset.slug];
    if (matchedTool !== undefined) { openTool(matchedTool); return; }
    window.history.replaceState(null, '', buildAppPath(preset.slug));
    if (preset.status === 'phase3') { setActiveTab('ai'); return; }
    if (preset.recipeNode === 'forensics.har.sanitize') setStudioTab('har');
    else if (preset.recipeNode === 'forensics.image.scrub') setStudioTab('image-scrub');
    else if (preset.recipeNode.startsWith('pdf.') || preset.recipeNode === 'forensics.pdf.inspect') setStudioTab('pdf-crypto');
    else if (preset.recipeNode.startsWith('crypto.')) setStudioTab('digests');
    else if (preset.recipeNode.startsWith('media.')) setStudioTab('media-probe');
    setActiveTab('studios');
  };

  const commands: readonly PaletteCommand[] = useMemo(() => [
    ...TOOLS.map((t) => ({
      id: `tool-${t.id}`, label: t.name, group: CATEGORY_BY_ID[t.category].name, detail: t.description, onSelect: () => openTool(t)
    })),
    { id: 'cmd-probe', label: 'Run Verify Isolation Probe', group: 'Security', detail: 'Deliberate blocked fetch inside Zone B', onSelect: () => setIsolationOpen(true) },
    { id: 'cmd-volatile', label: volatileRamOnly ? 'Disable Volatile RAM-Only Mode' : 'Enable Volatile RAM-Only Mode', group: 'Privacy', detail: 'Block all persistent writes and zeroize RAM', onSelect: handleToggleVolatile },
    { id: 'cmd-theme', label: theme === 'dark' ? 'Switch to Ice Light Theme' : 'Switch to Midnight Dark Theme', group: 'UI', detail: 'Toggle color palette', onSelect: () => setTheme((t) => (t === 'dark' ? 'light' : 'dark')) }
  ], [openTool, volatileRamOnly, theme, handleToggleVolatile]);

  const activeTool = activeToolId !== null ? TOOL_BY_ID[activeToolId] ?? null : null;

  const commonWsProps = activeTool !== null ? {
    tool: activeTool,
    isFavorite: favoriteIds.includes(activeTool.id),
    onToggleFavorite: handleToggleFavorite,
    onOpenTool: openTool,
    onSelectCategory: (cat: CategoryId) => { setActiveCategory(cat); setActiveTab('catalog'); },
    onOpenIsolation: () => setIsolationOpen(true),
    onOpenPipeline: () => setActiveTab('pipeline')
  } : null;

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main-content" className="cq-skip">Skip to content</a>
      <ChroniqTopNav
        activeTab={activeTab}
        toolCount={TOOLS.length}
        volatileRamOnly={volatileRamOnly}
        theme={theme}
        isolationResult={isolationResult}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'home') { setActiveCategory(null); setActiveToolId(null); window.history.replaceState(null, '', buildAppPath()); }
          if (tab === 'catalog') setActiveCategory(null);
        }}
        onOpenSearch={() => setCommandOpen(true)}
        onToggleVolatile={handleToggleVolatile}
        onOpenIsolation={() => setIsolationOpen(true)}
        onOpenPacks={() => setPacksOpen(true)}
        onOpenP2p={() => setP2pOpen(true)}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
      />

      {volatileRamOnly && (
        <div role="status" data-testid="volatile-banner" className="cq-warn-box border-x-0 border-t-0 px-4 py-1.5 text-center text-xs font-medium">
          Volatile RAM-Only Mode Active — zero OPFS, IndexedDB, localStorage, or Cache writes. Buffers wiped with 0x00 on exit.
        </div>
      )}

      {statusNotice !== null && (
        <div className="cq-chip-brand flex items-center justify-center gap-3 border-x-0 border-t-0 px-4 py-1 text-center text-xs">
          <span>{statusNotice}</span>
          <button type="button" onClick={() => setStatusNotice(null)} className="opacity-70 hover:opacity-100">×</button>
        </div>
      )}

      <main id="main-content" className="flex-1">
        {activeTab === 'home' && (
          <ChroniqHome
            onPickFile={() => fileInputRef.current?.click()}
            onPasteClipboard={() => void handlePasteTrigger()}
            onOpenTool={openTool}
            onSelectCategory={(cat) => { setActiveCategory(cat); setActiveTab('catalog'); }}
            onOpenCatalog={() => { setActiveCategory(null); setActiveTab('catalog'); }}
            onOpenPipeline={() => setActiveTab('pipeline')}
            onOpenIsolation={() => setIsolationOpen(true)}
            onOpenPacks={() => setPacksOpen(true)}
            onOpenPresets={() => setActiveTab('presets')}
            favoriteIds={favoriteIds}
            history={history}
            volatileRamOnly={volatileRamOnly}
            isolationResult={isolationResult}
          />
        )}

        {activeTab === 'catalog' && (
          <ChroniqCatalog
            categoryFilter={activeCategory}
            onSelectCategory={setActiveCategory}
            onOpenTool={openTool}
          />
        )}

        {activeTab === 'tool' && activeTool !== null && commonWsProps !== null && (
          <div className="px-4 py-6">
            <Suspense fallback={<div className="cq-panel mx-auto max-w-4xl rounded-2xl p-10 text-center text-sm cq-text-dim">Loading local engine workspace…</div>}>
              {activeTool.workspace === 'image' && <ImageStudioWorkspace key={activeTool.id} {...commonWsProps} volatileRamOnly={volatileRamOnly} />}
              {activeTool.workspace === 'pdf' && <PdfStudioWorkspace key={activeTool.id} {...commonWsProps} volatileRamOnly={volatileRamOnly} />}
              {activeTool.workspace === 'data' && <DataStudioWorkspace key={activeTool.id} {...commonWsProps} volatileRamOnly={volatileRamOnly} />}
              {activeTool.workspace === 'dev' && <DeveloperWorkspace key={activeTool.id} {...commonWsProps} />}
              {activeTool.workspace === 'text' && <TextWorkspace key={activeTool.id} {...commonWsProps} />}
              {activeTool.workspace === 'design' && <DesignWorkspace key={activeTool.id} {...commonWsProps} />}
              {activeTool.workspace === 'files' && <FilesWorkspace key={activeTool.id} {...commonWsProps} volatileRamOnly={volatileRamOnly} />}
              {activeTool.workspace === 'calc' && <CalculatorFinanceWorkspace key={activeTool.id} {...commonWsProps} />}
              {activeTool.workspace === 'security' && <SecurityCryptoWorkspace key={activeTool.id} {...commonWsProps} />}
              {activeTool.workspace === 'media' && <MediaAudioWorkspace key={activeTool.id} {...commonWsProps} />}
              {activeTool.workspace === 'social' && <SocialQrWorkspace key={activeTool.id} {...commonWsProps} />}
            </Suspense>
          </div>
        )}

        {activeTab === 'pipeline' && (
          <div className="mx-auto max-w-5xl px-4 py-6">
            <RecipeBuilder
              registry={registry}
              recipe={recipe}
              inputFile={inputFile}
              running={running}
              progressPercent={progressPercent}
              progressLabel={progressLabel}
              report={report}
              error={error}
              shareFeedback={shareFeedback}
              onPickFile={() => fileInputRef.current?.click()}
              onLoadSample={() => void ingestFiles([createSyntheticSamplePng()])}
              onAddStep={(nodeId) => {
                const node = registry.get(nodeId);
                if (node === undefined) return;
                setRecipe((prev) => ({
                  ...prev,
                  steps: [...prev.steps, { id: `step-${Date.now()}-${prev.steps.length}`, nodeId, config: { ...(node.defaultConfig as Record<string, unknown>) } }]
                }));
              }}
              onRemoveStep={(stepId) => setRecipe((prev) => ({ ...prev, steps: prev.steps.filter((s) => s.id !== stepId) }))}
              onMoveStep={(idx, delta) => setRecipe((prev) => {
                const next = [...prev.steps]; const target = idx + delta;
                const a = next[idx]; const b = next[target];
                if (!a || !b) return prev;
                next[idx] = b; next[target] = a;
                return { ...prev, steps: next };
              })}
              onUpdateStepConfig={(stepId, key, value) => setRecipe((prev) => ({
                ...prev,
                steps: prev.steps.map((s) => (s.id === stepId ? { ...s, config: { ...s.config, [key]: value } } : s))
              }))}
              onRun={() => void handleRunRecipe()}
              onAbort={() => abortRef.current?.abort()}
              onShareRecipe={handleShareRecipe}
              onOpenCli={() => setCliOpen(true)}
              onChainOutput={handleChainOutput}
              onDownloadOutput={handleDownloadOutput}
            />
          </div>
        )}

        {activeTab === 'studios' && (
          <div className="mx-auto max-w-6xl px-4 py-6">
            <StudioWorkbench initialTab={studioTab} volatileRamOnly={volatileRamOnly} />
          </div>
        )}

        {activeTab === 'ai' && (
          <div className="mx-auto max-w-6xl px-4 py-6">
            <AiStudioPanel volatileRamOnly={volatileRamOnly} />
          </div>
        )}

        {activeTab === 'presets' && (
          <div className="mx-auto max-w-6xl px-4 py-6">
            <PresetDirectory onLaunchPreset={handleLaunchPreset} />
          </div>
        )}

        {activeTab === 'capabilities' && (
          <section className="cq-panel mx-auto my-6 max-w-4xl rounded-2xl p-5">
            <h1 className="text-xl font-bold">Runtime Capabilities (Zero UA Sniffing)</h1>
            <p className="cq-text-soft mt-1 text-sm">
              Detected purely via feature probes — never gated on <code>crossOriginIsolated</code>.
            </p>
            <pre className="cq-well mt-4 overflow-auto rounded-xl p-4 font-mono text-xs">
              {capabilities ? JSON.stringify(capabilities, null, 2) : 'Probing runtime capabilities…'}
            </pre>
          </section>
        )}
      </main>

      <ChroniqFooter
        toolCount={TOOLS.length}
        volatileRamOnly={volatileRamOnly}
        isolationResult={isolationResult}
        onOpenCapabilities={() => setActiveTab('capabilities')}
        onOpenPresets={() => setActiveTab('presets')}
        onOpenPacks={() => setPacksOpen(true)}
        onOpenP2p={() => setP2pOpen(true)}
        onOpenIsolation={() => setIsolationOpen(true)}
      />

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void ingestFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Zone B: Isolated Processing Frame enforcing connect-src 'none' */}
      <iframe
        ref={isolateFrameRef}
        src={`${APP_BASE}isolate.html`}
        title="Isolated Processing Zone"
        tabIndex={-1}
        aria-hidden="true"
        className="wb-isolate-frame"
      />

      <DropOverlay onFilesSelected={(f) => void ingestFiles(f)} />
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} commands={commands} />
      <WebCliDrawer open={cliOpen} onClose={() => setCliOpen(false)} recipe={recipe} shareFragment={shareFragment} />
      <VerifyIsolationDrawer open={isolationOpen} onClose={() => setIsolationOpen(false)} result={isolationResult} onRunProbe={handleRunProbe} />
      <P2pDropDrawer open={p2pOpen} onClose={() => setP2pOpen(false)} />
      <PackManagerDrawer
        open={packsOpen}
        onClose={() => setPacksOpen(false)}
        volatileRamOnly={volatileRamOnly}
        capabilities={capabilities}
        quota={quota}
        onRequestPersist={async () => {
          await storageRef.current?.requestPersistence();
          setQuota(await storageRef.current!.getQuotaSnapshot());
        }}
      />
    </div>
  );
}
