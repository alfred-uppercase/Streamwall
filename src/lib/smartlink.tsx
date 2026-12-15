import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Info } from 'lucide-react';
import type { SmartlinkConfig } from '../shared/types';
import { api, useAuth } from './client';

const SMARTLINK_SESSION_KEY = 'tapenaka_smartlink_session_v1';
const SMARTLINK_STORAGE_KEY = 'tapenaka_smartlink_unlocks_v1';
const DL_SMARTLINK_SESSION_KEY = 'tapenaka_dl_smartlink_session_v1';
const DL_SMARTLINK_STORAGE_KEY = 'tapenaka_dl_smartlink_unlocks_v1';
const ADMIN_SMARTLINK_PREVIEW_KEY = 'tapenaka_admin_smartlink_preview_v1';

type SmartlinkKind = 'video' | 'download';

function getSmartlinkStorageKeys(kind: SmartlinkKind) {
  return kind === 'download'
    ? {
        sessionKey: DL_SMARTLINK_SESSION_KEY,
        storageKey: DL_SMARTLINK_STORAGE_KEY,
      }
    : {
        sessionKey: SMARTLINK_SESSION_KEY,
        storageKey: SMARTLINK_STORAGE_KEY,
      };
}

export function isAdminSmartlinkPreviewEnabled(): boolean {
  try {
    return localStorage.getItem(ADMIN_SMARTLINK_PREVIEW_KEY) === '1';
  } catch {
    return false;
  }
}

export function setAdminSmartlinkPreviewEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(ADMIN_SMARTLINK_PREVIEW_KEY, '1');
    } else {
      localStorage.removeItem(ADMIN_SMARTLINK_PREVIEW_KEY);
    }
  } catch {
    // Ignore storage restriction
  }
}

export function clearSmartlinkTestStorage(): void {
  try {
    sessionStorage.removeItem(SMARTLINK_SESSION_KEY);
    sessionStorage.removeItem(DL_SMARTLINK_SESSION_KEY);
  } catch {
    // Ignore storage restriction
  }
  try {
    localStorage.removeItem(SMARTLINK_STORAGE_KEY);
    localStorage.removeItem(DL_SMARTLINK_STORAGE_KEY);
  } catch {
    // Ignore storage restriction
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tapenaka:smartlink-updated', { detail: { reset: true } }));
  }
}

interface StoredSmartlinkUnlocks {
  lastGlobalMs?: number;
  items?: Record<string, number>;
}

function readLocalUnlocks(storageKey: string): StoredSmartlinkUnlocks {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as StoredSmartlinkUnlocks) : {};
  } catch {
    return {};
  }
}

function isSmartlinkUnlocked(
  cfg: SmartlinkConfig | null,
  itemKey: string,
  kind: SmartlinkKind = 'video'
): boolean {
  if (!cfg || !cfg.enabled || !cfg.url.trim()) return true;
  const { sessionKey, storageKey } = getSmartlinkStorageKeys(kind);

  if (cfg.triggerMode === 'per_session') {
    try {
      return sessionStorage.getItem(sessionKey) === '1';
    } catch {
      return false;
    }
  }

  const stored = readLocalUnlocks(storageKey);
  if (cfg.triggerMode === 'cooldown_minutes') {
    const lastMs = stored.lastGlobalMs ?? 0;
    const ttlMs = Math.max(1, cfg.cooldownMinutes || 15) * 60_000;
    return Boolean(lastMs && Date.now() - lastMs < ttlMs);
  }

  // Default: 'per_item' (valid for this item for 30 minutes)
  const itemMs = stored.items?.[itemKey] ?? 0;
  return Boolean(itemMs && Date.now() - itemMs < 30 * 60_000);
}

function persistSmartlinkUnlock(
  cfg: SmartlinkConfig,
  itemKey: string,
  kind: SmartlinkKind = 'video'
): void {
  const { sessionKey, storageKey } = getSmartlinkStorageKeys(kind);

  if (cfg.triggerMode === 'per_session') {
    try {
      sessionStorage.setItem(sessionKey, '1');
    } catch {
      // Ignore storage restriction
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('tapenaka:smartlink-updated', { detail: { kind, itemKey } })
      );
    }
    return;
  }

  const stored = readLocalUnlocks(storageKey);
  const now = Date.now();
  const nextItems: Record<string, number> = { ...(stored.items ?? {}) };
  for (const [k, ts] of Object.entries(nextItems)) {
    if (now - ts > 6 * 60 * 60_000) delete nextItems[k];
  }
  nextItems[itemKey] = now;

  try {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        lastGlobalMs: now,
        items: nextItems,
      })
    );
  } catch {
    // Ignore storage restriction
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('tapenaka:smartlink-updated', { detail: { kind, itemKey } })
    );
  }
}

function openAdTabWithoutLeavingPage(url: string): void {
  let opened = false;
  try {
    // Do not pass 'noopener' in windowFeatures because HTML spec forces window.open to return null,
    // which would wrongly trigger the anchor fallback and attempt opening twice.
    const win = window.open(url, '_blank');
    if (win) {
      opened = true;
      try {
        win.opener = null;
      } catch {
        // Ignore cross-origin opener restriction
      }
      try {
        window.focus();
      } catch {
        // Ignore browser focus restriction
      }
    }
  } catch {
    opened = false;
  }

  if (!opened) {
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      try {
        window.focus();
      } catch {
        // Ignore browser focus restriction
      }
    } catch {
      // Never navigate away or block the streaming page
    }
  }
}

export type SmartlinkStep = '1/2' | '2/2' | null;

export function useSmartlinkGate(itemKey: string, kind: SmartlinkKind = 'video') {
  const { pathname } = useLocation();
  const { user, loading: authLoading, isMember, isPro, isAdmin } = useAuth();
  const previewGuest = isAdmin && isAdminSmartlinkPreviewEnabled();

  const adsQuery = useQuery({
    queryKey: [
      'ads-config',
      isMember ? (user?.id ?? 'member') : 'guest',
      isPro ? 'pro' : 'std',
      isAdmin ? 'admin' : 'user',
      previewGuest ? 'preview-guest' : 'live',
    ],
    queryFn: () => api.adsConfig({ previewGuest }),
    enabled: !authLoading,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const data = adsQuery.data;
  const blockedRoute =
    data?.excludeAdminRoutes !== false &&
    (pathname.startsWith('/admin') || pathname.startsWith('/setup'));
  const rawConfig = kind === 'download' ? data?.downloadSmartlink : data?.smartlink;
  const smartlink = !blockedRoute ? rawConfig ?? null : null;

  const smartlinkEnabled = Boolean(smartlink && smartlink.enabled && smartlink.url.trim());
  const smartlinkUrl = smartlink?.url?.trim() ?? '';
  const smartlinkTriggerMode = smartlink?.triggerMode ?? 'per_item';
  const smartlinkCooldown = smartlink?.cooldownMinutes ?? 15;

  const [unlocked, setUnlocked] = useState<boolean>(() =>
    isSmartlinkUnlocked(smartlink, itemKey, kind)
  );
  const [armedNotice, setArmedNotice] = useState(false);

  useEffect(() => {
    setUnlocked(isSmartlinkUnlocked(smartlink, itemKey, kind));
    setArmedNotice(false);
    // Depend only on primitive config values so window-focus refetches don't wipe the 2/2 armedNotice
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [smartlinkEnabled, smartlinkUrl, smartlinkTriggerMode, smartlinkCooldown, itemKey, kind]);

  useEffect(() => {
    const onUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: SmartlinkKind; itemKey?: string; reset?: boolean }>).detail;
      if (detail?.reset) {
        setUnlocked(isSmartlinkUnlocked(smartlink, itemKey, kind));
        setArmedNotice(false);
        return;
      }
      if (detail?.kind !== kind) return;
      if (smartlinkTriggerMode === 'per_item' && detail?.itemKey !== itemKey) {
        return;
      }
      setUnlocked(isSmartlinkUnlocked(smartlink, itemKey, kind));
    };
    window.addEventListener('tapenaka:smartlink-updated', onUpdated);
    return () => window.removeEventListener('tapenaka:smartlink-updated', onUpdated);
  }, [smartlink, smartlinkTriggerMode, itemKey, kind]);

  const handleWatchAttempt = useCallback(
    (onUnlockedPlay: () => void) => {
      if (!smartlink || !smartlink.enabled || !smartlink.url.trim()) {
        onUnlockedPlay();
        return;
      }

      if (unlocked || isSmartlinkUnlocked(smartlink, itemKey, kind)) {
        setUnlocked(true);
        setArmedNotice(false);
        onUnlockedPlay();
        return;
      }

      // First click: open Smartlink tab in a new tab while keeping the user on the streaming page
      openAdTabWithoutLeavingPage(smartlink.url.trim());
      persistSmartlinkUnlock(smartlink, itemKey, kind);
      setUnlocked(true);
      setArmedNotice(true);
    },
    [smartlink, unlocked, itemKey, kind]
  );

  const smartlinkActive = smartlinkEnabled;
  const step: SmartlinkStep = !smartlinkActive
    ? null
    : !unlocked
      ? '1/2'
      : armedNotice
        ? '2/2'
        : null;

  return {
    smartlinkActive,
    smartlink,
    unlocked,
    armedNotice,
    step,
    handleWatchAttempt,
  };
}

export function useDownloadSmartlinkGate(itemKey: string) {
  return useSmartlinkGate(itemKey, 'download');
}

export function SmartlinkButtonCounter({
  step,
}: {
  step: SmartlinkStep;
  inverted?: boolean;
}) {
  if (!step) return null;

  return <span className="tabular-nums">{step}</span>;
}

export function SmartlinkInlineNotice({
  smartlink,
  unlocked,
  armedNotice,
  actionLabel = 'lancer la lecture',
  surface = 'hero',
}: {
  smartlink: SmartlinkConfig | null;
  unlocked: boolean;
  armedNotice: boolean;
  actionLabel?: string;
  surface?: 'hero' | 'card';
}) {
  if (!smartlink || !smartlink.enabled || !smartlink.url.trim()) return null;

  if (armedNotice && unlocked) {
    return (
      <p
        className={`inline-flex items-center gap-1.5 text-xs ${
          surface === 'card'
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-emerald-300/95'
        }`}
      >
        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500 dark:text-emerald-400" />
        <span>
          Onglet ouvert — cliquez une deuxième fois sur le bouton{' '}
          <strong
            className={`font-semibold ${
              surface === 'card' ? 'text-foreground' : 'text-white'
            }`}
          >
            2/2
          </strong>{' '}
          pour {actionLabel}.
        </span>
      </p>
    );
  }

  if (unlocked) return null;

  return (
    <p
      className={`inline-flex items-center gap-1.5 text-xs ${
        surface === 'card'
          ? 'text-muted-foreground'
          : 'text-white/80 dark:text-muted-foreground'
      }`}
    >
      <Info className="size-3.5 shrink-0 text-amber-500 dark:text-amber-400" />
      <span>{smartlink.noticeMessage}</span>
    </p>
  );
}
