import React, { useEffect, useMemo, useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ThemedSelect } from './ThemedSelect';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Database,
  Eye,
  EyeOff,
  Film,
  Globe,
  LayoutGrid,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { getContentTypeLabel } from '../shared/types';
import type {
  CatalogueFilters,
  ContentItemType,
  HomeCustomSection,
  HomeSectionApiConfig,
  HomeSectionApiTestResult,
  HomeSectionSourceMode,
  Item,
  RankingEntry,
  TopWeekExcludedItem,
} from '../shared/types';
import { api } from '../lib/client';
import { useSiteConfig } from '../lib/siteConfig';

const MAX_ITEMS = 18;

function makeDefaultApiConfig(overrides?: Partial<HomeSectionApiConfig>): HomeSectionApiConfig {
  return {
    endpointUrl: '/api/last_serie.php?short=asc',
    itemsPath: 'items',
    idField: 'id,serie_id',
    titleField: 'titre_full,titre',
    posterField: 'poster',
    itemTypeField: 'item_type,url',
    defaultItemType: 'serie',
    qualityField: 'qualite',
    langField: 'langue',
    genreField: 'genre',
    yearField: 'annee',
    seasonField: 'saison',
    tmdbIdField: 'tmdbId',
    episodeField: 'dernier_episode',
    totalEpisodesField: 'total_episodes',
    maxItems: MAX_ITEMS,
    ...overrides,
  };
}

interface SectionDraft {
  id: string;
  title: string;
  description: string;
  viewAllLabel: string;
  viewAllPath: string;
  enabled: boolean;
  order: number;
  sourceMode: HomeSectionSourceMode;
  apiConfig: HomeSectionApiConfig;
  items: Item[];
  excludedItems: TopWeekExcludedItem[];
  isBuiltin?: boolean;
}

function makeEmptySectionDraft(nextOrder = 60): SectionDraft {
  return {
    id: '',
    title: '',
    description: '',
    viewAllLabel: '',
    viewAllPath: '',
    enabled: true,
    order: nextOrder,
    sourceMode: 'manual',
    apiConfig: makeDefaultApiConfig(),
    items: [],
    excludedItems: [],
  };
}

function sectionToDraft(section: HomeCustomSection): SectionDraft {
  const mode: HomeSectionSourceMode =
    section.sourceMode === 'top_week'
      ? 'top_week'
      : section.sourceMode === 'api'
        ? 'api'
        : 'manual';
  return {
    id: section.id,
    title: section.title,
    description: section.description,
    viewAllLabel: section.viewAllLabel ?? '',
    viewAllPath: section.viewAllPath ?? '',
    enabled: section.enabled,
    order: section.order,
    sourceMode: mode,
    apiConfig: makeDefaultApiConfig(section.apiConfig),
    items: section.items.slice(0, MAX_ITEMS),
    excludedItems: section.excludedItems ? [...section.excludedItems] : [],
    isBuiltin: section.isBuiltin,
  };
}

function sanitizePosterUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\/(?!\/)[a-zA-Z0-9/._-]+$/.test(trimmed)) return trimmed;
  return null;
}

export function AdminHomeSectionsTab() {
  const queryClient = useQueryClient();
  const { showTopWeekPlays = true } = useSiteConfig();

  const toggleTopWeekPlaysMutation = useMutation({
    mutationFn: (nextVisible: boolean) =>
      api.adminSaveSiteConfig({ showTopWeekPlays: nextVisible }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['site-config'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      toast.success(
        res.site.showTopWeekPlays !== false
          ? 'Nombre de vues affiché sur le Top 10'
          : 'Nombre de vues masqué sur le Top 10'
      );
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Mise à jour impossible'),
  });

  const sectionsQuery = useQuery({
    queryKey: ['admin-home-sections'],
    queryFn: () => api.adminHomeSections(),
  });

  const genresQuery = useQuery({
    queryKey: ['catalogue-genres'],
    queryFn: () => api.genres(),
    staleTime: 300_000,
  });

  const sections = sectionsQuery.data?.sections ?? [];
  const maxItems = sectionsQuery.data?.maxItems ?? MAX_ITEMS;
  const builtinDeleted = Boolean(sectionsQuery.data?.builtinLastSeriesDeleted);
  const builtinTopWeekDeleted = Boolean(sectionsQuery.data?.builtinTopWeekDeleted);
  const topWeekPreview: RankingEntry[] = sectionsQuery.data?.topWeekPreview ?? [];

  const [draft, setDraft] = useState<SectionDraft>(() => makeEmptySectionDraft(60));
  const [apiTestResult, setApiTestResult] = useState<HomeSectionApiTestResult | null>(null);

  // Catalogue picker filters (used in manual mode)
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pickerType, setPickerType] = useState<string>('all');
  const [pickerGenre, setPickerGenre] = useState<string>('');
  const [pickerSort, setPickerSort] = useState<CatalogueFilters['sort']>('recent');
  const [pickerPage, setPickerPage] = useState<number>(1);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const clean = searchInput.trim();
      if (clean !== debouncedSearch) {
        setDebouncedSearch(clean);
        setPickerPage(1);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput, debouncedSearch]);

  const pickerFilters: CatalogueFilters = useMemo(
    () => ({
      q: debouncedSearch,
      type: pickerType,
      genre: pickerGenre,
      year: '',
      lang: '',
      sort: pickerSort,
      page: pickerPage,
    }),
    [debouncedSearch, pickerType, pickerGenre, pickerSort, pickerPage]
  );

  const pickerQuery = useQuery({
    queryKey: ['admin-home-picker', pickerFilters],
    queryFn: () => api.catalogue(pickerFilters),
    placeholderData: keepPreviousData,
    enabled: draft.sourceMode === 'manual',
    staleTime: 60_000,
  });

  const selectedKeySet = useMemo(
    () => new Set(draft.items.map((it) => `${it.item_type}:${it.id}`)),
    [draft.items]
  );

  const nextDefaultOrder = useMemo(() => {
    const maxOrder = sections.reduce((max, s) => Math.max(max, s.order), 0);
    return maxOrder + 10;
  }, [sections]);

  const saveMutation = useMutation({
    mutationFn: () =>
      api.adminSaveHomeSection({
        ...(draft.id ? { id: draft.id } : {}),
        title: draft.title.trim(),
        description: draft.description.trim(),
        viewAllLabel: draft.viewAllLabel.trim(),
        viewAllPath: draft.viewAllPath.trim(),
        enabled: draft.enabled,
        order: draft.order,
        sourceMode: draft.sourceMode,
        ...(draft.sourceMode === 'api' ? { apiConfig: draft.apiConfig } : {}),
        ...(draft.sourceMode === 'top_week' ? { excludedItems: draft.excludedItems } : {}),
        items: draft.sourceMode === 'manual' ? draft.items : [],
      }),
    onSuccess: (res) => {
      setDraft(sectionToDraft(res.section));
      setApiTestResult(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-home-sections'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      toast.success(`Section « ${res.section.title} » enregistrée`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Enregistrement impossible');
    },
  });

  const saveTopWeekExclusionsMutation = useMutation({
    mutationFn: (payload: { nextExcluded: TopWeekExcludedItem[]; successMessage: string }) => {
      const cleanTitle = draft.title.trim();
      return api.adminSaveHomeSection({
        id: draft.id || 'builtin_top_week',
        title: cleanTitle.length >= 2 ? cleanTitle : 'Top de la semaine',
        description: draft.description.trim(),
        viewAllLabel: draft.viewAllLabel.trim(),
        viewAllPath: draft.viewAllPath.trim(),
        enabled: draft.enabled,
        order: draft.order,
        sourceMode: 'top_week',
        items: [],
        excludedItems: payload.nextExcluded,
      });
    },
    onSuccess: (res, vars) => {
      setDraft(sectionToDraft(res.section));
      void queryClient.invalidateQueries({ queryKey: ['admin-home-sections'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      toast.success(vars.successMessage);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Mise à jour impossible');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.adminDeleteHomeSection(id),
    onSuccess: () => {
      setDraft(makeEmptySectionDraft(nextDefaultOrder));
      setApiTestResult(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-home-sections'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      toast.success('Section supprimée');
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Suppression impossible');
    },
  });

  const restoreBuiltinMutation = useMutation({
    mutationFn: (target: 'last_series' | 'top_week') =>
      api.adminRestoreBuiltinHomeSection(target),
    onSuccess: (res) => {
      setDraft(sectionToDraft(res.section));
      setApiTestResult(null);
      void queryClient.invalidateQueries({ queryKey: ['admin-home-sections'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      toast.success(`Section « ${res.section.title} » restaurée`);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Restauration impossible');
    },
  });

  const testApiMutation = useMutation({
    mutationFn: () => api.adminTestHomeSectionApi(draft.apiConfig),
    onSuccess: (res) => {
      setApiTestResult(res);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : "Impossible de tester l'API";
      setApiTestResult({
        ok: false,
        statusCode: 0,
        count: 0,
        totalRaw: 0,
        items: [],
        message: msg,
      });
      toast.error(msg);
    },
  });

  function handleSelectSection(section: HomeCustomSection) {
    setDraft(sectionToDraft(section));
    setApiTestResult(null);
  }

  function handleNewSection() {
    setDraft(makeEmptySectionDraft(nextDefaultOrder));
    setApiTestResult(null);
  }

  function applyApiPreset(preset: 'last_serie' | 'last_anime' | 'last_film') {
    setApiTestResult(null);
    if (preset === 'last_anime') {
      setDraft((d) => ({
        ...d,
        title: d.title.trim() ? d.title : 'Last Manga',
        description: d.description.trim() ? d.description : 'Derniers animés ajoutés',
        viewAllLabel: d.viewAllLabel.trim() ? d.viewAllLabel : 'Tous les animés →',
        viewAllPath: d.viewAllPath.trim() ? d.viewAllPath : '/catalogue?type=anime',
        sourceMode: 'api',
        apiConfig: makeDefaultApiConfig({
          endpointUrl: 'https://streamwall.behoririka.mg/api/last_anime.php',
          defaultItemType: 'anime',
          itemTypeField: 'item_type,url',
        }),
      }));
      return;
    }
    if (preset === 'last_film') {
      setDraft((d) => ({
        ...d,
        title: d.title.trim() ? d.title : 'Derniers films API',
        description: d.description.trim() ? d.description : 'Flux films dynamique',
        viewAllLabel: d.viewAllLabel.trim() ? d.viewAllLabel : 'Tous les films →',
        viewAllPath: d.viewAllPath.trim() ? d.viewAllPath : '/catalogue?type=film',
        sourceMode: 'api',
        apiConfig: makeDefaultApiConfig({
          endpointUrl: '/api/catalogue.php?categorie=film&tri=recent&limit=18',
          itemsPath: 'items,data',
          defaultItemType: 'film',
          itemTypeField: 'item_type,type,url',
        }),
      }));
      return;
    }
    setDraft((d) => ({
      ...d,
      title: d.title.trim() ? d.title : 'Dernières séries',
      description: d.description.trim() ? d.description : 'Derniers épisodes',
      viewAllLabel: d.viewAllLabel.trim() ? d.viewAllLabel : 'Toutes les séries →',
      viewAllPath: d.viewAllPath.trim() ? d.viewAllPath : '/catalogue?type=serie',
      sourceMode: 'api',
      apiConfig: makeDefaultApiConfig(),
    }));
  }

  function updateApiField<K extends keyof HomeSectionApiConfig>(
    key: K,
    value: HomeSectionApiConfig[K]
  ) {
    setDraft((d) => ({
      ...d,
      apiConfig: {
        ...d.apiConfig,
        [key]: value,
      },
    }));
  }

  function togglePickItem(item: Item) {
    const key = `${item.item_type}:${item.id}`;
    setDraft((prev) => {
      const exists = prev.items.some((x) => `${x.item_type}:${x.id}` === key);
      if (exists) {
        return {
          ...prev,
          items: prev.items.filter((x) => `${x.item_type}:${x.id}` !== key),
        };
      }
      if (prev.items.length >= maxItems) {
        toast.error(`Maximum ${maxItems} titres par section.`);
        return prev;
      }
      return {
        ...prev,
        items: [...prev.items, item],
      };
    });
  }

  function moveItem(idx: number, delta: -1 | 1) {
    const target = idx + delta;
    setDraft((prev) => {
      if (target < 0 || target >= prev.items.length) return prev;
      const next = [...prev.items];
      const [moved] = next.splice(idx, 1);
      if (!moved) return prev;
      next.splice(target, 0, moved);
      return { ...prev, items: next };
    });
  }

  function removeItemAt(idx: number) {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.filter((_, i) => i !== idx),
    }));
  }

  const pickerItems = pickerQuery.data?.items ?? [];
  const pickerGenres = genresQuery.data?.genres ?? [];
  const atLimit = draft.items.length >= maxItems;

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Column: Existing Home Sections */}
      <aside className="lg:col-span-4 space-y-4">
        <div className="rounded-xl border border-border bg-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-foreground">
              Sections Accueil ({sections.length})
            </h2>
            <button
              type="button"
              onClick={handleNewSection}
              className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Plus className="size-3.5" />
              <span>Nouvelle</span>
            </button>
          </div>

          <p className="text-xs text-muted-foreground">
            Gérez chaque section de l’accueil (y compris{' '}
            <strong className="font-semibold text-foreground">Dernières séries</strong> et{' '}
            <strong className="font-semibold text-foreground">Top de la semaine</strong>) en mode{' '}
            <strong className="font-semibold text-foreground">Sélection manuelle</strong>,{' '}
            <strong className="font-semibold text-foreground">API dynamique</strong> ou{' '}
            <strong className="font-semibold text-foreground">Top 10 auto</strong>.
          </p>

          {(builtinDeleted || builtinTopWeekDeleted) && (
            <div className="space-y-2">
              {builtinDeleted && (
                <button
                  type="button"
                  disabled={restoreBuiltinMutation.isPending}
                  onClick={() => restoreBuiltinMutation.mutate('last_series')}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5 text-primary" />
                  <span>Restaurer « Dernières séries »</span>
                </button>
              )}
              {builtinTopWeekDeleted && (
                <button
                  type="button"
                  disabled={restoreBuiltinMutation.isPending}
                  onClick={() => restoreBuiltinMutation.mutate('top_week')}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-50"
                >
                  <RotateCcw className="size-3.5 text-primary" />
                  <span>Restaurer « Top de la semaine »</span>
                </button>
              )}
            </div>
          )}

          {sections.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Aucune section configurée. Utilisez le formulaire à droite pour créer une section manuelle ou connectée à une API.
            </div>
          ) : (
            <ul className="space-y-2">
              {sections.map((sec) => {
                const isSelected = draft.id === sec.id;
                const isApi = sec.sourceMode === 'api';
                const isTopWeek = sec.sourceMode === 'top_week';
                const hiddenCount = sec.excludedItems?.length ?? 0;
                return (
                  <li key={sec.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectSection(sec)}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        isSelected
                          ? 'border-primary bg-primary/10'
                          : 'border-border bg-background hover:bg-accent/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-sm text-foreground">
                          {sec.title}
                        </span>
                        <span
                          className={`shrink-0 text-[11px] font-semibold ${
                            sec.enabled ? 'text-emerald-400' : 'text-muted-foreground'
                          }`}
                        >
                          {sec.enabled ? 'Visible' : 'Masquée'}
                        </span>
                      </div>
                      {sec.description && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                          {sec.description}
                        </p>
                      )}
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>
                          {isTopWeek ? 'Top 10 auto' : isApi ? 'API' : 'Manuel'} · Ordre #{sec.order}
                        </span>
                        <span>
                          {isTopWeek
                            ? hiddenCount > 0
                              ? `${hiddenCount} masqué${hiddenCount > 1 ? 's' : ''}`
                              : 'Auto · 10 titres'
                            : isApi
                              ? `Max ${sec.apiConfig?.maxItems ?? maxItems}`
                              : `${sec.items.length} / ${maxItems} titres`}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Right Column: Section Editor + Source Mode (Manual OR API OR Top 10) */}
      <section className="lg:col-span-8 space-y-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.title.trim().length < 2) {
              toast.error('Saisissez un titre d’au moins 2 caractères.');
              return;
            }
            if (draft.sourceMode === 'api' && !draft.apiConfig.endpointUrl.trim()) {
              toast.error('Saisissez une URL d’endpoint API.');
              return;
            }
            saveMutation.mutate();
          }}
          className="rounded-xl border border-border bg-card p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <div className="flex items-center gap-2.5 min-w-0">
              <LayoutGrid className="size-5 shrink-0 text-primary" />
              <div className="min-w-0">
                <h2 className="truncate font-display text-xl font-semibold text-foreground">
                  {draft.id ? `Éditer : ${draft.title || 'Section'}` : 'Nouvelle section d’accueil'}
                </h2>
                <p className="text-xs text-muted-foreground">
                  {draft.sourceMode === 'top_week'
                    ? 'Classement automatique des 10 titres les plus lancés cette semaine. Masquez un titre pour promouvoir le suivant.'
                    : draft.sourceMode === 'api'
                      ? 'Alimentée automatiquement depuis votre endpoint JSON.'
                      : 'Affichée sur la page d’accueil dès qu’elle contient au moins 1 titre.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {draft.id && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const saved = sections.find((s) => s.id === draft.id);
                      if (saved) {
                        setDraft(sectionToDraft(saved));
                        setApiTestResult(null);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-muted-foreground hover:text-foreground whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Annuler modifs</span>
                  </button>
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => deleteMutation.mutate(draft.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-destructive hover:bg-destructive/10 whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="size-3.5" />
                    <span>Supprimer</span>
                  </button>
                </>
              )}
              <button
                type="submit"
                disabled={saveMutation.isPending || draft.title.trim().length < 2}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Save className="size-3.5" />
                <span>{saveMutation.isPending ? 'Enregistrement…' : 'Enregistrer'}</span>
              </button>
            </div>
          </div>

          {/* General Metadata */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-xs sm:col-span-2">
              <span className="mb-1 block font-medium text-foreground">Titre de la section</span>
              <input
                required
                maxLength={120}
                value={draft.title}
                onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))}
                placeholder="Ex : Dernières séries, Last Manga, Top 10 horreur"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block text-xs sm:col-span-2">
              <span className="mb-1 block font-medium text-foreground">
                Description (optionnel)
              </span>
              <textarea
                rows={2}
                maxLength={300}
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                placeholder="Ex : Derniers épisodes disponibles ou sélection personnalisée."
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-foreground">
                Libellé lien « Voir tout » (optionnel)
              </span>
              <input
                maxLength={60}
                value={draft.viewAllLabel}
                onChange={(e) => setDraft((d) => ({ ...d, viewAllLabel: e.target.value }))}
                placeholder="Ex : Tous les animés →"
                className="h-9 w-full rounded-lg border border-input bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-foreground">
                Chemin lien « Voir tout » (optionnel)
              </span>
              <input
                maxLength={200}
                value={draft.viewAllPath}
                onChange={(e) => setDraft((d) => ({ ...d, viewAllPath: e.target.value }))}
                placeholder="Ex : /catalogue?type=anime"
                className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-foreground">Ordre d’affichage</span>
              <input
                type="number"
                min={0}
                max={9999}
                value={draft.order}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    order: Math.max(0, Math.min(9999, Number(e.target.value) || 0)),
                  }))
                }
                className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-sm text-foreground tabular-nums focus:border-primary focus:outline-none"
              />
            </label>

            <div className="flex items-end">
              <label className="inline-flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  checked={draft.enabled}
                  onChange={(e) => setDraft((d) => ({ ...d, enabled: e.target.checked }))}
                  className="accent-primary"
                />
                <span>Afficher sur la page d’accueil</span>
              </label>
            </div>
          </div>

          {/* Source Mode Switcher (hidden for built-in Top de la semaine) */}
          {draft.sourceMode !== 'top_week' && (
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    Source du contenu
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Choisissez entre une sélection manuelle depuis le catalogue ou un endpoint API JSON.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-background p-1">
                  <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, sourceMode: 'manual' }))}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      draft.sourceMode === 'manual'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Database className="size-3.5" />
                    <span>Sélection manuelle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, sourceMode: 'api' }))}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      draft.sourceMode === 'api'
                        ? 'bg-primary text-primary-foreground'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Globe className="size-3.5" />
                    <span>API dynamique</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* MODE 0: TOP DE LA SEMAINE (TOP 10 AUTO + EXCLUSIONS) */}
          {draft.sourceMode === 'top_week' ? (
            <div className="space-y-5 border-t border-border pt-4">
              {/* Toggle compteur de vues */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background p-3.5">
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-foreground">
                    Afficher le nombre de vues (plays) sur le Top 10
                  </h3>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    Contrôle l’affichage du compteur de lectures sous chaque affiche du classement sur l’accueil.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showTopWeekPlays}
                  disabled={toggleTopWeekPlaysMutation.isPending}
                  onClick={() => toggleTopWeekPlaysMutation.mutate(!showTopWeekPlays)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    showTopWeekPlays
                      ? 'border-primary/60 bg-primary/15 text-primary hover:bg-primary/25'
                      : 'border-border bg-card text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {showTopWeekPlays ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                  <span>{showTopWeekPlays ? 'Vues affichées' : 'Vues masquées'}</span>
                </button>
              </div>

              {/* Aperçu en direct du Top 10 */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      Aperçu du Top 10 actuel ({topWeekPreview.length} / 10)
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Cliquez sur « Masquer » pour retirer un titre populaire du Top 10 : le titre suivant prend automatiquement sa place.
                    </p>
                  </div>
                </div>

                {topWeekPreview.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                    Aucun titre éligible dans le Top 10 pour le moment.
                  </div>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {topWeekPreview.map((entry, idx) => {
                      const poster = sanitizePosterUrl(entry.item.poster);
                      const isPending = saveTopWeekExclusionsMutation.isPending;
                      return (
                        <div
                          key={`preview-${entry.item.item_type}:${entry.item.id}`}
                          className="flex items-center gap-3 rounded-lg border border-border bg-background p-2.5"
                        >
                          <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-md bg-primary/15 font-display text-xs font-bold text-primary tabular-nums">
                            #{idx + 1}
                          </span>
                          <div className="relative h-12 w-8 shrink-0 overflow-hidden rounded border border-border bg-card">
                            {poster ? (
                              <img
                                src={poster}
                                alt={entry.item.titre}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="grid h-full w-full place-items-center">
                                <Film className="size-3.5 text-primary/60" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {entry.item.titre}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-muted-foreground tabular-nums">
                              {getContentTypeLabel(entry.item.item_type)} ·{' '}
                              {(Number(entry.plays) || 0).toLocaleString('fr-FR')}{' '}
                              {(Number(entry.plays) || 0) > 1 ? 'plays' : 'play'}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => {
                              const key = `${entry.item.item_type}:${entry.item.id}`;
                              if (
                                draft.excludedItems.some(
                                  (ex) => `${ex.item_type}:${ex.id}` === key
                                )
                              ) {
                                return;
                              }
                              const nextExcluded: TopWeekExcludedItem[] = [
                                ...draft.excludedItems,
                                {
                                  item_type: entry.item.item_type,
                                  id: entry.item.id,
                                  titre: entry.item.titre,
                                  poster: entry.item.poster ?? null,
                                },
                              ];
                              saveTopWeekExclusionsMutation.mutate({
                                nextExcluded,
                                successMessage: `« ${entry.item.titre} » masqué du Top 10`,
                              });
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                          >
                            <EyeOff className="size-3.5" />
                            <span>Masquer</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Liste des titres masqués du Top 10 */}
              <div className="space-y-3 border-t border-border pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                      Titres masqués du Top 10 ({draft.excludedItems.length})
                    </h3>
                    <p className="text-[11px] text-muted-foreground">
                      Ces films ou séries sont exclus du classement Top 10 sur la page d’accueil.
                    </p>
                  </div>
                  {draft.excludedItems.length > 1 && (
                    <button
                      type="button"
                      disabled={saveTopWeekExclusionsMutation.isPending}
                      onClick={() =>
                        saveTopWeekExclusionsMutation.mutate({
                          nextExcluded: [],
                          successMessage: 'Tous les titres ont été réaffichés dans le Top 10',
                        })
                      }
                      className="text-xs font-medium text-muted-foreground hover:text-primary disabled:opacity-50"
                    >
                      Tout réafficher
                    </button>
                  )}
                </div>

                {draft.excludedItems.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                    Aucun titre masqué. Tous les titres les plus lancés peuvent apparaître dans le Top 10.
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {draft.excludedItems.map((ex) => {
                      const poster = sanitizePosterUrl(ex.poster);
                      return (
                        <div
                          key={`excl-${ex.item_type}:${ex.id}`}
                          className="flex items-center gap-3 rounded-lg border border-border bg-background/70 p-2.5"
                        >
                          <div className="relative h-10 w-7 shrink-0 overflow-hidden rounded border border-border bg-card">
                            {poster ? (
                              <img
                                src={poster}
                                alt={ex.titre}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover opacity-75"
                              />
                            ) : (
                              <div className="grid h-full w-full place-items-center">
                                <Film className="size-3.5 text-muted-foreground" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {ex.titre}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {getContentTypeLabel(ex.item_type)} · Masqué
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={saveTopWeekExclusionsMutation.isPending}
                            onClick={() => {
                              const key = `${ex.item_type}:${ex.id}`;
                              const nextExcluded = draft.excludedItems.filter(
                                (item) => `${item.item_type}:${item.id}` !== key
                              );
                              saveTopWeekExclusionsMutation.mutate({
                                nextExcluded,
                                successMessage: `« ${ex.titre} » réintégré au Top 10`,
                              });
                            }}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[11px] font-medium text-foreground transition-colors hover:border-primary/60 hover:text-primary disabled:opacity-50"
                          >
                            <RotateCcw className="size-3" />
                            <span>Réafficher</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : draft.sourceMode === 'api' ? (
            <div className="space-y-4 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Modèles rapides :
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyApiPreset('last_serie')}
                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/60 hover:text-primary whitespace-nowrap shrink-0"
                  >
                    Modèle Dernières séries
                  </button>
                  <button
                    type="button"
                    onClick={() => applyApiPreset('last_anime')}
                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/60 hover:text-primary whitespace-nowrap shrink-0"
                  >
                    Modèle Last Manga / Anime
                  </button>
                  <button
                    type="button"
                    onClick={() => applyApiPreset('last_film')}
                    className="rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground hover:border-primary/60 hover:text-primary whitespace-nowrap shrink-0"
                  >
                    Modèle Films récents
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-12">
                <label className="block text-xs sm:col-span-9">
                  <span className="mb-1 block font-medium text-foreground">
                    Endpoint API (URL complète HTTPS ou chemin relatif /api/...)
                  </span>
                  <input
                    required
                    maxLength={500}
                    value={draft.apiConfig.endpointUrl}
                    onChange={(e) => updateApiField('endpointUrl', e.target.value)}
                    placeholder="https://streamwall.behoririka.mg/api/last_anime.php"
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </label>

                <div className="flex items-end sm:col-span-3">
                  <button
                    type="button"
                    disabled={
                      testApiMutation.isPending || !draft.apiConfig.endpointUrl.trim()
                    }
                    onClick={() => testApiMutation.mutate()}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-primary/50 bg-primary/10 px-3 text-xs font-semibold text-primary hover:bg-primary/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Play className="size-3.5" />
                    <span>{testApiMutation.isPending ? 'Test…' : "Tester l'API"}</span>
                  </button>
                </div>

                <label className="block text-xs sm:col-span-4">
                  <span className="mb-1 block font-medium text-foreground">
                    Chemin tableau JSON
                  </span>
                  <input
                    maxLength={160}
                    value={draft.apiConfig.itemsPath}
                    onChange={(e) => updateApiField('itemsPath', e.target.value)}
                    placeholder="items"
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </label>

                <div className="text-xs sm:col-span-4">
                  <span className="mb-1 block font-medium text-foreground">
                    Type par défaut
                  </span>
                  <ThemedSelect
                    ariaLabel="Type par défaut"
                    size="sm"
                    surface="background"
                    className="w-full"
                    value={draft.apiConfig.defaultItemType}
                    onChange={(val) =>
                      updateApiField('defaultItemType', val as ContentItemType)
                    }
                    options={[
                      { value: 'serie', label: 'Série' },
                      { value: 'anime', label: 'Anime / Manga' },
                      { value: 'film', label: 'Film' },
                      { value: 'pinoy', label: 'Pinoy' },
                    ]}
                  />
                </div>

                <label className="block text-xs sm:col-span-4">
                  <span className="mb-1 block font-medium text-foreground">
                    Max éléments (1–{maxItems})
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={maxItems}
                    value={draft.apiConfig.maxItems}
                    onChange={(e) =>
                      updateApiField(
                        'maxItems',
                        Math.max(1, Math.min(maxItems, Number(e.target.value) || maxItems))
                      )
                    }
                    className="h-9 w-full rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground tabular-nums focus:border-primary focus:outline-none"
                  />
                </label>
              </div>

              {/* Field Mapping Inputs */}
              <div className="space-y-3 border-t border-border pt-4">
                <div>
                  <h4 className="text-xs font-semibold text-foreground">
                    Mapping des champs JSON
                  </h4>
                  <p className="text-[11px] text-muted-foreground">
                    Séparez plusieurs clés par une virgule pour définir un ordre de priorité (ex :{' '}
                    <code className="font-mono text-foreground">titre_full,titre</code>).
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ ID *
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.idField}
                      onChange={(e) => updateApiField('idField', e.target.value)}
                      placeholder="id,serie_id"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Titre *
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.titleField}
                      onChange={(e) => updateApiField('titleField', e.target.value)}
                      placeholder="titre_full,titre"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Affiche (Poster)
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.posterField}
                      onChange={(e) => updateApiField('posterField', e.target.value)}
                      placeholder="poster"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Type / URL
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.itemTypeField}
                      onChange={(e) => updateApiField('itemTypeField', e.target.value)}
                      placeholder="item_type,url"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Langue
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.langField}
                      onChange={(e) => updateApiField('langField', e.target.value)}
                      placeholder="langue"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Qualité
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.qualityField}
                      onChange={(e) => updateApiField('qualityField', e.target.value)}
                      placeholder="qualite"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Genre
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.genreField}
                      onChange={(e) => updateApiField('genreField', e.target.value)}
                      placeholder="genre"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Année
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.yearField}
                      onChange={(e) => updateApiField('yearField', e.target.value)}
                      placeholder="annee"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Saison
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.seasonField}
                      onChange={(e) => updateApiField('seasonField', e.target.value)}
                      placeholder="saison"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ TMDB ID
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.tmdbIdField}
                      onChange={(e) => updateApiField('tmdbIdField', e.target.value)}
                      placeholder="tmdbId"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Dernier épisode
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.episodeField}
                      onChange={(e) => updateApiField('episodeField', e.target.value)}
                      placeholder="dernier_episode"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>

                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">
                      Champ Total épisodes
                    </span>
                    <input
                      maxLength={160}
                      value={draft.apiConfig.totalEpisodesField}
                      onChange={(e) => updateApiField('totalEpisodesField', e.target.value)}
                      placeholder="total_episodes"
                      className="h-8 w-full rounded-lg border border-input bg-background px-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>
              </div>

              {/* Live Test Result Preview */}
              {apiTestResult && (
                <div className="space-y-3 border-t border-border pt-4">
                  <div
                    className={`rounded-lg border px-3 py-2 text-xs font-medium ${
                      apiTestResult.ok
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : 'border-destructive/40 bg-destructive/10 text-destructive'
                    }`}
                  >
                    {apiTestResult.message}
                  </div>

                  {apiTestResult.items.length > 0 && (
                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">
                      {apiTestResult.items.slice(0, 6).map((item) => {
                        const poster = sanitizePosterUrl(item.poster);
                        return (
                          <div
                            key={`prev-${item.item_type}:${item.id}`}
                            className="overflow-hidden rounded-lg border border-border bg-background"
                          >
                            <div className="relative aspect-[2/3] w-full bg-card">
                              {poster ? (
                                <img
                                  src={poster}
                                  alt={item.titre}
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="grid h-full w-full place-items-center">
                                  <Film className="size-5 text-primary/60" />
                                </div>
                              )}
                            </div>
                            <div className="p-2">
                              <p className="line-clamp-1 text-[11px] font-semibold text-foreground">
                                {item.titre}
                              </p>
                              <p className="mt-0.5 truncate text-[10px] text-muted-foreground tabular-nums">
                                {getContentTypeLabel(item.item_type)}
                                {item.langue ? ` · ${item.langue}` : ''}
                              </p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* MODE 2: SELECTION MANUELLE (Selected items strip) */
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                    Titres sélectionnés ({draft.items.length} / {maxItems})
                  </h3>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    Cliquez sur les flèches pour réorganiser l’ordre d’apparition sur l’accueil.
                  </p>
                </div>
                {draft.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, items: [] }))}
                    className="text-xs font-medium text-muted-foreground hover:text-destructive"
                  >
                    Tout retirer
                  </button>
                )}
              </div>

              {atLimit && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-medium text-amber-400">
                  Limite atteinte : {maxItems} titres maximum par section. Retirez un titre pour en ajouter un autre.
                </div>
              )}

              {draft.items.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-5 text-center text-xs text-muted-foreground">
                  Aucun titre sélectionné pour l’instant. Choisissez jusqu’à {maxItems} films, séries ou animés depuis le catalogue ci-dessous.
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-6">
                  {draft.items.map((item, idx) => {
                    const poster = sanitizePosterUrl(item.poster);
                    return (
                      <div
                        key={`sel-${item.item_type}:${item.id}`}
                        className="flex flex-col rounded-lg border border-border bg-background overflow-hidden"
                      >
                        <div className="relative aspect-[2/3] w-full bg-card overflow-hidden">
                          {poster ? (
                            <img
                              src={poster}
                              alt={item.titre}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <div className="grid h-full w-full place-items-center p-2 text-center">
                              <Film className="size-5 text-primary/60" />
                            </div>
                          )}
                          <span className="absolute left-1.5 top-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeItemAt(idx)}
                            aria-label={`Retirer ${item.titre}`}
                            className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded bg-black/80 text-white hover:bg-destructive"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                        <div className="p-2 space-y-1.5 flex-1 flex flex-col justify-between">
                          <div>
                            <p className="line-clamp-1 text-[11px] font-semibold text-foreground">
                              {item.titre}
                            </p>
                            <p className="text-[10px] text-muted-foreground tabular-nums">
                              {getContentTypeLabel(item.item_type)}
                              {item.annee ? ` · ${item.annee}` : ''}
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-1 pt-1 border-t border-border">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveItem(idx, -1)}
                              aria-label="Déplacer à gauche"
                              className="grid size-6 place-items-center rounded border border-border text-muted-foreground hover:text-foreground disabled:opacity-30"
                            >
                              <ArrowLeft className="size-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draft.items.length - 1}
                              onClick={() => moveItem(idx, 1)}
                              aria-label="Déplacer à droite"
                              className="grid size-6 place-items-center rounded border border-border text-muted-foreground hover:text-foreground disabled:opacity-30"
                            >
                              <ArrowRight className="size-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </form>

        {/* Catalogue Picker (Only shown in Manual mode) */}
        {draft.sourceMode === 'manual' && (
          <div className="rounded-xl border border-border bg-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-foreground">
                  Sélectionner depuis le catalogue
                </h3>
                <p className="text-xs text-muted-foreground">
                  Cliquez sur une affiche pour l’ajouter ou la retirer de votre section ({draft.items.length}/{maxItems}).
                </p>
              </div>
              {pickerQuery.data && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {pickerQuery.data.total.toLocaleString('fr-FR')} titres disponibles
                </span>
              )}
            </div>

            {/* Search & Filters */}
            <div className="grid gap-2.5 sm:grid-cols-12">
              <div className="relative sm:col-span-5">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Rechercher un film, une série…"
                  className="h-9 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <ThemedSelect
                ariaLabel="Type de contenu"
                size="sm"
                surface="background"
                className="w-full sm:col-span-2"
                value={pickerType}
                onChange={(val) => {
                  setPickerType(val);
                  setPickerPage(1);
                }}
                options={[
                  { value: 'all', label: 'Tous types' },
                  { value: 'film', label: 'Films' },
                  { value: 'serie', label: 'Séries' },
                  { value: 'anime', label: 'Animes' },
                ]}
              />

              <ThemedSelect
                ariaLabel="Genre"
                size="sm"
                surface="background"
                className="w-full sm:col-span-3"
                value={pickerGenre}
                onChange={(val) => {
                  setPickerGenre(val);
                  setPickerPage(1);
                }}
                options={[
                  { value: '', label: 'Tous genres' },
                  ...pickerGenres.map((g) => ({ value: g, label: g })),
                ]}
              />

              <ThemedSelect
                ariaLabel="Trier"
                size="sm"
                surface="background"
                className="w-full sm:col-span-2"
                value={pickerSort}
                onChange={(val) => {
                  setPickerSort(val as CatalogueFilters['sort']);
                  setPickerPage(1);
                }}
                options={[
                  { value: 'recent', label: 'Récents' },
                  { value: 'pertinence', label: 'Pertinence' },
                  { value: 'annee_desc', label: 'Année ↓' },
                ]}
              />
            </div>

            {pickerQuery.isLoading && !pickerQuery.data ? (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-[2/3] animate-pulse rounded-lg border border-border bg-background"
                  />
                ))}
              </div>
            ) : pickerItems.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                Aucun titre trouvé pour ces critères.
              </div>
            ) : (
              <div
                className={`grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-6 transition-opacity ${
                  pickerQuery.isFetching ? 'opacity-65' : 'opacity-100'
                }`}
              >
                {pickerItems.map((item) => {
                  const key = `${item.item_type}:${item.id}`;
                  const isPicked = selectedKeySet.has(key);
                  const poster = sanitizePosterUrl(item.poster);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => togglePickItem(item)}
                      className={`group relative flex flex-col rounded-lg border text-left transition-colors overflow-hidden ${
                        isPicked
                          ? 'border-primary bg-primary/10 ring-1 ring-primary/40'
                          : 'border-border bg-background hover:border-primary/60'
                      }`}
                    >
                      <div className="relative aspect-[2/3] w-full bg-card overflow-hidden">
                        {poster ? (
                          <img
                            src={poster}
                            alt={item.titre}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="grid h-full w-full place-items-center p-2 text-center">
                            <Film className="size-5 text-primary/60" />
                          </div>
                        )}
                        {isPicked && (
                          <span className="absolute right-1.5 top-1.5 grid size-6 place-items-center rounded-md bg-primary text-primary-foreground shadow">
                            <Check className="size-3.5" />
                          </span>
                        )}
                      </div>
                      <div className="p-2">
                        <p className="line-clamp-1 text-[11px] font-semibold text-foreground">
                          {item.titre}
                        </p>
                        <p className="mt-0.5 truncate text-[10px] text-muted-foreground tabular-nums">
                          {getContentTypeLabel(item.item_type)}
                          {item.annee ? ` · ${item.annee}` : ''}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {pickerQuery.data && pickerQuery.data.pages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={pickerPage <= 1}
                  onClick={() => setPickerPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  Précédent
                </button>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Page {pickerQuery.data.page.toLocaleString('fr-FR')} /{' '}
                  {pickerQuery.data.pages.toLocaleString('fr-FR')}
                </span>
                <button
                  type="button"
                  disabled={pickerPage >= pickerQuery.data.pages}
                  onClick={() =>
                    setPickerPage((p) => Math.min(pickerQuery.data!.pages, p + 1))
                  }
                  className="rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  Suivant
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
