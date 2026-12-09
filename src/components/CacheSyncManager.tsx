import { useEffect, useRef } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSiteConfig } from '../lib/siteConfig';

const CACHE_VERSION_STORAGE_KEY = 'tapenaka_cache_version';

export async function flushBrowserCachesAndQueries(
  queryClient: QueryClient,
  options?: { reloadPage?: boolean }
): Promise<{ clearedCachesCount: number }> {
  let clearedCachesCount = 0;

  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      const targetKeys = keys.filter((k) => !k.startsWith('workbox-precache'));
      const results = await Promise.all(
        targetKeys.map((k) => window.caches.delete(k).catch(() => false))
      );
      clearedCachesCount = results.filter(Boolean).length;
    } catch {
      // Ignore CacheStorage restrictions
    }
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        try {
          reg.active?.postMessage({ type: 'CLEAR_RUNTIME_CACHES' });
          reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
        } catch {
          // Ignore postMessage failure
        }
        await reg.update().catch(() => undefined);
      }
    } catch {
      // Ignore SW unavailable
    }
  }

  await queryClient.invalidateQueries();

  if (options?.reloadPage && typeof window !== 'undefined') {
    window.location.reload();
  }

  return { clearedCachesCount };
}

export function CacheSyncManager() {
  const { cacheVersion } = useSiteConfig();
  const queryClient = useQueryClient();
  const lastHandledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!cacheVersion || typeof window === 'undefined') return;
    if (lastHandledRef.current === cacheVersion) return;

    let storedVersion: string | null = null;
    try {
      storedVersion = localStorage.getItem(CACHE_VERSION_STORAGE_KEY);
    } catch {
      storedVersion = null;
    }

    if (!storedVersion) {
      try {
        localStorage.setItem(CACHE_VERSION_STORAGE_KEY, cacheVersion);
      } catch {
        // Ignore storage restriction
      }
      lastHandledRef.current = cacheVersion;
      return;
    }

    if (storedVersion !== cacheVersion) {
      lastHandledRef.current = cacheVersion;
      try {
        localStorage.setItem(CACHE_VERSION_STORAGE_KEY, cacheVersion);
      } catch {
        // Ignore storage restriction
      }
      void flushBrowserCachesAndQueries(queryClient);
    } else {
      lastHandledRef.current = cacheVersion;
    }
  }, [cacheVersion, queryClient]);

  return null;
}
