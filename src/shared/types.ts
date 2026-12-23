export type ItemType = 'film' | 'serie' | 'anime';

export interface Item {
  id: string;
  titre: string;
  poster: string | null;
  qualite: string | null;
  langue: string | null;
  item_type: ContentItemType;
  saison: string | number | null;
  genre?: string | null;
  annee?: number | null;
  tmdbId?: string | null;
}

export interface Slide extends Item {
  descr: string | null;
  backdrop: string | null;
  trailer?: string | null;
}

export interface DetailItem {
  id: string | number;
  titre: string;
  descr: string | null;
  qualite: string | null;
  langue: string | null;
  type: ItemType;
  tmdbId: string | null;
  poster: string | null;
  trailer: string | null;
  backdrop: string | null;
  genre: string | null;
  annee: number | null;
  saison?: string | number | null;
  pays?: string | null;
}

export interface CastMember {
  nom: string;
  photo: string | null;
  role: string | null;
}

export interface ProviderDownloadLink {
  provider: string;
  lang?: string;
  link: string;
}

export interface Episode {
  saison: number;
  episode: number;
  episodeId?: number | null;
  titre: string | null;
  description?: string | null;
  still?: string | null;
  airDate?: string | null;
  runtime?: number | null;
  available?: boolean;
  url?: string | null;
  providerDownloads?: ProviderDownloadLink[];
}

export interface SeasonMeta {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  availableCount: number;
  available: boolean;
  airDate?: string | null;
  poster?: string | null;
}

export interface FilmDownloadItem {
  id: number;
  filename: string;
  quality: string;
  lang?: string;
  protectToken: string;
}

export interface LockedFilmDownloadItem {
  id: number;
  filename: string;
  quality: string;
  lang?: string;
}

export interface EpisodeDownloadAvailability {
  saison: number;
  episode: number;
  count: number;
  downloads: FilmDownloadItem[];
  lockedDownloads?: LockedFilmDownloadItem[];
  downloadLocked: boolean;
  downloadMessage?: string;
}

export interface EpisodeDownloadsBatchResponse {
  serieId: number;
  items: Record<string, EpisodeDownloadAvailability>;
}

export interface ProtectedLinkChallenge {
  captchaToken: string;
  svgDataUri: string;
  expiresInSeconds: number;
}

export interface ProtectedLinkInspectResponse {
  ok: boolean;
  filename: string;
  quality: string;
  challenge: ProtectedLinkChallenge;
}

export interface ProtectedLinkUnlockResponse {
  ok: boolean;
  url: string;
  filename: string;
  quality: string;
}

export interface FilmDownloadAdminConfig {
  apiUrl: string;
  apiKeyConfigured: boolean;
  apiKeyMask: string;
  message: string;
}

export interface DetailResponse {
  item: DetailItem | null;
  cast: CastMember[];
  related: Item[];
  sameGenre: Item[];
  episodes: Episode[];
  seasonsMeta?: SeasonMeta[];
  tmdbRating?: {
    average: number;
    count: number;
  } | null;
  rating: {
    average: number | null;
    count: number;
    myScore: number | null;
  };
  downloads?: FilmDownloadItem[];
  lockedDownloads?: LockedFilmDownloadItem[];
  providerDownloads?: ProviderDownloadLink[];
  downloadCount?: number;
  downloadLocked?: boolean;
  downloadMessage?: string;
}

export interface CatalogueFilters {
  q: string;
  type: string;
  genre: string;
  year: string;
  lang: string;
  sort: 'recent' | 'pertinence' | 'annee_desc';
  page: number;
}

export interface CataloguePage {
  total: number;
  page: number;
  pages: number;
  approximatif: boolean;
  upstreamStatus: 'live' | 'fallback';
  items: Item[];
}

export interface WatchProgress {
  item: Item;
  tmdbId: string | null;
  season: number;
  episode: number;
  updatedAt: string;
  watchedEpisodes: string[]; // "S1E1", "S1E2", etc.
}

export interface WatchEventRecord {
  id: string;
  userId: string;
  item: Item;
  season: number;
  episode: number;
  viewedAt: string;
}

export type PlanTier = 'free' | 'pro';
export type BillingCycle = 'none' | 'monthly' | 'quarterly' | 'yearly' | 'lifetime' | 'custom';
export type PaymentMethod = 'crypto_gate' | 'cryptopayr' | 'manual';
export type PaymentOrderStatus = 'pending' | 'paid' | 'rejected' | 'expired';

export interface PlanPlayers {
  film: string;
  serie: string;
}

export interface SubscriptionPlan {
  id: string;
  tier: PlanTier;
  name: string;
  description: string;
  price: number;
  currency: string;
  billingCycle: BillingCycle;
  durationDays: number; // 0 = illimité
  autoRenew: boolean;
  active: boolean;
  features: string[];
  players: PlanPlayers;
  filmDownloadsEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface QueuedSubscription {
  id: string;
  planId: string;
  planName: string;
  tier: 'pro';
  startsAt: string;
  expiresAt: string | null;
  durationDays: number;
  autoRenew: boolean;
  source: UserSubscription['source'];
  createdAt: string;
}

export interface UserSubscription {
  userId: string;
  planId: string;
  planName: string;
  tier: PlanTier;
  startsAt?: string | null;
  expiresAt: string | null;
  autoRenew: boolean;
  source: 'free' | 'admin_manual' | 'crypto_gate' | 'cryptopayr' | 'manual_payment' | 'promo_code';
  status: 'active' | 'expired';
  updatedAt: string;
  queued?: QueuedSubscription[];
}

export interface PaymentOrder {
  id: string;
  userId: string;
  username: string;
  userEmail: string;
  planId: string;
  planName: string;
  amount: number;
  currency: string;
  durationDays: number;
  method: PaymentMethod;
  status: PaymentOrderStatus;
  externalPaymentId?: string | null;
  checkoutUrl?: string | null;
  manualReference?: string | null;
  manualChannel?: string | null;
  note?: string | null;
  createdAt: string;
  updatedAt: string;
  reviewedAt?: string | null;
}

export interface BillingConfig {
  cryptoGateConfigured: boolean;
  cryptoGateEnabled: boolean;
  cryptoPayrConfigured: boolean;
  cryptoPayrEnabled: boolean;
  manualPaymentEnabled: boolean;
  manualPaymentTitle: string;
  manualPaymentInstructions: string;
  defaultCurrency: string;
  proOffersMenuVisible: boolean;
}

export interface PromoCodeRecord {
  id: string;
  code: string;
  planId: string;
  planName: string;
  durationDays: number | null;
  maxUses: number | null;
  usedCount: number;
  expiresAt: string | null;
  active: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PromoCodeValidationResult {
  valid: boolean;
  code?: string;
  planId?: string;
  planName?: string;
  durationDays?: number | null;
  message: string;
}

export interface AdminPaymentSecretsStatus {
  apiKeyConfigured: boolean;
  apiKeyMask: string;
  webhookConfigured: boolean;
  webhookMask: string;
  cryptoPayrApiKeyConfigured: boolean;
  cryptoPayrApiKeyMask: string;
  cryptoPayrWebhookConfigured: boolean;
  cryptoPayrWebhookMask: string;
}

export type EmailProvider = 'smtp' | 'resend' | 'brevo';

export type EmailTemplateKey =
  | 'signup_welcome'
  | 'signup_verify'
  | 'email_change'
  | 'password_change'
  | 'subscription_activated'
  | 'subscription_expired'
  | 'password_reset'
  | 'request_status'
  | 'report_status';

export interface StatusEmailNotificationsConfig {
  requestsEnabled: boolean;
  requestStatuses: ContentRequestStatus[];
  reportsEnabled: boolean;
  reportStatuses: BrokenReportStatus[];
}

export interface EmailTemplateConfig {
  key: EmailTemplateKey;
  label: string;
  description: string;
  subject: string;
  heading: string;
  body: string;
  ctaLabel: string;
  bgColor: string;
  cardBgColor: string;
  textColor: string;
  accentColor: string;
  useCustomHtml: boolean;
  customHtml: string;
  enabled: boolean;
  variables: string[];
  updatedAt: string;
}

export interface MailLogEntry {
  id: string;
  createdAt: string;
  to: string;
  from: string;
  provider: EmailProvider;
  templateKey: EmailTemplateKey | 'test' | 'custom';
  subject: string;
  status: 'sent' | 'failed';
  error: string | null;
  providerMessageId: string | null;
  latencyMs: number;
}

export interface AdminSmtpSettings {
  provider: EmailProvider;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass?: string;
  clearPass?: boolean;
  resendApiKey?: string;
  clearResendApiKey?: boolean;
  brevoApiKey?: string;
  clearBrevoApiKey?: boolean;
  fromName: string;
  fromEmail: string;
  requireSignupConfirmation: boolean;
  statusNotifications?: StatusEmailNotificationsConfig;
}

export interface AdminSmtpStatus {
  provider: EmailProvider;
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  passConfigured: boolean;
  passMask: string;
  resendApiKeyConfigured: boolean;
  resendApiKeyMask: string;
  brevoApiKeyConfigured: boolean;
  brevoApiKeyMask: string;
  fromName: string;
  fromEmail: string;
  requireSignupConfirmation: boolean;
  statusNotifications?: StatusEmailNotificationsConfig;
}

export interface BrevoSenderInfo {
  email: string;
  name: string;
  active: boolean;
}

export interface BrevoVerificationResult {
  ok: boolean;
  keyValid: boolean;
  senderValid: boolean;
  fromEmail: string;
  accountEmail: string | null;
  activeSenders: BrevoSenderInfo[];
  authenticatedDomains: string[];
  message: string;
  error?: string;
}

export type ThemeMode = 'dark' | 'light';

export interface UserThemePreference {
  presetId: string;
  mode: ThemeMode;
  accentHex: string;
}

export type NotificationKind =
  | 'comment_reply'
  | 'comment_mention'
  | 'friend_request'
  | 'friend_accepted'
  | 'pro_activated'
  | 'pro_expiring_soon'
  | 'pro_expired'
  | 'admin_announcement';

export type AdminNotificationTarget = 'all' | 'pro' | 'free' | 'guest' | 'user';

export interface AdminBroadcastRecord {
  id: string;
  target: AdminNotificationTarget;
  recipientCount: number;
  title: string;
  message: string;
  link: string;
  createdAt: string;
}

export interface GuestPlayerNoticeConfig {
  enabled: boolean;
  message: string;
  ctaLabel: string;
  ctaPath: string;
}

export type RuntimeMode = 'debug' | 'production';
export type SiteLogoMode = 'text' | 'image';

export interface SiteConfig {
  siteName: string;
  faviconUrl: string;
  logoMode?: SiteLogoMode;
  logoText?: string;
  logoUrl?: string;
  logoHeight?: number;
  showTopWeekPlays?: boolean;
  guestPlayerNotice?: GuestPlayerNoticeConfig;
  setupRequired?: boolean;
  runtimeMode?: RuntimeMode;
  inspectRedirectUrl?: string;
  cacheVersion?: string;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  audience?: 'member' | 'guest';
  kind: NotificationKind;
  title: string;
  message: string;
  link: string;
  read: boolean;
  dedupKey?: string;
  createdAt: string;
}

export type PopupContentMode = 'text' | 'image';

export type PopupTriggerType =
  | 'after_delay'
  | 'on_scroll'
  | 'on_exit_intent'
  | 'after_page_views'
  | 'on_player_open'
  | 'immediate';

export type PopupPageScope =
  | 'all'
  | 'home'
  | 'catalogue'
  | 'detail'
  | 'pricing'
  | 'custom';

export type PopupAudience =
  | 'all'
  | 'guests'
  | 'free'
  | 'guests_and_free'
  | 'pro';

export type PopupDeviceTarget = 'all' | 'desktop' | 'mobile';

export type PopupFrequency =
  | 'once_per_week'
  | 'once_per_day'
  | 'once_per_session'
  | 'custom_days'
  | 'once_ever';

export interface PopupConfig {
  id: string;
  name: string;
  enabled: boolean;
  mode: PopupContentMode;
  title: string;
  bodyText: string;
  buttonLabel: string;
  buttonUrl: string;
  buttonNewTab: boolean;
  imageUrl: string;
  imageAlt: string;
  imageLink: string;
  imageNewTab: boolean;
  triggerType: PopupTriggerType;
  delaySeconds: number;
  scrollPercent: number;
  minPageViews: number;
  pageScope: PopupPageScope;
  customPaths: string;
  excludePaths: string;
  audience: PopupAudience;
  deviceTarget: PopupDeviceTarget;
  frequency: PopupFrequency;
  customIntervalDays: number;
  closeOnBackdrop: boolean;
  autoCloseSeconds: number;
  priority: number;
  startAt: string | null;
  endAt: string | null;
  impressions: number;
  clicks: number;
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  avatar: string | null;
  role: 'admin' | 'member';
  createdAt: string;
  isPro?: boolean;
  subscription?: UserSubscription;
  theme?: UserThemePreference | null;
  banned?: boolean;
  banReason?: string | null;
  lastEmailChangedAt?: string | null;
  nextEmailChangeAt?: string | null;
}

export type ContentItemType = ItemType | 'pinoy' | `custom:${string}`;

export interface CommentRecord {
  id: string;
  itemType: ContentItemType;
  itemId: string;
  itemTitle?: string;
  userId: string;
  username: string;
  avatar: string | null;
  isPro?: boolean;
  parentId: string | null;
  body: string;
  createdAt: string;
}

export interface FriendRecord {
  id: string;
  username: string;
  avatar: string | null;
  isPro?: boolean;
  online: boolean;
  currentItem: Item | null;
  recentWatch: { item: Item; viewedAt: string } | null;
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'declined';

export interface FriendRequestRecord {
  id: string;
  fromUserId: string;
  fromUsername: string;
  fromAvatar: string | null;
  fromIsPro?: boolean;
  toUserId: string;
  toUsername: string;
  toAvatar: string | null;
  toIsPro?: boolean;
  status: FriendRequestStatus;
  createdAt: string;
  updatedAt: string;
}

export interface LastSeriesItem extends Item {
  dernier_episode: number | null;
  total_episodes: number | null;
}

export interface RankingEntry {
  item: Item;
  viewers: number;
  plays: number;
}

export type HomeSectionSourceMode = 'manual' | 'api' | 'top_week';

export interface TopWeekExcludedItem {
  item_type: ContentItemType;
  id: string;
  titre: string;
  poster: string | null;
}

export interface HomeSectionItem extends Item {
  dernier_episode?: number | null;
  total_episodes?: number | null;
}

export interface HomeSectionApiConfig {
  endpointUrl: string;
  itemsPath: string;
  idField: string;
  titleField: string;
  posterField: string;
  itemTypeField: string;
  defaultItemType: ContentItemType;
  qualityField: string;
  langField: string;
  genreField: string;
  yearField: string;
  seasonField: string;
  tmdbIdField: string;
  episodeField: string;
  totalEpisodesField: string;
  maxItems: number;
}

export interface HomeSectionApiTestResult {
  ok: boolean;
  statusCode: number;
  count: number;
  totalRaw: number;
  items: HomeSectionItem[];
  message: string;
  endpointResolved?: string;
}

export interface HomeCustomSection {
  id: string;
  title: string;
  description: string;
  viewAllLabel?: string;
  viewAllPath?: string;
  enabled: boolean;
  order: number;
  sourceMode: HomeSectionSourceMode;
  apiConfig?: HomeSectionApiConfig;
  items: HomeSectionItem[];
  excludedItems?: TopWeekExcludedItem[];
  isBuiltin?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HomePayload {
  upstreamStatus: 'live' | 'fallback';
  slider: Slide[];
  latest: Item[];
  lastSeries: LastSeriesItem[];
  forYou: Item[];
  continueWatching: WatchProgress[];
  friendsActivity: {
    username: string;
    avatar: string | null;
    isPro?: boolean;
    item: Item;
    viewedAt: string;
  }[];
  week: RankingEntry[];
  topWeekSection?: HomeCustomSection | null;
  customSections?: HomeCustomSection[];
}

export interface AdminUserSummary {
  id: string;
  email: string;
  username: string;
  avatar: string | null;
  isAdmin: boolean;
  isPro?: boolean;
  subscription?: UserSubscription;
  createdAt: string;
  lastSeen: string | null;
  online: boolean;
  currentItem: Item | null;
  currentPage: string | null;
  plays: number;
  banned?: boolean;
  bannedAt?: string | null;
  banReason?: string | null;
}

export interface AdminOverview {
  users: AdminUserSummary[];
  top7: RankingEntry[];
  top30: RankingEntry[];
  recentComments: CommentRecord[];
  activeStats?: {
    activeMembers: number;
    activeGuests: number;
    totalActive?: number;
  };
  source?: 'supabase_auth' | 'supabase_rpc' | 'supabase_profiles' | 'local';
  warning?: string | null;
}

export interface EndpointCheck {
  name: string;
  endpoint: string;
  ok: boolean;
  status: number | null;
  latencyMs: number;
  detail: string;
}

export interface ApiHealthReport {
  origin: string;
  checkedAt: string;
  endpoints: EndpointCheck[];
}

export const PLAYER_KEYS = [
  'player_member_film',
  'player_member_serie',
  'player_guest_film',
  'player_guest_serie',
] as const;

export type PlayerKey = (typeof PLAYER_KEYS)[number];
export type PlayerTemplates = Record<PlayerKey, string>;

export const DEFAULT_PLAYERS: PlayerTemplates = {
  player_member_film: '/film/{id}',
  player_member_serie: '/tvs/{id}/{s}/{e}',
  player_guest_film: '/film/{id}',
  player_guest_serie: '/tvs/{id}/{s}/{e}',
};

export const TEMPLATE_RE =
  /^(https?:\/\/[^\s"'<>]+|(\/([a-z0-9_.-]+|\{(id|tmdb|s|e)\}))+(\?[a-z0-9_.,~:@!$&'()*+;=%/?{}-]*)?)$/i;

export function isFullUrlTemplate(template: string): boolean {
  return /^https?:\/\//i.test(template.trim());
}

export function stripOriginFromTemplate(template: string, origin?: string): string {
  const trimmed = template.trim();
  if (!origin || !isFullUrlTemplate(trimmed)) return trimmed;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (cleanOrigin && trimmed.toLowerCase().startsWith(`${cleanOrigin.toLowerCase()}/`)) {
    return trimmed.slice(cleanOrigin.length);
  }
  return trimmed;
}

export function fillTemplate(
  template: string,
  values: { id: string; tmdb?: string | null; s?: string | number | null; e?: string | number | null }
): string | null {
  const trimmed = template.trim();
  if (!trimmed) return null;
  const map: Record<string, string> = {
    id: String(values.id ?? ''),
    tmdb: String(values.tmdb ?? ''),
    s: String(values.s || 1),
    e: String(values.e || 1),
  };
  let missing = false;
  const out = trimmed.replace(/\{(id|tmdb|s|e)\}/g, (_, key: string) => {
    const val = map[key] ?? '';
    if (!/^\d+$/.test(val)) missing = true;
    return val;
  });
  if (missing) return null;
  return isFullUrlTemplate(trimmed) ? out : out.replace(/^\/+/, '');
}

export function matchesTemplate(template: string, pathStr: string, embedOrigin?: string): boolean {
  const normalized = stripOriginFromTemplate(template, embedOrigin);
  if (!TEMPLATE_RE.test(normalized) || isFullUrlTemplate(normalized)) return false;
  const pattern = normalized
    .replace(/^\/+/, '')
    .split(/(\{(?:id|tmdb|s|e)\})/)
    .map((part) => (/^\{/.test(part) ? '\\d+' : part.replace(/[.*+?^$()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${pattern}$`).test(pathStr);
}

const DEFAULT_WATCH_PREFIXES = [
  'tvs',
  'tvspro',
  'film',
  'filmpro',
  'filmspro',
  'movie',
  'moviepro',
  'tv',
  'serie',
  'series',
  'anime',
  'embed',
];

const RESERVED_WATCH_PREFIXES = new Set([
  'api',
  'assets',
  'static',
  'public',
  'uploads',
  'images',
  'img',
  'js',
  'css',
]);

export function extractWatchPathPrefixes(
  templates: string[],
  embedOrigin?: string
): string[] {
  const prefixes = new Set<string>(DEFAULT_WATCH_PREFIXES);
  for (const tpl of templates) {
    if (!tpl || typeof tpl !== 'string') continue;
    const normalized = stripOriginFromTemplate(tpl, embedOrigin);
    if (!normalized || isFullUrlTemplate(normalized)) continue;
    const firstSeg = normalized.replace(/^\/+/, '').split(/[/?#]/)[0] ?? '';
    if (
      firstSeg &&
      /^[a-z0-9][a-z0-9_-]{0,40}$/i.test(firstSeg) &&
      !RESERVED_WATCH_PREFIXES.has(firstSeg.toLowerCase())
    ) {
      prefixes.add(firstSeg.toLowerCase());
    }
  }
  // Sort longest first so e.g. "tvspro" matches before "tvs"
  return [...prefixes].sort((a, b) => b.length - a.length);
}

export function rewriteEmbedNavigationUrls(
  content: string,
  templates: string[],
  embedOrigin?: string
): string {
  if (!content) return content;
  let out = content;
  out = out.replace(/(["'`])\/assets\//g, '$1/api/embed-assets/');
  out = out.replace(/url\(\s*\/assets\//gi, 'url(/api/embed-assets/');

  const prefixes = extractWatchPathPrefixes(templates, embedOrigin);
  if (prefixes.length === 0) return out;
  const escapedPrefixes = prefixes
    .map((p) => p.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
    .join('|');

  // Rewrite absolute URLs pointing to the embed origin (e.g. https://api.streamwall.cc/tvspro/564/1/2)
  const cleanOrigin = (embedOrigin ?? '').trim().replace(/\/+$/, '');
  if (cleanOrigin) {
    const escapedOrigin = cleanOrigin.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const escapedJsonOrigin = cleanOrigin
      .replace(/[.*+?^$()|[\]\\]/g, '\\$&')
      .replace(/\//g, '\\\\\\/');
    out = out.replace(
      new RegExp(`(["'\`])${escapedOrigin}\\/(${escapedPrefixes})\\/`, 'gi'),
      '$1/api/public/watch/$2/'
    );
    out = out.replace(
      new RegExp(`(["'\`])${escapedJsonOrigin}\\\\\\/(${escapedPrefixes})\\\\\\/`, 'gi'),
      '$1\\/api\\/public\\/watch\\/$2\\/'
    );
  }

  // Rewrite root-relative links in HTML/JS strings and template literals: "/tvspro/...", '/tvspro/...', `/tvspro/...`
  out = out.replace(
    new RegExp(`(["'\`])\\/(${escapedPrefixes})\\/`, 'gi'),
    '$1/api/public/watch/$2/'
  );
  // Rewrite JSON-escaped root-relative links: "\/tvspro\/..."
  out = out.replace(
    new RegExp(`(["'\`])\\\\\\/(${escapedPrefixes})\\\\\\/`, 'gi'),
    '$1\\/api\\/public\\/watch\\/$2\\/'
  );
  // Rewrite unquoted HTML attributes: href=/tvspro/564/1/2
  out = out.replace(
    new RegExp(`\\b(href|action|src)=\\/(${escapedPrefixes})\\/`, 'gi'),
    '$1=/api/public/watch/$2/'
  );
  return out;
}

export const TYPE_LABELS: Record<ItemType, string> = {
  film: 'Film',
  serie: 'Série',
  anime: 'Anime',
};

export type BrokenReportStatus = 'pending' | 'resolved' | 'rejected';

export interface BrokenReportMessage {
  id: string;
  reportId: string;
  authorRole: 'member' | 'admin';
  authorUserId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface BrokenReportRecord {
  id: string;
  itemType: ContentItemType;
  itemId: string;
  itemTitle: string;
  season: number | null;
  episode: number | null;
  reason: string;
  comment: string;
  userId: string | null;
  username: string;
  status: BrokenReportStatus;
  adminNote: string;
  createdAt: string;
  updatedAt: string;
  messages?: BrokenReportMessage[];
  messageCount?: number;
}

export type ContentRequestStatus = 'pending' | 'in_progress' | 'added' | 'rejected';

export interface TmdbSearchSuggestion {
  tmdbId: string;
  mediaType: 'film' | 'serie';
  title: string;
  originalTitle: string | null;
  year: number | null;
  overview: string | null;
  posterUrl: string | null;
  existingCatalogItem?: {
    id: string;
    item_type: ItemType;
    titre: string;
  } | null;
}

export interface ContentRequestRecord {
  id: string;
  mediaType: ItemType;
  title: string;
  year: number | null;
  tmdbId: string | null;
  tmdbPosterUrl: string | null;
  tmdbOverview: string | null;
  note: string;
  userId: string | null;
  username: string;
  votes: number;
  hasVoted?: boolean;
  status: ContentRequestStatus;
  adminNote: string;
  resolvedItemUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PushStats {
  totalDevices: number;
  memberDevices: number;
  guestDevices: number;
  proDevices: number;
}

export interface PushDispatchResult {
  attempted: number;
  sent: number;
  failed: number;
  removed: number;
}

export type PrivacyIconKey =
  | 'lock'
  | 'key'
  | 'shield'
  | 'users'
  | 'message'
  | 'eye'
  | 'devices'
  | 'database'
  | 'card'
  | 'alert'
  | 'eye-off'
  | 'shield-check'
  | 'globe'
  | 'file-text';

export interface PrivacyItem {
  id: string;
  icon: PrivacyIconKey;
  title: string;
  description: string;
  technicalDetails?: string;
}

export interface PrivacySection {
  id: string;
  title: string;
  items: PrivacyItem[];
}

export interface PrivacyPageConfig {
  title: string;
  subtitle: string;
  updatedAt: string;
  sections: PrivacySection[];
}

export type ErrorLogLevel = 'warn' | 'error' | 'fatal';

export type ErrorLogSource =
  | 'server'
  | 'client'
  | 'api'
  | 'upstream'
  | 'auth'
  | 'security'
  | 'billing'
  | 'push'
  | 'mail';

export interface ErrorLogRecord {
  id: string;
  level: ErrorLogLevel;
  source: ErrorLogSource;
  message: string;
  stack: string | null;
  route: string | null;
  method: string | null;
  statusCode: number | null;
  userId: string | null;
  userAgent: string | null;
  context: Record<string, unknown> | null;
  createdAt: string;
}

export interface ErrorLogListResponse {
  logs: ErrorLogRecord[];
  counts: {
    total: number;
    fatal: number;
    error: number;
    warn: number;
  };
}

export interface PinoyFilm {
  id: number;
  titre: string;
  titre_original: string | null;
  slug: string;
  url_source: string | null;
  annee: number | null;
  date_sortie: string | null;
  sortie_le: string | null;
  pays: string | null;
  duree: string | null;
  note: number | null;
  genres: string[];
  synopsis: string | null;
  poster: string | null;
  galerie: string[];
}

export interface PinoyPlayerSource {
  provider: string;
  url: string;
  quality: string | null;
  language: string | null;
}

export interface LockedPinoyDownloadItem {
  provider: string;
  quality: string | null;
  language: string | null;
}

export interface PinoyFacetsResponse {
  status: 'live' | 'unconfigured' | 'fallback';
  module?: CustomApiPublicModule | null;
  genres: { nom: string; total: number }[];
  pays: { code: string; total: number }[];
  annees: { min: number | null; max: number | null };
}

export interface PinoyListFilters {
  q: string;
  genre: string;
  pays: string;
  annee: string;
  sort: string;
  page: number;
}

export interface PinoyListResponse {
  status: 'live' | 'unconfigured' | 'fallback';
  module?: CustomApiPublicModule | null;
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
  items: PinoyFilm[];
  error?: string;
}

export interface PinoyDetailResponse {
  status: 'live' | 'unconfigured' | 'fallback';
  module?: CustomApiPublicModule | null;
  film: PinoyFilm | null;
  players: {
    embed: PinoyPlayerSource[];
    download: PinoyPlayerSource[];
  };
  lockedDownloads?: LockedPinoyDownloadItem[];
  downloadLocked?: boolean;
  downloadMessage?: string;
  similar: PinoyFilm[];
  error?: string;
}

export function getContentDetailPath(itemType: string, itemId: string): string {
  const safeId = encodeURIComponent(itemId);
  if (itemType.startsWith('custom:')) {
    const slug = itemType.slice('custom:'.length);
    return `/c/${encodeURIComponent(slug)}/${safeId}`;
  }
  return `/${encodeURIComponent(itemType)}/${safeId}`;
}

export function getContentTypeLabel(itemType: string): string {
  if (itemType === 'pinoy') return 'Pinoy';
  if (itemType.startsWith('custom:')) {
    return itemType.slice('custom:'.length).toUpperCase();
  }
  if (itemType in TYPE_LABELS) return TYPE_LABELS[itemType as ItemType];
  return itemType;
}

// ─────────────────────────────────────────────────────────────────────────────
// NAVIGATION CMS (Desktop, Mobile Dock, Footer) & DYNAMIC CUSTOM API MODULES
// ─────────────────────────────────────────────────────────────────────────────

export type MenuIconKey =
  | 'home'
  | 'layout-grid'
  | 'film'
  | 'tv'
  | 'clapperboard'
  | 'sparkles'
  | 'heart'
  | 'crown'
  | 'shield'
  | 'user'
  | 'globe'
  | 'compass'
  | 'flame'
  | 'play'
  | 'folder'
  | 'star'
  | 'message-square'
  | 'lock'
  | 'send'
  | 'external-link';

export type MenuAuthRule = 'all' | 'member' | 'guest' | 'pro' | 'admin' | 'pro_offers';

export interface MenuLinkConfig {
  id: string;
  label: string;
  path: string;
  icon: MenuIconKey;
  exact: boolean;
  enabled: boolean;
  desktop: boolean;
  mobile: boolean;
  footer: boolean;
  order: number;
  authRule: MenuAuthRule;
  isAccount?: boolean;
  systemKey?: string;
  customModuleSlug?: string;
}

export interface SiteNavigationConfig {
  items: MenuLinkConfig[];
  updatedAt: string;
  communityNavRemoved?: boolean;
  tvNavSeeded?: boolean;
}

export interface CustomApiSortOption {
  value: string;
  label: string;
}

export interface CustomApiEndpointsConfig {
  apiUrl: string;
  mediaBaseUrl: string;
  actionParam: string;
  facetsAction: string;
  listAction: string;
  detailAction: string;
  detailKeyParam: string;
  queryParam: string;
  genreParam: string;
  countryParam: string;
  yearParam: string;
  sortParam: string;
  pageParam: string;
  perPageParam: string;
  perPage: number;
  similarLimitParam: string;
  similarLimit: number;
}

export interface CustomApiFieldMapping {
  listItemsPath: string;
  listPagePath: string;
  listTotalPath: string;
  listTotalPagesPath: string;
  facetsGenresPath: string;
  facetsCountriesPath: string;
  facetsYearMinPath: string;
  facetsYearMaxPath: string;
  detailItemPath: string;
  detailEmbedsPath: string;
  detailDownloadsPath: string;
  detailSimilarPath: string;
  itemIdField: string;
  itemSlugField: string;
  itemTitleField: string;
  itemOriginalTitleField: string;
  itemYearField: string;
  itemReleaseDateField: string;
  itemCountryField: string;
  itemDurationField: string;
  itemRatingField: string;
  itemGenresField: string;
  itemSynopsisField: string;
  itemPosterField: string;
  itemGalleryField: string;
  playerUrlField: string;
  playerProviderField: string;
  playerQualityField: string;
  playerLanguageField: string;
}

export interface CustomApiFiltersConfig {
  showSearch: boolean;
  searchPlaceholder: string;
  showGenreFilter: boolean;
  showCountryFilter: boolean;
  showYearFilter: boolean;
  showSortFilter: boolean;
  defaultSort: string;
  sortOptions: CustomApiSortOption[];
}

export interface CustomApiSectionsConfig {
  catalogueTitle: string;
  catalogueSubtitle: string;
  mobileGridCols: 2 | 3;
  desktopGridCols: 4 | 5 | 6;
  showRating: boolean;
  showYear: boolean;
  showDuration: boolean;
  showCountry: boolean;
  detailShowHeroGallery: boolean;
  detailShowSynopsis: boolean;
  detailShowAvailablePlayersList: boolean;
  detailShowDownloads: boolean;
  detailShowGallerySection: boolean;
  detailShowSimilar: boolean;
  detailShowComments: boolean;
  detailShowReportButton: boolean;
}

export interface CustomApiPlayerConfig {
  playerUrlTemplate: string;
  primaryPlayerLabel: string;
  useSameOriginProxy: boolean;
  showServerSwitcherInModal: boolean;
  includeUpstreamEmbeds: boolean;
  downloadProOnly: boolean;
  downloadRestrictionMessage: string;
  onlyDirectDownloads: boolean;
}

export interface CustomApiModuleConfig {
  id: string;
  slug: string;
  name: string;
  enabled: boolean;
  badgeText: string;
  icon: MenuIconKey;
  endpoints: CustomApiEndpointsConfig;
  fields: CustomApiFieldMapping;
  filters: CustomApiFiltersConfig;
  sections: CustomApiSectionsConfig;
  player: CustomApiPlayerConfig;
  createdAt: string;
  updatedAt: string;
}

export interface CustomApiPublicModule {
  id: string;
  slug: string;
  name: string;
  enabled: boolean;
  badgeText: string;
  icon: MenuIconKey;
  filters: CustomApiFiltersConfig;
  sections: CustomApiSectionsConfig;
  player: Pick<
    CustomApiPlayerConfig,
    | 'primaryPlayerLabel'
    | 'showServerSwitcherInModal'
    | 'downloadProOnly'
    | 'downloadRestrictionMessage'
  >;
}

export interface CustomApiItem {
  id: string;
  slug: string;
  routeKey: string;
  titre: string;
  titre_original: string | null;
  annee: number | null;
  date_sortie: string | null;
  pays: string | null;
  duree: string | null;
  note: number | null;
  genres: string[];
  synopsis: string | null;
  poster: string | null;
  galerie: string[];
}

export interface CustomApiFacetsResponse {
  status: 'live' | 'unconfigured' | 'fallback';
  genres: { nom: string; total: number }[];
  pays: { code: string; total: number }[];
  annees: { min: number | null; max: number | null };
}

export interface CustomApiListResponse {
  status: 'live' | 'unconfigured' | 'fallback';
  module: CustomApiPublicModule | null;
  page: number;
  per_page: number;
  total: number;
  total_pages: number;
  items: CustomApiItem[];
  error?: string;
}

export interface CustomApiDetailResponse {
  status: 'live' | 'unconfigured' | 'fallback';
  module: CustomApiPublicModule | null;
  item: CustomApiItem | null;
  players: {
    embed: PinoyPlayerSource[];
    download: PinoyPlayerSource[];
  };
  lockedDownloads?: LockedPinoyDownloadItem[];
  downloadLocked?: boolean;
  downloadMessage?: string;
  similar: CustomApiItem[];
  error?: string;
}

export interface CustomApiTestReport {
  ok: boolean;
  facetsOk: boolean;
  listOk: boolean;
  detailOk: boolean;
  facetsCount: { genres: number; countries: number };
  listCount: number;
  totalItems: number;
  sampleItem: CustomApiItem | null;
  sampleEmbedCount: number;
  sampleDownloadCount: number;
  latencyMs: number;
  message: string;
}

export type SupabaseCircuitStatus = 'healthy' | 'degraded' | 'open' | 'disabled';

export interface SupabaseCircuitState {
  status: SupabaseCircuitStatus;
  consecutiveFailures: number;
  openUntil: string | null;
  lastError: string | null;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
  lastHealthyAt: string | null;
}

export interface SupabaseAdminConfig {
  enabled: boolean;
  url: string;
  anonKeyConfigured: boolean;
  anonKeyMask: string;
  serviceRoleKeyConfigured: boolean;
  serviceRoleKeyMask: string;
  source: 'admin' | 'env' | 'none';
  hasEnvFallback: boolean;
  circuit: SupabaseCircuitState;
}

export interface SupabaseTestReport {
  ok: boolean;
  url: string;
  latencyMs: number;
  authHealthOk: boolean;
  restOk: boolean;
  serviceRoleOk: boolean | null;
  message: string;
  checkedAt: string;
}

export interface SetupStatusResponse {
  setupRequired: boolean;
  hasAdmin: boolean;
  supabaseConfigured: boolean;
  siteName: string;
  runtimeMode: RuntimeMode;
}

export type AdminChecklistTabKey =
  | 'api'
  | 'emails'
  | 'offers'
  | 'players'
  | 'homeSections'
  | 'modules'
  | 'notifications'
  | 'privacy';

export interface AdminSetupChecklistItem {
  id: string;
  tab: AdminChecklistTabKey;
  sectionId?: string;
  fieldKey?: string;
  label: string;
  description: string;
  severity: 'required' | 'recommended';
  completed: boolean;
}

export interface AdminSetupChecklist {
  pendingRequiredCount: number;
  pendingRecommendedCount: number;
  totalPendingCount: number;
  freeOfferActive: boolean;
  tabCounts: Record<string, number>;
  missingFields: Record<string, boolean>;
  items: AdminSetupChecklistItem[];
}

// ─────────────────────────────────────────────────────────────────────────────
// LIVE TV / IPTV-ORG TYPES
// ─────────────────────────────────────────────────────────────────────────────

export type TvSourceMode = 'iptv_org' | 'custom_m3u' | 'combined';

export interface TvStreamSource {
  url: string;
  quality: string | null;
  feed: string | null;
  referrer: string | null;
  userAgent: string | null;
  isHttps: boolean;
}

export interface TvChannel {
  id: string;
  name: string;
  country: string;
  countryName: string;
  countryFlag: string;
  categories: string[];
  logo: string | null;
  network: string | null;
  website: string | null;
  streams: TvStreamSource[];
}

export interface TvCountryOption {
  code: string;
  name: string;
  flag: string;
  count: number;
}

export interface TvCategoryOption {
  id: string;
  label: string;
  count: number;
}

export interface TvAdminConfig {
  enabled: boolean;
  menuLabel: string;
  defaultCountry: string;
  sourceMode: TvSourceMode;
  customM3uUrl: string;
  hideNsfw: boolean;
  allowGuestAccess: boolean;
  allowStreamProxy: boolean;
  updatedAt: string;
}

export interface TvPublicConfig {
  enabled: boolean;
  menuLabel: string;
  defaultCountry: string;
  sourceMode: TvSourceMode;
  allowGuestAccess: boolean;
  allowStreamProxy: boolean;
}

export interface TvPublicMetaResponse {
  config: TvPublicConfig;
  countries: TvCountryOption[];
  categories: TvCategoryOption[];
  totalChannels: number;
  sourceStatus: 'live' | 'stale' | 'unconfigured' | 'error';
  lastUpdatedAt: string | null;
  error?: string;
}

export interface TvChannelsResponse {
  enabled: boolean;
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  channels: TvChannel[];
  categories: TvCategoryOption[];
  sourceStatus: 'live' | 'stale' | 'unconfigured' | 'error';
  lastUpdatedAt: string | null;
}

export interface TvUserStateResponse {
  favoriteIds: string[];
  recentIds: string[];
  favoriteChannels: TvChannel[];
  recentChannels: TvChannel[];
}

// ─────────────────────────────────────────────────────────────────────────────
// ADS INJECTION (<head> / </body>), SMARTLINK & CACHE MANAGEMENT
// ─────────────────────────────────────────────────────────────────────────────

export type AdsAudienceRule =
  | 'guests'
  | 'free'
  | 'guests_and_free'
  | 'all_except_pro'
  | 'all';

export type SmartlinkTriggerMode = 'per_item' | 'cooldown_minutes' | 'per_session';

export interface SmartlinkConfig {
  enabled: boolean;
  url: string;
  audience: AdsAudienceRule;
  triggerMode: SmartlinkTriggerMode;
  cooldownMinutes: number;
  noticeTitle: string;
  noticeMessage: string;
  firstClickLabel: string;
  secondClickLabel: string;
  openInNewTab: boolean;
}

export interface AdsConfig {
  enabled: boolean;
  excludeAdminRoutes: boolean;
  audience: AdsAudienceRule;
  headEnabled: boolean;
  headCode: string;
  bodyEnabled: boolean;
  bodyCode: string;
  smartlink: SmartlinkConfig;
  downloadSmartlink: SmartlinkConfig;
  updatedAt: string;
}

export interface PublicAdsConfig {
  enabled: boolean;
  excludeAdminRoutes: boolean;
  headEnabled: boolean;
  headCode: string;
  bodyEnabled: boolean;
  bodyCode: string;
  smartlink: SmartlinkConfig | null;
  downloadSmartlink: SmartlinkConfig | null;
  updatedAt: string;
}

export type CachePurgeScope =
  | 'all'
  | 'catalog'
  | 'tv'
  | 'custom_apis'
  | 'tmdb_home'
  | 'client_only';

export interface CacheScopeStat {
  key: 'catalog' | 'tv' | 'custom_apis' | 'tmdb_home' | 'supabase';
  label: string;
  description: string;
  entriesCount: number;
}

export interface CacheStatsResponse {
  version: string;
  purgeCount: number;
  lastPurgedAt: string | null;
  lastPurgedScope: CachePurgeScope | null;
  lastReason: string | null;
  totalEntries: number;
  scopes: CacheScopeStat[];
}

export interface BrandWordmarkSegment {
  text: string;
  accent: boolean;
}

/**
 * Splits a brand logo string into plain vs primary-accent segments using safe
 * separator syntax (`|` splits base|accent, or `[segment]` highlights bracketed parts).
 */
export function parseBrandWordmarkSegments(rawText: string): BrandWordmarkSegment[] {
  const input = String(rawText ?? '').trim();
  if (!input) {
    return [
      { text: 'Stream', accent: false },
      { text: 'Wall', accent: true },
    ];
  }

  // 1. Bracket syntax: e.g. "Mon[Ciné]" or "Super[Stream]TV"
  if (/\[[^\]]+\]/.test(input)) {
    const out: BrandWordmarkSegment[] = [];
    const re = /\[([^\]]+)\]/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(input)) !== null) {
      if (match.index > lastIndex) {
        const plain = input.slice(lastIndex, match.index).replace(/\|/g, '');
        if (plain) out.push({ text: plain, accent: false });
      }
      const accented = match[1].replace(/\|/g, '');
      if (accented) out.push({ text: accented, accent: true });
      lastIndex = re.lastIndex;
    }
    if (lastIndex < input.length) {
      const tail = input.slice(lastIndex).replace(/\|/g, '');
      if (tail) out.push({ text: tail, accent: false });
    }
    return out.length > 0 ? out : [{ text: input, accent: false }];
  }

  // 2. Pipe delimiter syntax: e.g. "Stream|Wall", "Mon|Ciné", "Koro|Toko"
  const pipeIndex = input.indexOf('|');
  if (pipeIndex !== -1) {
    const before = input.slice(0, pipeIndex);
    const after = input.slice(pipeIndex + 1).replace(/\|/g, '');
    const out: BrandWordmarkSegment[] = [];
    if (before) out.push({ text: before, accent: false });
    if (after) out.push({ text: after, accent: true });
    return out.length > 0 ? out : [{ text: input.replace(/\|/g, ''), accent: false }];
  }

  // 3. Built-in default StreamWall dual-tone fallback
  if (input === 'StreamWall') {
    return [
      { text: 'Stream', accent: false },
      { text: 'Wall', accent: true },
    ];
  }
  if (input === 'Streamwall') {
    return [
      { text: 'Stream', accent: false },
      { text: 'wall', accent: true },
    ];
  }

  return [{ text: input, accent: false }];
}

export function stripBrandWordmarkTags(rawText: string): string {
  return parseBrandWordmarkSegments(rawText)
    .map((s) => s.text)
    .join('');
}

