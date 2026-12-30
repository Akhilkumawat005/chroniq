import { ArrowRight, GitBranch, ShieldCheck, Star } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  CATEGORY_BY_ID,
  getRelatedTools,
  type ChroniqTool
} from '../../data/catalog-full.ts';
import { FamilyIcon } from '../FamilyIcon.tsx';

interface WorkspaceFrameProps {
  readonly tool: ChroniqTool;
  readonly isFavorite: boolean;
  readonly onToggleFavorite: (id: string) => void;
  readonly onOpenTool: (tool: ChroniqTool) => void;
  readonly onSelectCategory: (cat: ChroniqTool['category']) => void;
  readonly onOpenIsolation: () => void;
  readonly onOpenPipeline: () => void;
  readonly headerActions?: ReactNode;
  readonly statusText?: string;
  readonly children: ReactNode;
}

export function WorkspaceFrame({
  tool,
  isFavorite,
  onToggleFavorite,
  onOpenTool,
  onSelectCategory,
  onOpenIsolation,
  onOpenPipeline,
  headerActions,
  statusText,
  children
}: WorkspaceFrameProps) {
  const cat = CATEGORY_BY_ID[tool.category];
  const related = getRelatedTools(tool, 6);

  return (
    <section
      className="mx-auto max-w-6xl space-y-5 pb-12"
      data-testid={`tool-shell-${tool.id}`}
    >
      {/* Clean Executive Studio Header */}
      <header className="cq-panel rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3.5">
            <FamilyIcon category={tool.category} size="md" />
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => onSelectCategory(tool.category)}
                  className="cq-text-soft font-medium hover:underline"
                >
                  {cat.name}
                </button>
                <span className="cq-text-dim">/</span>
                <span className="cq-well rounded px-1.5 py-0.5 font-mono cq-text-soft">
                  {tool.engine}
                </span>
                {tool.tier > 0 && (
                  <span className="cq-well rounded px-1.5 py-0.5 font-mono cq-text-dim">
                    Tier {tool.tier}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onOpenIsolation}
                  className="cq-ok-pill inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 font-medium"
                >
                  <span className="cq-ok-dot" />
                  <span>Works locally</span>
                </button>
              </div>
              <h1 className="text-2xl font-semibold sm:text-[28px]">{tool.name}</h1>
              <p className="cq-text-soft max-w-2xl text-sm">{tool.description}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {headerActions}
            <button
              type="button"
              onClick={() => onToggleFavorite(tool.id)}
              data-testid="tool-favorite-btn"
              aria-pressed={isFavorite}
              aria-label={isFavorite ? 'Remove favorite' : 'Pin favorite'}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${
                isFavorite ? 'cq-chip-brand' : 'cq-btn-ghost'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${isFavorite ? 'fill-current' : ''}`} />
              <span>{isFavorite ? 'Pinned' : 'Pin'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenPipeline}
              className="cq-btn-ghost inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>Add to workflow</span>
            </button>
          </div>
        </div>

        {statusText !== undefined && (
          <div className="cq-divider mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs">
            <span data-testid="tool-status-text" className="cq-text-soft font-mono">
              {statusText}
            </span>
            <span className="cq-text-dim inline-flex items-center gap-1.5 font-mono text-[11px]">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Stays on this device
            </span>
          </div>
        )}
      </header>

      <div>{children}</div>

      {related.length > 0 && (
        <aside className="cq-panel rounded-xl p-4" aria-label={`Related tools in ${cat.name}`}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xs font-medium uppercase tracking-wider cq-text-dim">
              More in {cat.name}
            </h2>
            <button
              type="button"
              onClick={() => onSelectCategory(tool.category)}
              className="cq-text-soft inline-flex items-center gap-1 text-xs hover:text-current"
            >
              <span>View family</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpenTool(r)}
                className="cq-panel-elevated cq-hover-card flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-start"
              >
                <span className="truncate text-xs font-medium">{r.name}</span>
                <ArrowRight className="cq-text-dim h-3.5 w-3.5 shrink-0" />
              </button>
            ))}
          </div>
        </aside>
      )}
    </section>
  );
}
