import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Hls from 'hls.js';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Maximize2,
  Mic,
  MicOff,
  PictureInPicture2,
  Play,
  Radio,
  RefreshCw,
  Search,
  Tv,
  Volume2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { TvChannel } from '../shared/types';
import { api, useAuth } from '../lib/client';
import { useDocumentTitle } from '../lib/siteConfig';
import { ThemedSelect } from '../components/ThemedSelect';
import { toggleElementFullscreen, unlockScreenOrientation } from '../lib/orientation';

const GUEST_TV_FAVORITES_KEY = 'tapenaka_tv_favorites_v1';
const GUEST_TV_RECENT_KEY = 'tapenaka_tv_recent_v1';

const CATEGORY_LABELS: Record<string, string> = {
  auto: 'Auto',
  animation: 'Animation',
  business: 'Entreprise',
  classic: 'Classique',
  comedy: 'Comédie',
  cooking: 'Cuisine',
  culture: 'Culture',
  documentary: 'Documentaire',
  education: 'Éducation',
  entertainment: 'Divertissement',
  family: 'Famille',
  general: 'Généraliste',
  kids: 'Jeunesse',
  legislative: 'Institutionnel',
  lifestyle: 'Art de vivre',
  movies: 'Cinéma',
  music: 'Musique',
  news: 'Actualités',
  outdoor: 'Plein air',
  relax: 'Détente',
  religious: 'Religion',
  science: 'Science',
  series: 'Séries',
  shop: 'Téléachat',
  sports: 'Sport',
  travel: 'Voyage',
  weather: 'Météo',
  xxx: 'Adulte',
};

function formatCategoryLabel(cat: string): string {
  const key = cat.trim().toLowerCase();
  if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];
  return cat ? cat.charAt(0).toUpperCase() + cat.slice(1) : 'TV';
}

function readGuestIds(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function writeGuestIds(key: string, ids: string[], limit: number): void {
  try {
    localStorage.setItem(key, JSON.stringify(ids.slice(0, limit)));
  } catch {
    // Ignore storage quota errors
  }
}

function ChannelLogo({
  logo,
  name,
  className = 'size-12 rounded-xl',
}: {
  logo: string | null;
  name: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (!logo || failed) {
    return (
      <div
        className={`flex items-center justify-center border border-border/70 bg-background/90 text-muted-foreground ${className}`}
      >
        <Tv className="size-5 text-primary/80" />
      </div>
    );
  }

  return (
    <div
      className={`flex items-center justify-center overflow-hidden border border-border/70 bg-background/90 p-1.5 ${className}`}
    >
      <img
        src={logo}
        alt={name}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="max-h-full max-w-full object-contain"
      />
    </div>
  );
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results?: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function TvPage() {
  const { isMember } = useAuth();
  const queryClient = useQueryClient();

  const [selectedCountry, setSelectedCountry] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedQuery, setDebouncedQuery] = useState<string>('');
  const [viewTab, setViewTab] = useState<'all' | 'favorites'>('all');
  const [page, setPage] = useState<number>(1);

  const [activeChannel, setActiveChannel] = useState<TvChannel | null>(null);
  const [activeStreamIndex, setActiveStreamIndex] = useState<number>(0);
  const [useProxyFallback, setUseProxyFallback] = useState<boolean>(false);
  const [playerStatus, setPlayerStatus] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [playerError, setPlayerError] = useState<string | null>(null);
  const [floatingMini, setFloatingMini] = useState<boolean>(false);
  const [mobilePinned, setMobilePinned] = useState<boolean>(false);
  const [mobilePinDismissed, setMobilePinDismissed] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);

  const [guestFavoriteIds, setGuestFavoriteIds] = useState<string[]>(() =>
    readGuestIds(GUEST_TV_FAVORITES_KEY)
  );
  const [guestRecentIds, setGuestRecentIds] = useState<string[]>(() =>
    readGuestIds(GUEST_TV_RECENT_KEY)
  );

  const videoRef = useRef<HTMLVideoElement>(null);
  const playerBoxRef = useRef<HTMLDivElement>(null);
  const playerSentinelRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const speechRef = useRef<SpeechRecognitionInstance | null>(null);

  useDocumentTitle('TV en direct');

  useEffect(() => {
    const updatePinState = () => {
      const sentinel = playerSentinelRef.current;
      const isMobileViewport = window.innerWidth < 1024;
      if (!sentinel || !isMobileViewport || floatingMini || !activeChannel) {
        setMobilePinned(false);
        if (!isMobileViewport || window.scrollY <= 12) {
          setMobilePinDismissed(false);
        }
        return;
      }

      const headerRect = document.querySelector('header')?.getBoundingClientRect();
      const stickyThreshold = headerRect ? Math.max(56, Math.round(headerRect.bottom)) : 65;
      const rect = sentinel.getBoundingClientRect();

      if (rect.top >= stickyThreshold - 4) {
        setMobilePinned(false);
        setMobilePinDismissed(false);
      } else if (!mobilePinDismissed) {
        setMobilePinned(true);
      } else {
        setMobilePinned(false);
      }
    };

    updatePinState();
    window.addEventListener('scroll', updatePinState, { passive: true });
    window.addEventListener('resize', updatePinState, { passive: true });
    return () => {
      window.removeEventListener('scroll', updatePinState);
      window.removeEventListener('resize', updatePinState);
    };
  }, [floatingMini, activeChannel, mobilePinDismissed]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 240);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const metaQuery = useQuery({
    queryKey: ['tv-meta', selectedCountry ?? 'default'],
    queryFn: () => api.tvMeta(selectedCountry ?? undefined),
    staleTime: 60_000,
    retry: false,
  });

  const effectiveCountry =
    selectedCountry ?? metaQuery.data?.config.defaultCountry ?? 'FR';

  const userStateQuery = useQuery({
    queryKey: ['tv-state', isMember ? 'member' : 'guest'],
    queryFn: () => api.tvState(),
    enabled: isMember,
    staleTime: 30_000,
  });

  const favoriteIds = useMemo(
    () => (isMember ? (userStateQuery.data?.favoriteIds ?? []) : guestFavoriteIds),
    [isMember, userStateQuery.data?.favoriteIds, guestFavoriteIds]
  );

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);

  const guestRecentChannelsQuery = useQuery({
    queryKey: ['tv-recent-hydrate', guestRecentIds.join(',')],
    queryFn: () => api.tvChannels({ ids: guestRecentIds, limit: 12, page: 1 }),
    enabled: !isMember && guestRecentIds.length > 0,
    staleTime: 60_000,
  });

  const recentChannels = useMemo(() => {
    if (isMember) {
      return userStateQuery.data?.recentChannels ?? [];
    }
    const list = guestRecentChannelsQuery.data?.channels ?? [];
    const byId = new Map(list.map((ch) => [ch.id, ch]));
    return guestRecentIds.map((id) => byId.get(id)).filter((c): c is TvChannel => Boolean(c));
  }, [isMember, userStateQuery.data?.recentChannels, guestRecentChannelsQuery.data?.channels, guestRecentIds]);

  const channelsQuery = useQuery({
    queryKey: [
      'tv-channels',
      viewTab,
      effectiveCountry,
      selectedCategory,
      debouncedQuery,
      viewTab === 'favorites' ? favoriteIds.join(',') : '',
      page,
    ],
    queryFn: () => {
      if (viewTab === 'favorites') {
        if (favoriteIds.length === 0) {
          return Promise.resolve({
            enabled: true,
            total: 0,
            page: 1,
            limit: 60,
            totalPages: 1,
            channels: [],
            categories: [],
            sourceStatus: 'live' as const,
            lastUpdatedAt: null,
          });
        }
        return api.tvChannels({
          ids: favoriteIds,
          q: debouncedQuery,
          category: selectedCategory,
          page,
          limit: 60,
        });
      }
      return api.tvChannels({
        country: effectiveCountry,
        category: selectedCategory,
        q: debouncedQuery,
        page,
        limit: 60,
      });
    },
    enabled: metaQuery.data?.config.enabled !== false,
    staleTime: 30_000,
  });

  const toggleFavoriteMutation = useMutation({
    mutationFn: (channelId: string) => api.tvToggleFavorite(channelId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tv-state'] });
    },
  });

  const recordRecentMutation = useMutation({
    mutationFn: (channelId: string) => api.tvRecordRecent(channelId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['tv-state'] });
    },
  });

  const handleToggleFavorite = useCallback(
    (channel: TvChannel) => {
      if (isMember) {
        const wasFav = favoriteSet.has(channel.id);
        toggleFavoriteMutation.mutate(channel.id);
        toast.success(
          wasFav
            ? `${channel.name} retirée des favoris`
            : `${channel.name} ajoutée aux favoris`
        );
      } else {
        setGuestFavoriteIds((prev) => {
          const exists = prev.includes(channel.id);
          const next = exists
            ? prev.filter((id) => id !== channel.id)
            : [channel.id, ...prev].slice(0, 200);
          writeGuestIds(GUEST_TV_FAVORITES_KEY, next, 200);
          toast.success(
            exists
              ? `${channel.name} retirée des favoris`
              : `${channel.name} ajoutée aux favoris`
          );
          return next;
        });
      }
    },
    [isMember, favoriteSet, toggleFavoriteMutation]
  );

  const selectChannel = useCallback(
    (channel: TvChannel) => {
      setActiveChannel(channel);
      setActiveStreamIndex(0);
      setUseProxyFallback(false);
      setPlayerError(null);
      setPlayerStatus('loading');
      setMobilePinDismissed(false);

      if (isMember) {
        recordRecentMutation.mutate(channel.id);
      } else {
        setGuestRecentIds((prev) => {
          const next = [channel.id, ...prev.filter((id) => id !== channel.id)].slice(0, 12);
          writeGuestIds(GUEST_TV_RECENT_KEY, next, 12);
          return next;
        });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [isMember, recordRecentMutation]
  );

  // Auto-select first recent channel or first country channel on initial load
  useEffect(() => {
    if (activeChannel) return;
    if (recentChannels.length > 0) {
      setActiveChannel(recentChannels[0]);
      return;
    }
    const first = channelsQuery.data?.channels[0];
    if (first) {
      setActiveChannel(first);
    }
  }, [activeChannel, recentChannels, channelsQuery.data?.channels]);

  const currentStream =
    activeChannel?.streams[activeStreamIndex] ?? activeChannel?.streams[0] ?? null;

  const allowStreamProxy = metaQuery.data?.config.allowStreamProxy !== false;

  const resolvedPlaybackUrl = useMemo(() => {
    if (!currentStream) return null;
    if (!useProxyFallback || !allowStreamProxy) {
      return currentStream.url;
    }
    const refPart = currentStream.referrer
      ? `&ref=${encodeURIComponent(currentStream.referrer)}`
      : '';
    return `/api/tv/stream-proxy?url=${encodeURIComponent(currentStream.url)}${refPart}`;
  }, [currentStream, useProxyFallback, allowStreamProxy]);

  // Attach HLS.js / native video playback cleanly
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !resolvedPlaybackUrl || !currentStream) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    let cancelled = false;
    setPlayerStatus('loading');
    setPlayerError(null);

    const isLikelyHls =
      /\.m3u8(\?|$)/i.test(currentStream.url) ||
      ! /\.(mp4|webm|ogg|mpd)(\?|$)/i.test(currentStream.url);

    const onCanPlay = () => {
      if (cancelled) return;
      setPlayerStatus('playing');
      setPlayerError(null);
    };

    const onPlaying = () => {
      if (cancelled) return;
      setPlayerStatus('playing');
      setPlayerError(null);
    };

    const onVideoError = () => {
      if (cancelled) return;
      if (!useProxyFallback && allowStreamProxy) {
        setUseProxyFallback(true);
        return;
      }
      setPlayerStatus('error');
      setPlayerError('Flux temporairement hors ligne ou bloqué par le diffuseur.');
    };

    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('error', onVideoError);

    if (isLikelyHls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: true,
        backBufferLength: 30,
      });
      hlsRef.current = hls;

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (cancelled) return;
        setPlayerStatus('playing');
        void video.play().catch(() => {
          // Autoplay may be blocked without user interaction; native controls remain clickable
        });
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (cancelled || !data.fatal) return;
        if (data.type === Hls.ErrorTypes.NETWORK_ERROR && !useProxyFallback && allowStreamProxy) {
          hls.destroy();
          hlsRef.current = null;
          setUseProxyFallback(true);
          return;
        }
        if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
          hls.recoverMediaError();
          return;
        }
        hls.destroy();
        hlsRef.current = null;
        setPlayerStatus('error');
        setPlayerError('Impossible de charger ce flux vidéo.');
      });

      hls.loadSource(resolvedPlaybackUrl);
      hls.attachMedia(video);
    } else {
      video.src = resolvedPlaybackUrl;
      void video.play().catch(() => {});
    }

    return () => {
      cancelled = true;
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('error', onVideoError);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [resolvedPlaybackUrl, currentStream, useProxyFallback, allowStreamProxy]);

  useEffect(() => {
    const onFsChange = () => {
      unlockScreenOrientation();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleMiniPlayer = async () => {
    const video = videoRef.current;
    if (video && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled) {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else {
          await video.requestPictureInPicture();
        }
        return;
      } catch {
        // Fallback to docked mini-player below
      }
    }
    setFloatingMini((prev) => !prev);
  };

  const handleFullscreen = async () => {
    const box = playerBoxRef.current;
    const video = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    }) | null;
    try {
      const toggled = await toggleElementFullscreen(box);
      if (toggled || document.fullscreenElement) return;
      if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      }
    } catch {
      toast.error('Mode plein écran bloqué par ce navigateur.');
    }
  };

  const cycleStream = () => {
    if (!activeChannel || activeChannel.streams.length <= 1) return;
    setActiveStreamIndex((prev) => (prev + 1) % activeChannel.streams.length);
    setUseProxyFallback(false);
    setPlayerError(null);
  };

  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  const toggleVoiceSearch = () => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (isListening && speechRef.current) {
      speechRef.current.stop();
      setIsListening(false);
      return;
    }
    try {
      const rec = new Ctor();
      rec.lang = 'fr-FR';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (ev) => {
        const transcript = ev.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setSearchInput(transcript);
          setPage(1);
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      speechRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
    }
  };

  const countryOptions = useMemo(() => {
    const countries = metaQuery.data?.countries ?? [];
    const total = metaQuery.data?.totalChannels ?? 0;
    return [
      { value: 'ALL', label: `Tous les pays (${total})` },
      ...countries.map((c) => ({
        value: c.code,
        label: `${c.code} ${c.name} (${c.count})`,
      })),
    ];
  }, [metaQuery.data?.countries, metaQuery.data?.totalChannels]);

  const categories = channelsQuery.data?.categories ?? metaQuery.data?.categories ?? [];
  const channels = channelsQuery.data?.channels ?? [];
  const totalCount = channelsQuery.data?.total ?? 0;
  const totalPages = channelsQuery.data?.totalPages ?? 1;

  if (metaQuery.isError) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-14 text-center sm:px-6">
        <div className="rounded-2xl border border-border bg-card p-8 space-y-3">
          <Tv className="mx-auto size-10 text-primary" />
          <h1 className="font-display text-2xl font-bold text-foreground">
            TV en direct réservée aux membres
          </h1>
          <p className="text-sm text-muted-foreground">
            Connectez-vous pour accéder au bouquet de chaînes TV en direct.
          </p>
          <div className="pt-2">
            <Link
              to="/auth"
              className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              Se connecter
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (metaQuery.data && !metaQuery.data.config.enabled) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-14 text-center sm:px-6">
        <div className="rounded-2xl border border-border bg-card p-8 space-y-3">
          <Tv className="mx-auto size-10 text-muted-foreground" />
          <h1 className="font-display text-2xl font-bold text-foreground">
            TV en direct désactivée
          </h1>
          <p className="text-sm text-muted-foreground">
            La diffusion TV en direct est actuellement désactivée par l’administrateur.
          </p>
        </div>
      </main>
    );
  }

  const isActiveFavorite = activeChannel ? favoriteSet.has(activeChannel.id) : false;

  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-4 sm:px-6 sm:py-6">
      {/* Top Broadcast Stage: Responsive 1-col on mobile (exact match), 12-col split on desktop */}
      <section aria-label="Lecteur TV en direct" className="grid gap-4 lg:grid-cols-12 lg:items-start">
        {/* Left/Top: Video Player + Active Channel Header + Quick Actions */}
        <div className="space-y-3 lg:col-span-8">
          <div ref={playerSentinelRef} className="relative aspect-video w-full">
            <div
              ref={playerBoxRef}
              className={
                floatingMini
                  ? 'fixed bottom-20 right-3 z-50 aspect-video w-72 overflow-hidden rounded-2xl border border-border bg-black shadow-2xl md:bottom-6 md:right-6 md:w-96'
                  : mobilePinned
                    ? 'fixed top-[65px] inset-x-0 z-30 aspect-video max-h-[36dvh] w-full overflow-hidden border-b border-border bg-black shadow-xl lg:static lg:max-h-none lg:rounded-2xl lg:border'
                    : 'relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-black shadow-xl'
              }
            >
              {floatingMini && (
                <button
                  type="button"
                  onClick={() => setFloatingMini(false)}
                  aria-label="Agrandir le mini-lecteur"
                  className="absolute top-2 right-2 z-20 inline-flex size-8 items-center justify-center rounded-lg bg-black/75 text-white hover:bg-black"
                >
                  <X className="size-4" />
                </button>
              )}

              {!floatingMini && mobilePinned && (
                <button
                  type="button"
                  onClick={() => {
                    setMobilePinDismissed(true);
                    setMobilePinned(false);
                  }}
                  aria-label="Détacher la vidéo du haut"
                  className="absolute top-2 right-2 z-20 inline-flex size-8 items-center justify-center rounded-lg bg-black/70 text-white hover:bg-black lg:hidden"
                >
                  <X className="size-4" />
                </button>
              )}

            <video
              ref={videoRef}
              controls
              playsInline
              autoPlay
              className="h-full w-full bg-black object-contain"
            />

            {!activeChannel && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 px-4 text-center">
                <Radio className="size-8 text-primary" />
                <p className="text-sm font-medium text-white">
                  Sélectionnez une chaîne pour démarrer la lecture
                </p>
              </div>
            )}

            {activeChannel && playerStatus === 'loading' && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/45">
                <div className="inline-flex items-center gap-2 rounded-xl bg-black/80 px-3.5 py-2 text-xs font-medium text-white backdrop-blur-sm">
                  <RefreshCw className="size-3.5 animate-spin text-primary" />
                  <span>Connexion au flux{useProxyFallback ? ' (relais)' : ''}…</span>
                </div>
              </div>
            )}

            {activeChannel && playerStatus === 'error' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/88 px-6 text-center">
                <Volume2 className="size-8 text-muted-foreground" />
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-white">{activeChannel.name}</p>
                  <p className="text-xs text-white/70">
                    {playerError || 'Flux temporairement indisponible.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setUseProxyFallback(false);
                      setPlayerError(null);
                      setPlayerStatus('loading');
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-white px-4 text-xs font-semibold text-black hover:bg-white/90"
                  >
                    <RefreshCw className="size-3.5" />
                    <span>Réessayer</span>
                  </button>
                  {activeChannel.streams.length > 1 && (
                    <button
                      type="button"
                      onClick={cycleStream}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-4 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      <Play className="size-3.5" />
                      <span>
                        Flux suivant ({((activeStreamIndex + 1) % activeChannel.streams.length) + 1}/
                        {activeChannel.streams.length})
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
            </div>
          </div>

          {/* Active Channel Info Card */}
          {activeChannel && (
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-3.5 sm:px-4">
              <div className="flex min-w-0 items-center gap-3.5">
                <ChannelLogo
                  logo={activeChannel.logo}
                  name={activeChannel.name}
                  className="size-12 shrink-0 rounded-xl"
                />
                <div className="min-w-0">
                  <h1 className="truncate font-display text-lg font-bold text-foreground sm:text-xl">
                    {activeChannel.name}
                  </h1>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground tabular-nums">
                    {activeChannel.country} ·{' '}
                    {activeChannel.categories.slice(0, 2).map(formatCategoryLabel).join(', ')} · flux{' '}
                    {activeStreamIndex + 1}/{activeChannel.streams.length}
                    {currentStream?.quality ? ` · ${currentStream.quality}` : ''}
                  </p>
                </div>
              </div>

              {activeChannel.streams.length > 1 && (
                <button
                  type="button"
                  onClick={cycleStream}
                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground hover:border-primary/60 whitespace-nowrap"
                >
                  <RefreshCw className="size-3.5 text-primary" />
                  <span>
                    Flux {activeStreamIndex + 1}/{activeChannel.streams.length}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Action Buttons Row: Préféré · Mini-lecteur · Plein écran */}
          {activeChannel && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleToggleFavorite(activeChannel)}
                aria-pressed={isActiveFavorite}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
                  isActiveFavorite
                    ? 'border-primary/60 bg-primary/15 text-primary'
                    : 'border-border bg-card text-foreground hover:border-primary/50'
                }`}
              >
                <Heart
                  className={`size-4 ${isActiveFavorite ? 'fill-primary text-primary' : ''}`}
                />
                <span>Préféré</span>
              </button>

              <button
                type="button"
                onClick={() => void handleMiniPlayer()}
                aria-pressed={floatingMini}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
                  floatingMini
                    ? 'border-primary/60 bg-primary/15 text-primary'
                    : 'border-border bg-card text-foreground hover:border-primary/50'
                }`}
              >
                <PictureInPicture2 className="size-4" />
                <span>Mini-lecteur</span>
              </button>

              <button
                type="button"
                onClick={() => void handleFullscreen()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-card px-4 text-xs font-semibold text-foreground transition-colors hover:border-primary/50 sm:text-sm whitespace-nowrap"
              >
                <Maximize2 className="size-4" />
                <span>Plein écran</span>
              </button>
            </div>
          )}
        </div>

        {/* Right/Second Block: Récemment regardé */}
        <aside className="rounded-2xl border border-border bg-card p-3.5 sm:p-4 lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-foreground sm:text-base">
              Récemment regardé
            </h2>
            {recentChannels.length > 0 && (
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {recentChannels.length}
              </span>
            )}
          </div>

          {recentChannels.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/80 px-3 py-5 text-center text-xs text-muted-foreground">
              Les dernières chaînes regardées apparaîtront ici pour y revenir en un clic.
            </p>
          ) : (
            <ul className="space-y-2 max-h-72 overflow-y-auto pr-0.5 lg:max-h-[22rem]">
              {recentChannels.slice(0, 8).map((ch) => {
                const isSelected = activeChannel?.id === ch.id;
                return (
                  <li key={ch.id}>
                    <button
                      type="button"
                      onClick={() => selectChannel(ch)}
                      className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors ${
                        isSelected
                          ? 'border-foreground/75 bg-background/85 text-foreground'
                          : 'border-border/75 bg-background/35 text-muted-foreground hover:border-border hover:text-foreground'
                      }`}
                    >
                      <ChannelLogo
                        logo={ch.logo}
                        name={ch.name}
                        className="size-9 shrink-0 rounded-lg"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {ch.name}
                        </p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {ch.country} · {ch.categories.slice(0, 1).map(formatCategoryLabel).join('')}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </section>

      {/* Filter & Search Toolbar */}
      <section aria-label="Filtres des chaînes TV" className="space-y-3 pt-1">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="flex w-full items-center gap-2 sm:min-w-0 sm:flex-1">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Rechercher une chaîne…"
                aria-label="Rechercher une chaîne TV"
                className="h-11 w-full rounded-xl border border-input bg-card pr-9 pl-10 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  aria-label="Effacer la recherche"
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>

            {speechSupported && (
              <button
                type="button"
                onClick={toggleVoiceSearch}
                aria-label={isListening ? 'Arrêter la dictée vocale' : 'Recherche vocale'}
                aria-pressed={isListening}
                className={`inline-flex size-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  isListening
                    ? 'border-primary bg-primary/15 text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {isListening ? <MicOff className="size-4.5" /> : <Mic className="size-4.5" />}
              </button>
            )}
          </div>

          <ThemedSelect
            ariaLabel="Pays des chaînes"
            surface="card"
            tabular
            className="h-11 w-full shrink-0 rounded-xl sm:w-56"
            value={effectiveCountry}
            onChange={(val) => {
              setSelectedCountry(val);
              setSelectedCategory('all');
              setPage(1);
            }}
            options={countryOptions}
          />
        </div>

        {/* Horizontal Category Tabs */}
        <div
          role="tablist"
          aria-label="Catégories de chaînes"
          className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'all'}
            onClick={() => {
              setSelectedCategory('all');
              setPage(1);
            }}
            className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap sm:text-sm ${
              selectedCategory === 'all'
                ? 'bg-foreground text-background'
                : 'border border-border bg-card text-foreground/85 hover:text-foreground'
            }`}
          >
            Tous
          </button>

          {categories.map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => {
                  setSelectedCategory(cat.id);
                  setPage(1);
                }}
                className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold transition-colors whitespace-nowrap sm:text-sm ${
                  isSelected
                    ? 'bg-foreground text-background'
                    : 'border border-border bg-card text-foreground/85 hover:text-foreground'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Sub-tabs (Toutes les chaînes / Favoris) & Count */}
      <section aria-label="Liste des chaînes" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-border bg-card p-1">
            <button
              type="button"
              onClick={() => {
                setViewTab('all');
                setPage(1);
              }}
              className={`min-h-[38px] rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
                viewTab === 'all'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Toutes les chaînes
            </button>
            <button
              type="button"
              onClick={() => {
                setViewTab('favorites');
                setPage(1);
              }}
              className={`min-h-[38px] rounded-lg px-4 text-xs font-semibold transition-colors sm:text-sm whitespace-nowrap ${
                viewTab === 'favorites'
                  ? 'bg-background text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Favoris{favoriteIds.length > 0 ? ` (${favoriteIds.length})` : ''}
            </button>
          </div>

          <p className="text-xs font-medium text-muted-foreground tabular-nums">
            {totalCount} {totalCount <= 1 ? 'canal' : 'canaux'}
          </p>
        </div>

        {/* Channel Grid */}
        {channelsQuery.isLoading || metaQuery.isLoading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {Array.from({ length: 12 }).map((_, i) => (
              <div
                key={i}
                className="h-44 animate-pulse rounded-2xl border border-border bg-card"
              />
            ))}
          </div>
        ) : channels.length === 0 ? (
          <div className="rounded-2xl border border-border bg-card px-6 py-12 text-center space-y-2">
            <Tv className="mx-auto size-8 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">
              {viewTab === 'favorites'
                ? 'Aucune chaîne favorite pour le moment'
                : 'Aucune chaîne trouvée pour ces filtres'}
            </p>
            <p className="text-xs text-muted-foreground">
              {viewTab === 'favorites'
                ? 'Touchez le cœur sur une chaîne pour l’ajouter à vos favoris.'
                : 'Essayez un autre pays, une autre catégorie ou effacez la recherche.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {channels.map((ch) => {
              const isPlaying = activeChannel?.id === ch.id;
              const isFav = favoriteSet.has(ch.id);
              return (
                <div
                  key={ch.id}
                  onClick={() => selectChannel(ch)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      selectChannel(ch);
                    }
                  }}
                  aria-label={`Regarder ${ch.name}`}
                  className={`group relative cursor-pointer overflow-hidden rounded-2xl border bg-card transition-all ${
                    isPlaying
                      ? 'border-primary ring-2 ring-primary/40'
                      : 'border-border hover:border-primary/55'
                  }`}
                >
                  <div className="relative aspect-[16/10] w-full bg-background/70 p-4 flex items-center justify-center">
                    <ChannelLogo
                      logo={ch.logo}
                      name={ch.name}
                      className="size-full border-0 bg-transparent p-0"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFavorite(ch);
                      }}
                      aria-label={
                        isFav
                          ? `Retirer ${ch.name} des favoris`
                          : `Ajouter ${ch.name} aux favoris`
                      }
                      aria-pressed={isFav}
                      className={`absolute top-2 right-2 grid size-10 place-items-center rounded-xl border transition-colors ${
                        isFav
                          ? 'border-primary/60 bg-primary/20 text-primary'
                          : 'border-border/80 bg-card/90 text-foreground/80 hover:border-primary/50 hover:text-foreground'
                      }`}
                    >
                      <Heart className={`size-4 ${isFav ? 'fill-primary text-primary' : ''}`} />
                    </button>
                  </div>

                  <div className="space-y-0.5 px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-foreground">{ch.name}</p>
                    <p className="truncate text-[11px] text-muted-foreground tabular-nums">
                      {formatCategoryLabel(ch.categories[0] ?? 'general')} · {ch.streams.length} flux
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 pt-3">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground disabled:opacity-45"
            >
              <ChevronLeft className="size-4" />
              <span>Précédent</span>
            </button>
            <span className="px-2 text-xs font-medium text-muted-foreground tabular-nums">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex min-h-[40px] items-center gap-1 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground disabled:opacity-45"
            >
              <span>Suivant</span>
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
