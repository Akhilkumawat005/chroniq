import type { PackTier } from '@workbench/core';

export interface PackManifestItem {
  readonly id: string;
  readonly title: string;
  readonly tier: PackTier;
  readonly sizeBytes: number;
  readonly license: string;
  readonly description: string;
  readonly autoInstall: boolean;
  readonly phaseAvailable: number;
  readonly assets: readonly { readonly url: string; readonly sha256: string }[];
}

export interface PackCatalog {
  readonly schemaVersion: number;
  readonly packs: readonly PackManifestItem[];
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(val >= 10 ? 1 : 2)} ${units[idx] ?? 'GB'}`;
}

export async function loadPackCatalog(): Promise<PackCatalog> {
  const base = import.meta.env.BASE_URL || '/';
  const res = await fetch(`${base}packs/catalog.json`, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`Failed to load local pack catalog (${res.status})`);
  }
  return (await res.json()) as PackCatalog;
}

export async function listInstalledCachePackIds(): Promise<readonly string[]> {
  if (typeof caches === 'undefined') return [];
  const keys = await caches.keys();
  const ids: string[] = [];
  for (const key of keys) {
    if (key.startsWith('chroniq-tier0-') || key === 'wb-tier0-v1') ids.push('core-shell');
    if (key.startsWith('wb-pack-')) ids.push(key.slice('wb-pack-'.length));
  }
  return ids;
}

/**
 * Evicts a cached pack from Cache Storage. Tier 0 core shell cannot be evicted from here.
 */
export async function evictPack(packId: string): Promise<boolean> {
  if (typeof caches === 'undefined' || packId === 'core-shell') return false;
  return caches.delete(`wb-pack-${packId}`);
}
