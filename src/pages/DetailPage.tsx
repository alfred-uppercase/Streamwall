import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Download,
  ExternalLink,
  Film,
  Flag,
  Info,
  Lock,
  Maximize2,
  Minimize2,
  Play,
  RotateCw,
  Search,
  SkipForward,
  Star,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { TYPE_LABELS } from '../shared/types';
import type {
  CastMember,
  Episode,
  EpisodeDownloadAvailability,
  Item,
  ItemType,
  LockedFilmDownloadItem,
  ProviderDownloadLink,
  SeasonMeta,
} from '../shared/types';
import { api, useAuth, useSetWatchingItem } from '../lib/client';
import { useDocumentTitle, useSiteConfig } from '../lib/siteConfig';
import { FavoriteButton, PosterCard } from '../components/PosterCard';
import { CommentsSection } from '../components/CommentsSection';
import { EmbedPlayerFrame } from '../components/EmbedPlayerFrame';
import {
  isFullscreenActive,
  toggleElementFullscreen,
  unlockScreenOrientation,
} from '../lib/orientation';
import {
  SmartlinkButtonCounter,
  SmartlinkInlineNotice,
  useDownloadSmartlinkGate,
  useSmartlinkGate,
} from '../lib/smartlink';

const FALLBACK_CINEMA_BACKDROP = '/src/assets/images/cinema_hero_backdrop_1794922115112.jpg';

function extractYouTubeVideoId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const url = new URL(normalized);
    const vParam = url.searchParams.get('v');
    if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) return vParam;
    const pathMatch = url.pathname.match(/(?:embed|shorts|v|live)\/([a-zA-Z0-9_-]{11})/i);
    if (pathMatch?.[1]) return pathMatch[1];
    if (url.hostname.includes('youtu.be')) {
      const slug = url.pathname.replace(/^\/+/, '').split('/')[0];
      if (slug && /^[a-zA-Z0-9_-]{11}$/.test(slug)) return slug;
    }
  } catch {
    const fallbackMatch = trimmed.match(/([a-zA-Z0-9_-]{11})/);
    if (fallbackMatch?.[1]) return fallbackMatch[1];
  }
  return null;
}

function CastCard({ member }: { member: CastMember }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="flex flex-col items-center text-center">
      <div className="size-20 overflow-hidden rounded-full border border-border bg-card">
        {member.photo && !failed ? (
          <img
            src={member.photo}
            alt={member.nom}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="grid h-full w-full place-items-center text-muted-foreground">
            <UserRound className="size-7" />
          </div>
        )}
      </div>
      <p className="mt-2 line-clamp-1 text-xs font-semibold text-foreground">{member.nom}</p>
      {member.role && (
        <p className="line-clamp-1 text-[11px] text-muted-foreground">{member.role}</p>
      )}
    </div>
  );
}

function EpisodeStill({
  src,
  alt,
  unavailable,
}: {
  src?: string | null;
  alt: string;
  unavailable?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  return (
    <div className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-lg border border-border bg-background sm:w-44">
      {src && !failed ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className={`h-full w-full object-cover transition-transform duration-300 ${
            unavailable ? 'opacity-40 grayscale' : 'group-hover:scale-105'
          }`}
        />
      ) : (
        <div className="grid h-full w-full place-items-center text-muted-foreground/60">
          <Film className="size-6" />
        </div>
      )}
      {unavailable && (
        <div className="absolute inset-0 grid place-items-center bg-black/45">
          <Lock className="size-4 text-white/80" />
        </div>
      )}
    </div>
  );
}

function safeProviderDownloadUrl(raw: string): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function ProviderDownloadPopupModal({
  dl,
  linkKey,
  onClose,
  onTrackDownload,
}: {
  dl: ProviderDownloadLink;
  linkKey: string;
  onClose: () => void;
  onTrackDownload?: (provider: string) => void;
}) {
  const gate = useDownloadSmartlinkGate(linkKey);
  const [armedInPopup, setArmedInPopup] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const safeHref = safeProviderDownloadUrl(dl.link);
  const isReady = armedInPopup || gate.step !== '1/2';
  const title = gate.smartlink?.noticeTitle || 'Téléchargement direct gratuit';
  const message =
    gate.smartlink?.noticeMessage ||
    'Le 1er clic ouvre un onglet publicitaire pour soutenir le site. Cliquez une deuxième fois pour ouvrir le lien Providers Download.';
  const firstLabel = gate.smartlink?.firstClickLabel || 'Continuer vers le lien';
  const secondLabel = gate.smartlink?.secondClickLabel || 'Télécharger maintenant';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="provider-dl-popup-title"
      aria-describedby="provider-dl-popup-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-500 dark:text-amber-400">
              <Download className="size-5" />
            </div>
            <div className="space-y-1">
              <h3
                id="provider-dl-popup-title"
                className="font-display text-base font-bold text-foreground"
              >
                {title}
              </h3>
              <p className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-primary">
                <span className="capitalize">{dl.provider}</span>
                {dl.lang && (
                  <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                    {dl.lang}
                  </span>
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fermer"
            onClick={onClose}
            className="cursor-pointer rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <p
          id="provider-dl-popup-desc"
          className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground"
        >
          {message}
        </p>

        {isReady && (
          <p className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>
              Onglet ouvert — cliquez une deuxième fois sur <strong>2/2</strong> pour télécharger.
            </span>
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-lg border border-border px-4 py-2 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            Annuler
          </button>

          {!isReady ? (
            <button
              type="button"
              onClick={() => {
                gate.handleWatchAttempt(() => {});
                setArmedInPopup(true);
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <ExternalLink className="size-3.5 shrink-0" />
              <span>{firstLabel}</span>
              <span className="rounded bg-black/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
                1/2
              </span>
            </button>
          ) : safeHref ? (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                onTrackDownload?.(dl.provider);
                onClose();
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Download className="size-3.5 shrink-0" />
              <span>{secondLabel}</span>
              <span className="rounded bg-black/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
                2/2
              </span>
            </a>
          ) : (
            <span className="text-xs font-medium text-destructive">
              Lien de téléchargement invalide.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function ProviderDownloadLinkItem({
  dl,
  linkKey,
  variant,
  onOpenPopup,
  onTrackDownload,
}: {
  dl: ProviderDownloadLink;
  linkKey: string;
  variant: 'wrap' | 'stack';
  onOpenPopup: (dl: ProviderDownloadLink, key: string) => void;
  onTrackDownload?: (provider: string) => void;
}) {
  const gate = useDownloadSmartlinkGate(linkKey);
  const safeHref = safeProviderDownloadUrl(dl.link);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!safeHref) {
      e.preventDefault();
      toast.error('Lien de téléchargement invalide.');
      return;
    }
    if (gate.smartlinkActive && gate.step === '1/2') {
      e.preventDefault();
      onOpenPopup(dl, linkKey);
      return;
    }
    onTrackDownload?.(dl.provider);
  };

  if (variant === 'stack') {
    return (
      <a
        href={safeHref ?? '#'}
        target={safeHref ? '_blank' : undefined}
        rel={safeHref ? 'noopener noreferrer' : undefined}
        onClick={handleClick}
        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3 text-left transition-colors hover:border-primary/70 hover:bg-accent"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <Download className="size-4 shrink-0 text-primary" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold capitalize text-foreground">
              {dl.provider}
            </p>
            {dl.lang && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                  {dl.lang}
                </span>
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs font-semibold text-foreground">
          <ExternalLink className="size-3.5 text-muted-foreground" />
        </div>
      </a>
    );
  }

  return (
    <a
      href={safeHref ?? '#'}
      target={safeHref ? '_blank' : undefined}
      rel={safeHref ? 'noopener noreferrer' : undefined}
      onClick={handleClick}
      className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/70 hover:bg-accent"
    >
      <Download className="size-3.5 shrink-0 text-primary" />
      <span className="capitalize">{dl.provider}</span>
      {dl.lang && (
        <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
          {dl.lang}
        </span>
      )}
      <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
    </a>
  );
}

function ProviderDownloadList({
  links,
  keyPrefix,
  variant,
  onTrackDownload,
}: {
  links: ProviderDownloadLink[];
  keyPrefix: string;
  variant: 'wrap' | 'stack';
  onTrackDownload?: (provider: string) => void;
}) {
  const [popupItem, setPopupItem] = useState<{
    dl: ProviderDownloadLink;
    linkKey: string;
  } | null>(null);

  useEffect(() => {
    setPopupItem(null);
  }, [keyPrefix]);

  return (
    <div className="space-y-2.5">
      <div className={variant === 'wrap' ? 'flex flex-wrap gap-2.5' : 'space-y-2'}>
        {links.map((dl, idx) => {
          const linkKey = `${keyPrefix}:${idx}:${dl.provider}:${dl.link}`;
          return (
            <ProviderDownloadLinkItem
              key={linkKey}
              dl={dl}
              linkKey={linkKey}
              variant={variant}
              onOpenPopup={(selectedDl, key) =>
                setPopupItem({ dl: selectedDl, linkKey: key })
              }
              onTrackDownload={onTrackDownload}
            />
          );
        })}
      </div>

      {popupItem && (
        <ProviderDownloadPopupModal
          dl={popupItem.dl}
          linkKey={popupItem.linkKey}
          onClose={() => setPopupItem(null)}
          onTrackDownload={onTrackDownload}
        />
      )}
    </div>
  );
}

export function DetailPage() {
  const params = useParams<{ type: string; id: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, loading: authLoading, isMember, isAdmin, isPro } = useAuth();
  const siteConfig = useSiteConfig();
  const billingPlansQuery = useQuery({
    queryKey: ['billing-plans'],
    queryFn: () => api.billingPlans(),
    staleTime: 10_000,
  });
  const plans = billingPlansQuery.data?.plans ?? [];
  const userPlan =
    plans.find((p) => p.id === user?.subscription?.planId) ??
    (user?.subscription?.tier === 'pro'
      ? plans.find((p) => p.tier === 'pro' && p.active) ?? plans.find((p) => p.tier === 'pro')
      : plans.find((p) => p.id === 'free' || p.tier === 'free'));
  const freePlanAllowsDownloads = Boolean(
    plans.find((p) => p.id === 'free' || p.tier === 'free')?.filmDownloadsEnabled
  );
  const proPlansAllowDownloads =
    plans.length === 0 ||
    plans.some(
      (p) =>
        p.active &&
        p.tier === 'pro' &&
        (typeof p.filmDownloadsEnabled === 'boolean' ? p.filmDownloadsEnabled : true)
    );
  const canDownload =
    isAdmin ||
    (isMember &&
      (userPlan
        ? typeof userPlan.filmDownloadsEnabled === 'boolean'
          ? userPlan.filmDownloadsEnabled
          : userPlan.tier === 'pro'
        : isPro));
  const setWatchingItem = useSetWatchingItem();
  const queryClient = useQueryClient();

  const type = (['film', 'serie', 'anime'].includes(params.type ?? '')
    ? params.type
    : 'film') as ItemType;
  const id = params.id ?? '';
  const smartlinkGate = useSmartlinkGate(`${type}:${id}`);

  const [backdropFailed, setBackdropFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(1);
  const [episodeFilter, setEpisodeFilter] = useState('');
  const [activeEpisode, setActiveEpisode] = useState<{ season: number; episode: number }>({
    season: 1,
    episode: 1,
  });
  const [playerUrl, setPlayerUrl] = useState<string | null>(null);
  const [playerReloadNonce, setPlayerReloadNonce] = useState(0);
  const [modal, setModal] = useState<'watch' | 'trailer' | null>(null);
  const [preparingPlayer, setPreparingPlayer] = useState(false);
  const watchModalRef = useRef<HTMLDivElement>(null);
  const [watchFullscreen, setWatchFullscreen] = useState(false);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [guestAuthAlertOpen, setGuestAuthAlertOpen] = useState(false);
  const [lockedDownloadPrompt, setLockedDownloadPrompt] =
    useState<LockedFilmDownloadItem | null>(null);
  const [episodeDownloadModal, setEpisodeDownloadModal] = useState<{
    episode: Episode;
    availability: EpisodeDownloadAvailability | null;
  } | null>(null);
  const [reportReason, setReportReason] = useState<string>('Lien mort / ne charge pas');
  const [reportSeason, setReportSeason] = useState<number>(1);
  const [reportEpisode, setReportEpisode] = useState<number>(1);
  const [reportDetails, setReportDetails] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);

  useEffect(() => {
    setBackdropFailed(false);
    setPosterFailed(false);
    setDescExpanded(false);
    setEpisodeFilter('');
    setLockedDownloadPrompt(null);
    setEpisodeDownloadModal(null);
  }, [type, id]);

  const detailQuery = useQuery({
    queryKey: [
      'details',
      type,
      id,
      isMember ? (user?.id ?? 'member') : 'guest',
      canDownload ? 'unlocked' : 'locked',
    ],
    queryFn: () => api.details(type, id),
    enabled: Boolean(id) && !authLoading,
    staleTime: 30_000,
    retry: false,
  });

  const memberQuery = useQuery({
    queryKey: ['member'],
    queryFn: () => api.member(),
    enabled: isMember,
    staleTime: 300_000,
  });

  const item = detailQuery.data?.item ?? null;
  useDocumentTitle(
    item
      ? item.titre
      : detailQuery.isError
        ? 'Catalogue introuvable'
        : TYPE_LABELS[type] ?? 'Détails'
  );
  const episodes = useMemo(() => detailQuery.data?.episodes ?? [], [detailQuery.data?.episodes]);

  // Group episodes by season
  const seasonsMap = useMemo(() => {
    const map = new Map<number, Episode[]>();
    for (const ep of episodes) {
      const s = ep.saison || 1;
      const arr = map.get(s) ?? [];
      arr.push(ep);
      map.set(s, arr);
    }
    return map;
  }, [episodes]);

  const seasonsMeta: SeasonMeta[] = useMemo(() => {
    const raw = detailQuery.data?.seasonsMeta;
    if (raw && raw.length > 0) return raw;
    return [...seasonsMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([seasonNumber, eps]) => ({
        seasonNumber,
        name: `Saison ${seasonNumber}`,
        episodeCount: eps.length,
        availableCount: eps.filter((e) => e.available !== false).length,
        available: eps.some((e) => e.available !== false),
        airDate: null,
        poster: null,
      }));
  }, [detailQuery.data?.seasonsMeta, seasonsMap]);

  useEffect(() => {
    if (seasonsMeta.length === 0) return;
    const current = seasonsMeta.find((s) => s.seasonNumber === selectedSeason);
    if (!current || !current.available) {
      const firstAvailable = seasonsMeta.find((s) => s.available) ?? seasonsMeta[0];
      if (firstAvailable && firstAvailable.seasonNumber !== selectedSeason) {
        setSelectedSeason(firstAvailable.seasonNumber);
      }
    }
  }, [seasonsMeta, selectedSeason]);

  const savedProgress = useMemo(() => {
    return (memberQuery.data?.progress ?? []).find(
      (p) => p.item.id === String(id) && (p.item.item_type === type || p.item.item_type === item?.type)
    );
  }, [memberQuery.data?.progress, id, type, item?.type]);

  const watchedSet = useMemo(
    () => new Set(savedProgress?.watchedEpisodes ?? []),
    [savedProgress?.watchedEpisodes]
  );

  const effectiveType: ItemType = useMemo(() => {
    if (item?.type === 'film' && episodes.length === 0) return 'film';
    return item?.type ?? type;
  }, [item?.type, episodes.length, type]);

  const seasonAvailableEpisodes = useMemo(() => {
    const rawList = seasonsMap.get(selectedSeason) ?? episodes;
    return rawList.filter((ep) => ep.available !== false);
  }, [seasonsMap, selectedSeason, episodes]);

  const numericSerieId = useMemo(() => {
    if (/^\d+$/.test(id)) return Number(id);
    if (item?.id && /^\d+$/.test(String(item.id))) return Number(item.id);
    return 0;
  }, [id, item?.id]);

  const episodeDownloadsQuery = useQuery({
    queryKey: [
      'episode-downloads',
      id,
      selectedSeason,
      seasonAvailableEpisodes.length,
      isMember ? (user?.id ?? 'member') : 'guest',
      canDownload ? 'unlocked' : 'locked',
    ],
    queryFn: async () => {
      const merged: Record<string, EpisodeDownloadAvailability> = {};
      const targets = seasonAvailableEpisodes.slice(0, 1000).map((ep) => ({
        saison: ep.saison,
        episode: ep.episode,
        ...(ep.episodeId ? { episodeId: ep.episodeId } : {}),
      }));
      for (let i = 0; i < targets.length; i += 100) {
        const chunk = targets.slice(i, i + 100);
        const res = await api.episodeDownloads({
          serieId: numericSerieId,
          episodes: chunk,
        });
        Object.assign(merged, res.items);
      }
      return { serieId: numericSerieId, items: merged };
    },
    enabled:
      Boolean(item) &&
      effectiveType !== 'film' &&
      numericSerieId > 0 &&
      seasonAvailableEpisodes.length > 0 &&
      !authLoading,
    staleTime: 60_000,
  });

  const normalizedItem: Item | null = useMemo(() => {
    if (!item) return null;
    return {
      id: String(item.id),
      titre: item.titre,
      poster: item.poster,
      qualite: item.qualite,
      langue: item.langue,
      item_type: effectiveType,
      saison: item.saison ?? null,
      genre: item.genre,
      annee: item.annee,
      tmdbId: item.tmdbId,
    };
  }, [item, effectiveType]);

  const isNotFound =
    !authLoading &&
    !detailQuery.isLoading &&
    Boolean(detailQuery.isError || !detailQuery.data || !item || !normalizedItem);

  const latestFallbackQuery = useQuery({
    queryKey: ['home', 'latest-fallback'],
    queryFn: () => api.home(),
    enabled: isNotFound,
    staleTime: 60_000,
  });
  const latestFallbackItems = (latestFallbackQuery.data?.latest ?? []).slice(0, 12);

  useEffect(() => {
    unlockScreenOrientation();
    const syncFs = () => {
      setWatchFullscreen(isFullscreenActive());
      unlockScreenOrientation();
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, [modal]);

  const launchPlayer = useCallback(
    async (seasonNum: number, episodeNum: number) => {
      if (!normalizedItem || !item) return;
      setPreparingPlayer(true);
      try {
        const res = await api.openPlayer({
          item: normalizedItem,
          tmdb: item.tmdbId ? String(item.tmdbId) : null,
          season: seasonNum,
          episode: episodeNum,
        });
        setActiveEpisode({ season: res.season, episode: res.episode });
        setSelectedSeason(res.season);
        setPlayerUrl(res.url);
        if (res.member) {
          setWatchingItem(normalizedItem);
          void queryClient.invalidateQueries({ queryKey: ['member'] });
        }
        void queryClient.invalidateQueries({ queryKey: ['home'] });
        setModal('watch');
        window.dispatchEvent(new CustomEvent('tapenaka:player-opened'));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Impossible d'ouvrir le lecteur.");
      } finally {
        setPreparingPlayer(false);
      }
    },
    [normalizedItem, item, setWatchingItem, queryClient]
  );

  // Handle ?autoplay=1&s=...&e=... from "Reprendre la lecture"
  useEffect(() => {
    if (!item || !normalizedItem) return;
    if (searchParams.get('autoplay') === '1') {
      const s = Math.max(1, Number(searchParams.get('s')) || 1);
      const e = Math.max(1, Number(searchParams.get('e')) || 1);
      const cleaned = new URLSearchParams(searchParams);
      cleaned.delete('autoplay');
      cleaned.delete('s');
      cleaned.delete('e');
      setSearchParams(cleaned, { replace: true });
      void launchPlayer(s, e);
    }
  }, [item, normalizedItem, searchParams, setSearchParams, launchPlayer]);

  // Close modals on Escape
  useEffect(() => {
    if (
      !modal &&
      !reportModalOpen &&
      !guestAuthAlertOpen &&
      !lockedDownloadPrompt &&
      !episodeDownloadModal
    ) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (episodeDownloadModal) {
          setEpisodeDownloadModal(null);
          return;
        }
        if (lockedDownloadPrompt) {
          setLockedDownloadPrompt(null);
          return;
        }
        if (guestAuthAlertOpen) {
          setGuestAuthAlertOpen(false);
          return;
        }
        if (reportModalOpen) {
          setReportModalOpen(false);
          return;
        }
        setWatchingItem(null);
        setModal(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    modal,
    reportModalOpen,
    guestAuthAlertOpen,
    lockedDownloadPrompt,
    episodeDownloadModal,
    setWatchingItem,
  ]);

  function openReportModal(seasonOverride?: number, episodeOverride?: number) {
    if (!isMember) {
      toast.error('Connecte-toi pour pouvoir demander ou signaler un contenu.');
      setGuestAuthAlertOpen(true);
      return;
    }
    setReportReason('Lien mort / ne charge pas');
    setReportSeason(seasonOverride || selectedSeason || 1);
    setReportEpisode(episodeOverride || activeEpisode.episode || 1);
    setReportDetails('');
    setReportModalOpen(true);
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!item || reportSubmitting) return;
    if (!isMember) {
      setReportModalOpen(false);
      setGuestAuthAlertOpen(true);
      toast.error('Connecte-toi pour pouvoir demander ou signaler un contenu.');
      return;
    }
    setReportSubmitting(true);
    try {
      await api.reportBrokenStream({
        itemType: effectiveType,
        itemId: String(item.id),
        itemTitle: item.titre,
        season: effectiveType !== 'film' ? reportSeason : undefined,
        episode: effectiveType !== 'film' ? reportEpisode : undefined,
        reason: reportReason,
        comment: reportDetails.trim(),
      });
      toast.success('Merci ! Votre signalement a bien été transmis à l’équipe.');
      setReportModalOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Impossible d’envoyer le signalement.');
    } finally {
      setReportSubmitting(false);
    }
  }

  // Compute next AVAILABLE episode for quick "Épisode suivant" inside player modal
  const nextEpisode = useMemo(() => {
    if (episodes.length === 0) return null;
    const idx = episodes.findIndex(
      (ep) => ep.saison === activeEpisode.season && ep.episode === activeEpisode.episode
    );
    if (idx < 0) return null;
    for (let i = idx + 1; i < episodes.length; i++) {
      if (episodes[i].available !== false) return episodes[i];
    }
    return null;
  }, [episodes, activeEpisode]);

  const currentSeasonEpisodes = useMemo(() => {
    const rawList = seasonsMap.get(selectedSeason) ?? episodes;
    const q = episodeFilter.trim().toLowerCase();
    if (!q) return rawList;
    return rawList.filter(
      (ep) =>
        String(ep.episode).includes(q) ||
        (ep.titre ?? '').toLowerCase().includes(q) ||
        (ep.description ?? '').toLowerCase().includes(q)
    );
  }, [seasonsMap, selectedSeason, episodes, episodeFilter]);

  if (authLoading || detailQuery.isLoading) {
    return (
      <main className="mx-auto max-w-7xl px-4 pt-24 pb-12 sm:px-6 sm:pt-28">
        <div className="h-96 animate-pulse rounded-xl border border-border bg-card" />
      </main>
    );
  }

  const detailData = detailQuery.data;

  if (detailQuery.isError || !detailData || !item || !normalizedItem) {
    return (
      <main className="mx-auto max-w-7xl space-y-12 px-4 pt-24 pb-16 sm:px-6 sm:pt-28">
        <section className="mx-auto max-w-xl rounded-2xl border border-border bg-card/70 px-6 py-10 text-center shadow-lg">
          <div className="mx-auto mb-4 grid size-14 place-items-center rounded-full border border-border bg-background text-primary">
            <Film className="size-7" />
          </div>
          <h1 className="font-display text-3xl font-bold text-foreground">Catalogue introuvable</h1>
          <p className="mt-2.5 mb-6 text-sm text-muted-foreground">
            Ce titre a été désactivé ou n’est plus disponible dans le catalogue.
          </p>
          <Link
            to="/catalogue"
            className="inline-flex rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90"
          >
            Retour au catalogue
          </Link>
        </section>

        <section className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-2xl font-bold text-foreground">Derniers ajouts</h2>
            <Link
              to="/catalogue"
              className="text-sm font-medium text-primary hover:underline"
            >
              Tout le catalogue →
            </Link>
          </div>

          {latestFallbackQuery.isLoading ? (
            <div className="grid grid-cols-3 gap-2.5 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-[2/3] animate-pulse rounded-lg border border-border bg-card"
                />
              ))}
            </div>
          ) : latestFallbackItems.length > 0 ? (
            <div className="grid grid-cols-3 gap-2.5 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
              {latestFallbackItems.map((entry) => (
                <PosterCard key={`${entry.item_type}-${entry.id}`} item={entry} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aucun ajout récent disponible pour le moment.
            </p>
          )}
        </section>
      </main>
    );
  }

  const backdropUrl =
    !backdropFailed && (item.backdrop || item.poster)
      ? (item.backdrop || item.poster)!
      : FALLBACK_CINEMA_BACKDROP;

  const firstPlayable = episodes.find((e) => e.available !== false) ?? episodes[0];
  const defaultSeason =
    savedProgress?.season ??
    firstPlayable?.saison ??
    (Number(item.saison) || seasonsMeta.find((s) => s.available)?.seasonNumber || 1);
  const defaultEpisode = savedProgress?.episode ?? firstPlayable?.episode ?? 1;

  const metaLine = [
    TYPE_LABELS[effectiveType] ?? effectiveType,
    item.annee ? String(item.annee) : null,
    seasonsMeta.length > 0 && effectiveType !== 'film'
      ? `${seasonsMeta.length} saison${seasonsMeta.length > 1 ? 's' : ''}`
      : item.saison
        ? `Saison ${item.saison}`
        : null,
    item.qualite || null,
    item.langue || null,
    item.pays || null,
  ].filter(Boolean);

  const tmdbRating = detailData.tmdbRating;
  const descrText = item.descr?.trim() || '';
  const isLongDescr = descrText.length > 220;
  const activeSeasonMeta = seasonsMeta.find((s) => s.seasonNumber === selectedSeason);
  const rawSeasonCount = (seasonsMap.get(selectedSeason) ?? []).length;

  return (
    <div>
      {/* Hero section */}
      <section className="relative overflow-hidden border-b border-border bg-zinc-950 dark:bg-card">
        <img
          src={backdropUrl}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setBackdropFailed(true)}
          className="absolute inset-0 h-full w-full object-cover opacity-75 brightness-105 transition-opacity duration-300"
        />
        {/* Top scrim for transparent overlaid header contrast */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/65 via-black/25 to-transparent" />
        {/* Side & bottom gradients: black gradient in light mode, theme background in dark mode (lighter so banner isn't too dark) */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/80 via-black/35 to-transparent dark:from-background/85 dark:via-background/30" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent dark:from-background dark:via-background/50" />

        <div className="relative z-10 mx-auto flex max-w-7xl flex-col gap-8 px-4 pt-24 pb-10 sm:px-6 sm:pt-28 md:flex-row md:items-end md:pt-32 md:pb-14">
          <div className="w-44 shrink-0 overflow-hidden rounded-xl border border-white/15 dark:border-border bg-card shadow-2xl sm:w-56">
            {item.poster && !posterFailed ? (
              <img
                src={item.poster}
                alt={item.titre}
                referrerPolicy="no-referrer"
                onError={() => setPosterFailed(true)}
                className="aspect-[2/3] w-full object-cover"
              />
            ) : (
              <div className="grid aspect-[2/3] w-full place-items-center p-4 text-center">
                <Film className="size-10 text-primary/70" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-4">
            <p className="text-xs font-medium text-primary tabular-nums drop-shadow-xs">
              {metaLine.join(' · ')}
            </p>

            <h1 className="font-display text-3xl font-bold tracking-tight text-white dark:text-foreground drop-shadow-sm sm:text-5xl">
              {item.titre}
            </h1>

            {item.genre && <p className="text-sm text-white/75 dark:text-muted-foreground">{item.genre}</p>}

            {tmdbRating && (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-white dark:text-foreground tabular-nums">
                  <Star className="size-4 fill-amber-400 text-amber-400" />
                  <span>{tmdbRating.average.toFixed(1)}</span>
                  <span className="text-xs font-normal text-white/70 dark:text-muted-foreground">/ 10 TMDB</span>
                  {tmdbRating.count > 0 && (
                    <span className="text-xs font-normal text-white/70 dark:text-muted-foreground">
                      ({tmdbRating.count.toLocaleString('fr-FR')} votes)
                    </span>
                  )}
                </div>
              </div>
            )}

            {descrText && (
              <div className="max-w-3xl space-y-1.5">
                <p
                  className={`text-sm leading-relaxed text-white/90 dark:text-foreground/90 sm:text-base ${
                    !descExpanded && isLongDescr ? 'line-clamp-3' : ''
                  }`}
                >
                  {descrText}
                </p>
                {isLongDescr && (
                  <button
                    type="button"
                    onClick={() => setDescExpanded((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    <span>{descExpanded ? 'Voir moins' : 'Voir plus'}</span>
                    {descExpanded ? (
                      <ChevronUp className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Primary & secondary action row */}
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                disabled={preparingPlayer}
                onClick={() =>
                  smartlinkGate.handleWatchAttempt(() => {
                    void launchPlayer(defaultSeason, defaultEpisode);
                  })
                }
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Play className="size-4 fill-current" />
                <span>
                  {preparingPlayer
                    ? 'Ouverture…'
                    : smartlinkGate.step === '2/2' && smartlinkGate.smartlink?.secondClickLabel
                      ? smartlinkGate.smartlink.secondClickLabel
                      : savedProgress && effectiveType !== 'film'
                        ? `Reprendre S${savedProgress.season} · É${savedProgress.episode}`
                        : 'Regarder maintenant'}
                </span>
                <SmartlinkButtonCounter step={smartlinkGate.step} inverted />
              </button>

              {extractYouTubeVideoId(item.trailer) && (
                <button
                  type="button"
                  onClick={() => setModal('trailer')}
                  className="inline-flex items-center gap-2 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-slate-950 transition-colors hover:bg-slate-200 whitespace-nowrap shrink-0"
                >
                  <Video className="size-4" />
                  <span>Bande-annonce</span>
                </button>
              )}

              {isMember ? (
                <FavoriteButton item={normalizedItem} />
              ) : (
                <Link
                  to="/auth"
                  className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-black/45 px-4 py-2.5 text-sm font-medium text-white backdrop-blur transition-colors hover:bg-black/65 dark:border-border dark:bg-card dark:text-foreground dark:hover:bg-accent whitespace-nowrap shrink-0"
                >
                  <span>Se connecter pour ma liste</span>
                </Link>
              )}

              <button
                type="button"
                onClick={() => openReportModal(selectedSeason, defaultEpisode)}
                className="inline-flex items-center gap-2 rounded-lg border border-white/25 bg-black/45 px-4 py-2.5 text-sm font-medium text-white/90 backdrop-blur transition-colors hover:border-amber-400/50 hover:bg-black/65 hover:text-amber-300 dark:border-border dark:bg-card/85 dark:text-muted-foreground dark:hover:border-amber-500/40 dark:hover:bg-accent dark:hover:text-amber-400 whitespace-nowrap shrink-0"
              >
                <Flag className="size-4" />
                <span>Signaler un problème</span>
              </button>
            </div>

            <SmartlinkInlineNotice
              smartlink={smartlinkGate.smartlink}
              unlocked={smartlinkGate.unlocked}
              armedNotice={smartlinkGate.armedNotice}
            />

            {!isMember &&
              siteConfig.guestPlayerNotice?.enabled &&
              siteConfig.guestPlayerNotice.message.trim() && (
                <p className="whitespace-pre-wrap break-words text-xs text-white/80 dark:text-muted-foreground">
                  {siteConfig.guestPlayerNotice.message}
                  {siteConfig.guestPlayerNotice.ctaLabel &&
                    siteConfig.guestPlayerNotice.ctaPath && (
                      <>
                        {' '}
                        {/^https?:\/\//i.test(siteConfig.guestPlayerNotice.ctaPath) ? (
                          <a
                            href={siteConfig.guestPlayerNotice.ctaPath}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-primary underline"
                          >
                            {siteConfig.guestPlayerNotice.ctaLabel}
                          </a>
                        ) : (
                          <Link
                            to={siteConfig.guestPlayerNotice.ctaPath}
                            className="font-medium text-primary underline"
                          >
                            {siteConfig.guestPlayerNotice.ctaLabel}
                          </Link>
                        )}
                      </>
                    )}
                </p>
              )}
          </div>
        </div>
      </section>

      {/* Film Downloads: 1fichier (Link Protect) + Providers Download (direct click + Smartlink) */}
      {(() => {
        const hasOneFichier =
          (!detailData.downloadLocked && (detailData.downloads?.length ?? 0) > 0) ||
          Boolean(detailData.downloadLocked) ||
          (detailData.lockedDownloads?.length ?? 0) > 0;
        const oneFichierCount = !detailData.downloadLocked
          ? detailData.downloads?.length ?? 0
          : detailData.downloadCount ?? detailData.lockedDownloads?.length ?? 0;
        const providerDownloads = detailData.providerDownloads ?? [];
        const hasProviderDownloads = providerDownloads.length > 0;

        if (!hasOneFichier && !hasProviderDownloads) return null;

        const totalDownloadsCount = oneFichierCount + providerDownloads.length;

        return (
          <section className="mx-auto max-w-7xl px-4 pt-8 pb-2 sm:px-6">
            <div className="rounded-xl border border-border bg-card p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-lg font-semibold text-foreground">
                  {totalDownloadsCount > 0
                    ? `Liens de téléchargement (${totalDownloadsCount})`
                    : 'Liens de téléchargement'}
                </h2>
              </div>

              {hasOneFichier && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-foreground">
                        1fichier · Link Protect
                      </span>
                      {oneFichierCount > 0 && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          ({oneFichierCount})
                        </span>
                      )}
                    </div>
                    {Boolean(detailData.downloadLocked) && (
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-400">
                        {!freePlanAllowsDownloads && proPlansAllowDownloads ? (
                          <>
                            <Crown className="size-3" />
                            <span>Réservé Pro</span>
                          </>
                        ) : (
                          <>
                            <Lock className="size-3" />
                            <span>Connexion requise</span>
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  {!detailData.downloadLocked && (detailData.downloads?.length ?? 0) > 0 ? (
                    <div className="flex flex-wrap gap-2.5">
                      {detailData.downloads!.map((dl) => {
                        if (!dl.protectToken) return null;
                        const metaQs = new URLSearchParams({
                          mt: type,
                          mid: id,
                          mtitle: item.titre,
                          ...(item.poster ? { mposter: item.poster } : {}),
                        }).toString();
                        const protectHref = `/linprotect/${encodeURIComponent(dl.protectToken)}?${metaQs}`;
                        return (
                          <a
                            key={`${dl.id}-${dl.filename}-${dl.quality}`}
                            href={protectHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-primary/70 hover:bg-accent"
                          >
                            <Download className="size-3.5 shrink-0 text-primary" />
                            <span>{dl.filename || 'Télécharger'}</span>
                            {dl.lang && (
                              <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                                {dl.lang}
                              </span>
                            )}
                            {dl.quality && (
                              <span className="font-normal text-muted-foreground">· {dl.quality}</span>
                            )}
                            <ExternalLink className="size-3 shrink-0 text-muted-foreground" />
                          </a>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {(detailData.lockedDownloads?.length ?? 0) > 0 && (
                        <div className="flex flex-wrap gap-2.5">
                          {detailData.lockedDownloads!.map((dl) => (
                            <button
                              key={`locked-${dl.id}-${dl.filename}-${dl.quality}`}
                              type="button"
                              onClick={() => setLockedDownloadPrompt(dl)}
                              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-amber-500/30 bg-background/80 px-4 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-amber-400/70 hover:bg-amber-500/10"
                            >
                              <Lock className="size-3.5 shrink-0 text-amber-400" />
                              <span>{dl.filename || 'Télécharger'}</span>
                              {dl.lang && (
                                <span className="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                                  {dl.lang}
                                </span>
                              )}
                              {dl.quality && (
                                <span className="font-normal text-muted-foreground">
                                  · {dl.quality}
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                                <Crown className="size-2.5" />
                                <span>{freePlanAllowsDownloads && !isMember ? 'Membre' : 'Pro'}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                          <div className="grid size-9 shrink-0 place-items-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
                            <Lock className="size-4" />
                          </div>
                          <div className="space-y-1">
                            <p className="text-sm leading-relaxed text-muted-foreground whitespace-pre-line">
                              {!isMember
                                ? freePlanAllowsDownloads
                                  ? 'Connectez-vous pour accéder aux liens de téléchargement direct de ce film.'
                                  : 'Téléchargement protégé par le statut Pro. Connectez-vous ou souscrivez à une offre Pro pour débloquer les liens.'
                                : detailData.downloadMessage?.trim() &&
                                    detailData.downloadMessage.trim().toLowerCase() !== 'téléchargement'
                                  ? detailData.downloadMessage.trim()
                                  : 'Le téléchargement direct est protégé et réservé aux offres Pro. Souscrivez à une offre Pro pour débloquer les liens.'}
                            </p>
                            {!isMember &&
                              !freePlanAllowsDownloads &&
                              detailData.downloadMessage?.trim() &&
                              detailData.downloadMessage.trim().toLowerCase() !== 'téléchargement' && (
                                <p className="text-xs text-muted-foreground/85 whitespace-pre-line">
                                  {detailData.downloadMessage.trim()}
                                </p>
                              )}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {!isMember && (
                            <Link
                              to="/auth"
                              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-opacity ${
                                freePlanAllowsDownloads
                                  ? 'bg-primary text-primary-foreground hover:opacity-90'
                                  : 'border border-border bg-card text-foreground hover:bg-accent'
                              }`}
                            >
                              <span>Se connecter</span>
                            </Link>
                          )}
                          {(!freePlanAllowsDownloads || !isMember) && proPlansAllowDownloads && (
                            <Link
                              to="/abonnement"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                            >
                              <Crown className="size-3.5" />
                              <span>Souscrire à une offre Pro</span>
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {hasProviderDownloads && (
                <div className={`space-y-3 ${hasOneFichier ? 'border-t border-border pt-4' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                        Providers Download
                      </h3>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        ({providerDownloads.length})
                      </span>
                    </div>
                    <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400">
                      Lien direct
                    </span>
                  </div>

                  <ProviderDownloadList
                    links={providerDownloads}
                    keyPrefix={`dl:${type}:${id}`}
                    variant="wrap"
                    onTrackDownload={(provider) =>
                      api.recordDownloadEvent({
                        channel: 'providers',
                        provider,
                        itemType: type,
                        itemId: id,
                        title: item.titre,
                        poster: item.poster,
                      })
                    }
                  />
                </div>
              )}
            </div>
          </section>
        );
      })()}

      {/* Interactive Seasons Tabs & Scrollable TMDB-Enriched Episodes */}
      {(episodes.length > 0 || seasonsMeta.length > 0) && (
        <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-2xl font-semibold text-foreground tabular-nums">
                Épisodes ({episodes.filter((e) => e.available !== false).length}
                {episodes.some((e) => e.available === false) ? ` / ${episodes.length} TMDB` : ''})
              </h2>
              {activeSeasonMeta && (
                <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                  {activeSeasonMeta.name} · {activeSeasonMeta.availableCount} disponible
                  {activeSeasonMeta.availableCount > 1 ? 's' : ''} sur{' '}
                  {activeSeasonMeta.episodeCount}
                </p>
              )}
            </div>

            {rawSeasonCount > 20 && (
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={episodeFilter}
                  onChange={(e) => setEpisodeFilter(e.target.value)}
                  placeholder="Filtrer épisode ou titre…"
                  className="w-full rounded-lg border border-input bg-card py-2 pr-3 pl-9 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Season Tab Buttons (real TMDB seasons; unavailable seasons disabled) */}
          {seasonsMeta.length > 0 && (
            <div
              role="tablist"
              aria-label="Choisir une saison"
              className="mb-5 flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1.5"
            >
              {seasonsMeta.map((sMeta) => {
                const isSelected = selectedSeason === sMeta.seasonNumber;
                const disabled = !sMeta.available;
                return (
                  <button
                    key={sMeta.seasonNumber}
                    type="button"
                    role="tab"
                    disabled={disabled}
                    aria-selected={isSelected}
                    title={
                      disabled
                        ? 'Pas encore disponible sur le serveur'
                        : `${sMeta.name} (${sMeta.availableCount}/${sMeta.episodeCount})`
                    }
                    onClick={() => {
                      if (!disabled) {
                        setSelectedSeason(sMeta.seasonNumber);
                        setEpisodeFilter('');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors tabular-nums whitespace-nowrap shrink-0 ${
                      disabled
                        ? 'cursor-not-allowed bg-background/40 text-muted-foreground/45 opacity-60'
                        : isSelected
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                    }`}
                  >
                    {disabled && <Lock className="size-3 shrink-0" />}
                    <span>Saison {sMeta.seasonNumber}</span>
                    {disabled ? (
                      <span className="text-[10px] font-normal opacity-80">
                        · Pas encore disponible
                      </span>
                    ) : (
                      <span className="text-[11px] opacity-80">
                        ({sMeta.availableCount}/{sMeta.episodeCount})
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Scrollable Episodes Container */}
          {currentSeasonEpisodes.length === 0 ? (
            <div className="rounded-xl border border-border bg-card p-6 text-center text-sm text-muted-foreground">
              Aucun épisode trouvé pour ce filtre.
            </div>
          ) : (
            <div className="max-h-[38rem] overflow-y-auto rounded-xl border border-border bg-card">
              <ul className="divide-y divide-border">
                {currentSeasonEpisodes.map((ep, idx) => {
                  const code = `S${ep.saison}E${ep.episode}`;
                  const isWatched = watchedSet.has(code);
                  const isAvailable = ep.available !== false;
                  const epDownload = episodeDownloadsQuery.data?.items[code] ?? null;
                  const epProviders = ep.providerDownloads ?? [];
                  const ep1fichierCount = epDownload?.count ?? 0;
                  const epTotalDownloadCount = ep1fichierCount + epProviders.length;
                  const epHasUnlockedDownload =
                    epProviders.length > 0 ||
                    Boolean(epDownload && !epDownload.downloadLocked && ep1fichierCount > 0);

                  return (
                    <li key={`${code}-${idx}`}>
                      <div
                        className={`group flex w-full flex-col gap-3 p-4 transition-colors sm:flex-row sm:items-center sm:justify-between ${
                          isAvailable
                            ? 'hover:bg-accent/70'
                            : 'bg-background/30 opacity-60'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={preparingPlayer || !isAvailable}
                          onClick={() => {
                            if (isAvailable) {
                              smartlinkGate.handleWatchAttempt(() => {
                                void launchPlayer(ep.saison, ep.episode);
                              });
                            }
                          }}
                          className="flex min-w-0 flex-1 cursor-pointer items-start gap-4 text-left disabled:cursor-not-allowed"
                        >
                          <EpisodeStill
                            src={ep.still}
                            alt={ep.titre || `Épisode ${ep.episode}`}
                            unavailable={!isAvailable}
                          />

                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                              <span className="font-mono font-semibold text-primary">
                                S{String(ep.saison).padStart(2, '0')} · É
                                {String(ep.episode).padStart(2, '0')}
                              </span>
                              {ep.runtime && (
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="size-3" />
                                  {ep.runtime} min
                                </span>
                              )}
                              {ep.airDate && (
                                <span>
                                  {new Date(ep.airDate).toLocaleDateString('fr-FR')}
                                </span>
                              )}
                              {isWatched && isAvailable && (
                                <span className="inline-flex items-center gap-1 font-medium text-primary">
                                  <Check className="size-3.5" />
                                  <span>Vu</span>
                                </span>
                              )}
                            </div>

                            <p className="truncate text-sm font-semibold text-foreground sm:text-base">
                              {ep.titre || `Épisode ${ep.episode}`}
                            </p>

                            {ep.description && (
                              <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                                {ep.description}
                              </p>
                            )}
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center justify-end gap-2 self-end sm:self-center">
                          {isAvailable ? (
                            <>
                              <button
                                type="button"
                                disabled={preparingPlayer}
                                onClick={() =>
                                  smartlinkGate.handleWatchAttempt(() => {
                                    void launchPlayer(ep.saison, ep.episode);
                                  })
                                }
                                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-xs font-semibold text-foreground transition-colors hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                              >
                                <Play className="size-3.5 fill-current text-primary" />
                                <span>{smartlinkGate.step === '2/2' ? 'Prêt' : 'Lancer'}</span>
                                <SmartlinkButtonCounter step={smartlinkGate.step} />
                              </button>
                              {epTotalDownloadCount > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEpisodeDownloadModal({
                                      episode: ep,
                                      availability: epDownload,
                                    })
                                  }
                                  title={
                                    !epHasUnlockedDownload
                                      ? `Télécharger (${epTotalDownloadCount} lien${epTotalDownloadCount > 1 ? 's' : ''}) — Pro requis`
                                      : `Télécharger (${epTotalDownloadCount} lien${epTotalDownloadCount > 1 ? 's' : ''} disponible${epTotalDownloadCount > 1 ? 's' : ''})`
                                  }
                                  aria-label={`Télécharger S${String(ep.saison).padStart(2, '0')}E${String(ep.episode).padStart(2, '0')}`}
                                  className={`inline-flex size-8 cursor-pointer items-center justify-center rounded-lg border transition-colors ${
                                    !epHasUnlockedDownload
                                      ? 'border-amber-500/35 bg-amber-500/10 text-amber-400 hover:border-amber-400/70 hover:bg-amber-500/20'
                                      : 'border-border bg-background text-primary hover:border-primary/60 hover:bg-primary/10'
                                  }`}
                                >
                                  <Download className="size-4" />
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/50 px-3 py-1.5 text-xs font-medium text-muted-foreground whitespace-nowrap">
                              <Lock className="size-3.5" />
                              <span>Pas encore disponible</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Casting */}
      {detailData.cast.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          <h2 className="mb-5 font-display text-2xl font-semibold text-foreground">Distribution</h2>
          <div className="grid grid-cols-3 gap-5 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-9">
            {detailData.cast.map((member, idx) => (
              <CastCard key={`${member.nom}-${idx}`} member={member} />
            ))}
          </div>
        </section>
      )}

      {/* Related titles */}
      {detailData.related.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          <h2 className="mb-5 font-display text-2xl font-semibold text-foreground">À voir aussi</h2>
          <div className="grid grid-cols-3 gap-2.5 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
            {detailData.related.slice(0, 6).map((rel) => (
              <PosterCard key={`rel-${rel.id}`} item={rel} />
            ))}
          </div>
        </section>
      )}

      {/* Same genre */}
      {detailData.sameGenre.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
          <h2 className="mb-5 font-display text-2xl font-semibold text-foreground">
            Dans le même genre
          </h2>
          <div className="grid grid-cols-3 gap-2.5 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
            {detailData.sameGenre.map((g) => (
              <PosterCard key={`genre-${g.id}`} item={g} />
            ))}
          </div>
        </section>
      )}

      {/* Community comments & mentions */}
      <CommentsSection itemType={type} itemId={id} itemTitle={item.titre} />

      {/* Fullscreen Watch Modal */}
      {modal === 'watch' && playerUrl && (
        <div
          ref={watchModalRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Lecture de ${item.titre}`}
          className="fixed inset-0 z-50 flex flex-col bg-black"
        >
          <div className="flex items-center justify-between gap-4 border-b border-white/10 bg-zinc-950 px-4 py-3">
            <div className="min-w-0">
              <p className="truncate font-display text-sm font-semibold text-white sm:text-base">
                {item.titre}
                {effectiveType !== 'film' && (
                  <span className="ml-2 font-mono text-xs font-normal text-amber-400 tabular-nums">
                    S{activeEpisode.season} · É{activeEpisode.episode}
                  </span>
                )}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {nextEpisode && (
                <button
                  type="button"
                  onClick={() => void launchPlayer(nextEpisode.saison, nextEpisode.episode)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                >
                  <SkipForward className="size-3.5" />
                  <span>
                    Épisode suivant (S{nextEpisode.saison}·É{nextEpisode.episode})
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPlayerReloadNonce((n) => n + 1)}
                title="Recharger le lecteur"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                <RotateCw className="size-3.5" />
                <span className="hidden sm:inline">Recharger</span>
              </button>
              <button
                type="button"
                onClick={() => void toggleElementFullscreen(watchModalRef.current)}
                title={watchFullscreen ? 'Quitter le plein écran' : 'Plein écran'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                {watchFullscreen ? (
                  <Minimize2 className="size-3.5" />
                ) : (
                  <Maximize2 className="size-3.5" />
                )}
                <span className="hidden sm:inline">
                  {watchFullscreen ? 'Réduire' : 'Plein écran'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => openReportModal(activeEpisode.season, activeEpisode.episode)}
                title="Signaler un lien cassé ou mauvais épisode"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                <Flag className="size-3.5" />
                <span className="hidden sm:inline">Signaler</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (isFullscreenActive()) {
                    void toggleElementFullscreen(watchModalRef.current);
                  }
                  setWatchingItem(null);
                  setModal(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap shrink-0"
              >
                <X className="size-4" />
                <span>Fermer</span>
              </button>
            </div>
          </div>

          <div className="relative flex-1 bg-black">
            <EmbedPlayerFrame
              src={playerUrl}
              title={`Regarder — ${item.titre}`}
              reloadKey={playerReloadNonce}
              onReload={() => setPlayerReloadNonce((n) => n + 1)}
            />
          </div>
        </div>
      )}

      {/* Trailer Modal */}
      {modal === 'trailer' && (() => {
        const youtubeId = extractYouTubeVideoId(item.trailer);
        if (!youtubeId) return null;
        const originParam =
          typeof window !== 'undefined' && window.location?.origin
            ? `&origin=${encodeURIComponent(window.location.origin)}`
            : '';
        const embedSrc = `https://www.youtube.com/embed/${youtubeId}?autoplay=1&rel=0&playsinline=1&enablejsapi=1${originParam}`;
        const externalUrl = `https://www.youtube.com/watch?v=${youtubeId}`;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Bande-annonce de ${item.titre}`}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
            onClick={() => setModal(null)}
          >
            <div className="w-full max-w-4xl space-y-3" onClick={(e) => e.stopPropagation()}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="truncate font-display text-lg font-semibold text-white">
                  Bande-annonce — {item.titre}
                </h2>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={externalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap"
                  >
                    <ExternalLink className="size-3.5" />
                    <span>Ouvrir sur YouTube</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 whitespace-nowrap"
                  >
                    <X className="size-4" />
                    <span>Fermer</span>
                  </button>
                </div>
              </div>
              <div className="aspect-video w-full overflow-hidden rounded-xl border border-border bg-black shadow-2xl">
                <iframe
                  src={embedSrc}
                  title={`Bande-annonce — ${item.titre}`}
                  referrerPolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Broken Stream / Wrong Episode Report Modal */}
      {reportModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Signaler un problème de lecture"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setReportModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold text-foreground">
                  Signaler un problème
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {item.titre} · {TYPE_LABELS[effectiveType]}
                </p>
              </div>
              <button
                type="button"
                aria-label="Fermer"
                onClick={() => setReportModalOpen(false)}
                className="rounded-lg border border-border p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmitReport(e)} className="space-y-4">
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-muted-foreground">
                  Type de problème
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {[
                    'Lien mort / ne charge pas',
                    'Lien de téléchargement manquant ou ne marche plus',
                    'Mauvais film ou épisode',
                    'Son / audio décalé',
                    'Sous-titres manquants',
                    'Autre problème',
                  ].map((label) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => setReportReason(label)}
                      className={`rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                        reportReason === label
                          ? 'border-primary bg-primary/15 text-primary'
                          : 'border-border bg-background text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {effectiveType !== 'film' && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">Saison</span>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={reportSeason}
                      onChange={(e) => setReportSeason(Math.max(1, Number(e.target.value) || 1))}
                      className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-muted-foreground">Épisode</span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={reportEpisode}
                      onChange={(e) => setReportEpisode(Math.max(1, Number(e.target.value) || 1))}
                      className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground tabular-nums focus:border-primary focus:outline-none"
                    />
                  </label>
                </div>
              )}

              <label className="block text-xs">
                <span className="mb-1 block font-medium text-muted-foreground">
                  Détails complémentaires (optionnel)
                </span>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Ex : Écran noir après 5s, ou erreur 404 sur le lecteur…"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReportModalOpen(false)}
                  className="rounded-lg border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={reportSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  <Flag className="size-3.5" />
                  <span>{reportSubmitting ? 'Envoi…' : 'Envoyer le signalement'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Guest Auth Alert Dialog */}
      {guestAuthAlertOpen && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="guest-report-alert-title"
          aria-describedby="guest-report-alert-desc"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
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
                <h2 id="guest-report-alert-title" className="font-display text-base font-bold text-foreground">
                  Connexion requise
                </h2>
                <p id="guest-report-alert-desc" className="text-sm text-muted-foreground">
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

      {/* Locked Download Prompt Dialog */}
      {lockedDownloadPrompt && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="locked-download-dialog-title"
          aria-describedby="locked-download-dialog-desc"
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
          onClick={() => setLockedDownloadPrompt(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <Crown className="size-5" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <h2
                  id="locked-download-dialog-title"
                  className="font-display text-base font-bold text-foreground"
                >
                  {!isMember
                    ? freePlanAllowsDownloads
                      ? 'Connexion requise pour télécharger'
                      : 'Connexion ou offre Pro requise'
                    : 'Téléchargement réservé aux offres Pro'}
                </h2>
                <p className="truncate text-xs font-medium text-primary">
                  {lockedDownloadPrompt.filename}
                  {lockedDownloadPrompt.quality ? ` · ${lockedDownloadPrompt.quality}` : ''}
                </p>
                <p
                  id="locked-download-dialog-desc"
                  className="pt-1 text-sm leading-relaxed text-muted-foreground"
                >
                  {!isMember
                    ? freePlanAllowsDownloads
                      ? 'Connectez-vous à votre compte pour accéder à ce lien de téléchargement.'
                      : 'Ce lien de téléchargement est protégé par le statut Pro. Connectez-vous ou souscrivez à une offre Pro pour le débloquer.'
                    : detailData.downloadMessage?.trim() &&
                        detailData.downloadMessage.trim().toLowerCase() !== 'téléchargement'
                      ? detailData.downloadMessage.trim()
                      : 'Votre offre actuelle ne permet pas ce téléchargement. Souscrivez à une offre Pro pour débloquer ce lien.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setLockedDownloadPrompt(null)}
                className="rounded-lg border border-border px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Fermer
              </button>
              {!isMember && (
                <Link
                  to="/auth"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-opacity ${
                    freePlanAllowsDownloads
                      ? 'bg-primary text-primary-foreground hover:opacity-90'
                      : 'border border-border bg-background text-foreground hover:bg-accent'
                  }`}
                >
                  <span>Se connecter</span>
                </Link>
              )}
              {(!freePlanAllowsDownloads || !isMember) && proPlansAllowDownloads && (
                <Link
                  to="/abonnement"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                >
                  <Crown className="size-3.5" />
                  <span>Souscrire à une offre Pro</span>
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Episode Download Links Selection Dialog */}
      {episodeDownloadModal &&
        (() => {
          const modalAvailability = episodeDownloadModal.availability;
          const modalProviders = episodeDownloadModal.episode.providerDownloads ?? [];
          const modal1fichierCount = modalAvailability?.count ?? 0;
          const modalTotalCount = modal1fichierCount + modalProviders.length;

          return (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="episode-download-dialog-title"
              className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
              onClick={() => setEpisodeDownloadModal(null)}
            >
              <div
                className="w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="font-mono text-xs font-semibold text-primary tabular-nums">
                      S{String(episodeDownloadModal.episode.saison).padStart(2, '0')} · É
                      {String(episodeDownloadModal.episode.episode).padStart(2, '0')}
                    </p>
                    <h2
                      id="episode-download-dialog-title"
                      className="font-display truncate text-base font-bold text-foreground"
                    >
                      {episodeDownloadModal.episode.titre ||
                        `Épisode ${episodeDownloadModal.episode.episode}`}
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      {modalTotalCount} lien{modalTotalCount > 1 ? 's' : ''} de téléchargement
                      disponible{modalTotalCount > 1 ? 's' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Fermer"
                    onClick={() => setEpisodeDownloadModal(null)}
                    className="rounded-lg border border-border p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
                  {modalAvailability && modal1fichierCount > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
                            1fichier · Link Protect
                          </span>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            ({modal1fichierCount})
                          </span>
                        </div>
                        {modalAvailability.downloadLocked && (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-400">
                            <Crown className="size-2.5" />
                            <span>{freePlanAllowsDownloads && !isMember ? 'Membre' : 'Pro'}</span>
                          </span>
                        )}
                      </div>

                      {!modalAvailability.downloadLocked ? (
                        <div className="space-y-2">
                          {modalAvailability.downloads.map((dl) => {
                            if (!dl.protectToken) return null;
                            const metaQs = new URLSearchParams({
                              mt: type,
                              mid: id,
                              mtitle: item.titre,
                              ...(item.poster ? { mposter: item.poster } : {}),
                            }).toString();
                            const protectHref = `/linprotect/${encodeURIComponent(dl.protectToken)}?${metaQs}`;
                            return (
                              <a
                                key={`ep-dl-${dl.id}-${dl.filename}-${dl.quality}-${dl.lang ?? ''}`}
                                href={protectHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-background px-4 py-3 text-left transition-colors hover:border-primary/70 hover:bg-accent"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-3">
                                  <Download className="size-4 shrink-0 text-primary" />
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-xs font-semibold text-foreground">
                                      {dl.filename || 'Télécharger'}
                                    </p>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                      {dl.lang && (
                                        <span className="inline-flex items-center rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-primary">
                                          {dl.lang}
                                        </span>
                                      )}
                                      {dl.quality && (
                                        <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                          {dl.quality}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
                              </a>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {(modalAvailability.lockedDownloads?.length ?? 0) > 0 && (
                            <div className="space-y-2">
                              {modalAvailability.lockedDownloads!.map((dl) => (
                                <div
                                  key={`ep-locked-${dl.id}-${dl.filename}-${dl.quality}-${dl.lang ?? ''}`}
                                  className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-background/80 px-4 py-2.5"
                                >
                                  <div className="flex min-w-0 flex-1 items-center gap-3">
                                    <Lock className="size-3.5 shrink-0 text-amber-400" />
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-xs font-semibold text-foreground">
                                        {dl.filename || 'Télécharger'}
                                      </p>
                                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                        {dl.lang && (
                                          <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">
                                            {dl.lang}
                                          </span>
                                        )}
                                        {dl.quality && (
                                          <span className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                            {dl.quality}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-amber-400">
                                    <Crown className="size-2.5" />
                                    <span>{freePlanAllowsDownloads && !isMember ? 'Membre' : 'Pro'}</span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3">
                            <p className="text-xs leading-relaxed text-muted-foreground whitespace-pre-line">
                              {!isMember
                                ? freePlanAllowsDownloads
                                  ? 'Connectez-vous à votre compte pour accéder aux liens de téléchargement de cet épisode.'
                                  : 'Téléchargement protégé par le statut Pro. Connectez-vous ou souscrivez à une offre Pro pour débloquer ces liens.'
                                : modalAvailability.downloadMessage?.trim() &&
                                    modalAvailability.downloadMessage.trim().toLowerCase() !==
                                      'téléchargement'
                                  ? modalAvailability.downloadMessage.trim()
                                  : 'Le téléchargement direct est protégé et réservé aux offres Pro. Souscrivez à une offre Pro pour débloquer ces liens.'}
                            </p>
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {!isMember && (
                                <Link
                                  to="/auth"
                                  onClick={() => setEpisodeDownloadModal(null)}
                                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-opacity ${
                                    freePlanAllowsDownloads
                                      ? 'bg-primary text-primary-foreground hover:opacity-90'
                                      : 'border border-border bg-card text-foreground hover:bg-accent'
                                  }`}
                                >
                                  <span>Se connecter</span>
                                </Link>
                              )}
                              {(!freePlanAllowsDownloads || !isMember) && proPlansAllowDownloads && (
                                <Link
                                  to="/abonnement"
                                  onClick={() => setEpisodeDownloadModal(null)}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
                                >
                                  <Crown className="size-3.5" />
                                  <span>Souscrire à une offre Pro</span>
                                </Link>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {modalProviders.length > 0 && (
                    <div
                      className={`space-y-2.5 ${modal1fichierCount > 0 ? 'border-t border-border pt-4' : ''}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-foreground">
                            Providers Download
                          </h3>
                          <span className="text-xs text-muted-foreground tabular-nums">
                            ({modalProviders.length})
                          </span>
                        </div>
                        <span className="inline-flex items-center rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400">
                          Lien direct
                        </span>
                      </div>

                      <ProviderDownloadList
                        links={modalProviders}
                        keyPrefix={`dl:${type}:${id}:s${episodeDownloadModal.episode.saison}e${episodeDownloadModal.episode.episode}`}
                        variant="stack"
                        onTrackDownload={(provider) =>
                          api.recordDownloadEvent({
                            channel: 'providers',
                            provider,
                            itemType: type,
                            itemId: id,
                            title: item.titre,
                            poster: item.poster,
                          })
                        }
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
}
