import { useEffect, useRef } from 'react';
import { useSiteConfig } from '../lib/siteConfig';

const FALLBACK_REDIRECT = 'https://www.google.com';

function resolveSafeRedirectUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return FALLBACK_REDIRECT;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // Fall back safely
  }
  return FALLBACK_REDIRECT;
}

function isForcedInspectShortcut(e: KeyboardEvent): boolean {
  const key = (e.key || '').toLowerCase();
  if (e.key === 'F12' || e.keyCode === 123) return true;
  if ((e.ctrlKey || e.metaKey) && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) {
    return true;
  }
  if (e.metaKey && e.altKey && ['i', 'j', 'c', 'u'].includes(key)) {
    return true;
  }
  if ((e.ctrlKey || e.metaKey) && (key === 'u' || key === 's')) {
    return true;
  }
  return false;
}

export function SiteProtectionGuard() {
  const { runtimeMode, inspectRedirectUrl } = useSiteConfig();
  const redirectedRef = useRef(false);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const isProdMode = runtimeMode === 'production';
    document.body.dataset.runtimeMode = isProdMode ? 'production' : 'debug';

    if (!isProdMode) {
      redirectedRef.current = false;
      return;
    }

    const safeTarget = resolveSafeRedirectUrl(inspectRedirectUrl);
    const triggerRedirect = () => {
      if (redirectedRef.current) return;
      redirectedRef.current = true;
      try {
        window.location.replace(safeTarget);
      } catch {
        window.location.href = safeTarget;
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isForcedInspectShortcut(e)) {
        e.preventDefault();
        e.stopPropagation();
        triggerRedirect();
      }
    };

    const checkDevtoolsProbe = () => {
      if (redirectedRef.current) return;

      // Top-level desktop docked DevTools size check (skip inside iframes & mobile touch screens)
      const isTopLevel = window.top === window.self;
      const isCoarsePointer =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;

      if (isTopLevel && !isCoarsePointer) {
        const widthDiff = window.outerWidth - window.innerWidth;
        const heightDiff = window.outerHeight - window.innerHeight;
        if (widthDiff > 240 || heightDiff > 260) {
          triggerRedirect();
          return;
        }
      }

      // Active debugger pause detection when inspection is forced
      try {
        const t0 = performance.now();
        // eslint-disable-next-line no-new-func
        new Function('debugger')();
        if (performance.now() - t0 > 120) {
          triggerRedirect();
        }
      } catch {
        // Ignore if blocked by strict CSP
      }
    };

    document.addEventListener('contextmenu', handleContextMenu, { capture: true });
    window.addEventListener('keydown', handleKeyDown, { capture: true });

    const intervalId = window.setInterval(checkDevtoolsProbe, 1_200);
    const initialTimerId = window.setTimeout(checkDevtoolsProbe, 300);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu, { capture: true });
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.clearInterval(intervalId);
      window.clearTimeout(initialTimerId);
    };
  }, [runtimeMode, inspectRedirectUrl]);

  return null;
}
