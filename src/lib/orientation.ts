export function unlockScreenOrientation(): void {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return;
  try {
    const orientation = screen.orientation as
      | (ScreenOrientation & { unlock?: () => void })
      | undefined;
    orientation?.unlock?.();
  } catch {
    // Ignore on browsers/contexts where Screen Orientation unlock is unsupported
  }
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export async function toggleElementFullscreen(el: HTMLElement | null): Promise<boolean> {
  if (typeof document === 'undefined' || !el) return false;
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };
  const target = el as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };

  try {
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      }
      unlockScreenOrientation();
      return false;
    }

    if (typeof target.requestFullscreen === 'function') {
      await target.requestFullscreen();
    } else if (typeof target.webkitRequestFullscreen === 'function') {
      await target.webkitRequestFullscreen();
    }
    unlockScreenOrientation();
    return true;
  } catch {
    unlockScreenOrientation();
    return false;
  }
}
