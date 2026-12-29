import { HardDriveDownload, ShieldAlert, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { QuotaSnapshot, RuntimeCapabilities } from '@workbench/core';
import {
  evictPack,
  formatBytes,
  listInstalledCachePackIds,
  loadPackCatalog,
  type PackManifestItem
} from '../lib/pack-manager.ts';
import { useDialogA11y } from '../lib/useDialogA11y.ts';

interface PackManagerDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly volatileRamOnly: boolean;
  readonly capabilities: RuntimeCapabilities | null;
  readonly quota: QuotaSnapshot | null;
  readonly onRequestPersist: () => Promise<void>;
}

export function PackManagerDrawer({
  open,
  onClose,
  volatileRamOnly,
  capabilities,
  quota,
  onRequestPersist
}: PackManagerDrawerProps) {
  const [packs, setPacks] = useState<readonly PackManifestItem[]>([]);
  const [installedIds, setInstalledIds] = useState<readonly string[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const dialogRef = useDialogA11y(open, onClose);

  useEffect(() => {
    if (!open) return;
    void Promise.all([loadPackCatalog(), listInstalledCachePackIds()])
      .then(([catalog, installed]) => {
        setPacks(catalog.packs);
        setInstalledIds(installed);
      })
      .catch((err: unknown) => {
        setStatusMessage(err instanceof Error ? err.message : String(err));
      });
  }, [open]);

  if (!open) return null;

  const usageRatio =
    quota !== null && quota.quotaBytes > 0
      ? Math.min(100, Math.round((quota.usageBytes / quota.quotaBytes) * 100))
      : 0;

  const handleEvict = async (packId: string): Promise<void> => {
    const ok = await evictPack(packId);
    if (ok) {
      setInstalledIds((prev) => prev.filter((id) => id !== packId));
      setStatusMessage(`Evicted cached pack "${packId}".`);
    }
  };

  return (
    <div className="wb-backdrop fixed inset-0 z-40 flex justify-end" onClick={onClose}>
      <div ref={dialogRef} className="flex h-full w-full max-w-xl">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Offline Pack Manager"
        className="wb-surface flex h-full w-full flex-col gap-3 overflow-y-auto border-y-0 border-ie-0 p-4 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="wb-border flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <HardDriveDownload className="h-4 w-4 text-blue-500" />
            <h2 className="text-base font-semibold">Offline Downloads</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close pack manager" className="inline-flex h-8 w-8 items-center justify-center rounded-lg cq-btn-ghost">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="wb-surface-muted space-y-2 rounded-xl p-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-medium">Browser Storage Quota</span>
            <span>
              {quota !== null && quota.supported
                ? `${formatBytes(quota.usageBytes)} / ${formatBytes(quota.quotaBytes)}`
                : 'Unavailable'}
            </span>
          </div>
          <progress className="wb-progress" value={usageRatio} max={100} aria-label="Storage quota used" />
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="wb-text-muted">
              Persistence: {quota?.persisted ? 'Granted (Protected)' : 'Best-Effort'}
            </span>
            <button
              type="button"
              onClick={() => void onRequestPersist()}
              disabled={volatileRamOnly || quota?.persisted === true}
              className="wb-accent-soft rounded px-2.5 py-1 text-xs font-medium disabled:opacity-50"
            >
              {volatileRamOnly ? 'Blocked in Private Mode' : 'Request Persistent Storage'}
            </button>
          </div>
        </div>

        {capabilities !== null && !capabilities.storage.isStandalone && !capabilities.storage.persisted && (
          <div className="wb-warn-soft flex items-start gap-2 rounded-xl p-3 text-xs leading-relaxed">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <strong>Safari 7-Day ITP Storage Notice:</strong> Non-installed browser tabs may evict cached packs after 7 days of inactivity. Install this app via <strong>Add to Home Screen</strong> (or grant persistent storage) to keep large Tier 1/Tier 2 packs permanently offline.
            </div>
          </div>
        )}

        {statusMessage !== null && (
          <div className="wb-surface-muted rounded-lg px-3 py-2 text-xs">{statusMessage}</div>
        )}

        <ul className="space-y-2">
          {packs.map((pack) => {
            const installed = installedIds.includes(pack.id) || pack.tier === 0;
            return (
              <li key={pack.id} className="wb-surface-muted rounded-xl p-3 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold">{pack.title}</span>
                      <span className="wb-accent-soft rounded px-1.5 py-0.5 text-[10px] font-semibold">
                        Tier {pack.tier}
                      </span>
                    </div>
                    <p className="wb-text-muted mt-1 leading-relaxed">{pack.description}</p>
                    <p className="wb-text-muted mt-1 font-mono text-[11px]">
                      {formatBytes(pack.sizeBytes)} · {pack.license} ·{' '}
                      {pack.autoInstall ? 'Precached' : 'Opt-in only (zero auto-download)'}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {installed ? (
                      <span className="wb-accent-soft rounded px-2 py-1 text-[10px] font-semibold">
                        {pack.tier === 0 ? 'Built-in' : 'Cached'}
                      </span>
                    ) : (
                      <span className="wb-surface rounded px-2 py-1 text-[10px] font-medium">
                        {pack.tier === 2 ? 'Weights required' : 'Available in app'}
                      </span>
                    )}
                    {pack.tier > 0 && installedIds.includes(pack.id) && (
                      <button
                        type="button"
                        onClick={() => void handleEvict(pack.id)}
                        className="wb-danger-soft inline-flex items-center gap-1 rounded px-2 py-1 text-[10px]"
                      >
                        <Trash2 className="h-3 w-3" />
                        Evict
                      </button>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
      </div>
    </div>
  );
}
