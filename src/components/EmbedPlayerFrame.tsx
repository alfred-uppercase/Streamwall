import React, { useEffect, useState } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

interface EmbedPlayerFrameProps {
  src: string | undefined;
  title: string;
  reloadKey: number;
  onReload: () => void;
  timeoutMs?: number;
}

export function EmbedPlayerFrame({
  src,
  title,
  reloadKey,
  onReload,
  timeoutMs = 14_000,
}: EmbedPlayerFrameProps) {
  const [loaded, setLoaded] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setTimedOut(false);
    if (!src) {
      setTimedOut(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setTimedOut(true);
    }, timeoutMs);
    return () => window.clearTimeout(timer);
  }, [src, reloadKey, timeoutMs]);

  return (
    <div className="relative h-full w-full bg-black">
      {src && (
        <iframe
          key={`${src}::${reloadKey}`}
          src={src}
          title={title}
          onLoad={() => {
            setLoaded(true);
            setTimedOut(false);
          }}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
          allowFullScreen
          className="h-full w-full border-0"
        />
      )}

      {timedOut && !loaded && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/90 p-6 text-center">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-zinc-900/95 p-6 shadow-2xl space-y-4">
            <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-amber-500/15 text-amber-400">
              <AlertTriangle className="size-6" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-display text-lg font-bold text-amber-400">
                Player ne répond pas
              </h3>
              <p className="text-xs leading-relaxed text-zinc-300">
                Le lecteur vidéo met trop de temps à répondre ou est momentanément inaccessible.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onReload}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition-opacity hover:opacity-90 whitespace-nowrap"
              >
                <RotateCw className="size-3.5" />
                <span>Recharger</span>
              </button>
              {src && (
                <button
                  type="button"
                  onClick={() => setTimedOut(false)}
                  className="inline-flex items-center rounded-lg border border-white/15 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700 whitespace-nowrap"
                >
                  Continuer d’attendre
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
