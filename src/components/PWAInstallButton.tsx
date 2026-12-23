import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, RefreshCw, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { useSiteConfig } from '../lib/siteConfig';

export function PWAInstallButton({
  compact = false,
  overMedia = false,
}: {
  compact?: boolean;
  overMedia?: boolean;
}) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { siteName } = useSiteConfig();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const compactClass = overMedia
    ? 'inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 bg-black/40 px-3 text-xs font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/60 whitespace-nowrap shrink-0'
    : 'inline-flex h-10 items-center gap-1.5 rounded-full border border-primary/40 bg-primary/15 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/25 whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label={`Installer ${siteName}`}
        title={`Installer ${siteName} sur votre appareil`}
        className={
          compact
            ? compactClass
            : 'inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0'
        }
      >
        <Download className="size-4 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : ''}>Installer l’app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label={`Installer ${siteName} sur iOS`}
          title={`Ajouter ${siteName} à l’écran d’accueil`}
          className={
            compact
              ? compactClass
              : 'inline-flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/15 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/25 whitespace-nowrap shrink-0'
          }
        >
          <Smartphone className="size-4 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : ''}>Installer</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Installer ${siteName} sur iPhone ou iPad`}
              className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="grid size-9 place-items-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
                    <Smartphone className="size-4" />
                  </div>
                  <h3 className="font-display text-lg font-semibold text-foreground">
                    Installer {siteName}
                  </h3>
                </div>
                <button
                  type="button"
                  aria-label="Fermer"
                  onClick={() => setShowIOSGuide(false)}
                  className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </div>

              <ol className="space-y-3 text-xs leading-relaxed text-muted-foreground">
                <li className="flex items-start gap-2.5">
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 font-semibold text-primary">
                    1
                  </span>
                  <span>
                    Appuyez sur le bouton <strong className="text-foreground">Partager</strong>{' '}
                    <Share className="inline size-3.5 text-primary align-text-bottom" /> dans la barre de Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary/15 font-semibold text-primary">
                    2
                  </span>
                  <span>
                    Faites défiler et touchez{' '}
                    <strong className="text-foreground">Sur l’écran d’accueil</strong>{' '}
                    <PlusSquare className="inline size-3.5 text-primary align-text-bottom" />.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-primary py-2 text-xs font-semibold text-primary-foreground hover:opacity-90"
              >
                Compris
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (isOnline) {
      setDismissed(false);
    }
  }, [isOnline]);

  if (isOnline || dismissed) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="offline-dialog-title"
      aria-describedby="offline-dialog-desc"
    >
      <div className="w-full max-w-md rounded-2xl border border-amber-500/35 bg-card p-6 text-center shadow-2xl">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
          <WifiOff className="size-7" />
        </div>
        <h2
          id="offline-dialog-title"
          className="font-display text-xl font-bold text-foreground"
        >
          Connexion internet interrompue
        </h2>
        <p
          id="offline-dialog-desc"
          className="mt-2 text-sm leading-relaxed text-muted-foreground"
        >
          Impossible de joindre le serveur pour le moment. Vérifiez votre réseau Wi-Fi ou vos données mobiles puis réessayez.
        </p>
        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            <RefreshCw className="size-4" />
            <span>Réessayer</span>
          </button>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="inline-flex items-center justify-center rounded-lg border border-border bg-background px-5 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            Continuer hors ligne
          </button>
        </div>
      </div>
    </div>
  );
}
