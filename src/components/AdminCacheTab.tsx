import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Database,
  HardDriveDownload,
  RefreshCw,
  Trash2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import type { CachePurgeScope } from '../shared/types';
import { api } from '../lib/client';
import { flushBrowserCachesAndQueries } from './CacheSyncManager';

export function AdminCacheTab() {
  const queryClient = useQueryClient();
  const [purgingScope, setPurgingScope] = useState<CachePurgeScope | null>(null);

  const cacheQuery = useQuery({
    queryKey: ['admin-cache'],
    queryFn: () => api.adminCacheStats(),
    refetchInterval: 30_000,
  });

  const purgeMutation = useMutation({
    mutationFn: async (vars: { scope: CachePurgeScope; reason?: string; reloadLocal?: boolean }) => {
      setPurgingScope(vars.scope);
      const res = await api.adminPurgeCache(vars.scope, vars.reason);
      await flushBrowserCachesAndQueries(queryClient, { reloadPage: vars.reloadLocal });
      return res;
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-cache'] });
      toast.success(
        `Cache vidé (${res.stats.version}) — tous les navigateurs et PWA recevront immédiatement les changements.`
      );
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Erreur lors de la purge du cache');
    },
    onSettled: () => {
      setPurgingScope(null);
    },
  });

  const stats = cacheQuery.data;

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
              <Zap className="size-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-semibold text-foreground">
                Gestion du cache & Mises à jour immédiates
              </h2>
              <p className="text-xs text-muted-foreground">
                Purgez les caches mémoire du serveur ainsi que le cache Service Worker / PWA des
                visiteurs sans déconnecter leurs comptes ni interrompre le site.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void cacheQuery.refetch()}
              disabled={cacheQuery.isFetching}
              className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`size-3.5 ${cacheQuery.isFetching ? 'animate-spin' : ''}`} />
              <span>Actualiser</span>
            </button>

            <button
              type="button"
              disabled={purgeMutation.isPending}
              onClick={() =>
                purgeMutation.mutate({
                  scope: 'all',
                  reason: 'Purge complète manuelle depuis la console admin',
                })
              }
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Trash2 className="size-3.5" />
              <span>
                {purgingScope === 'all'
                  ? 'Purge en cours…'
                  : 'Vider tout le cache (Serveur + PWA)'}
              </span>
            </button>
          </div>
        </div>

        {/* Metrics Strip */}
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-border bg-background/60 p-4">
            <p className="text-xs font-medium text-muted-foreground">Version active du cache</p>
            <p className="mt-1 font-mono text-xl font-bold text-primary tabular-nums">
              {stats?.version ?? '—'}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Chaque mise à jour incrémente cette version pour forcer la synchronisation.
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background/60 p-4">
            <p className="text-xs font-medium text-muted-foreground">Entrées en mémoire serveur</p>
            <p className="mt-1 font-mono text-xl font-bold text-foreground tabular-nums">
              {(stats?.totalEntries ?? 0).toLocaleString('fr-FR')}
            </p>
            <p className="mt-1 text-[11px] text-muted-foreground tabular-nums">
              {stats?.purgeCount ?? 0} purge(s) effectuée(s)
            </p>
          </div>

          <div className="rounded-lg border border-border bg-background/60 p-4">
            <p className="text-xs font-medium text-muted-foreground">Dernière purge</p>
            <p className="mt-1 font-mono text-sm font-semibold text-foreground tabular-nums">
              {stats?.lastPurgedAt
                ? new Date(stats.lastPurgedAt).toLocaleString('fr-FR', {
                    dateStyle: 'short',
                    timeStyle: 'medium',
                  })
                : 'Aucune purge manuelle'}
            </p>
            <p className="mt-1 truncate text-[11px] text-muted-foreground">
              {stats?.lastReason ?? 'Prêt'}
            </p>
          </div>
        </div>

        {/* Fast PWA & Browser Invalidation Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-400" />
            <div>
              <p className="text-xs font-semibold text-foreground">
                Propagation après déploiement ou modification du site
              </p>
              <p className="text-[11px] text-muted-foreground">
                Si vous venez de mettre à jour le site et qu’un navigateur affiche encore une
                ancienne version, déclenchez la mise à jour PWA / navigateurs sans vider la session.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={purgeMutation.isPending}
              onClick={() =>
                purgeMutation.mutate({
                  scope: 'client_only',
                  reason: 'Diffusion mise à jour PWA & navigateurs',
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50 whitespace-nowrap"
            >
              <HardDriveDownload className="size-3.5" />
              <span>
                {purgingScope === 'client_only'
                  ? 'Mise à jour…'
                  : 'Forcer mise à jour PWA visiteurs'}
              </span>
            </button>

            <button
              type="button"
              disabled={purgeMutation.isPending}
              onClick={() =>
                purgeMutation.mutate({
                  scope: 'all',
                  reason: 'Purge complète + rechargement admin',
                  reloadLocal: true,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className="size-3.5 text-primary" />
              <span>Tout vider & recharger la page</span>
            </button>
          </div>
        </div>
      </section>

      {/* Granular Cache Scopes Table */}
      <section className="rounded-xl border border-border bg-card p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Database className="size-4 text-primary" />
          <h3 className="font-display text-base font-semibold text-foreground">
            Détail par module de cache serveur
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="py-2.5 pr-4 font-medium">Module</th>
                <th className="py-2.5 px-4 font-medium">Contenu mis en cache</th>
                <th className="py-2.5 px-4 text-right font-medium">Entrées</th>
                <th className="py-2.5 pl-4 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(stats?.scopes ?? []).map((scope) => {
                const canPurgeScope = scope.key !== 'supabase';
                return (
                  <tr key={scope.key} className="hover:bg-accent/35 transition-colors">
                    <td className="py-3 pr-4 font-medium text-foreground whitespace-nowrap">
                      {scope.label}
                    </td>
                    <td className="py-3 px-4 text-xs text-muted-foreground">
                      {scope.description}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs font-semibold text-foreground tabular-nums">
                      {scope.entriesCount.toLocaleString('fr-FR')}
                    </td>
                    <td className="py-3 pl-4 text-right">
                      {canPurgeScope ? (
                        <button
                          type="button"
                          disabled={purgeMutation.isPending}
                          onClick={() =>
                            purgeMutation.mutate({
                              scope: scope.key as CachePurgeScope,
                              reason: `Purge ciblée : ${scope.label}`,
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:border-primary/60 hover:text-primary disabled:opacity-50 whitespace-nowrap"
                        >
                          <Trash2 className="size-3" />
                          <span>
                            {purgingScope === scope.key ? 'Purge…' : 'Vider'}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={purgeMutation.isPending}
                          onClick={() =>
                            purgeMutation.mutate({
                              scope: 'all',
                              reason: 'Purge profils & tous caches',
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50 whitespace-nowrap"
                        >
                          <Trash2 className="size-3" />
                          <span>Inclure (Tout vider)</span>
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!stats?.scopes?.length && (
                <tr>
                  <td colSpan={4} className="py-6 text-center text-xs text-muted-foreground">
                    Chargement des statistiques de cache…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
