import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Film,
  Flag,
  Loader2,
  Lock,
  MessageSquare,
  Search,
  Send,
  Sparkles,
  ThumbsUp,
  Tv,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { getContentDetailPath, getContentTypeLabel } from '../shared/types';
import type {
  BrokenReportRecord,
  BrokenReportStatus,
  ContentRequestStatus,
  ItemType,
  TmdbSearchSuggestion,
} from '../shared/types';
import { api, useAuth } from '../lib/client';
import { useDocumentTitle } from '../lib/siteConfig';

const VISITOR_KEY_STORAGE = 'tapenaka_req_visitor_key_v1';

function getRequestVisitorKey(): string {
  try {
    const existing = localStorage.getItem(VISITOR_KEY_STORAGE);
    if (existing) return existing;
    const created = `v_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
    localStorage.setItem(VISITOR_KEY_STORAGE, created);
    return created;
  } catch {
    return 'v_anon';
  }
}

const REQUEST_STATUS_META: Record<
  ContentRequestStatus,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pending: {
    label: 'En attente',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
    icon: Clock,
  },
  in_progress: {
    label: 'En cours d’ajout',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
    icon: Sparkles,
  },
  added: {
    label: 'Ajouté',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    icon: CheckCircle2,
  },
  rejected: {
    label: 'Non disponible',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
    icon: XCircle,
  },
};

const REPORT_STATUS_META: Record<
  BrokenReportStatus,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  pending: {
    label: 'En attente',
    badgeClass: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
    icon: Clock,
  },
  resolved: {
    label: 'Résolu',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
    icon: CheckCircle2,
  },
  rejected: {
    label: 'Fermé',
    badgeClass: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
    icon: XCircle,
  },
};

function MemberReportTicketCard({
  report,
  onReply,
  replying,
}: {
  report: BrokenReportRecord;
  onReply: (body: string) => Promise<void>;
  replying: boolean;
}) {
  const [open, setOpen] = useState(true);
  const [replyBody, setReplyBody] = useState('');
  const meta = REPORT_STATUS_META[report.status];
  const StatusIcon = meta.icon;
  const messages = report.messages ?? [];
  const messageCount = report.messageCount ?? messages.length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed) return;
    await onReply(trimmed);
    setReplyBody('');
  };

  return (
    <div className="rounded-xl border border-border bg-card p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={getContentDetailPath(report.itemType, report.itemId)}
              className="inline-flex items-center gap-1.5 font-display text-base font-semibold text-foreground hover:text-primary"
            >
              <span>{report.itemTitle}</span>
              <ExternalLink className="size-3.5 text-primary" />
            </Link>
            <span className="text-xs font-medium text-primary">
              {getContentTypeLabel(report.itemType)}
              {report.season && report.episode ? ` · S${report.season}·É${report.episode}` : ''}
            </span>
          </div>
          <p className="text-xs text-muted-foreground tabular-nums">
            Motif : <strong className="text-foreground">{report.reason}</strong> · Ouvert le{' '}
            {new Date(report.createdAt).toLocaleString('fr-FR', {
              dateStyle: 'short',
              timeStyle: 'short',
            })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${meta.badgeClass}`}
          >
            <StatusIcon className="size-3" />
            <span>{meta.label}</span>
          </span>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground hover:bg-accent"
          >
            <MessageSquare className="size-3.5 text-primary" />
            <span>Messages ({messageCount})</span>
            {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="space-y-3 rounded-xl border border-border bg-background/60 p-3.5">
          {messages.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Aucun message dans ce ticket pour l’instant. Vous pouvez ajouter une précision ci-dessous.
            </p>
          ) : (
            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {messages.map((msg) => {
                const isAdminMsg = msg.authorRole === 'admin';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isAdminMsg ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                        isAdminMsg
                          ? 'border-primary/35 bg-primary/10 text-foreground'
                          : 'border-border bg-card text-foreground'
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-3 text-[10px]">
                        <span
                          className={`font-semibold ${
                            isAdminMsg ? 'text-primary' : 'text-foreground'
                          }`}
                        >
                          {isAdminMsg ? 'Équipe' : 'Vous'}
                        </span>
                        <span className="text-muted-foreground tabular-nums">
                          {new Date(msg.createdAt).toLocaleString('fr-FR', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-2 sm:flex-row sm:items-end pt-1">
            <textarea
              rows={2}
              maxLength={1500}
              value={replyBody}
              onChange={(e) => setReplyBody(e.target.value)}
              placeholder="Ajouter un message ou répondre à l’équipe…"
              className="flex-1 resize-none rounded-lg border border-input bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={replying || !replyBody.trim()}
              className="inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="size-3.5" />
              <span>{replying ? 'Envoi…' : 'Envoyer'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export function RequestsPage({ embedded = false }: { embedded?: boolean } = {}) {
  useDocumentTitle(embedded ? 'Communauté' : 'Demander un titre');
  const [searchParams, setSearchParams] = useSearchParams();
  const { isMember } = useAuth();
  const queryClient = useQueryClient();
  const visitorKey = getRequestVisitorKey();

  const initialQ = searchParams.get('q') ?? '';
  const initialTypeParam = searchParams.get('type');
  const initialType: ItemType =
    initialTypeParam === 'serie' || initialTypeParam === 'anime' || initialTypeParam === 'film'
      ? initialTypeParam
      : 'film';

  const [mediaType, setMediaType] = useState<ItemType>(initialType);
  const [titleInput, setTitleInput] = useState(initialQ);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ);
  const [selectedTmdb, setSelectedTmdb] = useState<TmdbSearchSuggestion | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [manualYear, setManualYear] = useState('');
  const [note, setNote] = useState('');
  const [guestAuthAlertOpen, setGuestAuthAlertOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'added'>('all');
  const activeTabParam = searchParams.get('tab') === 'reports' ? 'reports' : 'requests';
  const [viewTab, setViewTab] = useState<'requests' | 'reports'>(activeTabParam);

  useEffect(() => {
    setViewTab(searchParams.get('tab') === 'reports' ? 'reports' : 'requests');
  }, [searchParams]);

  const switchViewTab = (next: 'requests' | 'reports') => {
    setViewTab(next);
    const params = new URLSearchParams(searchParams);
    if (next === 'reports') params.set('tab', 'reports');
    else params.delete('tab');
    setSearchParams(params, { replace: true });
  };

  const promptGuestLogin = () => {
    toast.error('Connecte-toi pour pouvoir demander ou signaler un contenu.');
    setGuestAuthAlertOpen(true);
  };

  const inputWrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trimmed = titleInput.trim();
    if (selectedTmdb && trimmed === selectedTmdb.title) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [titleInput, selectedTmdb]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (inputWrapperRef.current && !inputWrapperRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const tmdbQuery = useQuery({
    queryKey: ['tmdb-search', mediaType, debouncedQuery],
    queryFn: () => api.tmdbSearch(debouncedQuery, mediaType),
    enabled: debouncedQuery.length >= 2 && !selectedTmdb,
    staleTime: 180_000,
  });

  const requestsQuery = useQuery({
    queryKey: ['content-requests'],
    queryFn: () => api.contentRequests(),
    staleTime: 30_000,
  });

  const myReportsQuery = useQuery({
    queryKey: ['my-broken-reports'],
    queryFn: () => api.myReports(),
    enabled: isMember,
    staleTime: 20_000,
  });

  const replyReportMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => api.replyReport(id, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['my-broken-reports'] });
      toast.success('Votre message a été envoyé à l’équipe.');
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Impossible d’envoyer votre message.'),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      api.submitContentRequest({
        mediaType,
        title: (selectedTmdb?.title || titleInput).trim(),
        year: selectedTmdb?.year ?? (manualYear ? Number(manualYear) : null),
        tmdbId: selectedTmdb?.tmdbId ?? null,
        tmdbPosterUrl: selectedTmdb?.posterUrl ?? null,
        tmdbOverview: selectedTmdb?.overview ?? null,
        note: note.trim(),
        visitorKey,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['content-requests'] });
      setTitleInput('');
      setDebouncedQuery('');
      setSelectedTmdb(null);
      setManualYear('');
      setNote('');
      setShowDropdown(false);
      toast.success(
        res.merged
          ? 'Ce titre avait déjà été demandé : votre vote (+1) a été ajouté !'
          : 'Votre demande a bien été envoyée à l’équipe.'
      );
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Impossible d’envoyer la demande.'),
  });

  const voteMutation = useMutation({
    mutationFn: (id: string) => api.voteContentRequest(id, visitorKey),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['content-requests'] });
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Impossible d’enregistrer votre vote.'),
  });

  const suggestions = tmdbQuery.data?.results ?? [];
  const allRequests = requestsQuery.data?.requests ?? [];
  const filteredRequests = allRequests.filter((r) => {
    if (statusFilter === 'pending') return r.status === 'pending' || r.status === 'in_progress';
    if (statusFilter === 'added') return r.status === 'added';
    return true;
  });

  function handleSelectSuggestion(item: TmdbSearchSuggestion) {
    setSelectedTmdb(item);
    setTitleInput(item.title);
    setManualYear(item.year ? String(item.year) : '');
    if (item.mediaType === 'film') {
      setMediaType('film');
    } else if (mediaType === 'film') {
      setMediaType('serie');
    }
    setShowDropdown(false);
  }

  const WrapperTag = embedded ? 'div' : 'main';
  const wrapperClass = embedded
    ? 'space-y-8'
    : 'mx-auto max-w-6xl space-y-10 px-4 py-8 sm:px-6 sm:py-10';

  return (
    <WrapperTag className={wrapperClass}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {embedded ? (
            <h2 className="font-display text-2xl font-bold text-foreground sm:text-3xl">
              Demander un titre manquant
            </h2>
          ) : (
            <h1 className="font-display text-3xl font-bold text-foreground sm:text-4xl">
              Demander un titre manquant
            </h1>
          )}
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Vous ne trouvez pas un film, une série ou un anime dans le catalogue ? Tapez son titre pour voir les suggestions TMDB, ou saisissez-le directement manuellement.
          </p>
        </div>
        <Link
          to="/catalogue"
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-xs font-medium text-foreground transition-colors hover:bg-accent whitespace-nowrap shrink-0"
        >
          <Search className="size-3.5 text-primary" />
          <span>Vérifier dans le catalogue</span>
        </Link>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        <button
          type="button"
          onClick={() => switchViewTab('requests')}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            viewTab === 'requests'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          <Sparkles className="size-4" />
          <span>Demandes de titres ({allRequests.length})</span>
        </button>
        <button
          type="button"
          onClick={() => switchViewTab('reports')}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
            viewTab === 'reports'
              ? 'bg-primary text-primary-foreground'
              : 'border border-border bg-card text-muted-foreground hover:text-foreground'
          }`}
        >
          <Flag className="size-4" />
          <span>
            Mes signalements ({isMember ? (myReportsQuery.data?.reports ?? []).length : 0})
          </span>
        </button>
      </div>

      {viewTab === 'reports' ? (
        <section className="space-y-4">
          {!isMember ? (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <Lock className="size-5 shrink-0 text-amber-400" />
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    Connecte-toi pour suivre tes tickets de signalement
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tu pourras consulter le statut de chaque signalement et échanger directement avec l’équipe.
                  </p>
                </div>
              </div>
              <Link
                to="/auth"
                className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground hover:opacity-90 whitespace-nowrap shrink-0"
              >
                Se connecter
              </Link>
            </div>
          ) : myReportsQuery.isLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 2 }).map((_, i) => (
                <div key={i} className="h-32 animate-pulse rounded-xl border border-border bg-card" />
              ))}
            </div>
          ) : (myReportsQuery.data?.reports ?? []).length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-10 text-center space-y-2">
              <Flag className="mx-auto size-7 text-muted-foreground/60" />
              <p className="text-sm font-medium text-foreground">Aucun signalement ouvert</p>
              <p className="text-xs text-muted-foreground">
                Si un lien vidéo est cassé sur une fiche film, série ou anime, utilise le bouton « Signaler » pour ouvrir un ticket avec notre équipe.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {(myReportsQuery.data?.reports ?? []).map((report) => (
                <MemberReportTicketCard
                  key={report.id}
                  report={report}
                  replying={replyReportMutation.isPending}
                  onReply={async (body) => {
                    await replyReportMutation.mutateAsync({ id: report.id, body });
                  }}
                />
              ))}
            </div>
          )}
        </section>
      ) : (
      <>
      {/* Request Submission Card (NO file/photo upload) */}
      <section className="rounded-xl border border-border bg-card p-5 sm:p-6">
        {!isMember && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3">
            <div className="flex items-center gap-2.5 text-sm font-medium text-amber-200">
              <Lock className="size-4 shrink-0 text-amber-400" />
              <span>Connecte-toi pour pouvoir demander ou signaler un contenu.</span>
            </div>
            <Link
              to="/auth"
              className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            >
              Se connecter
            </Link>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isMember) {
              promptGuestLogin();
              return;
            }
            submitMutation.mutate();
          }}
          className="space-y-5"
        >
          {/* Category selector */}
          <div className="space-y-2">
            <span className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Catégorie
            </span>
            <div
              role="group"
              aria-label="Type de titre demandé"
              className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-border bg-background p-1"
            >
              {(
                [
                  ['film', 'Film'],
                  ['serie', 'Série'],
                  ['anime', 'Anime'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  aria-pressed={mediaType === val}
                  onClick={() => {
                    setMediaType(val);
                    if (selectedTmdb) {
                      setSelectedTmdb(null);
                    }
                  }}
                  className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    mediaType === val
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Missing title input with live TMDB suggestions */}
          <div ref={inputWrapperRef} className="relative space-y-1.5">
            <label htmlFor="missing-title-input" className="block text-sm font-medium text-foreground">
              Titre du film, série ou anime <span className="text-primary">*</span>
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-primary" />
              <input
                id="missing-title-input"
                type="text"
                required
                minLength={2}
                maxLength={160}
                value={titleInput}
                onFocus={() => {
                  if (!selectedTmdb && titleInput.trim().length >= 2) {
                    setShowDropdown(true);
                  }
                }}
                onChange={(e) => {
                  const val = e.target.value;
                  setTitleInput(val);
                  if (selectedTmdb) setSelectedTmdb(null);
                  setShowDropdown(val.trim().length >= 2);
                }}
                placeholder="Ex : Dune, Solo Leveling, Breaking Bad…"
                className="h-12 w-full rounded-xl border border-input bg-background pl-10 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {tmdbQuery.isFetching && !selectedTmdb && (
                <Loader2 className="absolute top-1/2 right-3.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
              )}
              {titleInput && !tmdbQuery.isFetching && (
                <button
                  type="button"
                  aria-label="Effacer le titre"
                  onClick={() => {
                    setTitleInput('');
                    setDebouncedQuery('');
                    setSelectedTmdb(null);
                    setManualYear('');
                    setShowDropdown(false);
                  }}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Tapez au moins 2 lettres pour afficher les suggestions TMDB, ou saisissez simplement le titre manuellement.
            </p>

            {/* Live TMDB autocomplete dropdown */}
            {showDropdown && !selectedTmdb && debouncedQuery.length >= 2 && (
              <div className="absolute left-0 right-0 top-[calc(100%-1.25rem)] z-30 mt-1 max-h-80 overflow-y-auto rounded-xl border border-border bg-popover shadow-2xl">
                {tmdbQuery.isLoading ? (
                  <div className="flex items-center gap-2 px-4 py-4 text-xs text-muted-foreground">
                    <Loader2 className="size-4 animate-spin text-primary" />
                    <span>Recherche sur TMDB en cours…</span>
                  </div>
                ) : suggestions.length > 0 ? (
                  <ul className="divide-y divide-border">
                    {suggestions.map((s) => (
                      <li key={`${s.mediaType}:${s.tmdbId}`}>
                        {s.existingCatalogItem ? (
                          <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-emerald-500/5">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="h-12 w-8 shrink-0 overflow-hidden rounded border border-border bg-background">
                                {s.posterUrl ? (
                                  <img
                                    src={s.posterUrl}
                                    alt={s.title}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="grid h-full w-full place-items-center text-muted-foreground">
                                    <Film className="size-3.5" />
                                  </div>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-foreground">
                                  {s.title}
                                  {s.year ? ` (${s.year})` : ''}
                                </p>
                                <p className="text-xs text-emerald-400">
                                  Déjà disponible au catalogue
                                </p>
                              </div>
                            </div>
                            <Link
                              to={getContentDetailPath(
                                s.existingCatalogItem.item_type,
                                s.existingCatalogItem.id
                              )}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/25 whitespace-nowrap shrink-0"
                            >
                              <span>Ouvrir</span>
                              <ExternalLink className="size-3" />
                            </Link>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleSelectSuggestion(s)}
                            className="flex w-full items-start gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-accent"
                          >
                            <div className="h-14 w-9 shrink-0 overflow-hidden rounded border border-border bg-background">
                              {s.posterUrl ? (
                                <img
                                  src={s.posterUrl}
                                  alt={s.title}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="grid h-full w-full place-items-center text-muted-foreground">
                                  {s.mediaType === 'film' ? (
                                    <Film className="size-4" />
                                  ) : (
                                    <Tv className="size-4" />
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold text-foreground">
                                  {s.title}
                                </span>
                                <span className="text-xs font-medium text-primary tabular-nums">
                                  {s.mediaType === 'film' ? 'Film' : 'Série / Anime'}
                                  {s.year ? ` · ${s.year}` : ''}
                                </span>
                              </div>
                              {s.originalTitle && (
                                <p className="truncate text-[11px] text-muted-foreground">
                                  Titre original : {s.originalTitle}
                                </p>
                              )}
                              {s.overview && (
                                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                  {s.overview}
                                </p>
                              )}
                            </div>
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="px-4 py-3 text-xs text-muted-foreground">
                    Aucun résultat TMDB trouvé pour « {debouncedQuery} ». Vous pouvez soumettre ce titre manuellement ci-dessous.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Read-only TMDB selection summary card */}
          {selectedTmdb && (
            <div className="flex items-start justify-between gap-4 rounded-xl border border-primary/35 bg-primary/5 p-3.5">
              <div className="flex min-w-0 items-start gap-3.5">
                {selectedTmdb.posterUrl && (
                  <img
                    src={selectedTmdb.posterUrl}
                    alt={selectedTmdb.title}
                    className="h-20 w-14 shrink-0 rounded-lg border border-border object-cover"
                  />
                )}
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-semibold text-primary">
                    Fiche TMDB sélectionnée #{selectedTmdb.tmdbId}
                    {selectedTmdb.year ? ` · ${selectedTmdb.year}` : ''}
                  </p>
                  <p className="truncate text-sm font-bold text-foreground">
                    {selectedTmdb.title}
                  </p>
                  {selectedTmdb.overview && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                      {selectedTmdb.overview}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTmdb(null)}
                className="rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground hover:text-foreground whitespace-nowrap shrink-0"
              >
                Saisie manuelle
              </button>
            </div>
          )}

          {/* Optional Year (for manual mode) + Optional Note */}
          <div className="grid gap-4 sm:grid-cols-3">
            {!selectedTmdb && (
              <label className="block text-sm">
                <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Année de sortie (optionnel)
                </span>
                <input
                  type="number"
                  min={1900}
                  max={2100}
                  value={manualYear}
                  onChange={(e) => setManualYear(e.target.value)}
                  placeholder="Ex : 2024"
                  className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none"
                />
              </label>
            )}

            <label className={`block text-sm ${selectedTmdb ? 'sm:col-span-3' : 'sm:col-span-2'}`}>
              <span className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Précisions (langue VF/VOSTFR, saison, remarque…) — optionnel
              </span>
              <input
                type="text"
                maxLength={350}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex : En VF si possible, Saison 2 complète…"
                className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:border-primary focus:outline-none"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-xs text-muted-foreground">
              Si ce titre a déjà été demandé, votre requête ajoutera automatiquement un vote de priorité (+1).
            </p>
            <button
              type="button"
              disabled={submitMutation.isPending || (isMember && titleInput.trim().length < 2)}
              onClick={() => {
                if (!isMember) {
                  promptGuestLogin();
                  return;
                }
                submitMutation.mutate();
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="size-4" />
              <span>{submitMutation.isPending ? 'Envoi…' : 'Envoyer la demande'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Community Requests List */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold text-foreground sm:text-2xl">
              Demandes en cours ({filteredRequests.length})
            </h2>
            <p className="text-xs text-muted-foreground">
              Soutenez une demande existante avec +1 pour la faire passer en priorité.
            </p>
          </div>

          <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-card p-1">
            {(
              [
                ['all', 'Toutes'],
                ['pending', 'En attente'],
                ['added', 'Ajoutées'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setStatusFilter(val)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === val
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {requestsQuery.isLoading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl border border-border bg-card" />
            ))}
          </div>
        ) : filteredRequests.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-10 text-center">
            <p className="text-sm text-muted-foreground">
              Aucune demande dans cette catégorie pour le moment.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filteredRequests.map((req) => {
              const statusMeta = REQUEST_STATUS_META[req.status];
              const StatusIcon = statusMeta.icon;
              return (
                <div
                  key={req.id}
                  className="flex min-w-0 items-start gap-3.5 rounded-xl border border-border bg-card p-4"
                >
                  <div className="h-22 w-15 shrink-0 overflow-hidden rounded-lg border border-border bg-background">
                    {req.tmdbPosterUrl ? (
                      <img
                        src={req.tmdbPosterUrl}
                        alt={req.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-muted-foreground/60">
                        {req.mediaType === 'film' ? (
                          <Film className="size-6" />
                        ) : (
                          <Tv className="size-6" />
                        )}
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="truncate font-display text-base font-semibold text-foreground">
                          {req.title}
                        </h3>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {getContentTypeLabel(req.mediaType)}
                          {req.year ? ` · ${req.year}` : ''}
                          {req.tmdbId ? ` · TMDB #${req.tmdbId}` : ''} · Par {req.username}
                        </p>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${statusMeta.badgeClass}`}
                      >
                        <StatusIcon className="size-3" />
                        <span>{statusMeta.label}</span>
                      </span>
                    </div>

                    {req.note && (
                      <p className="line-clamp-2 text-xs text-foreground/85">{req.note}</p>
                    )}

                    {req.adminNote && (
                      <p className="rounded-md border border-border bg-background/70 px-2.5 py-1.5 text-xs text-muted-foreground">
                        <strong className="text-foreground">Réponse admin :</strong> {req.adminNote}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        disabled={voteMutation.isPending}
                        onClick={() => {
                          if (!isMember) {
                            promptGuestLogin();
                            return;
                          }
                          voteMutation.mutate(req.id);
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors tabular-nums ${
                          req.hasVoted
                            ? 'border-primary/50 bg-primary/15 text-primary'
                            : 'border-border bg-background text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <ThumbsUp className="size-3.5" />
                        <span>+1 ({req.votes})</span>
                      </button>

                      {req.resolvedItemUrl && (
                        <Link
                          to={req.resolvedItemUrl}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                        >
                          <span>Voir au catalogue →</span>
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      </>
      )}

      {guestAuthAlertOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="guest-requests-alert-title"
          aria-describedby="guest-requests-alert-desc"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setGuestAuthAlertOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <Lock className="size-5" />
              </div>
              <div className="space-y-1">
                <h2 id="guest-requests-alert-title" className="font-display text-base font-bold text-foreground">
                  Connexion requise
                </h2>
                <p id="guest-requests-alert-desc" className="text-sm text-muted-foreground">
                  Connecte-toi pour pouvoir demander ou signaler un contenu.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setGuestAuthAlertOpen(false)}
                className="rounded-lg border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Fermer
              </button>
              <Link
                to="/auth"
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
              >
                <span>Se connecter</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </WrapperTag>
  );
}
