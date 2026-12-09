import type { CachePurgeScope, CacheScopeStat, CacheStatsResponse } from '../shared/types.ts';
import { readModuleSnapshot, writeModuleSnapshot } from './persistentDb.ts';

const CACHE_STATE_KEY = 'cache_state';

interface PersistedCacheState {
  version: string;
  purgeCount: number;
  lastPurgedAt: string | null;
  lastPurgedScope: CachePurgeScope | null;
  lastReason: string | null;
}

export interface CacheAdapter {
  key: CacheScopeStat['key'];
  label: string;
  description: string;
  getCount: () => number;
  clear: () => void;
}

const adapters = new Map<CacheScopeStat['key'], CacheAdapter>();
let cachedState: PersistedCacheState | null = null;

function generateVersionToken(seq: number): string {
  return `v${seq}-${Date.now().toString(36)}`;
}

function readState(): PersistedCacheState {
  if (cachedState) return cachedState;
  const stored = readModuleSnapshot<PersistedCacheState>(CACHE_STATE_KEY);
  if (stored && typeof stored.version === 'string' && stored.version.trim()) {
    cachedState = {
      version: stored.version,
      purgeCount: Number.isFinite(stored.purgeCount) ? stored.purgeCount : 0,
      lastPurgedAt: stored.lastPurgedAt ?? null,
      lastPurgedScope: stored.lastPurgedScope ?? null,
      lastReason: stored.lastReason ?? null,
    };
    return cachedState;
  }
  const initial: PersistedCacheState = {
    version: generateVersionToken(1),
    purgeCount: 0,
    lastPurgedAt: null,
    lastPurgedScope: null,
    lastReason: null,
  };
  cachedState = initial;
  writeModuleSnapshot(CACHE_STATE_KEY, initial);
  return initial;
}

function saveState(next: PersistedCacheState): PersistedCacheState {
  cachedState = next;
  writeModuleSnapshot(CACHE_STATE_KEY, next);
  return next;
}

export function registerCacheAdapter(adapter: CacheAdapter): void {
  adapters.set(adapter.key, adapter);
}

export function getCurrentCacheVersion(): string {
  return readState().version;
}

export function bumpClientCacheVersion(reason = 'Mise à jour des paramètres'): string {
  const prev = readState();
  const nextSeq = Math.max(1, prev.purgeCount + 1);
  const next = saveState({
    ...prev,
    version: generateVersionToken(nextSeq + 1),
    lastReason: reason,
  });
  return next.version;
}

export function getCacheStats(): CacheStatsResponse {
  const state = readState();
  const scopes: CacheScopeStat[] = [];
  let totalEntries = 0;

  for (const adapter of adapters.values()) {
    let count = 0;
    try {
      count = Math.max(0, adapter.getCount());
    } catch {
      count = 0;
    }
    totalEntries += count;
    scopes.push({
      key: adapter.key,
      label: adapter.label,
      description: adapter.description,
      entriesCount: count,
    });
  }

  return {
    version: state.version,
    purgeCount: state.purgeCount,
    lastPurgedAt: state.lastPurgedAt,
    lastPurgedScope: state.lastPurgedScope,
    lastReason: state.lastReason,
    totalEntries,
    scopes,
  };
}

export function purgeCaches(
  scope: CachePurgeScope = 'all',
  reason?: string
): { clearedScopes: string[]; stats: CacheStatsResponse } {
  const targetKeys: Array<CacheScopeStat['key']> =
    scope === 'all'
      ? ['catalog', 'tv', 'custom_apis', 'tmdb_home', 'supabase']
      : scope === 'client_only'
        ? []
        : [scope];

  const clearedScopes: string[] = [];
  for (const key of targetKeys) {
    const adapter = adapters.get(key);
    if (!adapter) continue;
    try {
      adapter.clear();
      clearedScopes.push(key);
    } catch {
      // Non-fatal: continue purging remaining scopes
    }
  }

  const prev = readState();
  const nextPurgeCount = prev.purgeCount + 1;
  saveState({
    version: generateVersionToken(nextPurgeCount + 1),
    purgeCount: nextPurgeCount,
    lastPurgedAt: new Date().toISOString(),
    lastPurgedScope: scope,
    lastReason:
      reason?.trim() ||
      (scope === 'all'
        ? 'Purge complète (Serveur + PWA + Navigateurs)'
        : scope === 'client_only'
          ? 'Invalider les caches PWA & navigateurs'
          : `Purge ciblée : ${scope}`),
  });

  return {
    clearedScopes,
    stats: getCacheStats(),
  };
}

export function resetCacheManagerStateForTest(): void {
  cachedState = null;
}
