import React, { useCallback, useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Info } from 'lucide-react';
import type { SmartlinkConfig } from '../shared/types';
import { api, useAuth } from './client';

const SMARTLINK_SESSION_KEY = 'tapenaka_smartlink_session_v1';
const SMARTLINK_STORAGE_KEY = 'tapenaka_smartlink_unlocks_v1';

interface StoredSmartlinkUnlocks {
  lastGlobalMs?: number;
  items?: Record<string, number>;
}

function readLocalUnlocks(): StoredSmartlinkUnlocks {
  try {
    const raw = localStorage.getItem(SMARTLINK_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as StoredSmartlinkUnlocks) : {};
  } catch {
    return {};
  }
}

function isSmartlinkUnlocked(cfg: SmartlinkConfig | null, itemKey: string): boolean {
  if (!cfg || !cfg.enabled || !cfg.url.trim()) return true;

  if (cfg.triggerMode === 'per_session') {
    try {
      return sessionStorage.getItem(SMARTLINK_SESSION_KEY) === '1';
    } catch {
      return false;
    }
  }

  const stored = readLocalUnlocks();
  if (cfg.triggerMode === 'cooldown_minutes') {
    const lastMs = stored.lastGlobalMs ?? 0;
    const ttlMs = Math.max(1, cfg.cooldownMinutes || 15) * 60_000;
    return Boolean(lastMs && Date.now() - lastMs < ttlMs);
  }

  // Default: 'per_item' (valid for this video for 30 minutes)
  const itemMs = stored.items?.[itemKey] ?? 0;
  return Boolean(itemMs && Date.now() - itemMs < 30 * 60_000);
}

function persistSmartlinkUnlock(cfg: SmartlinkConfig, itemKey: string): void {
  if (cfg.triggerMode === 'per_session') {
    try {
      sessionStorage.setItem(SMARTLINK_SESSION_KEY, '1');
    } catch {
      // Ignore storage restriction
    }
    return;
  }

  const stored = readLocalUnlocks();
  const now = Date.now();
  const nextItems: Record<string, number> = { ...(stored.items ?? {}) };
  for (const [k, ts] of Object.entries(nextItems)) {
    if (now - ts > 6 * 60 * 60_000) delete nextItems[k];
  }
  nextItems[itemKey] = now;

  try {
    localStorage.setItem(
      SMARTLINK_STORAGE_KEY,
      JSON.stringify({
        lastGlobalMs: now,
        items: nextItems,
      })
    );
  } catch {
    // Ignore storage restriction
  }
}

function openAdTabWithoutLeavingPage(url: string): void {
  let opened = false;
  try {
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (win) {
      opened = true;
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

export function useSmartlinkGate(itemKey: string) {
  const { pathname } = useLocation();
  const { user, loading: authLoading, isMember, isPro, isAdmin } = useAuth();

  const adsQuery = useQuery({
    queryKey: [
      'ads-config',
      isMember ? (user?.id ?? 'member') : 'guest',
      isPro ? 'pro' : 'std',
      isAdmin ? 'admin' : 'user',
    ],
    queryFn: () => api.adsConfig(),
    enabled: !authLoading,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const data = adsQuery.data;
  const blockedRoute =
    data?.excludeAdminRoutes !== false &&
    (pathname.startsWith('/admin') || pathname.startsWith('/setup'));
  const smartlink = !blockedRoute ? data?.smartlink ?? null : null;

  const [unlocked, setUnlocked] = useState<boolean>(() =>
    isSmartlinkUnlocked(smartlink, itemKey)
  );
  const [armedNotice, setArmedNotice] = useState(false);

  useEffect(() => {
    setUnlocked(isSmartlinkUnlocked(smartlink, itemKey));
    setArmedNotice(false);
  }, [smartlink, itemKey]);

  const handleWatchAttempt = useCallback(
    (onUnlockedPlay: () => void) => {
      if (!smartlink || !smartlink.enabled || !smartlink.url.trim()) {
        onUnlockedPlay();
        return;
      }

      if (unlocked || isSmartlinkUnlocked(smartlink, itemKey)) {
        setUnlocked(true);
        setArmedNotice(false);
        onUnlockedPlay();
        return;
      }

      // First click: open Smartlink tab in a new tab while keeping the user on the streaming page
      openAdTabWithoutLeavingPage(smartlink.url);
      persistSmartlinkUnlock(smartlink, itemKey);
      setUnlocked(true);
      setArmedNotice(true);
    },
    [smartlink, unlocked, itemKey]
  );

  const smartlinkActive = Boolean(smartlink && smartlink.enabled && smartlink.url.trim());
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
}: {
  smartlink: SmartlinkConfig | null;
  unlocked: boolean;
  armedNotice: boolean;
}) {
  if (!smartlink || !smartlink.enabled || !smartlink.url.trim()) return null;

  if (armedNotice && unlocked) {
    return (
      <p className="inline-flex items-center gap-1.5 text-xs text-emerald-300/95">
        <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
        <span>
          Onglet ouvert — cliquez une deuxième fois sur le bouton{' '}
          <strong className="font-semibold text-white">2/2</strong> pour lancer la lecture.
        </span>
      </p>
    );
  }

  if (unlocked) return null;

  return (
    <p className="inline-flex items-center gap-1.5 text-xs text-white/75 dark:text-muted-foreground">
      <Info className="size-3.5 shrink-0 text-amber-400" />
      <span>{smartlink.noticeMessage}</span>
    </p>
  );
}
