import { ArrowUpRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CATEGORIES,
  CATEGORY_BY_ID,
  TOOLS,
  type CategoryId,
  type ChroniqTool
} from '../data/catalog-full.ts';
import { FamilyIcon } from './FamilyIcon.tsx';

interface ChroniqCatalogProps {
  readonly categoryFilter: CategoryId | null;
  readonly onSelectCategory: (cat: CategoryId | null) => void;
  readonly onOpenTool: (tool: ChroniqTool) => void;
  readonly title?: string;
  readonly onlyIds?: readonly string[];
}

export function ChroniqCatalog({
  categoryFilter,
  onSelectCategory,
  onOpenTool,
  title,
  onlyIds
}: ChroniqCatalogProps) {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 0 | 1 | 2>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const idSet = onlyIds ? new Set(onlyIds) : null;
    return TOOLS.filter((t) => {
      if (idSet && !idSet.has(t.id)) return false;
      if (categoryFilter !== null && t.category !== categoryFilter) return false;
      if (tierFilter !== 'all' && t.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.slug.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.engine.toLowerCase().includes(q)
      );
    });
  }, [categoryFilter, query, tierFilter, onlyIds]);

  const activeMeta = categoryFilter ? CATEGORY_BY_ID[categoryFilter] : null;

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6" data-testid="catalog-view">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold sm:text-3xl">
              {title ?? activeMeta?.name ?? `All tools`}
            </h1>
            <p className="cq-text-soft mt-1 text-sm">
              {activeMeta?.summary ?? `${TOOLS.length} local utilities projected from shared worker-isolated engines.`}
            </p>
          </div>
          <span className="cq-well rounded-md px-2.5 py-1 font-mono text-xs cq-text-soft cq-tabular">
            {filtered.length} shown
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="cq-search-bar flex min-w-56 flex-1 items-center gap-2.5 rounded-lg px-3 py-1.5">
            <Search className="h-4 w-4 cq-text-dim" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by tool name, slug, or engine..."
              aria-label="Filter catalog tools"
              className="h-7 w-full bg-transparent text-xs outline-none"
            />
          </div>
          <div className="flex gap-1" role="group" aria-label="Filter by asset tier">
            {(['all', 0, 1, 2] as const).map((tier) => (
              <button
                key={String(tier)}
                type="button"
                onClick={() => setTierFilter(tier)}
                aria-pressed={tierFilter === tier}
                className={`h-9 rounded-lg px-3 text-xs font-medium whitespace-nowrap ${
                  tierFilter === tier ? 'cq-btn-brand' : 'cq-btn-ghost'
                }`}
              >
                {tier === 'all' ? 'All' : `Tier ${tier}`}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className={`h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap ${
              categoryFilter === null ? 'cq-btn-brand' : 'cq-btn-ghost'
            }`}
          >
            All ({TOOLS.length})
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className={`h-8 rounded-lg px-3 text-xs font-medium whitespace-nowrap ${
                categoryFilter === cat.id ? 'cq-btn-brand' : 'cq-btn-ghost'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="cq-dashed-frame rounded-xl p-12 text-center text-sm cq-text-dim">
          No tools match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((tool) => (
            <button
              key={tool.id}
              type="button"
              onClick={() => onOpenTool(tool)}
              data-testid={`tool-card-${tool.id}`}
              className="cq-panel cq-hover-card flex flex-col justify-between gap-3 rounded-xl p-4 text-start"
            >
              <div className="flex items-start gap-3">
                <FamilyIcon category={tool.category} size="md" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="truncate text-sm font-semibold">{tool.name}</h2>
                    {tool.tier > 0 && (
                      <span className="cq-well shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] cq-text-dim">
                        T{tool.tier}
                      </span>
                    )}
                  </div>
                  <p className="cq-text-soft line-clamp-2 text-xs leading-relaxed">
                    {tool.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t cq-divider pt-2.5 font-mono text-[11px] cq-text-dim">
                <span className="truncate">/{tool.slug}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
