import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  Flag,
  Globe,
  HardDrive,
  Layers,
  LayoutGrid,
  Lock,
  Mail,
  Megaphone,
  Menu,
  MessageSquare,
  MonitorPlay,
  Play,
  Plug,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  Tv,
  Upload,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  fillTemplate,
  getContentDetailPath,
  isFullUrlTemplate,
  PLAYER_KEYS,
} from '../shared/types';
import type {
  ApiHealthReport,
  FilmDownloadItem,
  PlayerKey,
  PlayerTemplates,
  RuntimeMode,
  SupabaseTestReport,
} from '../shared/types';
import { api, useAuth } from '../lib/client';
import { useDocumentTitle, useSiteConfig } from '../lib/siteConfig';
import { ALLOWED_LOGO_HEIGHT_OPTIONS, BrandLogo } from '../components/BrandLogo';
import { ProCrownBadge } from '../components/UserAvatar';

const AdminAnalyticsTab = lazy(() =>
  import('../components/AdminAnalyticsTab').then((m) => ({ default: m.AdminAnalyticsTab }))
);
const AdminBillingTab = lazy(() =>
  import('../components/AdminBillingTab').then((m) => ({ default: m.AdminBillingTab }))
);
const AdminUsersTab = lazy(() =>
  import('../components/AdminUsersTab').then((m) => ({ default: m.AdminUsersTab }))
);
const AdminNotificationsTab = lazy(() =>
  import('../components/AdminNotificationsTab').then((m) => ({ default: m.AdminNotificationsTab }))
);
const AdminEmailsTab = lazy(() =>
  import('../components/AdminEmailsTab').then((m) => ({ default: m.AdminEmailsTab }))
);
const AdminPopupsTab = lazy(() =>
  import('../components/AdminPopupsTab').then((m) => ({ default: m.AdminPopupsTab }))
);
const AdminRequestsTab = lazy(() =>
  import('../components/AdminRequestsTab').then((m) => ({ default: m.AdminRequestsTab }))
);
const AdminPrivacyTab = lazy(() =>
  import('../components/AdminPrivacyTab').then((m) => ({ default: m.AdminPrivacyTab }))
);
const AdminErrorsTab = lazy(() =>
  import('../components/AdminErrorsTab').then((m) => ({ default: m.AdminErrorsTab }))
);
const AdminNavigationTab = lazy(() =>
  import('../components/AdminNavigationTab').then((m) => ({ default: m.AdminNavigationTab }))
);
const AdminHomeSectionsTab = lazy(() =>
  import('../components/AdminHomeSectionsTab').then((m) => ({ default: m.AdminHomeSectionsTab }))
);
const AdminCustomApisTab = lazy(() =>
  import('../components/AdminCustomApisTab').then((m) => ({ default: m.AdminCustomApisTab }))
);
const AdminTvTab = lazy(() =>
  import('../components/AdminTvTab').then((m) => ({ default: m.AdminTvTab }))
);
const AdminAdsTab = lazy(() =>
  import('../components/AdminAdsTab').then((m) => ({ default: m.AdminAdsTab }))
);
const AdminCacheTab = lazy(() =>
  import('../components/AdminCacheTab').then((m) => ({ default: m.AdminCacheTab }))
);
const PlayReportPanel = lazy(() =>
  import('../components/PlayReportPanel').then((m) => ({ default: m.PlayReportPanel }))
);
const OnlineNowPanel = lazy(() =>
  import('../components/OnlineNowPanel').then((m) => ({ default: m.OnlineNowPanel }))
);

function AdminTabFallback() {
  return (
    <div className="rounded-xl border border-border bg-card p-10 text-center text-xs text-muted-foreground">
      Chargement du module d’administration…
    </div>
  );
}

const PLAYER_FIELDS: { key: PlayerKey; label: string; hint: string }[] = [
  {
    key: 'player_guest_film',
    label: 'Film — Visiteurs non connectés (invités)',
    hint: '/film/{id} ou https://serveur.com/film/{id}',
  },
  {
    key: 'player_guest_serie',
    label: 'Série / Anime — Visiteurs non connectés (invités)',
    hint: '/tvs/{id}/{s}/{e} ou https://serveur.com/tvs/{id}/{s}/{e}',
  },
];

type AdminTab =
  | 'analytics'
  | 'plays'
  | 'offers'
  | 'users'
  | 'navigation'
  | 'homeSections'
  | 'modules'
  | 'tv'
  | 'ads'
  | 'cache'
  | 'requests'
  | 'notifications'
  | 'popups'
  | 'emails'
  | 'privacy'
  | 'logs'
  | 'api'
  | 'players'
  | 'comments';

const VALID_TABS: AdminTab[] = [
  'analytics',
  'plays',
  'offers',
  'users',
  'navigation',
  'homeSections',
  'modules',
  'tv',
  'ads',
  'cache',
  'requests',
  'notifications',
  'popups',
  'emails',
  'privacy',
  'logs',
  'api',
  'players',
  'comments',
];

const TAB_TITLE_MAP: Record<AdminTab, string> = {
  analytics: 'Administration · Statistiques',
  plays: 'Administration · Play Report',
  offers: 'Administration · Offres & Paiements',
  users: 'Administration · Utilisateurs',
  navigation: 'Administration · Menus (PC & Mobile)',
  homeSections: 'Administration · Sections Accueil',
  modules: 'Administration · APIs & Lecteurs',
  tv: 'Administration · TV en direct',
  ads: 'Administration · Publicités & Smartlink',
  cache: 'Administration · Gestion du cache',
  requests: 'Administration · Signalements & Demandes',
  notifications: 'Administration · Notifications',
  popups: 'Administration · Popups',
  emails: 'Administration · Emails & Logs',
  privacy: 'Administration · Confidentialité',
  logs: 'Administration · Journaux d’erreurs',
  api: 'Administration · Configuration & API',
  players: 'Administration · Lecteurs',
  comments: 'Administration · Modération',
};

interface AdminNavItem {
  key: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface AdminNavCategory {
  id: string;
  label: string;
  items: AdminNavItem[];
}

const ADMIN_NAV_CATEGORIES: AdminNavCategory[] = [
  {
    id: 'dashboard',
    label: 'Tableau de bord',
    items: [
      { key: 'analytics', label: 'Statistiques', icon: BarChart3 },
      { key: 'plays', label: 'Play Report', icon: Play },
    ],
  },
  {
    id: 'catalog',
    label: 'Catalogue & Médias',
    items: [
      { key: 'homeSections', label: 'Sections Accueil', icon: LayoutGrid },
      { key: 'navigation', label: 'Menus (PC & Mobile)', icon: Menu },
      { key: 'modules', label: 'APIs & Lecteurs', icon: Plug },
      { key: 'tv', label: 'TV en direct', icon: Tv },
      { key: 'players', label: 'Lecteurs invités', icon: MonitorPlay },
    ],
  },
  {
    id: 'audience',
    label: 'Membres & Communauté',
    items: [
      { key: 'users', label: 'Utilisateurs', icon: Users },
      { key: 'offers', label: 'Offres & Paiements', icon: CreditCard },
      { key: 'requests', label: 'Signalements & Demandes', icon: Flag },
      { key: 'comments', label: 'Modération', icon: MessageSquare },
    ],
  },
  {
    id: 'marketing',
    label: 'Marketing & Pub',
    items: [
      { key: 'ads', label: 'Publicités & Smartlink', icon: Megaphone },
      { key: 'notifications', label: 'Notifications', icon: Bell },
      { key: 'popups', label: 'Popups', icon: Layers },
      { key: 'emails', label: 'Emails & Logs', icon: Mail },
    ],
  },
  {
    id: 'system',
    label: 'Système & Réglages',
    items: [
      { key: 'api', label: 'Configuration & API', icon: Globe },
      { key: 'cache', label: 'Gestion du cache', icon: HardDrive },
      { key: 'privacy', label: 'Confidentialité', icon: ShieldCheck },
      { key: 'logs', label: 'Journaux d’erreurs', icon: AlertTriangle },
    ],
  },
];

export function AdminPage() {
  const { user: currentUser, backend, loading, isAdmin, refreshUser } = useAuth();
  const { siteName } = useSiteConfig();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const faviconFileInputRef = useRef<HTMLInputElement>(null);
  const logoFileInputRef = useRef<HTMLInputElement>(null);

  const rawTab = searchParams.get('tab') as AdminTab | null;
  const tab: AdminTab = rawTab && VALID_TABS.includes(rawTab) ? rawTab : 'users';

  const [sidebarSearch, setSidebarSearch] = useState('');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const setTab = (next: AdminTab) => {
    setSearchParams({ tab: next }, { replace: true });
    const ownerCat = ADMIN_NAV_CATEGORIES.find((cat) =>
      cat.items.some((item) => item.key === next)
    );
    if (ownerCat) {
      setCollapsedCategories((prev) =>
        prev[ownerCat.id] ? { ...prev, [ownerCat.id]: false } : prev
      );
    }
    setMobileNavOpen(false);
  };

  useDocumentTitle(isAdmin ? TAB_TITLE_MAP[tab] : 'Accès réservé');

  const [preselectedNotifyUserIds, setPreselectedNotifyUserIds] = useState<string[]>([]);
  const [showOnlineNowModal, setShowOnlineNowModal] = useState(false);

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => api.adminOverview(),
    enabled: isAdmin,
  });

  const realtimeQuery = useQuery({
    queryKey: ['admin-realtime'],
    queryFn: () => api.adminRealtime(),
    enabled: isAdmin,
    refetchInterval: 15_000,
  });

  const billingQuery = useQuery({
    queryKey: ['admin-billing'],
    queryFn: () => api.adminBilling(),
    enabled: isAdmin,
  });

  const settingsQuery = useQuery({
    queryKey: ['admin-settings'],
    queryFn: () => api.adminSettings(),
    enabled: isAdmin,
  });

  const requestsCountQuery = useQuery({
    queryKey: ['admin-requests'],
    queryFn: () => api.adminRequests(),
    enabled: isAdmin,
  });
  const pendingRequestsCount = requestsCountQuery.data?.counts.totalPending ?? 0;

  const [siteNameInput, setSiteNameInput] = useState('');
  const [faviconUrlInput, setFaviconUrlInput] = useState('');
  const [faviconUploadDataUrl, setFaviconUploadDataUrl] = useState<string | null>(null);
  const [logoModeInput, setLogoModeInput] = useState<'text' | 'image'>('text');
  const [logoTextInput, setLogoTextInput] = useState('StreamWall');
  const [logoUrlInput, setLogoUrlInput] = useState('');
  const [logoUploadDataUrl, setLogoUploadDataUrl] = useState<string | null>(null);
  const [logoUploadDimensions, setLogoUploadDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [logoHeightInput, setLogoHeightInput] = useState<number>(32);
  const siteIdentityInitRef = useRef(false);
  const [showTopWeekPlaysInput, setShowTopWeekPlaysInput] = useState(true);

  const [originInput, setOriginInput] = useState('');
  const [catalogueApiUrlInput, setCatalogueApiUrlInput] = useState('/api/korotoko.php');
  const [sliderApiUrlInput, setSliderApiUrlInput] = useState('/api/api_slider.php');
  const [detailApiUrlInput, setDetailApiUrlInput] = useState('/details_api.php');
  const coreApisInitRef = useRef(false);
  const [embedProviderInput, setEmbedProviderInput] = useState('');
  const [tmdbKeyInput, setTmdbKeyInput] = useState('');
  const [filmDlUrlInput, setFilmDlUrlInput] = useState('https://streamwall.behoririka.mg/api/api_f.php');
  const [filmDlKeyInput, setFilmDlKeyInput] = useState('');
  const [filmDlMessageInput, setFilmDlMessageInput] = useState(
    'Le téléchargement direct est réservé aux membres Pro et aux administrateurs.'
  );
  const [filmDlTestIdInput, setFilmDlTestIdInput] = useState('24433');
  const [filmDlTestReport, setFilmDlTestReport] = useState<{
    ok: boolean;
    statusCode: number;
    count: number;
    sample: FilmDownloadItem | null;
    message: string;
  } | null>(null);
  const filmDlInitRef = useRef(false);
  const [sbEnabledInput, setSbEnabledInput] = useState(false);
  const [sbUrlInput, setSbUrlInput] = useState('');
  const [sbAnonKeyInput, setSbAnonKeyInput] = useState('');
  const [sbServiceRoleKeyInput, setSbServiceRoleKeyInput] = useState('');
  const [sbSyncSettingsInput, setSbSyncSettingsInput] = useState(false);
  const [sbTestReport, setSbTestReport] = useState<SupabaseTestReport | null>(null);
  const sbInitRef = useRef(false);
  const [healthReport, setHealthReport] = useState<ApiHealthReport | null>(null);
  const [playerEdits, setPlayerEdits] = useState<Partial<PlayerTemplates>>({});
  const [runtimeModeInput, setRuntimeModeInput] = useState<RuntimeMode>('debug');
  const [inspectRedirectUrlInput, setInspectRedirectUrlInput] = useState('https://www.google.com');
  const runtimeModeInitRef = useRef(false);
  const [checklistExpanded, setChecklistExpanded] = useState(true);

  useEffect(() => {
    if (settingsQuery.data?.site && !siteIdentityInitRef.current) {
      siteIdentityInitRef.current = true;
      const s = settingsQuery.data.site;
      setSiteNameInput(s.siteName);
      setFaviconUrlInput(s.faviconUrl);
      setLogoModeInput(s.logoMode === 'image' ? 'image' : 'text');
      setLogoTextInput(s.logoText || s.siteName);
      setLogoUrlInput(s.logoUrl || '');
      setLogoHeightInput(s.logoHeight ?? 32);
    }
  }, [settingsQuery.data?.site]);

  useEffect(() => {
    if (typeof settingsQuery.data?.site?.showTopWeekPlays === 'boolean') {
      setShowTopWeekPlaysInput(settingsQuery.data.site.showTopWeekPlays);
    }
  }, [settingsQuery.data?.site?.showTopWeekPlays]);

  useEffect(() => {
    if (settingsQuery.data?.origin && !originInput) {
      setOriginInput(settingsQuery.data.origin);
    }
  }, [settingsQuery.data?.origin, originInput]);

  useEffect(() => {
    if (!settingsQuery.data || coreApisInitRef.current) return;
    coreApisInitRef.current = true;
    setCatalogueApiUrlInput(settingsQuery.data.catalogueApiUrl || '/api/korotoko.php');
    setSliderApiUrlInput(settingsQuery.data.sliderApiUrl || '/api/api_slider.php');
    setDetailApiUrlInput(settingsQuery.data.detailApiUrl || '/details_api.php');
  }, [settingsQuery.data]);

  useEffect(() => {
    if (settingsQuery.data?.embedProvider && !embedProviderInput) {
      setEmbedProviderInput(settingsQuery.data.embedProvider);
    }
  }, [settingsQuery.data?.embedProvider, embedProviderInput]);

  useEffect(() => {
    if (settingsQuery.data?.tmdbApiKey && !tmdbKeyInput) {
      setTmdbKeyInput(settingsQuery.data.tmdbApiKey);
    }
  }, [settingsQuery.data?.tmdbApiKey, tmdbKeyInput]);

  useEffect(() => {
    if (!settingsQuery.data?.filmDownload || filmDlInitRef.current) return;
    filmDlInitRef.current = true;
    setFilmDlUrlInput(settingsQuery.data.filmDownload.apiUrl ?? '');
    setFilmDlMessageInput(
      settingsQuery.data.filmDownload.message ??
        'Le téléchargement direct est réservé aux membres Pro et aux administrateurs.'
    );
  }, [settingsQuery.data?.filmDownload]);

  useEffect(() => {
    if (!settingsQuery.data?.supabase || sbInitRef.current) return;
    sbInitRef.current = true;
    setSbEnabledInput(settingsQuery.data.supabase.enabled);
    setSbUrlInput(settingsQuery.data.supabase.url ?? '');
  }, [settingsQuery.data?.supabase]);

  useEffect(() => {
    if (!settingsQuery.data || runtimeModeInitRef.current) return;
    runtimeModeInitRef.current = true;
    setRuntimeModeInput(
      settingsQuery.data.runtimeMode === 'production' ? 'production' : 'debug'
    );
    setInspectRedirectUrlInput(
      settingsQuery.data.inspectRedirectUrl || 'https://www.google.com'
    );
  }, [settingsQuery.data]);

  const saveSiteConfigMutation = useMutation({
    mutationFn: (payload: {
      siteName?: string;
      faviconUrl?: string;
      faviconUploadDataUrl?: string | null;
      logoMode?: 'text' | 'image';
      logoText?: string;
      logoUrl?: string;
      logoUploadDataUrl?: string | null;
      logoHeight?: number;
      showTopWeekPlays?: boolean;
    }) => api.adminSaveSiteConfig(payload),
    onSuccess: (res) => {
      setSiteNameInput(res.site.siteName);
      setFaviconUrlInput(res.site.faviconUrl);
      setLogoModeInput(res.site.logoMode === 'image' ? 'image' : 'text');
      setLogoTextInput(res.site.logoText || res.site.siteName);
      setLogoUrlInput(res.site.logoUrl || '');
      setLogoHeightInput(res.site.logoHeight ?? 32);
      setShowTopWeekPlaysInput(res.site.showTopWeekPlays !== false);
      setFaviconUploadDataUrl(null);
      setLogoUploadDataUrl(null);
      setLogoUploadDimensions(null);
      if (faviconFileInputRef.current) faviconFileInputRef.current.value = '';
      if (logoFileInputRef.current) logoFileInputRef.current.value = '';
      void queryClient.invalidateQueries({ queryKey: ['site-config'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      toast.success('Configuration du site enregistrée');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Enregistrement impossible'),
  });

  const saveOriginMutation = useMutation({
    mutationFn: (origin: string) => api.adminSaveOrigin(origin),
    onSuccess: (res) => {
      setOriginInput(res.origin);
      void queryClient.invalidateQueries();
      toast.success("Domaine de l'API enregistré");
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Domaine invalide'),
  });

  const saveCoreApisMutation = useMutation({
    mutationFn: (payload: {
      catalogueApiUrl: string;
      sliderApiUrl: string;
      detailApiUrl: string;
    }) => api.adminSaveCoreApis(payload),
    onSuccess: (res) => {
      setCatalogueApiUrlInput(res.catalogueApiUrl);
      setSliderApiUrlInput(res.sliderApiUrl);
      setDetailApiUrlInput(res.detailApiUrl);
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['home'] });
      void queryClient.invalidateQueries({ queryKey: ['catalogue'] });
      void queryClient.invalidateQueries({ queryKey: ['details'] });
      toast.success('APIs Catalogue, Détails & Hero Slider enregistrées');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'URL API invalide'),
  });

  const saveEmbedProviderMutation = useMutation({
    mutationFn: (embedProvider: string) => api.adminSaveEmbedProvider(embedProvider),
    onSuccess: (res) => {
      setEmbedProviderInput(res.embedProvider);
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      toast.success('Embed provider enregistré');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'URL Embed provider invalide'),
  });

  const saveTmdbMutation = useMutation({
    mutationFn: (key: string) => api.adminSaveTmdbKey(key),
    onSuccess: (res) => {
      setTmdbKeyInput(res.tmdbApiKey);
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['details'] });
      toast.success('Clé API TMDB enregistrée');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Clé API TMDB invalide'),
  });

  const saveFilmDownloadMutation = useMutation({
    mutationFn: (payload: {
      apiUrl?: string;
      apiKey?: string;
      clearApiKey?: boolean;
      message?: string;
    }) => api.adminSaveFilmDownload(payload),
    onSuccess: (res) => {
      setFilmDlUrlInput(res.filmDownload.apiUrl);
      setFilmDlMessageInput(res.filmDownload.message);
      setFilmDlKeyInput('');
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['details'] });
      toast.success('Configuration téléchargement film enregistrée');
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Configuration téléchargement invalide'),
  });

  const testFilmDownloadMutation = useMutation({
    mutationFn: (payload: { apiUrl?: string; apiKey?: string; filmId?: number }) =>
      api.adminTestFilmDownload(payload),
    onSuccess: (report) => setFilmDlTestReport(report),
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Échec du test de l'API téléchargement"),
  });

  const healthMutation = useMutation({
    mutationFn: (vars?: {
      origin?: string;
      catalogueApiUrl?: string;
      sliderApiUrl?: string;
      detailApiUrl?: string;
    }) =>
      api.adminHealthCheck(vars?.origin, {
        catalogueApiUrl: vars?.catalogueApiUrl,
        sliderApiUrl: vars?.sliderApiUrl,
        detailApiUrl: vars?.detailApiUrl,
      }),
    onSuccess: (report) => setHealthReport(report),
    onError: () => toast.error('Échec du diagnostic distant'),
  });

  const saveSupabaseMutation = useMutation({
    mutationFn: (payload: {
      enabled?: boolean;
      url?: string;
      clearUrl?: boolean;
      anonKey?: string;
      clearAnonKey?: boolean;
      serviceRoleKey?: string;
      clearServiceRoleKey?: boolean;
      syncSettings?: boolean;
    }) => api.adminSaveSupabase(payload),
    onSuccess: (res) => {
      setSbEnabledInput(res.supabase.enabled);
      setSbUrlInput(res.supabase.url);
      setSbAnonKeyInput('');
      setSbServiceRoleKeyInput('');
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      toast.success(
        res.supabase.enabled
          ? res.synced
            ? 'Configuration Supabase enregistrée et paramètres synchronisés'
            : 'Configuration Supabase enregistrée'
          : 'Supabase désactivé — Mode API-First local actif'
      );
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Configuration Supabase invalide'),
  });

  const testSupabaseMutation = useMutation({
    mutationFn: (payload?: { url?: string; anonKey?: string; serviceRoleKey?: string }) =>
      api.adminTestSupabase(payload),
    onSuccess: (res) => {
      setSbTestReport(res.report);
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      if (res.report.ok) {
        toast.success(res.report.message);
      } else {
        toast.error(res.report.message);
      }
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Échec du test Supabase'),
  });

  const resetSupabaseCircuitMutation = useMutation({
    mutationFn: () => api.adminResetSupabaseCircuit(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      toast.success('Coupe-circuit Supabase réinitialisé');
    },
    onError: () => toast.error('Impossible de réinitialiser le coupe-circuit'),
  });

  const savePlayersMutation = useMutation({
    mutationFn: (players: PlayerTemplates) => api.adminSavePlayers(players),
    onSuccess: () => {
      setPlayerEdits({});
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-billing'] });
      toast.success('Modèles des lecteurs enregistrés');
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : 'Modèle invalide'),
  });

  const saveRuntimeModeMutation = useMutation({
    mutationFn: (payload: { runtimeMode: RuntimeMode; inspectRedirectUrl: string }) =>
      api.adminSaveRuntimeMode(payload),
    onSuccess: (res) => {
      setRuntimeModeInput(res.runtimeMode);
      setInspectRedirectUrlInput(res.inspectRedirectUrl);
      void queryClient.invalidateQueries({ queryKey: ['site-config'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-settings'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-checklist'] });
      toast.success(
        res.runtimeMode === 'production'
          ? 'Mode Production actif — protection anti-inspection activée'
          : 'Mode Debug actif — inspection autorisée'
      );
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : 'Enregistrement du mode impossible'),
  });

  const deleteCommentMutation = useMutation({
    mutationFn: (commentId: string) => api.deleteComment(commentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      toast.success('Commentaire supprimé');
    },
  });

  function handleFaviconFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      toast.error('Le fichier favicon doit faire moins de 1,5 Mo.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setFaviconUploadDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleLogoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_500_000) {
      toast.error('Le fichier logo doit faire moins de 1,5 Mo.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const dataUrl = reader.result;
        setLogoUploadDataUrl(dataUrl);
        setLogoModeInput('image');
        const img = new Image();
        img.onload = () => {
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setLogoUploadDimensions({ width: img.naturalWidth, height: img.naturalHeight });
          } else {
            setLogoUploadDimensions(null);
          }
        };
        img.onerror = () => setLogoUploadDimensions(null);
        img.src = dataUrl;
      }
    };
    reader.readAsDataURL(file);
  }

  function scrollToSectionWhenReady(sectionId: string, attempts = 0) {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    if (attempts < 16) {
      window.setTimeout(() => scrollToSectionWhenReady(sectionId, attempts + 1), 60);
    }
  }

  function navigateToChecklistItem(targetTab: AdminTab, sectionId?: string) {
    setTab(targetTab);
    if (sectionId) {
      window.setTimeout(() => scrollToSectionWhenReady(sectionId, 0), 80);
    }
  }

  if (loading) {
    return null;
  }

  if (!isAdmin) {
    return <Navigate to="/" replace />;
  }

  const data = overviewQuery.data;
  const availablePlans = billingQuery.data?.plans ?? [];
  const onlineMembersCount =
    realtimeQuery.data?.memberCount ?? data?.activeStats?.activeMembers ?? 0;
  const onlineGuestsCount =
    realtimeQuery.data?.guestCount ?? data?.activeStats?.activeGuests ?? 0;
  const onlineTotalCount =
    realtimeQuery.data?.activeCount ?? onlineMembersCount + onlineGuestsCount;

  const mergedPlayers: PlayerTemplates | null = settingsQuery.data
    ? { ...settingsQuery.data.players, ...playerEdits }
    : null;
  const embedBase = (
    embedProviderInput ||
    settingsQuery.data?.embedProvider ||
    'https://streamwall.behoririka.mg'
  ).replace(/\/+$/, '');
  const previewFaviconSrc = faviconUploadDataUrl || faviconUrlInput || '/favicon.ico';
  const previewLogoSrc = logoUploadDataUrl || logoUrlInput || '';
  const checklist = settingsQuery.data?.checklist;
  const missingFields = checklist?.missingFields ?? {};
  const activeRuntimeMode = settingsQuery.data?.runtimeMode ?? 'debug';

  const activeCategory =
    ADMIN_NAV_CATEGORIES.find((cat) => cat.items.some((item) => item.key === tab)) ??
    ADMIN_NAV_CATEGORIES[0];
  const activeNavItem =
    activeCategory.items.find((item) => item.key === tab) ?? activeCategory.items[0];

  const normalizedSidebarFilter = sidebarSearch.trim().toLowerCase();
  const filteredNavCategories = ADMIN_NAV_CATEGORIES.map((cat) => {
    if (!normalizedSidebarFilter) return cat;
    const catMatches = cat.label.toLowerCase().includes(normalizedSidebarFilter);
    const items = catMatches
      ? cat.items
      : cat.items.filter(
          (item) =>
            item.label.toLowerCase().includes(normalizedSidebarFilter) ||
            item.key.toLowerCase().includes(normalizedSidebarFilter)
        );
    return { ...cat, items };
  }).filter((cat) => cat.items.length > 0);

  const renderSidebarNavigation = () => (
    <div className="flex flex-col">
      <div className="border-b border-border px-4 py-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-sm font-bold text-foreground">
            Back-office Admin
          </span>
          {checklist && checklist.totalPendingCount > 0 && (
            <span className="inline-flex items-center rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-400 tabular-nums">
              {checklist.totalPendingCount} à config.
            </span>
          )}
        </div>
        <div className="relative mt-2.5">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={sidebarSearch}
            onChange={(e) => setSidebarSearch(e.target.value)}
            placeholder="Filtrer les menus…"
            aria-label="Filtrer les menus d'administration"
            className="w-full rounded-lg border border-input bg-background py-1.5 pr-3 pl-8 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
          />
        </div>
      </div>

      <nav
        role="tablist"
        aria-orientation="vertical"
        aria-label="Navigation d'administration par catégorie"
        className="space-y-2 p-2.5"
      >
        {filteredNavCategories.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">
            Aucun module trouvé.
          </p>
        ) : (
          filteredNavCategories.map((category) => {
            const isCollapsed =
              !normalizedSidebarFilter && Boolean(collapsedCategories[category.id]);
            const categoryChecklistCount = category.items.reduce(
              (sum, it) => sum + (checklist?.tabCounts?.[it.key] ?? 0),
              0
            );
            const categoryHasRequired = category.items.some((it) =>
              checklist?.items.some(
                (ci) => ci.tab === it.key && !ci.completed && ci.severity === 'required'
              )
            );
            const categoryRequestsCount = category.items.some((it) => it.key === 'requests')
              ? pendingRequestsCount
              : 0;

            return (
              <div key={category.id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedCategories((prev) => ({
                      ...prev,
                      [category.id]: !prev[category.id],
                    }))
                  }
                  aria-expanded={!isCollapsed}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground"
                >
                  <span className="truncate">{category.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {isCollapsed && categoryChecklistCount > 0 && (
                      <span
                        className={`inline-flex min-w-4 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                          categoryHasRequired
                            ? 'bg-red-500 text-white'
                            : 'bg-amber-500 text-slate-950'
                        }`}
                      >
                        {categoryChecklistCount}
                      </span>
                    )}
                    {isCollapsed && categoryRequestsCount > 0 && (
                      <span className="inline-flex min-w-4 items-center justify-center rounded-full bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-400 tabular-nums">
                        {categoryRequestsCount}
                      </span>
                    )}
                    {isCollapsed ? (
                      <ChevronRight className="size-3.5" />
                    ) : (
                      <ChevronDown className="size-3.5" />
                    )}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="space-y-0.5 pl-1">
                    {category.items.map(({ key, label, icon: Icon }) => {
                      const isActive = tab === key;
                      const tabChecklistCount = checklist?.tabCounts?.[key] ?? 0;
                      const hasRequiredInTab = Boolean(
                        checklist?.items.some(
                          (i) => i.tab === key && !i.completed && i.severity === 'required'
                        )
                      );
                      return (
                        <button
                          key={key}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setTab(key)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors ${
                            isActive
                              ? 'bg-primary text-primary-foreground shadow-xs'
                              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Icon
                              className={`size-4 shrink-0 ${
                                isActive ? 'text-primary-foreground' : 'text-muted-foreground'
                              }`}
                            />
                            <span className="truncate">{label}</span>
                          </span>
                          <span className="flex items-center gap-1 shrink-0">
                            {tabChecklistCount > 0 && (
                              <span
                                title={`${tabChecklistCount} paramètre(s) à remplir`}
                                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                  isActive
                                    ? 'bg-primary-foreground/25 text-primary-foreground'
                                    : hasRequiredInTab
                                      ? 'bg-red-500 text-white'
                                      : 'bg-amber-500 text-slate-950'
                                }`}
                              >
                                {tabChecklistCount}
                              </span>
                            )}
                            {key === 'requests' && pendingRequestsCount > 0 && (
                              <span
                                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                  isActive
                                    ? 'bg-primary-foreground/20 text-primary-foreground'
                                    : 'bg-amber-500/20 text-amber-400'
                                }`}
                              >
                                {pendingRequestsCount}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>
    </div>
  );

  return (
    <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      {/* Mobile CMS Menu Bar (< lg) */}
      <div className="mb-5 flex items-center justify-between gap-3 rounded-xl border border-border bg-card p-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          className="inline-flex items-center gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-accent whitespace-nowrap shrink-0"
        >
          <Menu className="size-4 text-primary" />
          <span>Menus Admin</span>
          {checklist && checklist.totalPendingCount > 0 && (
            <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 tabular-nums">
              {checklist.totalPendingCount}
            </span>
          )}
        </button>
        <div className="min-w-0 text-right">
          <p className="truncate text-[11px] text-muted-foreground">{activeCategory.label}</p>
          <p className="truncate text-xs font-semibold text-foreground">{activeNavItem.label}</p>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/75 backdrop-blur-xs lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menus d'administration"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="relative flex h-full w-72 max-w-[85vw] flex-col overflow-y-auto border-r border-border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Fermer le menu"
              className="absolute top-3 right-3 grid size-7 place-items-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
            {renderSidebarNavigation()}
          </aside>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[268px_minmax(0,1fr)]">
        {/* Desktop PrestaShop / WordPress Lateral Sidebar */}
        <aside className="hidden lg:block sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto rounded-xl border border-border bg-card">
          {renderSidebarNavigation()}
        </aside>

        {/* Main Workspace Viewport */}
        <div className="min-w-0 space-y-6">
          {/* Top Workspace Header & Breadcrumbs */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-4">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Administration</span>
                <span aria-hidden="true">/</span>
                <span>{activeCategory.label}</span>
                <span aria-hidden="true">/</span>
                <span className="font-medium text-primary">{activeNavItem.label}</span>
              </div>
              <h1 className="mt-1 font-display text-2xl font-bold text-foreground sm:text-3xl">
                {activeNavItem.label}
              </h1>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigateToChecklistItem('api', 'admin-section-runtime-mode')}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeRuntimeMode === 'production'
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/15'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15'
                }`}
              >
                {activeRuntimeMode === 'production' ? (
                  <Lock className="size-3.5" />
                ) : (
                  <Terminal className="size-3.5" />
                )}
                <span>
                  {activeRuntimeMode === 'production'
                    ? 'Mode Production (Anti-inspection)'
                    : 'Mode Debug'}
                </span>
              </button>

              <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground whitespace-nowrap shrink-0">
                <Database className="size-3.5 text-primary" />
                <span>
                  Base :{' '}
                  <strong className="font-medium text-foreground">
                    {settingsQuery.data?.persistence?.supabaseMirror
                      ? 'SQLite WAL + Supabase'
                      : backend === 'supabase'
                        ? 'Supabase + SQLite WAL'
                        : 'SQLite WAL local'}
                  </strong>
                </span>
              </div>
            </div>
          </div>

          {/* 3-column KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-5">
              <p className="text-xs font-medium text-muted-foreground">Membres inscrits</p>
              <p className="mt-2 font-display text-3xl font-bold text-foreground tabular-nums">
                {data?.users.length ?? 0}
              </p>
            </div>

            <div className="rounded-xl border border-border bg-card p-5">
              <p className="text-xs font-medium text-muted-foreground">Membres Pro actifs</p>
              <p className="mt-2 font-display text-3xl font-bold text-foreground tabular-nums">
                {(data?.users ?? []).filter((u) => u.isPro).length}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowOnlineNowModal(true)}
              className="group rounded-xl border border-emerald-500/30 bg-card p-5 text-left transition-colors hover:border-emerald-500/60"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-xs font-medium text-muted-foreground">
                  <span className="size-2 rounded-full bg-emerald-500 animate-pulse" />
                  En ligne maintenant
                </span>
                <span className="text-[11px] font-medium text-emerald-500 group-hover:underline">
                  Voir IP & villes →
                </span>
              </div>
              <p className="mt-2 font-display text-3xl font-bold text-emerald-500 tabular-nums">
                {onlineTotalCount}
              </p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                {onlineMembersCount} membre(s) · {onlineGuestsCount} visiteur(s)
              </p>
            </button>
          </div>

          {/* Onboarding & Setup Notifications Banner */}
          {checklist && (
            <section
              aria-label="Notifications de configuration"
              className={`rounded-xl border p-5 space-y-4 ${
                checklist.totalPendingCount > 0
                  ? 'border-amber-500/40 bg-amber-500/5'
                  : 'border-emerald-500/30 bg-emerald-500/5'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`grid size-9 shrink-0 place-items-center rounded-lg border ${
                      checklist.totalPendingCount > 0
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                    }`}
                  >
                    {checklist.totalPendingCount > 0 ? (
                      <AlertTriangle className="size-4.5" />
                    ) : (
                      <CheckCircle2 className="size-4.5" />
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-base font-semibold text-foreground">
                        {checklist.totalPendingCount > 0
                          ? `Paramètres à configurer (${checklist.totalPendingCount} restant${
                              checklist.totalPendingCount > 1 ? 's' : ''
                            })`
                          : 'Plateforme prête — Configuration complète'}
                      </h2>
                      {checklist.pendingRequiredCount > 0 && (
                        <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-[11px] font-bold text-red-300 tabular-nums">
                          {checklist.pendingRequiredCount} requis
                        </span>
                      )}
                      {checklist.pendingRecommendedCount > 0 && (
                        <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300 tabular-nums">
                          {checklist.pendingRecommendedCount} recommandé(s)
                        </span>
                      )}
                      {checklist.freeOfferActive && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                          <CheckCircle2 className="size-3" />
                          <span>Offre Gratuit par défaut active</span>
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {checklist.totalPendingCount > 0
                        ? 'Chaque menu latéral avec une bulle numérique contient des champs à remplir (APIs, TMDB, Emails, Offres ou Lecteurs).'
                        : 'Tous les modules essentiels (APIs, Offre Gratuit, Emails et Lecteurs) sont correctement paramétrés.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to="/setup?preview=1"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                  >
                    <ExternalLink className="size-3.5 text-primary" />
                    <span>Assistant 1er lancement</span>
                  </Link>
                  {checklist.totalPendingCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setChecklistExpanded((v) => !v)}
                      className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                    >
                      {checklistExpanded ? 'Masquer la liste' : 'Afficher la liste'}
                    </button>
                  )}
                </div>
              </div>

              {checklist.totalPendingCount > 0 && checklistExpanded && (
                <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {checklist.items
                    .filter((item) => !item.completed)
                    .map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-card/90 p-3.5"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                item.severity === 'required'
                                  ? 'bg-red-500/20 text-red-300'
                                  : 'bg-amber-500/20 text-amber-300'
                              }`}
                            >
                              {item.severity === 'required' ? 'Requis' : 'Recommandé'}
                            </span>
                            <span className="text-[11px] font-medium text-muted-foreground">
                              {TAB_TITLE_MAP[item.tab as AdminTab]?.replace('Administration · ', '') ||
                                item.tab}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-foreground">{item.label}</p>
                          <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {item.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            navigateToChecklistItem(item.tab as AdminTab, item.sectionId)
                          }
                          className="inline-flex w-fit items-center gap-1.5 rounded-md bg-primary/15 px-2.5 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary hover:text-primary-foreground"
                        >
                          <span>Configurer</span>
                          <ArrowRight className="size-3.5" />
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </section>
          )}

          {showOnlineNowModal && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
              role="dialog"
              aria-modal="true"
              aria-label="Utilisateurs et visiteurs en ligne maintenant"
              onClick={() => setShowOnlineNowModal(false)}
            >
              <div
                className="relative max-h-[88vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-2xl sm:p-6"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setShowOnlineNowModal(false)}
                  aria-label="Fermer"
                  className="absolute top-4 right-4 grid size-8 place-items-center rounded-lg border border-border bg-background text-muted-foreground hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
                <Suspense fallback={<AdminTabFallback />}>
                  <OnlineNowPanel compact onNavigate={() => setShowOnlineNowModal(false)} />
                </Suspense>
              </div>
            </div>
          )}

          {/* TAB: WEB ANALYTICS & STATISTIQUES */}
          <Suspense fallback={<AdminTabFallback />}>
        {tab === 'analytics' && <AdminAnalyticsTab />}

        {/* TAB: PLAY REPORT */}
        {tab === 'plays' && <PlayReportPanel />}

        {/* TAB: OFFERS & PAYMENTS */}
        {tab === 'offers' && <AdminBillingTab missingFields={missingFields} />}

        {/* TAB: DYNAMIC USERS TABLE */}
        {tab === 'users' && (
          <AdminUsersTab
            data={data}
            isError={overviewQuery.isError}
            error={overviewQuery.error}
            availablePlans={availablePlans}
            currentUser={currentUser}
            onRefreshUser={refreshUser}
            onNotifyUser={(userId) => {
              setPreselectedNotifyUserIds([userId]);
              setTab('notifications');
            }}
          />
        )}

        {/* TAB: NAVIGATION CMS */}
        {tab === 'navigation' && <AdminNavigationTab />}

        {/* TAB: CUSTOM HOME SECTIONS */}
        {tab === 'homeSections' && <AdminHomeSectionsTab />}

        {/* TAB: CUSTOM API MODULES */}
        {tab === 'modules' && <AdminCustomApisTab />}

        {/* TAB: LIVE TV (IPTV-ORG / M3U) */}
        {tab === 'tv' && <AdminTvTab onOpenMenus={() => setTab('navigation')} />}

        {/* TAB: ADS (<head> / </body>) & SMARTLINK */}
        {tab === 'ads' && <AdminAdsTab />}

        {/* TAB: CACHE MANAGEMENT & PWA SYNC */}
        {tab === 'cache' && <AdminCacheTab />}

        {/* TAB: BROKEN REPORTS & MISSING TITLE REQUESTS */}
        {tab === 'requests' && <AdminRequestsTab />}

        {/* TAB: ADMIN NOTIFICATIONS */}
        {tab === 'notifications' && (
          <AdminNotificationsTab
            users={data?.users ?? []}
            preselectedUserIds={preselectedNotifyUserIds}
          />
        )}

        {/* TAB: CONFIGURABLE POPUPS */}
        {tab === 'popups' && <AdminPopupsTab />}

        {/* TAB: EMAILS, TEMPLATES & MAIL LOGS */}
        {tab === 'emails' && (
          <AdminEmailsTab
            smtpStatus={settingsQuery.data?.smtp}
            supabaseServiceRoleConfigured={settingsQuery.data?.supabaseServiceRoleConfigured}
            missingFields={missingFields}
          />
        )}

        {/* TAB: PRIVACY PAGE EDITOR */}
        {tab === 'privacy' && <AdminPrivacyTab />}

        {/* TAB: ERROR LOGS */}
        {tab === 'logs' && <AdminErrorsTab />}
      </Suspense>

      {/* TAB: SITE CONFIG, API ORIGIN & EMAIL */}
      {tab === 'api' && (
        <div className="space-y-6">
          {/* Persistence Engine Status */}
          {settingsQuery.data?.persistence && (
            <section className="rounded-xl border border-border bg-card p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
                    <Database className="size-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-lg font-semibold text-foreground">
                      Stockage persistant (SQLite WAL & synchronisation Supabase)
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Base relationnelle locale <code className="font-mono text-primary">{settingsQuery.data.persistence.file}</code> — {settingsQuery.data.persistence.modules.length} module(s) synchronisés.
                    </p>
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                    settingsQuery.data.persistence.supabaseMirror
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-primary/30 bg-primary/10 text-primary'
                  }`}
                >
                  <CheckCircle2 className="size-3.5" />
                  <span>
                    {settingsQuery.data.persistence.supabaseMirror
                      ? 'Miroir cloud Supabase actif'
                      : 'SQLite WAL actif'}
                  </span>
                </span>
              </div>
            </section>
          )}

          {/* Runtime Mode (Debug vs Production) & Anti-Inspection Protection */}
          <section
            id="admin-section-runtime-mode"
            className="rounded-xl border border-border bg-card p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
                  {runtimeModeInput === 'production' ? (
                    <Lock className="size-5" />
                  ) : (
                    <Terminal className="size-5" />
                  )}
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-foreground">
                    Mode d’exécution (Debug / Production) & Protection Anti-Inspection
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    En <strong className="font-medium text-foreground">Mode Production</strong>, le clic droit, les raccourcis DevTools (F12, Ctrl+Shift+I/J/C, Ctrl+U) et l’ouverture de l’inspecteur sont bloqués sur toutes les pages et redirigent immédiatement le visiteur vers le lien personnalisé ci-dessous.
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                  activeRuntimeMode === 'production'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
              >
                {activeRuntimeMode === 'production' ? (
                  <Lock className="size-3.5" />
                ) : (
                  <Terminal className="size-3.5" />
                )}
                <span>
                  {activeRuntimeMode === 'production' ? 'Production active' : 'Debug actif'}
                </span>
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveRuntimeModeMutation.mutate({
                  runtimeMode: runtimeModeInput,
                  inspectRedirectUrl: inspectRedirectUrlInput.trim(),
                });
              }}
              className="space-y-4"
            >
              <div className="grid gap-3 md:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setRuntimeModeInput('debug')}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    runtimeModeInput === 'debug'
                      ? 'border-amber-500/60 bg-amber-500/10'
                      : 'border-border bg-background/60 hover:bg-accent/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Terminal className="size-4 text-amber-400" />
                      <span>Mode Debug</span>
                    </span>
                    {runtimeModeInput === 'debug' && (
                      <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        Sélectionné
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Inspection navigateur autorisée, connexion rapide de test disponible (hors production) pour configurer votre serveur sereinement.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setRuntimeModeInput('production')}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    runtimeModeInput === 'production'
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-border bg-background/60 hover:bg-accent/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                      <Lock className="size-4 text-emerald-400" />
                      <span>Mode Production (Anti-inspection)</span>
                    </span>
                    {runtimeModeInput === 'production' && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        Sélectionné
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Bloque l’inspection de toutes les pages du site et redirige toute tentative forcée d’ouverture des DevTools vers votre URL externe personnalisée.
                  </p>
                </button>
              </div>

              <div className="flex flex-wrap items-end gap-3">
                <label className="min-w-64 flex-1 text-xs">
                  <span className="mb-1.5 block font-medium text-foreground">
                    Lien web de redirection en cas d’inspection forcée
                  </span>
                  <input
                    type="text"
                    required
                    value={inspectRedirectUrlInput}
                    onChange={(e) => setInspectRedirectUrlInput(e.target.value)}
                    placeholder="https://www.google.com"
                    className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </label>

                <button
                  type="submit"
                  disabled={saveRuntimeModeMutation.isPending}
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {saveRuntimeModeMutation.isPending ? 'Enregistrement…' : 'Enregistrer le mode'}
                </button>
              </div>
            </form>
          </section>

          {/* Complete Supabase Configuration & API-First Resilience */}
          <section
            id="admin-section-supabase"
            className="rounded-xl border border-border bg-card p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div className="flex items-start gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
                  <ShieldCheck className="size-5" />
                </div>
                <div>
                  <h2 className="font-display text-lg font-semibold text-foreground">
                    Configuration Supabase & Résilience API-First
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    La récolte des films, séries, animés, Hero Slider, recherche, fiches détails et lecteurs fonctionnent en{' '}
                    <strong className="font-medium text-foreground">API-First</strong> directement depuis vos APIs PHP et SQLite WAL, sans jamais dépendre de Supabase.
                  </p>
                </div>
              </div>

              {settingsQuery.data?.supabase && (
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                      settingsQuery.data.supabase.circuit.status === 'healthy'
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                        : settingsQuery.data.supabase.circuit.status === 'open'
                          ? 'border-red-500/30 bg-red-500/10 text-red-400'
                          : settingsQuery.data.supabase.circuit.status === 'degraded'
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                            : 'border-border bg-background text-muted-foreground'
                    }`}
                  >
                    {settingsQuery.data.supabase.circuit.status === 'healthy' ? (
                      <CheckCircle2 className="size-3.5" />
                    ) : settingsQuery.data.supabase.circuit.status === 'open' ? (
                      <AlertTriangle className="size-3.5" />
                    ) : (
                      <Database className="size-3.5" />
                    )}
                    <span>
                      {settingsQuery.data.supabase.circuit.status === 'healthy'
                        ? 'Supabase opérationnel'
                        : settingsQuery.data.supabase.circuit.status === 'open'
                          ? 'Supabase unhealthy — Coupe-circuit actif (mode secours SQLite)'
                          : settingsQuery.data.supabase.circuit.status === 'degraded'
                            ? 'Supabase dégradé'
                            : 'Supabase désactivé (100% API-First local)'}
                    </span>
                  </span>

                  <span className="rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                    Source :{' '}
                    {settingsQuery.data.supabase.source === 'admin'
                      ? 'Admin'
                      : settingsQuery.data.supabase.source === 'env'
                        ? 'Variables env'
                        : 'Non configuré'}
                  </span>
                </div>
              )}
            </div>

            {settingsQuery.data?.supabase?.circuit.lastError &&
              settingsQuery.data.supabase.circuit.status !== 'disabled' && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-amber-300">
                      Dernier incident Supabase détecté ({settingsQuery.data.supabase.circuit.consecutiveFailures} échec(s))
                    </p>
                    <p className="font-mono text-[11px] text-amber-200/90">
                      {settingsQuery.data.supabase.circuit.lastError}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={resetSupabaseCircuitMutation.isPending}
                    onClick={() => resetSupabaseCircuitMutation.mutate()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-background/80 px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-background"
                  >
                    <RotateCcw className="size-3.5" />
                    <span>Réinitialiser le coupe-circuit</span>
                  </button>
                </div>
              )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveSupabaseMutation.mutate({
                  enabled: sbEnabledInput,
                  url: sbUrlInput.trim(),
                  anonKey: sbAnonKeyInput.trim() || undefined,
                  serviceRoleKey: sbServiceRoleKeyInput.trim() || undefined,
                  syncSettings: sbSyncSettingsInput,
                });
              }}
              className="space-y-4"
            >
              <label className="flex items-start gap-3 rounded-lg border border-border bg-background/60 p-3.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={sbEnabledInput}
                  onChange={(e) => setSbEnabledInput(e.target.checked)}
                  className="mt-0.5 size-4 rounded border-input accent-primary"
                />
                <span>
                  <span className="block font-semibold text-foreground">
                    Activer Supabase (Authentification cloud & profils membres)
                  </span>
                  <span className="mt-0.5 block text-muted-foreground">
                    Décochez pour fonctionner à 100% sur SQLite local + vos APIs PHP sans aucun appel réseau vers Supabase. Si activé et que Supabase tombe en panne (timeout &gt; 2,5 s ou erreur 5xx), le coupe-circuit isole Supabase pendant 45 s et maintient le site fluide.
                  </span>
                </span>
              </label>

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                <label className="block space-y-1.5 text-xs">
                  <span className="flex items-center justify-between gap-2 font-medium text-foreground">
                    <span>SUPABASE_URL</span>
                    {missingFields.supabase && !sbUrlInput.trim() && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        À remplir
                      </span>
                    )}
                  </span>
                  <input
                    type="url"
                    value={sbUrlInput}
                    onChange={(e) => setSbUrlInput(e.target.value)}
                    placeholder="https://votre-projet.supabase.co"
                    className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none ${
                      missingFields.supabase && !sbUrlInput.trim()
                        ? 'border-amber-500/70 bg-amber-500/5'
                        : 'border-input bg-background'
                    }`}
                  />
                </label>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-medium text-foreground">
                      SUPABASE_ANON_KEY / Publishable
                    </label>
                    {settingsQuery.data?.supabase?.anonKeyConfigured ? (
                      <button
                        type="button"
                        onClick={() =>
                          saveSupabaseMutation.mutate({ clearAnonKey: true })
                        }
                        className="text-[11px] font-medium text-red-400 hover:underline"
                      >
                        Effacer override
                      </button>
                    ) : (
                      missingFields.supabase && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                          À remplir
                        </span>
                      )
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={sbAnonKeyInput}
                    onChange={(e) => setSbAnonKeyInput(e.target.value)}
                    placeholder={
                      settingsQuery.data?.supabase?.anonKeyConfigured
                        ? `Configurée (${settingsQuery.data.supabase.anonKeyMask})`
                        : 'eyJ... ou sb_publishable_...'
                    }
                    className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none ${
                      missingFields.supabase && !settingsQuery.data?.supabase?.anonKeyConfigured
                        ? 'border-amber-500/70 bg-amber-500/5'
                        : 'border-input bg-background'
                    }`}
                  />
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-medium text-foreground">
                      SUPABASE_SERVICE_ROLE_KEY (secrète)
                    </label>
                    {settingsQuery.data?.supabase?.serviceRoleKeyConfigured && (
                      <button
                        type="button"
                        onClick={() =>
                          saveSupabaseMutation.mutate({ clearServiceRoleKey: true })
                        }
                        className="text-[11px] font-medium text-red-400 hover:underline"
                      >
                        Effacer clé secrète
                      </button>
                    )}
                  </div>
                  <input
                    type="password"
                    autoComplete="off"
                    value={sbServiceRoleKeyInput}
                    onChange={(e) => setSbServiceRoleKeyInput(e.target.value)}
                    placeholder={
                      settingsQuery.data?.supabase?.serviceRoleKeyConfigured
                        ? `Configurée (${settingsQuery.data.supabase.serviceRoleKeyMask})`
                        : 'sb_secret_... (jamais renvoyée au navigateur)'
                    }
                    className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              {sbTestReport && (
                <div
                  className={`rounded-lg border px-4 py-3 text-xs ${
                    sbTestReport.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                      : 'border-red-500/30 bg-red-500/10 text-red-300'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span>{sbTestReport.message}</span>
                    <span className="font-mono text-[11px]">{sbTestReport.latencyMs} ms</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-3 text-[11px] opacity-90">
                    <span>Auth Health : {sbTestReport.authHealthOk ? 'OK' : 'Échec'}</span>
                    <span>PostgREST : {sbTestReport.restOk ? 'OK' : 'Échec'}</span>
                    <span>
                      Service Role :{' '}
                      {sbTestReport.serviceRoleOk === null
                        ? 'Non renseignée'
                        : sbTestReport.serviceRoleOk
                          ? 'OK'
                          : 'Échec'}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sbSyncSettingsInput}
                    onChange={(e) => setSbSyncSettingsInput(e.target.checked)}
                    className="size-3.5 rounded border-input accent-primary"
                  />
                  <span>Synchroniser les réglages APIs/Site vers Supabase à l’enregistrement</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={testSupabaseMutation.isPending}
                    onClick={() =>
                      testSupabaseMutation.mutate({
                        url: sbUrlInput.trim() || undefined,
                        anonKey: sbAnonKeyInput.trim() || undefined,
                        serviceRoleKey: sbServiceRoleKeyInput.trim() || undefined,
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
                  >
                    <RefreshCw className={`size-3.5 ${testSupabaseMutation.isPending ? 'animate-spin' : ''}`} />
                    <span>Tester Supabase</span>
                  </button>

                  <button
                    type="submit"
                    disabled={saveSupabaseMutation.isPending}
                    className="rounded-lg bg-primary px-5 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {saveSupabaseMutation.isPending ? 'Enregistrement…' : 'Enregistrer Supabase'}
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* Site Name, Logo & Favicon Configuration */}
          <section className="rounded-xl border border-border bg-card p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
              <div className="flex items-center gap-3">
                <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background overflow-hidden">
                  <img
                    src={previewFaviconSrc}
                    alt="Aperçu favicon"
                    className="size-6 object-contain"
                  />
                </div>
                <div>
                  <h2 className="font-display text-xl font-semibold text-foreground">
                    Identité du site (Nom, Logo & Favicon)
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Personnalisez le logo de l’en-tête (fichier image dimensionné ou texte éditable), le nom du site et le favicon.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Live Header Logo Preview */}
                <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5">
                  <span className="text-[11px] text-muted-foreground">En-tête :</span>
                  <div className="inline-flex items-center font-display text-lg font-bold tracking-tight text-foreground">
                    <BrandLogo
                      mode={logoModeInput === 'image' && Boolean(previewLogoSrc) ? 'image' : 'text'}
                      text={logoTextInput.trim() || siteNameInput.trim() || siteName}
                      imageUrl={previewLogoSrc}
                      height={logoHeightInput}
                    />
                  </div>
                </div>

                {/* Live Browser Tab Preview */}
                <div className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground">
                  <img
                    src={previewFaviconSrc}
                    alt=""
                    className="size-4 shrink-0 object-contain"
                  />
                  <span className="max-w-44 truncate font-medium text-foreground">
                    Accueil — {siteNameInput.trim() || siteName}
                  </span>
                </div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveSiteConfigMutation.mutate({
                  siteName: siteNameInput.trim(),
                  faviconUrl: faviconUrlInput.trim(),
                  faviconUploadDataUrl,
                  logoMode: logoModeInput,
                  logoText: logoTextInput.trim() || siteNameInput.trim(),
                  logoUrl: logoUrlInput.trim(),
                  logoUploadDataUrl,
                  logoHeight: logoHeightInput,
                  showTopWeekPlays: showTopWeekPlaysInput,
                });
              }}
              className="space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-2">
                <label className="block text-xs">
                  <span className="mb-1.5 block font-medium text-foreground">
                    Nom du site (titre onglet & mentions)
                  </span>
                  <input
                    required
                    maxLength={60}
                    value={siteNameInput}
                    onChange={(e) => setSiteNameInput(e.target.value)}
                    placeholder="StreamWall"
                    className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                  />
                </label>

                <label className="block text-xs">
                  <span className="mb-1.5 block font-medium text-foreground">
                    URL du Favicon (ou importez un fichier ci-dessous)
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      value={faviconUrlInput}
                      onChange={(e) => {
                        setFaviconUrlInput(e.target.value);
                        setFaviconUploadDataUrl(null);
                      }}
                      placeholder="/favicon.ico ou https://..."
                      className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
                    />
                    <button
                      type="button"
                      title="Réinitialiser par défaut (/favicon.ico)"
                      onClick={() => {
                        setFaviconUrlInput('/favicon.ico');
                        setFaviconUploadDataUrl(null);
                        if (faviconFileInputRef.current) faviconFileInputRef.current.value = '';
                      }}
                      className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Défaut</span>
                    </button>
                  </div>
                </label>
              </div>

              {/* Editable Header Logo Card (Text vs Sized Image File) */}
              <div className="rounded-lg border border-border bg-background/60 p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      Logo principal (Barre de navigation & Connexion)
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Choisissez d’afficher un texte personnalisé ou d’importer votre fichier logo à taille précise.
                    </p>
                  </div>
                  <div className="inline-flex rounded-lg border border-border bg-card p-1 text-xs">
                    <button
                      type="button"
                      onClick={() => setLogoModeInput('text')}
                      className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                        logoModeInput === 'text'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Logo texte
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogoModeInput('image')}
                      className={`rounded-md px-3 py-1.5 font-medium transition-colors cursor-pointer ${
                        logoModeInput === 'image'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Fichier / Image logo
                    </button>
                  </div>
                </div>

                {logoModeInput === 'text' ? (
                  <div className="grid gap-3 md:grid-cols-2">
                    <label className="block text-xs">
                      <span className="mb-1.5 block font-medium text-foreground">
                        Texte du logo affiché (bicolore avec <code className="rounded bg-card px-1 py-0.5 text-primary">|</code> ou <code className="rounded bg-card px-1 py-0.5 text-primary">[…]</code>)
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          maxLength={60}
                          value={logoTextInput}
                          onChange={(e) => setLogoTextInput(e.target.value)}
                          placeholder="Stream|Wall"
                          className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm font-semibold text-foreground focus:border-primary focus:outline-none"
                        />
                        <button
                          type="button"
                          title="Ajouter le séparateur bicolore |"
                          onClick={() => {
                            const val = logoTextInput.trim();
                            if (!val.includes('|') && !val.includes('[')) {
                              const mid = Math.max(1, Math.floor(val.length / 2));
                              setLogoTextInput(
                                val ? `${val.slice(0, mid)}|${val.slice(mid)}` : 'Stream|Wall'
                              );
                            }
                          }}
                          className="inline-flex h-10 shrink-0 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-primary hover:bg-accent cursor-pointer"
                        >
                          Séparer |
                        </button>
                      </div>
                    </label>
                    <div className="flex items-end">
                      <p className="text-xs text-muted-foreground">
                        Utilisez <span className="font-mono font-semibold text-foreground">|</span> pour séparer les 2 couleurs (ex. <span className="font-mono font-semibold text-foreground">Mon|Ciné</span>) ou encadrez une partie avec <span className="font-mono font-semibold text-foreground">[…]</span> (ex. <span className="font-mono font-semibold text-foreground">Super[Ciné]HD</span>).
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid gap-3 md:grid-cols-3">
                      <label className="block text-xs md:col-span-2">
                        <span className="mb-1.5 block font-medium text-foreground">
                          URL du logo (ou importez un fichier ci-dessous)
                        </span>
                        <div className="flex items-center gap-2">
                          <input
                            value={logoUrlInput}
                            onChange={(e) => {
                              setLogoUrlInput(e.target.value);
                              setLogoUploadDataUrl(null);
                              setLogoUploadDimensions(null);
                            }}
                            placeholder="/api/site/logo ou https://..."
                            className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none"
                          />
                          <button
                            type="button"
                            title="Retirer l’image et revenir au mode texte"
                            onClick={() => {
                              setLogoUrlInput('');
                              setLogoUploadDataUrl(null);
                              setLogoUploadDimensions(null);
                              setLogoModeInput('text');
                              if (logoFileInputRef.current) logoFileInputRef.current.value = '';
                            }}
                            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-border bg-background px-3 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
                          >
                            <RotateCcw className="size-3.5" />
                            <span>Effacer</span>
                          </button>
                        </div>
                      </label>

                      <label className="block text-xs">
                        <span className="mb-1.5 block font-medium text-foreground">
                          Hauteur d’affichage exacte
                        </span>
                        <select
                          value={logoHeightInput}
                          onChange={(e) => setLogoHeightInput(Number(e.target.value))}
                          className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm font-medium text-foreground focus:border-primary focus:outline-none"
                        >
                          {ALLOWED_LOGO_HEIGHT_OPTIONS.map((h) => (
                            <option key={h} value={h}>
                              {h} px{h === 32 ? ' (Standard)' : h === 40 ? ' (Grand)' : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-card/60 px-3.5 py-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          ref={logoFileInputRef}
                          type="file"
                          accept=".png,.svg,.jpg,.jpeg,.webp,image/png,image/svg+xml,image/jpeg,image/webp"
                          onChange={handleLogoFileChange}
                          className="hidden"
                          id="admin-logo-upload"
                        />
                        <label
                          htmlFor="admin-logo-upload"
                          className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-background px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
                        >
                          <Upload className="size-3.5 text-primary" />
                          <span>Importer un fichier logo (.png, .webp, .svg)</span>
                        </label>
                        {logoUploadDataUrl && (
                          <span className="text-xs font-medium text-emerald-400">
                            Logo prêt
                            {logoUploadDimensions
                              ? ` (${logoUploadDimensions.width} × ${logoUploadDimensions.height} px)`
                              : ''}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-muted-foreground">
                        Taille conseillée : format horizontal transparent (ex. 160 × 40 px à 320 × 80 px, max 1,5 Mo).
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-4 rounded-lg border border-border bg-background/60 px-4 py-3 text-xs">
                <div>
                  <span className="block font-medium text-foreground">
                    Afficher le nombre de vues (plays) sur le Top de la semaine (Top 10)
                  </span>
                  <span className="mt-0.5 block text-muted-foreground">
                    Décochez pour masquer le compteur de lectures sous les affiches du Top 10 sur l’accueil.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={showTopWeekPlaysInput}
                  onChange={(e) => setShowTopWeekPlaysInput(e.target.checked)}
                  className="size-4 shrink-0 accent-primary"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-background/60 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={faviconFileInputRef}
                    type="file"
                    accept=".ico,.png,.svg,.jpg,.jpeg,.webp,image/x-icon,image/png,image/svg+xml,image/jpeg,image/webp"
                    onChange={handleFaviconFileChange}
                    className="hidden"
                    id="admin-favicon-upload"
                  />
                  <label
                    htmlFor="admin-favicon-upload"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground transition-colors hover:bg-accent"
                  >
                    <Upload className="size-3.5 text-primary" />
                    <span>Importer un fichier favicon (.ico, .png, .svg)</span>
                  </label>
                  {faviconUploadDataUrl && (
                    <span className="text-xs font-medium text-emerald-400">
                      Nouveau fichier prêt à être enregistré
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={
                    saveSiteConfigMutation.isPending ||
                    !siteNameInput.trim() ||
                    (logoModeInput === 'image' && !logoUploadDataUrl && !logoUrlInput.trim())
                  }
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {saveSiteConfigMutation.isPending
                    ? 'Enregistrement…'
                    : 'Enregistrer la configuration du site'}
                </button>
              </div>
            </form>
          </section>

          <section id="admin-section-origin" className="rounded-xl border border-border bg-card p-6">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-foreground">
                Domaine source de l’API
              </h2>
              {missingFields.origin && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                  À remplir
                </span>
              )}
            </div>
            <p className="mb-4 text-sm text-muted-foreground">
              Domaine interrogé côté serveur pour le catalogue, les fiches détails et le proxy vidéo. En cas d’erreur 522 distante, le cache de secours prend automatiquement le relais.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveOriginMutation.mutate(originInput.trim());
              }}
              className="flex flex-wrap gap-3"
            >
              <input
                type="url"
                required
                value={originInput}
                onChange={(e) => setOriginInput(e.target.value)}
                placeholder="https://votre-domaine-api.com"
                className={`min-w-64 flex-1 rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                  missingFields.origin
                    ? 'border-amber-500/70 bg-amber-500/5'
                    : 'border-input bg-background'
                }`}
              />
              <button
                type="submit"
                disabled={saveOriginMutation.isPending}
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {saveOriginMutation.isPending ? 'Enregistrement…' : 'Enregistrer le domaine'}
              </button>
              <button
                type="button"
                disabled={healthMutation.isPending}
                onClick={() =>
                  healthMutation.mutate({
                    origin: originInput.trim(),
                    catalogueApiUrl: catalogueApiUrlInput.trim(),
                    sliderApiUrl: sliderApiUrlInput.trim(),
                    detailApiUrl: detailApiUrlInput.trim(),
                  })
                }
                className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`size-4 ${healthMutation.isPending ? 'animate-spin' : ''}`} />
                <span>Tester la connectivité</span>
              </button>
            </form>
          </section>

          <section
            id="admin-section-core-apis"
            className="rounded-xl border border-border bg-card p-6 space-y-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="mb-1 font-display text-xl font-semibold text-foreground">
                  API Catalogue (Tous mes films), Fiche Détail & Hero Slider
                </h2>
                <p className="text-sm text-muted-foreground">
                  Configurez les endpoints qui alimentent{' '}
                  <code className="font-mono text-primary">/catalogue</code> (« Tous mes films », séries & animés), la fiche détail d’un titre (avec prise en charge de{' '}
                  <code className="font-mono text-primary">visible = 1</code>) et le carrousel{' '}
                  <strong className="font-medium text-foreground">Hero Slider</strong> en haut de l’accueil. Indiquez un chemin relatif au domaine source (ex.{' '}
                  <code className="font-mono text-primary">/details_api.php</code>) ou une URL complète HTTPS.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('homeSections')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent whitespace-nowrap"
                >
                  <LayoutGrid className="size-3.5 text-primary" />
                  <span>Sections Accueil</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('modules')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent whitespace-nowrap"
                >
                  <Plug className="size-3.5 text-primary" />
                  <span>APIs & Lecteurs (Pinoy / Custom)</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveCoreApisMutation.mutate({
                  catalogueApiUrl: catalogueApiUrlInput.trim() || '/api/korotoko.php',
                  sliderApiUrl: sliderApiUrlInput.trim() || '/api/api_slider.php',
                  detailApiUrl: detailApiUrlInput.trim() || '/details_api.php',
                });
              }}
              className="space-y-4"
            >
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-medium text-foreground">
                      API Catalogue — Tous mes films, séries & animés
                    </label>
                    {missingFields.catalogueApiUrl && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        À remplir
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setCatalogueApiUrlInput('/api/korotoko.php')}
                      className="text-[11px] font-medium text-muted-foreground hover:text-primary"
                    >
                      Défaut (/api/korotoko.php)
                    </button>
                  </div>
                  <input
                    required
                    value={catalogueApiUrlInput}
                    onChange={(e) => setCatalogueApiUrlInput(e.target.value)}
                    placeholder="/api/korotoko.php ou https://..."
                    className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                      missingFields.catalogueApiUrl
                        ? 'border-amber-500/70 bg-amber-500/5'
                        : 'border-input bg-background'
                    }`}
                  />
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    Endpoint actif :{' '}
                    {/^https?:\/\//i.test(catalogueApiUrlInput.trim())
                      ? catalogueApiUrlInput.trim()
                      : `${(originInput || 'https://streamwall.behoririka.mg').replace(/\/+$/, '')}${
                          catalogueApiUrlInput.trim().startsWith('/')
                            ? catalogueApiUrlInput.trim()
                            : `/${catalogueApiUrlInput.trim() || 'api/korotoko.php'}`
                        }`}
                  </p>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-medium text-foreground">
                      API Fiche Détail (Film / Série / Animé)
                    </label>
                    {missingFields.detailApiUrl && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        À remplir
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailApiUrlInput('/details_api.php')}
                      className="text-[11px] font-medium text-muted-foreground hover:text-primary"
                    >
                      Défaut (/details_api.php)
                    </button>
                  </div>
                  <input
                    required
                    value={detailApiUrlInput}
                    onChange={(e) => setDetailApiUrlInput(e.target.value)}
                    placeholder="/details_api.php ou https://..."
                    className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                      missingFields.detailApiUrl
                        ? 'border-amber-500/70 bg-amber-500/5'
                        : 'border-input bg-background'
                    }`}
                  />
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    Endpoint actif :{' '}
                    {/^https?:\/\//i.test(detailApiUrlInput.trim())
                      ? detailApiUrlInput.trim()
                      : `${(originInput || 'https://streamwall.behoririka.mg').replace(/\/+$/, '')}${
                          detailApiUrlInput.trim().startsWith('/')
                            ? detailApiUrlInput.trim()
                            : `/${detailApiUrlInput.trim() || 'details_api.php'}`
                        }`}
                  </p>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-medium text-foreground">
                      API Hero Slider (Carrousel À la une)
                    </label>
                    {missingFields.sliderApiUrl && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        À remplir
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => setSliderApiUrlInput('/api/api_slider.php')}
                      className="text-[11px] font-medium text-muted-foreground hover:text-primary"
                    >
                      Défaut (/api/api_slider.php)
                    </button>
                  </div>
                  <input
                    required
                    value={sliderApiUrlInput}
                    onChange={(e) => setSliderApiUrlInput(e.target.value)}
                    placeholder="/api/api_slider.php ou https://..."
                    className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                      missingFields.sliderApiUrl
                        ? 'border-amber-500/70 bg-amber-500/5'
                        : 'border-input bg-background'
                    }`}
                  />
                  <p className="truncate font-mono text-[11px] text-muted-foreground">
                    Endpoint actif :{' '}
                    {/^https?:\/\//i.test(sliderApiUrlInput.trim())
                      ? sliderApiUrlInput.trim()
                      : `${(originInput || 'https://streamwall.behoririka.mg').replace(/\/+$/, '')}${
                          sliderApiUrlInput.trim().startsWith('/')
                            ? sliderApiUrlInput.trim()
                            : `/${sliderApiUrlInput.trim() || 'api/api_slider.php'}`
                        }`}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={healthMutation.isPending}
                  onClick={() =>
                    healthMutation.mutate({
                      origin: originInput.trim(),
                      catalogueApiUrl: catalogueApiUrlInput.trim(),
                      sliderApiUrl: sliderApiUrlInput.trim(),
                      detailApiUrl: detailApiUrlInput.trim(),
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-accent whitespace-nowrap shrink-0"
                >
                  <Activity className="size-4 text-primary" />
                  <span>{healthMutation.isPending ? 'Test…' : 'Tester les endpoints'}</span>
                </button>
                <button
                  type="submit"
                  disabled={saveCoreApisMutation.isPending}
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {saveCoreApisMutation.isPending
                    ? 'Enregistrement…'
                    : 'Enregistrer Catalogue, Détails & Slider'}
                </button>
              </div>
            </form>
          </section>

          <section id="admin-section-embed" className="rounded-xl border border-border bg-card p-6">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-foreground">
                Embed provider
              </h2>
              {missingFields.embedProvider && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                  À remplir
                </span>
              )}
            </div>
            <p className="mb-4 text-sm text-muted-foreground">
              Domaine de base utilisé pour charger les lecteurs embed. Les endpoints comme{' '}
              <code className="font-mono text-primary">/tvs/658/1/1</code> (séries) et{' '}
              <code className="font-mono text-primary">/film/54552</code> (films) s’ajoutent directement à ce domaine.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveEmbedProviderMutation.mutate(embedProviderInput.trim());
              }}
              className="flex flex-wrap gap-3"
            >
              <input
                type="url"
                required
                value={embedProviderInput}
                onChange={(e) => setEmbedProviderInput(e.target.value)}
                placeholder="https://votre-embed-provider.com/"
                className={`min-w-64 flex-1 rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                  missingFields.embedProvider
                    ? 'border-amber-500/70 bg-amber-500/5'
                    : 'border-input bg-background'
                }`}
              />
              <button
                type="submit"
                disabled={saveEmbedProviderMutation.isPending}
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {saveEmbedProviderMutation.isPending ? 'Enregistrement…' : 'Enregistrer Embed provider'}
              </button>
            </form>
            <p className="mt-2.5 font-mono text-xs text-muted-foreground">
              Aperçu série : {embedBase}/tvs/658/1/1 · Aperçu film : {embedBase}/film/54552
            </p>
          </section>

          <section id="admin-section-tmdb" className="rounded-xl border border-border bg-card p-6">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold text-foreground">
                Clé API TheMovieDB (TMDB)
              </h2>
              {missingFields.tmdbApiKey && (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                  À remplir
                </span>
              )}
            </div>
            <p className="mb-4 text-sm text-muted-foreground">
              Utilisée côté serveur pour récupérer automatiquement la note TMDB, les saisons, les photos, les titres et descriptions des épisodes.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveTmdbMutation.mutate(tmdbKeyInput.trim());
              }}
              className="flex flex-wrap gap-3"
            >
              <input
                type="text"
                value={tmdbKeyInput}
                onChange={(e) => setTmdbKeyInput(e.target.value)}
                placeholder="Votre clé API TMDB v3"
                className={`min-w-64 flex-1 rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                  missingFields.tmdbApiKey
                    ? 'border-amber-500/70 bg-amber-500/5'
                    : 'border-input bg-background'
                }`}
              />
              <button
                type="submit"
                disabled={saveTmdbMutation.isPending}
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {saveTmdbMutation.isPending ? 'Enregistrement…' : 'Enregistrer la clé TMDB'}
              </button>
            </form>
          </section>

          <section id="admin-section-film-download" className="rounded-xl border border-border bg-card p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="mb-1 flex items-center gap-2 font-display text-xl font-semibold text-foreground">
                  <Download className="size-5 text-primary" />
                  <span>Téléchargement Films (api_f.php)</span>
                </h2>
                <p className="text-sm text-muted-foreground">
                  Connecte l’API de téléchargement des films. Le choix des offres autorisées (Gratuit / Pro) se gère uniquement dans{' '}
                  <button
                    type="button"
                    onClick={() => setTab('offers')}
                    className="font-semibold text-primary hover:underline"
                  >
                    Offres & Paiements
                  </button>
                  .
                </p>
              </div>
              <span
                className={`text-xs font-semibold ${
                  settingsQuery.data?.filmDownload?.apiKeyConfigured
                    ? 'text-emerald-500'
                    : 'text-amber-500'
                }`}
              >
                {settingsQuery.data?.filmDownload?.apiKeyConfigured
                  ? `Clé configurée (${settingsQuery.data.filmDownload.apiKeyMask})`
                  : 'Clé API manquante'}
              </span>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveFilmDownloadMutation.mutate({
                  apiUrl: filmDlUrlInput.trim(),
                  ...(filmDlKeyInput.trim() ? { apiKey: filmDlKeyInput.trim() } : {}),
                  message: filmDlMessageInput.trim(),
                });
              }}
              className="space-y-4"
            >
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    URL de l’API (POST JSON {'{ film_id }'})
                  </label>
                  {missingFields.filmDownloadUrl && (
                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                      À remplir
                    </span>
                  )}
                </div>
                <input
                  type="url"
                  value={filmDlUrlInput}
                  onChange={(e) => setFilmDlUrlInput(e.target.value)}
                  placeholder="https://votre-domaine.com/api/api_f.php"
                  className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                    missingFields.filmDownloadUrl
                      ? 'border-amber-500/70 bg-amber-500/5'
                      : 'border-input bg-background'
                  }`}
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Clé API Bearer (laisser vide pour conserver la clé enregistrée)
                  </label>
                  <div className="flex items-center gap-2">
                    {missingFields.filmDownloadKey && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        À remplir
                      </span>
                    )}
                    {settingsQuery.data?.filmDownload?.apiKeyConfigured && (
                      <button
                        type="button"
                        disabled={saveFilmDownloadMutation.isPending}
                        onClick={() =>
                          saveFilmDownloadMutation.mutate({
                            apiUrl: filmDlUrlInput.trim(),
                            clearApiKey: true,
                            message: filmDlMessageInput.trim(),
                          })
                        }
                        className="text-xs font-medium text-destructive hover:underline disabled:opacity-50"
                      >
                        Supprimer la clé enregistrée
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="password"
                  autoComplete="off"
                  value={filmDlKeyInput}
                  onChange={(e) => setFilmDlKeyInput(e.target.value)}
                  placeholder={
                    settingsQuery.data?.filmDownload?.apiKeyConfigured
                      ? `Clé active : ${settingsQuery.data.filmDownload.apiKeyMask}`
                      : 'Saisir le token Bearer de token.php'
                  }
                  className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                    missingFields.filmDownloadKey
                      ? 'border-amber-500/70 bg-amber-500/5'
                      : 'border-input bg-background'
                  }`}
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
                  Message affiché aux invités & membres gratuits (section verrouillée Pro)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={filmDlMessageInput}
                  onChange={(e) => setFilmDlMessageInput(e.target.value)}
                  placeholder="Le téléchargement direct est réservé aux membres Pro et aux administrateurs."
                  className="w-full rounded-lg border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-background/60 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-medium text-muted-foreground">
                    Tester avec film ID :
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={filmDlTestIdInput}
                    onChange={(e) => setFilmDlTestIdInput(e.target.value)}
                    className="w-28 rounded-lg border border-input bg-background px-2.5 py-1.5 font-mono text-xs text-foreground focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={testFilmDownloadMutation.isPending}
                    onClick={() => {
                      const parsedId = Number(filmDlTestIdInput);
                      testFilmDownloadMutation.mutate({
                        apiUrl: filmDlUrlInput.trim(),
                        ...(filmDlKeyInput.trim() ? { apiKey: filmDlKeyInput.trim() } : {}),
                        filmId: Number.isInteger(parsedId) && parsedId >= 1 ? parsedId : 1,
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-accent disabled:opacity-50"
                  >
                    <Activity className="size-3.5 text-primary" />
                    <span>{testFilmDownloadMutation.isPending ? 'Test…' : 'Tester l’API'}</span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={saveFilmDownloadMutation.isPending}
                  className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {saveFilmDownloadMutation.isPending
                    ? 'Enregistrement…'
                    : 'Enregistrer téléchargement film'}
                </button>
              </div>

              {filmDlTestReport && (
                <div
                  className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                    filmDlTestReport.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : 'border-destructive/40 bg-destructive/10 text-destructive'
                  }`}
                >
                  <p className="font-semibold">{filmDlTestReport.message}</p>
                  {filmDlTestReport.sample && (
                    <p className="mt-1 truncate font-mono text-[11px] opacity-90">
                      Exemple : {filmDlTestReport.sample.filename}
                      {filmDlTestReport.sample.quality ? ` · ${filmDlTestReport.sample.quality}` : ''} —{' '}
                      /linprotect/{filmDlTestReport.sample.protectToken.slice(0, 20)}…
                    </p>
                  )}
                </div>
              )}
            </form>
          </section>

          {/* Shortcut to Emails & Logs Tab */}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5">
            <div className="flex items-center gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-background text-primary">
                <Mail className="size-5" />
              </div>
              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">
                  Passerelle Email, Templates & Journaux d’envoi
                </h2>
                <p className="text-xs text-muted-foreground">
                  Configurez SMTP / Resend / Brevo, personnalisez les templates (inscription, changement d’email, offre) et consultez les logs détaillés.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTab('emails')}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
            >
              <Mail className="size-3.5" />
              <span>Ouvrir Emails & Logs</span>
            </button>
          </section>

          <section className="rounded-xl border border-border bg-card p-6">
            <div className="mb-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Activity className="size-5 text-primary" />
                <h3 className="font-display text-lg font-semibold text-foreground">
                  Diagnostic en direct des points d’accès
                </h3>
              </div>
              {healthReport && (
                <span className="text-xs text-muted-foreground tabular-nums">
                  Vérifié à {new Date(healthReport.checkedAt).toLocaleTimeString('fr-FR')}
                </span>
              )}
            </div>

            {!healthReport ? (
              <p className="text-sm text-muted-foreground">
                Cliquez sur « Tester la connectivité » pour mesurer la disponibilité et la latence réelle des endpoints du serveur amont.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs text-muted-foreground">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Service</th>
                      <th className="py-2.5 px-4 font-medium">Chemin</th>
                      <th className="py-2.5 px-4 font-medium">État</th>
                      <th className="py-2.5 pl-4 text-right font-medium">Latence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {healthReport.endpoints.map((ep) => (
                      <tr key={ep.endpoint}>
                        <td className="py-3 pr-4 font-medium text-foreground">{ep.name}</td>
                        <td className="py-3 px-4 font-mono text-xs text-muted-foreground">
                          {ep.endpoint}
                        </td>
                        <td className="py-3 px-4">
                          {ep.ok ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                              <CheckCircle2 className="size-4" />
                              <span>HTTP {ep.status} · Opérationnel</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-400">
                              <XCircle className="size-4" />
                              <span>{ep.detail}</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 pl-4 text-right font-mono text-xs text-foreground tabular-nums">
                          {ep.latencyMs} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: GUEST PLAYER TEMPLATES */}
      {tab === 'players' && mergedPlayers && (
        <section id="admin-players-form" className="rounded-xl border border-border bg-card p-6">
          <h2 className="mb-1 font-display text-xl font-semibold text-foreground">
            Lecteur par défaut (Visiteurs invités)
          </h2>
          <p className="mb-5 text-sm text-muted-foreground">
            Configurez ici uniquement les lecteurs utilisés pour les visiteurs non connectés. Les lecteurs des membres connectés (offres Gratuit et Pro) se configurent directement dans{' '}
            <button
              type="button"
              onClick={() => setTab('offers')}
              className="font-medium text-primary hover:underline"
            >
              Offres & Paiements
            </button>
            . Variables :{' '}
            <code className="font-mono text-primary">{'{id}'}</code>,{' '}
            <code className="font-mono text-primary">{'{tmdb}'}</code>,{' '}
            <code className="font-mono text-primary">{'{s}'}</code>,{' '}
            <code className="font-mono text-primary">{'{e}'}</code>.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const payload = {} as PlayerTemplates;
              for (const k of PLAYER_KEYS) payload[k] = mergedPlayers[k];
              savePlayersMutation.mutate(payload);
            }}
            className="grid gap-5 md:grid-cols-2"
          >
            {PLAYER_FIELDS.map((field) => {
              const val = mergedPlayers[field.key];
              const isMissing = !val.trim();
              const sample = fillTemplate(val, { id: '24044', tmdb: '1541560', s: 1, e: 2 });
              const previewText = !sample
                ? 'Modèle invalide'
                : isFullUrlTemplate(sample)
                  ? `Lien direct : ${sample}`
                  : `Aperçu Embed : ${embedBase}/${sample}`;
              return (
                <label key={field.key} className="block text-sm">
                  <span className="mb-1.5 flex items-center justify-between gap-2 font-medium text-foreground">
                    <span>{field.label}</span>
                    {isMissing && (
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-300">
                        À remplir
                      </span>
                    )}
                  </span>
                  <input
                    value={val}
                    onChange={(e) =>
                      setPlayerEdits((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    placeholder={field.hint}
                    className={`w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm text-foreground focus:border-primary focus:outline-none ${
                      isMissing
                        ? 'border-amber-500/70 bg-amber-500/5'
                        : 'border-input bg-background'
                    }`}
                  />
                  <span className="mt-1 block truncate font-mono text-xs text-muted-foreground">
                    {previewText}
                  </span>
                </label>
              );
            })}

            <div className="md:col-span-2 pt-2">
              <button
                type="submit"
                disabled={savePlayersMutation.isPending}
                className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {savePlayersMutation.isPending ? 'Enregistrement…' : 'Enregistrer les modèles'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* TAB: COMMENT MODERATION */}
      {tab === 'comments' && (
        <section className="rounded-xl border border-border bg-card p-6">
          <h2 className="mb-4 font-display text-xl font-semibold text-foreground">
            Derniers commentaires publiés
          </h2>
          {data?.recentComments.length ? (
            <ul className="divide-y divide-border">
              {data.recentComments.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-start justify-between gap-4 py-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">@{c.username}</span>
                      {c.isPro && <ProCrownBadge />}
                      <span>·</span>
                      <Link
                        to={getContentDetailPath(c.itemType, c.itemId)}
                        className="text-primary hover:underline"
                      >
                        {c.itemTitle || `${c.itemType} #${c.itemId}`}
                      </Link>
                      <span>·</span>
                      <span className="tabular-nums">
                        {new Date(c.createdAt).toLocaleString('fr-FR', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    <p className="text-sm text-foreground/90">{c.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteCommentMutation.mutate(c.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-destructive whitespace-nowrap shrink-0"
                  >
                    <Trash2 className="size-3.5" />
                    <span>Supprimer</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Aucun commentaire à modérer.</p>
          )}
        </section>
      )}
        </div>
      </div>
    </main>
  );
}
