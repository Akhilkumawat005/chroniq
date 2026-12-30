import { ArrowRight, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import presetSpec from '../../specs/presets.json';

export interface PresetRouteEntry {
  readonly slug: string;
  readonly title: string;
  readonly studio: string;
  readonly tier: number;
  readonly description: string;
  readonly recipeNode: string;
  readonly status: string;
}

interface PresetDirectoryProps {
  readonly onLaunchPreset: (preset: PresetRouteEntry) => void;
}

const STUDIO_FILTERS = [
  { id: 'all', label: `All (${presetSpec.presets.length})` },
  { id: 'compress', label: 'Compress & OOXML' },
  { id: 'pdf-compliance', label: 'PDF & Scrubber' },
  { id: 'media-webcodecs', label: 'Media WebCodecs' },
  { id: 'data-forensics', label: 'SQL & Forensics' },
  { id: 'ai-tier2', label: 'Privacy Lab' }
] as const;

export function PresetDirectory({ onLaunchPreset }: PresetDirectoryProps) {
  const [studioFilter, setStudioFilter] = useState('all');
  const [query, setQuery] = useState('');

  const presets = presetSpec.presets as readonly PresetRouteEntry[];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return presets.filter((p) => {
      if (studioFilter !== 'all' && p.studio !== studioFilter) return false;
      if (q.length === 0) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.recipeNode.toLowerCase().includes(q)
      );
    });
  }, [presets, studioFilter, query]);

  return (
    <section className="space-y-4" data-testid="preset-directory">
      <div className="wb-surface rounded-2xl p-5">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          Quick Presets ({presets.length} Workflows → Shared Local Engines)
        </h1>
        <p className="wb-text-muted mt-1 text-sm">
          Every landing route projects directly onto a shared worker-isolated core engine — zero duplicated thin tool wrappers.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <div className="wb-surface-muted flex min-w-56 flex-1 items-center gap-2 rounded-lg px-3 py-2">
            <Search className="wb-text-muted h-4 w-4" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter presets (e.g. har, pdf, docx, parquet, exif)…"
              aria-label="Filter preset routes"
              className="w-full bg-transparent text-xs outline-none"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STUDIO_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStudioFilter(f.id)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                  studioFilter === f.id ? 'wb-accent' : 'wb-surface-muted'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {filtered.map((preset) => (
          <article key={preset.slug} className="wb-surface flex flex-col justify-between rounded-xl p-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-semibold">{preset.title}</h2>
                <span className="wb-accent-soft shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold">
                  Tier {preset.tier}
                </span>
              </div>
              <p className="wb-text-muted mt-1 font-mono text-[11px]">/{preset.slug}</p>
              <p className="wb-text-muted mt-1.5 text-xs leading-relaxed">{preset.description}</p>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 pt-2">
              <code className="wb-text-muted text-[10px]">{preset.recipeNode}</code>
              <button
                type="button"
                onClick={() => onLaunchPreset(preset)}
                data-testid={`launch-preset-${preset.slug}`}
                className="wb-accent-soft inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium"
              >
                <span>{preset.status === 'ready' ? 'Open Studio' : preset.status === 'library-only' ? 'Engine Info' : 'Opt-in AI'}</span>
                <ArrowRight className="h-3 w-3" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
