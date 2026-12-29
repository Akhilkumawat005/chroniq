import {
  HardDrive,
  Lock,
  Moon,
  Search,
  Share2,
  ShieldCheck,
  Sun,
  Unlock
} from 'lucide-react';
import type { IsolationProbeResult } from '../lib/isolate-bridge.ts';
import { ChroniqLogo } from './ChroniqLogo.tsx';

export type NavTab =
  | 'home'
  | 'catalog'
  | 'pipeline'
  | 'studios'
  | 'ai'
  | 'presets'
  | 'capabilities'
  | 'tool';

interface ChroniqTopNavProps {
  readonly activeTab: NavTab;
  readonly toolCount: number;
  readonly volatileRamOnly: boolean;
  readonly theme: 'light' | 'dark';
  readonly isolationResult: IsolationProbeResult | null;
  readonly onSelectTab: (tab: Exclude<NavTab, 'tool'>) => void;
  readonly onOpenSearch: () => void;
  readonly onToggleVolatile: () => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPacks: () => void;
  readonly onOpenP2p: () => void;
  readonly onToggleTheme: () => void;
}

export function ChroniqTopNav(props: ChroniqTopNavProps) {
  const verified = props.isolationResult?.cspViolationCaptured === true;

  const navItems: readonly { id: Exclude<NavTab, 'tool'>; label: string }[] = [
    { id: 'home', label: 'Overview' },
    { id: 'catalog', label: 'Tools' },
    { id: 'pipeline', label: 'Workflows' },
    { id: 'studios', label: 'Pro Tools' },
    { id: 'ai', label: 'Privacy Lab' }
  ];

  return (
    <header className="cq-topbar sticky top-0 z-30">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        {/* Minimalist Brand Monogram */}
        <button
          type="button"
          onClick={() => props.onSelectTab('home')}
          data-testid="nav-brand"
          aria-label="Chroniq home"
          className="flex shrink-0 items-center rounded-lg py-1 pr-1 whitespace-nowrap"
        >
          <ChroniqLogo />
        </button>

        {/* Clean Single-Line Primary Navigation */}
        <nav className="hidden items-center gap-1 md:flex" aria-label="Primary navigation">
          {navItems.map((item) => {
            const active =
              props.activeTab === item.id ||
              (item.id === 'catalog' && (props.activeTab === 'tool' || props.activeTab === 'presets'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => props.onSelectTab(item.id)}
                data-testid={`nav-${item.id}`}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex h-8 shrink-0 items-center rounded-md px-3 text-[13px] font-medium whitespace-nowrap ${
                  active ? 'cq-nav-pill-active' : 'cq-nav-pill'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right Utility Cluster */}
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={props.onOpenSearch}
            data-testid="open-search-btn"
            aria-label={`Search ${props.toolCount} tools`}
            className="cq-btn-ghost inline-flex h-9 shrink-0 items-center gap-2 rounded-lg px-2.5 text-xs whitespace-nowrap"
          >
            <Search className="h-3.5 w-3.5 cq-text-dim" />
            <span className="hidden cq-text-soft xl:inline">Search</span>
            <kbd className="cq-well hidden rounded px-1.5 py-0.5 font-mono text-[10px] cq-text-dim xl:inline">
              ⌘K
            </kbd>
          </button>

          <button
            type="button"
            onClick={props.onOpenIsolation}
            data-testid="isolation-badge"
            aria-label={verified ? 'Privacy verified — open details' : 'Verify privacy'}
            title="Test that files stay on your device"
            className="cq-ok-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap"
          >
            <span className="cq-ok-dot" />
            <ShieldCheck className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{verified ? 'Verified' : 'Privacy'}</span>
          </button>

          <button
            type="button"
            onClick={props.onToggleVolatile}
            data-testid="volatile-toggle"
            aria-label={props.volatileRamOnly ? 'Turn off Private Memory Mode' : 'Turn on Private Memory Mode'}
            aria-pressed={props.volatileRamOnly}
            title="Private Mode: clears memory on exit & saves nothing to browser storage"
            className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap ${
              props.volatileRamOnly ? 'cq-warn-box' : 'cq-btn-ghost'
            }`}
          >
            {props.volatileRamOnly ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">{props.volatileRamOnly ? 'Private On' : 'Private'}</span>
          </button>

          <button
            type="button"
            onClick={props.onOpenPacks}
            data-testid="packs-button"
            aria-label="Offline downloads"
            title="Offline downloads (optional AI models)"
            className="cq-btn-ghost hidden h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap sm:inline-flex"
          >
            <HardDrive className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Downloads</span>
          </button>

          <button
            type="button"
            onClick={props.onOpenP2p}
            data-testid="p2p-button"
            aria-label="Send to phone"
            title="Send to phone via QR or local transfer"
            className="cq-btn-ghost inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-medium whitespace-nowrap"
          >
            <Share2 className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Send</span>
          </button>

          <button
            type="button"
            onClick={props.onToggleTheme}
            data-testid="theme-toggle"
            aria-label={props.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={props.theme === 'dark' ? 'Light theme' : 'Dark theme'}
            className="cq-btn-ghost inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg"
          >
            {props.theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Wrapped Navigation Strip */}
      <nav className="flex flex-wrap gap-1 border-t cq-divider px-4 py-2 md:hidden" aria-label="Mobile navigation">
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => props.onSelectTab(item.id)}
            aria-current={props.activeTab === item.id ? 'page' : undefined}
            className={`inline-flex h-8 shrink-0 items-center rounded-md px-2.5 text-xs font-medium whitespace-nowrap ${
              props.activeTab === item.id ? 'cq-nav-pill-active' : 'cq-nav-pill'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>
    </header>
  );
}
