import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw, Save, Tv } from 'lucide-react';
import { toast } from 'sonner';
import type { TvSourceMode } from '../shared/types';
import { api } from '../lib/client';
import { ThemedSelect } from './ThemedSelect';

const SOURCE_MODE_OPTIONS: { value: TvSourceMode; label: string }[] = [
  { value: 'iptv_org', label: 'IPTV-org officiel (iptv-org/iptv)' },
  { value: 'combined', label: 'IPTV-org + Playlist M3U personnalisée' },
  { value: 'custom_m3u', label: 'Playlist M3U personnalisée uniquement' },
];

export function AdminTvTab({ onOpenMenus }: { onOpenMenus?: () => void }) {
  const queryClient = useQueryClient();
  const tvAdminQuery = useQuery({
    queryKey: ['admin-tv'],
    queryFn: () => api.adminTv(),
  });
  const tvMetaQuery = useQuery({
    queryKey: ['tv-meta', 'ALL'],
    queryFn: () => api.tvMeta('ALL'),
  });

  const [enabled, setEnabled] = useState(true);
  const [menuLabel, setMenuLabel] = useState('TV');
  const [defaultCountry, setDefaultCountry] = useState('FR');
  const [sourceMode, setSourceMode] = useState<TvSourceMode>('iptv_org');
  const [customM3uUrl, setCustomM3uUrl] = useState('');
  const [hideNsfw, setHideNsfw] = useState(true);
  const [allowGuestAccess, setAllowGuestAccess] = useState(true);
  const [allowStreamProxy, setAllowStreamProxy] = useState(true);

  useEffect(() => {
    const cfg = tvAdminQuery.data?.config;
    if (!cfg) return;
    setEnabled(cfg.enabled);
    setMenuLabel(cfg.menuLabel);
    setDefaultCountry(cfg.defaultCountry);
    setSourceMode(cfg.sourceMode);
    setCustomM3uUrl(cfg.customM3uUrl);
    setHideNsfw(cfg.hideNsfw);
    setAllowGuestAccess(cfg.allowGuestAccess);
    setAllowStreamProxy(cfg.allowStreamProxy);
  }, [tvAdminQuery.data?.config]);

  const saveMutation = useMutation({
    mutationFn: () =>
      api.adminSaveTv({
        enabled,
        menuLabel: menuLabel.trim() || 'TV',
        defaultCountry,
        sourceMode,
        customM3uUrl: customM3uUrl.trim(),
        hideNsfw,
        allowGuestAccess,
        allowStreamProxy,
        syncMenu: true,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-tv'] });
      void queryClient.invalidateQueries({ queryKey: ['site-navigation'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-navigation'] });
      void queryClient.invalidateQueries({ queryKey: ['tv-meta'] });
      void queryClient.invalidateQueries({ queryKey: ['tv-channels'] });
      toast.success('Configuration TV en direct enregistrée et menu synchronisé.');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Erreur d’enregistrement TV');
    },
  });

  const refreshMutation = useMutation({
    mutationFn: () => api.adminRefreshTv(),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-tv'] });
      void queryClient.invalidateQueries({ queryKey: ['tv-meta'] });
      void queryClient.invalidateQueries({ queryKey: ['tv-channels'] });
      toast.success(
        `Catalogue TV actualisé (${res.stats.totalChannels} chaînes · ${res.stats.countriesCount} pays).`
      );
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Impossible d’actualiser le catalogue IPTV');
    },
  });

  const stats = tvAdminQuery.data?.stats;
  const countries = tvMetaQuery.data?.countries ?? [];
  const countryOptions = [
    { value: 'ALL', label: 'Tous les pays (catalogue mondial)' },
    ...countries.map((c) => ({
      value: c.code,
      label: `${c.code} · ${c.name} (${c.count})`,
    })),
  ];

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
              <Tv className="size-5" />
            </div>
            <div>
              <h2 className="font-display text-xl font-semibold text-foreground">
                TV en direct (IPTV-org & Playlists M3U)
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Diffusez les chaînes TV publiques issues d’iptv-org ou de votre propre playlist M3U, avec lecteur HLS adaptatif, favoris et pays par défaut.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/tv"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:border-primary/60"
            >
              <ExternalLink className="size-3.5 text-primary" />
              <span>Ouvrir la page TV</span>
            </Link>
            {onOpenMenus && (
              <button
                type="button"
                onClick={onOpenMenus}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:border-primary/60"
              >
                <span>Position & icône dans Menus</span>
              </button>
            )}
            <button
              type="button"
              disabled={refreshMutation.isPending}
              onClick={() => refreshMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:border-primary/60 disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${refreshMutation.isPending ? 'animate-spin' : ''}`} />
              <span>Actualiser les chaînes</span>
            </button>
          </div>
        </div>

        {/* Live Stats Strip */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">Chaînes indexées</p>
            <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
              {stats?.totalChannels ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">Pays disponibles</p>
            <p className="mt-1 font-display text-2xl font-bold text-foreground tabular-nums">
              {stats?.countriesCount ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-background/70 px-4 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">État de la source</p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {stats?.sourceStatus === 'live'
                ? 'Connectée (cache actif)'
                : stats?.sourceStatus === 'stale'
                  ? 'Cache secours actif'
                  : stats?.sourceStatus === 'unconfigured'
                    ? 'Module désactivé'
                    : 'Synchronisation requise'}
            </p>
            {stats?.lastUpdatedAt && (
              <p className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                MàJ :{' '}
                {new Date(stats.lastUpdatedAt).toLocaleString('fr-FR', {
                  dateStyle: 'short',
                  timeStyle: 'short',
                })}
              </p>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="grid gap-4 md:grid-cols-2"
        >
          <label className="block text-xs">
            <span className="mb-1.5 block font-medium text-muted-foreground">
              Nom du menu TV (synchronisé avec l’onglet Menus)
            </span>
            <input
              value={menuLabel}
              onChange={(e) => setMenuLabel(e.target.value)}
              maxLength={36}
              placeholder="TV"
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <div className="block text-xs">
            <span className="mb-1.5 block font-medium text-muted-foreground">
              Pays affiché par défaut
            </span>
            <ThemedSelect
              ariaLabel="Pays par défaut"
              surface="background"
              className="w-full"
              value={defaultCountry}
              onChange={(val) => setDefaultCountry(val)}
              options={
                countryOptions.length > 1
                  ? countryOptions
                  : [
                      { value: 'FR', label: 'FR · France' },
                      { value: 'BE', label: 'BE · Belgique' },
                      { value: 'CH', label: 'CH · Suisse' },
                      { value: 'CA', label: 'CA · Canada' },
                      { value: 'MG', label: 'MG · Madagascar' },
                      { value: 'US', label: 'US · États-Unis' },
                      { value: 'ALL', label: 'Tous les pays' },
                    ]
              }
            />
          </div>

          <div className="block text-xs">
            <span className="mb-1.5 block font-medium text-muted-foreground">
              Source des chaînes TV
            </span>
            <ThemedSelect
              ariaLabel="Source des chaînes TV"
              surface="background"
              className="w-full"
              value={sourceMode}
              onChange={(val) => setSourceMode(val as TvSourceMode)}
              options={SOURCE_MODE_OPTIONS}
            />
          </div>

          <label className="block text-xs">
            <span className="mb-1.5 block font-medium text-muted-foreground">
              URL Playlist M3U personnalisée (optionnel)
            </span>
            <input
              value={customM3uUrl}
              onChange={(e) => setCustomM3uUrl(e.target.value)}
              maxLength={400}
              placeholder="https://exemple.com/ma-liste.m3u"
              className="h-10 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
            />
          </label>

          <div className="md:col-span-2 grid gap-3 sm:grid-cols-2">
            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-background/60 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span className="text-xs">
                <strong className="block text-foreground">Activer la rubrique TV en direct</strong>
                <span className="text-muted-foreground">
                  Affiche automatiquement le lien dans la navigation (PC, Mobile & Footer).
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-background/60 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowGuestAccess}
                onChange={(e) => setAllowGuestAccess(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span className="text-xs">
                <strong className="block text-foreground">Accès ouvert aux visiteurs (invités)</strong>
                <span className="text-muted-foreground">
                  Décochez pour réserver les chaînes TV aux membres connectés.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-background/60 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={hideNsfw}
                onChange={(e) => setHideNsfw(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span className="text-xs">
                <strong className="block text-foreground">Filtrer les chaînes pour adultes (NSFW)</strong>
                <span className="text-muted-foreground">
                  Recommandé : masque les flux marqués adultes dans le catalogue iptv-org.
                </span>
              </span>
            </label>

            <label className="flex items-start gap-2.5 rounded-lg border border-border bg-background/60 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={allowStreamProxy}
                onChange={(e) => setAllowStreamProxy(e.target.checked)}
                className="mt-0.5 accent-primary"
              />
              <span className="text-xs">
                <strong className="block text-foreground">Relais HLS anti-CORS automatique</strong>
                <span className="text-muted-foreground">
                  Prend le relais côté serveur si une chaîne bloque la lecture directe dans le navigateur.
                </span>
              </span>
            </label>
          </div>

          <div className="md:col-span-2 flex justify-end pt-2">
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              <Save className="size-4" />
              <span>{saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer la TV'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
