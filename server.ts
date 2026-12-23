import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import compression from 'compression';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_PLAYERS,
  PLAYER_KEYS,
  TEMPLATE_RE,
  TYPE_LABELS,
  fillTemplate,
  getContentDetailPath,
  isFullUrlTemplate,
  matchesTemplate,
  rewriteEmbedNavigationUrls,
  stripOriginFromTemplate,
} from './src/shared/types.ts';
import type {
  AdminNotificationTarget,
  AdminSetupChecklist,
  AdminSetupChecklistItem,
  CatalogueFilters,
  CataloguePage,
  CastMember,
  CommentRecord,
  ContentItemType,
  CustomApiDetailResponse,
  DetailItem,
  DetailResponse,
  EmailTemplateKey,
  EndpointCheck,
  Episode,
  EpisodeDownloadAvailability,
  EpisodeDownloadsBatchResponse,
  HomeCustomSection,
  Item,
  ItemType,
  LastSeriesItem,
  PinoyDetailResponse,
  PinoyListFilters,
  PlayerKey,
  PlayerTemplates,
  ProviderDownloadLink,
  RankingEntry,
  RuntimeMode,
  SiteConfig,
  Slide,
  UserProfile,
  WatchEventRecord,
  WatchProgress,
} from './src/shared/types.ts';
import {
  FALLBACK_GENRES,
  FALLBACK_ITEMS,
  FALLBACK_SLIDER,
  buildFallbackDetail,
} from './src/server/fallbackData.ts';
import {
  clearAllSbCaches,
  configureRuntimeSupabase,
  createAdminClient,
  createAnonClient,
  getRuntimeSupabaseSummary,
  getSbCacheSize,
  hydrateCoreSettingsFromSupabase,
  invalidateSbAdminOverviewCache,
  invalidateSbCommentsCache,
  invalidateSbMemberCache,
  invalidateSbSettingsCache,
  invalidateSbUserCache,
  isSupabaseEnabled,
  isSupabaseHealthyNow,
  resetSupabaseCircuit,
  sbGetAdminOverview,
  sbGetComments,
  sbGetMemberData,
  sbGetRankings,
  sbResolveUser,
  syncCoreSettingsToSupabase,
  testSupabaseConnection,
} from './src/server/supabaseAdapter.ts';
import {
  DEFAULT_PINOY_DOWNLOAD_MESSAGE as PINOY_DOWNLOAD_MESSAGE_DEFAULT,
  DEFAULT_PINOY_MEDIA_BASE_URL as PINOY_MEDIA_DEFAULT,
  DEFAULT_PINOY_PLAYER_TEMPLATE as PINOY_PLAYER_DEFAULT,
  clearPinoyCache,
  fetchPinoyDetail,
  fetchPinoyFacets,
  fetchPinoyList,
  getPinoyCacheSize,
  resolvePinoyPlayerUrl,
  sanitizePinoyDownloadMessage,
  validatePinoyApiUrl,
  validatePinoyMediaBaseUrl,
  validatePinoyPlayerTemplate,
} from './src/server/pinoyService.ts';
import { InFlightCoalescer, TimedLruCache } from './src/server/cacheUtils.ts';
import {
  antiBotAndRateLimitMiddleware,
  checkLoginLockout,
  clearLoginFailures,
  consumeRateLimit,
  createCaptchaChallenge,
  csrfOriginCheckMiddleware,
  escapeHtml,
  getClientIp,
  getSessionCookieOptions,
  isHoneypotTriggered,
  payloadSanitizerMiddleware,
  recordLoginFailure,
  securityHeadersMiddleware,
  stripDangerousText,
  verifyCaptchaChallenge,
} from './src/server/security.ts';
import { clearTmdbCache, enrichDetailWithTmdb, getTmdbCacheSize } from './src/server/tmdbService.ts';
import {
  EMAIL_TEMPLATE_KEYS,
  clearMailLogs,
  getAdminSmtpStatus,
  isSmtpReady,
  listEmailTemplates,
  listMailLogs,
  resetEmailTemplate,
  sendBrokenReportStatusEmail,
  sendContentRequestStatusEmail,
  sendEmailChangeVerificationEmail,
  sendPasswordChangeVerificationEmail,
  sendPasswordResetEmail,
  sendSignupVerificationEmail,
  sendTemplateTestEmail,
  sendTestEmail,
  sendWelcomeEmail,
  setMailSiteNameResolver,
  shouldRequireSignupConfirmation,
  updateAdminSmtpConfig,
  updateEmailTemplate,
  verifyBrevoConfiguration,
} from './src/server/mailer.ts';
import type { AnalyticsPeriodKey } from './src/shared/analyticsTypes.ts';
import {
  computeAnalyticsDashboard,
  computeDownloadReport,
  computePlayReport,
  computeRealtimeAnalytics,
  flushAnalyticsNow,
  getActivePresenceStats,
  getOnlineMemberPresence,
  getTopContentStats,
  getTopPlayedTitles,
  normalizeDisplayIp,
  parseUserAgent,
  recordAnalyticsCollect,
  recordDownloadEvent,
  recordPlayEvent,
  recordRealtimeHeartbeat,
  resolveGeoFromRequest,
  setActiveMembersCountProvider,
  touchActiveUserPresence,
} from './src/server/analyticsStore.ts';
import {
  assignUserPlan,
  banUser,
  canPlanAccessFilmDownloads,
  cleanupUserBillingData,
  countActiveDirectoryUsers,
  createCryptoGateOrder,
  createCryptoPayrOrder,
  createManualOrder,
  deletePlan,
  deletePromoCode,
  ensureDefaultFreePlanActive,
  ensureExpiryWarningNotification,
  getAdminPaymentSecretsStatus,
  getAllPlanTemplates,
  getBillingConfig,
  getUserBanInfo,
  getUserSubscription,
  getUserTheme,
  isEmailInDirectory,
  isUserBanned,
  isUsernameInDirectory,
  isUserPro,
  listAllOrders,
  listPlans,
  listPromoCodes,
  listUserDirectoryIds,
  listUserOrders,
  normalizePromoCode,
  pruneUserDirectory,
  redeemPromoCodeForUser,
  registerUserDirectoryEntry,
  resolvePlanTemplateForUser,
  resolveUserAvatar,
  reviewOrder,
  setBillingAppUrl,
  setUserAvatarChoice,
  setUserTheme,
  syncPendingCryptoGateOrdersForUser,
  syncPendingCryptoPayrOrdersForUser,
  unbanUser,
  updateAdminPaymentSecrets,
  updateBillingConfig,
  upsertPlan,
  upsertPromoCode,
  validatePromoCode,
  verifyAndProcessCryptoGateWebhook,
  verifyAndProcessCryptoPayrWebhook,
} from './src/server/billingStore.ts';
import {
  cleanupUserNotifications,
  clearUserNotifications,
  createGuestNotification,
  createNotification,
  deleteGuestNotification,
  deleteUserNotification,
  getGuestPlayerNotice,
  listAdminBroadcasts,
  listGuestNotifications,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  recordAdminBroadcast,
  updateGuestPlayerNotice,
} from './src/server/notificationsStore.ts';
import {
  deletePushSubscriptionsForUser,
  getPushStats,
  getVapidPublicKey,
  removePushSubscription,
  sendPushToAll,
  sendPushToEndpoint,
  sendPushToGuests,
  sendPushToUsers,
  upsertPushSubscription,
} from './src/server/webPushStore.ts';
import {
  deletePopup,
  listActivePopups,
  listAllPopups,
  resolvePopupAssetFile,
  trackPopupEvent,
  upsertPopup,
} from './src/server/popupsStore.ts';
import {
  getPersistenceSummary,
  hydrateModulesFromSupabase,
  readModuleSnapshot,
  writeModuleSnapshot,
} from './src/server/persistentDb.ts';
import {
  addBrokenReportMessage,
  countPendingRequestsAndReports,
  createBrokenReport,
  createOrVoteContentRequest,
  deleteBrokenReport,
  deleteContentRequest,
  getBrokenReportById,
  listBrokenReports,
  listContentRequests,
  listUserBrokenReports,
  toggleVoteContentRequest,
  updateBrokenReportStatus,
  updateContentRequestStatus,
} from './src/server/requestsStore.ts';
import {
  acceptFriendRequest,
  cancelFriendRequest,
  cleanupUserFriendRequests,
  clearFriendRequestsBetween,
  createOrMatchFriendRequest,
  declineFriendRequest,
  listUserFriendRequests,
} from './src/server/friendsStore.ts';
import {
  getPrivacyPageConfig,
  resetPrivacyPageConfig,
  updatePrivacyPageConfig,
} from './src/server/privacyStore.ts';
import {
  clearErrorLogs,
  installProcessErrorHandlers,
  listErrorLogs,
  recordErrorLog,
} from './src/server/errorLogger.ts';
import {
  createPersistentSession,
  decodeJwtExpiryMs,
  deletePersistentSession,
  getPersistentSession,
  resolvePersistentSupabaseSession,
  revokeAllSessionsForUser,
} from './src/server/sessionStore.ts';
import {
  deleteCustomModule,
  getCustomModule,
  getSiteNavigation,
  isPinoyModuleActive,
  isPinoyModuleDeleted,
  listCustomModules,
  resetSiteNavigation,
  syncPinoyModuleFromSettings,
  syncTvNavigationMenu,
  toPublicCustomModule,
  updateSiteNavigation,
  upsertCustomModule,
  validateCustomModuleDraft,
} from './src/server/customModulesStore.ts';
import {
  assertSafePublicOutboundUrl,
  clearTvCache,
  getHydratedTvUserState,
  getTvAdminConfig,
  getTvCacheSize,
  getTvDataset,
  getTvPublicConfig,
  getTvPublicMeta,
  getTvStatsSnapshot,
  queryTvChannels,
  recordTvRecent,
  toggleTvFavorite,
  updateTvAdminConfig,
  validateExternalTvUrl,
} from './src/server/tvStore.ts';
import {
  BUILTIN_LAST_SERIES_ID,
  BUILTIN_TOP_WEEK_ID,
  MAX_HOME_SECTIONS,
  MAX_ITEMS_PER_HOME_SECTION,
  deleteHomeSection,
  getHomeSection,
  isBuiltinLastSeriesDeleted,
  isBuiltinTopWeekDeleted,
  listHomeSections,
  restoreBuiltinLastSeriesSection,
  restoreBuiltinTopWeekSection,
  sanitizeHomeSectionApiConfig,
  upsertHomeSection,
  validateHomeSectionEndpointUrl,
} from './src/server/homeSectionsStore.ts';
import {
  clearHomeSectionApiCache,
  fetchHomeSectionApiItems,
  getHomeSectionApiCacheSize,
  testHomeSectionApiConfig,
} from './src/server/homeSectionsService.ts';
import {
  clearCustomApiCache,
  fetchCustomDetail,
  fetchCustomFacets,
  fetchCustomList,
  getCustomApiCacheSize,
  resolveCustomPlayerUrl,
  testCustomModuleConfig,
} from './src/server/customApiService.ts';
import {
  DEFAULT_FILM_DOWNLOAD_API_URL,
  DEFAULT_FILM_DOWNLOAD_MESSAGE,
  clearFilmDownloadsCache,
  fetchEpisodesDownloadsBatch,
  fetchFilmDownloads,
  getFilmDownloadsCacheSize,
  maskFilmDownloadToken,
  sanitizeFilmDownloadMessage,
  testFilmDownloadApi,
  validateFilmDownloadApiUrl,
} from './src/server/filmDownloadsService.ts';
import {
  decryptProtectedLink,
  sanitizeExternalDownloadUrl,
} from './src/server/linkProtectService.ts';
import { getAdsConfig, getPublicAdsConfig, updateAdsConfig } from './src/server/adsStore.ts';
import {
  bumpClientCacheVersion,
  getCacheStats,
  getCurrentCacheVersion,
  purgeCaches,
  registerCacheAdapter,
} from './src/server/cacheManager.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT =
  process.env.NODE_ENV === 'production' && process.env.PORT
    ? Number(process.env.PORT) || 3000
    : 3000;
const DEFAULT_ORIGIN = (process.env.STREAMWALL_API_ORIGIN || 'https://streamwall.behoririka.mg').replace(
  /\/+$/,
  ''
);
const DEFAULT_CATALOGUE_API_URL = '/api/korotoko.php';
const DEFAULT_SLIDER_API_URL = '/api/api_slider.php';
const DEFAULT_DETAIL_API_URL = '/details_api.php';
const DEFAULT_TMDB_API_KEY = (
  process.env.TMDB_API_KEY || 'cba03e8974108acd7a3b1442dccc6712'
).trim();
const DEFAULT_PINOY_API_URL = (process.env.PINOY_API_URL || '').trim();
const DEFAULT_PINOY_MEDIA_BASE_URL = (
  process.env.PINOY_MEDIA_BASE_URL || PINOY_MEDIA_DEFAULT
).trim();
const DEFAULT_PINOY_PLAYER_TEMPLATE = (
  process.env.PINOY_PLAYER_TEMPLATE || PINOY_PLAYER_DEFAULT
).trim();
const DEFAULT_PINOY_DOWNLOAD_MESSAGE = sanitizePinoyDownloadMessage(
  process.env.PINOY_DOWNLOAD_MESSAGE || PINOY_DOWNLOAD_MESSAGE_DEFAULT
);
const ENV_FILM_DOWNLOAD_API_URL = (
  process.env.FILM_DOWNLOAD_API_URL || DEFAULT_FILM_DOWNLOAD_API_URL
).trim();
const ENV_FILM_DOWNLOAD_API_KEY = (process.env.FILM_DOWNLOAD_API_KEY || '').trim();
const ENV_FILM_DOWNLOAD_MESSAGE = sanitizeFilmDownloadMessage(
  process.env.FILM_DOWNLOAD_MESSAGE || DEFAULT_FILM_DOWNLOAD_MESSAGE
);

interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  username: string;
  avatar: string | null;
  role: 'admin' | 'member';
  emailVerified?: boolean;
  createdAt: string;
}

interface StoredSession {
  token: string;
  userId: string;
  createdAt: string;
}

interface StoredResetToken {
  token: string;
  userId: string;
  expiresAt: number;
}

interface StoredVerifyToken {
  token: string;
  userId: string;
  expiresAt: number;
}

interface StoredPresence {
  userId: string;
  lastSeen: string;
  currentItem: Item | null;
  page: string;
}

interface StoredRating {
  userId: string;
  itemKey: string;
  score: number;
  updatedAt: string;
}

interface DatabaseShape {
  setup?: {
    completed: boolean;
    completedAt?: string;
    authMode?: 'local' | 'supabase';
  };
  settings: {
    api_origin: string;
    catalogue_api_url?: string;
    slider_api_url?: string;
    detail_api_url?: string;
    embed_provider?: string;
    tmdb_api_key?: string;
    pinoy_api_url?: string;
    pinoy_media_base_url?: string;
    pinoy_player_template?: string;
    pinoy_download_message?: string;
    film_download_api_url?: string;
    film_download_api_key?: string;
    film_download_message?: string;
    site_name?: string;
    favicon_url?: string;
    logo_mode?: 'text' | 'image';
    logo_text?: string;
    logo_url?: string;
    logo_height?: number;
    show_top_week_plays?: boolean;
    runtime_mode?: RuntimeMode;
    inspect_redirect_url?: string;
    players: PlayerTemplates;
    supabase?: {
      enabled?: boolean;
      url?: string;
      anonKey?: string;
      serviceRoleKey?: string;
    };
  };
  users: StoredUser[];
  sessions: StoredSession[];
  resetTokens: StoredResetToken[];
  verifyTokens?: StoredVerifyToken[];
  favorites: Record<string, Item[]>;
  watchEvents: WatchEventRecord[];
  watchProgress: Record<string, WatchProgress[]>;
  comments: CommentRecord[];
  friendships: { userId: string; friendId: string; createdAt: string }[];
  presence: Record<string, StoredPresence>;
  ratings: StoredRating[];
}

function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyPasswordHash(pw: string, storedHash: string): boolean {
  if (!storedHash) return false;
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, hex] = parts;
    if (!salt || !hex) return false;
    try {
      const derived = crypto.scryptSync(pw, salt, 64);
      const target = Buffer.from(hex, 'hex');
      return derived.length === target.length && crypto.timingSafeEqual(derived, target);
    } catch {
      return false;
    }
  }
  const legacy = crypto.createHash('sha256').update(`tapenaka_salt_${pw}`).digest('hex');
  const legacyBuf = Buffer.from(legacy, 'utf8');
  const storedBuf = Buffer.from(storedHash, 'utf8');
  return legacyBuf.length === storedBuf.length && crypto.timingSafeEqual(legacyBuf, storedBuf);
}

const DATA_DIR = path.join(__dirname, '.data');
const DB_FILE = path.join(DATA_DIR, 'tapenaka-store.json');
const PENDING_SIGNUPS_FILE = path.join(DATA_DIR, 'tapenaka-pending-signups.json');

interface PendingSignupEntry {
  email: string;
  username: string;
  password: string;
  promoCode?: string;
  code: string;
  createdAt: number;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}

function loadPendingSignups(): Record<string, PendingSignupEntry> {
  const parsed = readModuleSnapshot<Record<string, PendingSignupEntry>>(
    'pending_signups',
    PENDING_SIGNUPS_FILE
  );
  if (!parsed) return {};
  const now = Date.now();
  const cleaned: Record<string, PendingSignupEntry> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (v && v.expiresAt > now) {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

const pendingSignups: Record<string, PendingSignupEntry> = loadPendingSignups();

function savePendingSignups(): void {
  const now = Date.now();
  for (const k of Object.keys(pendingSignups)) {
    if (pendingSignups[k].expiresAt <= now) {
      delete pendingSignups[k];
    }
  }
  writeModuleSnapshot('pending_signups', pendingSignups);
}

const OTP_CHALLENGES_FILE = path.join(DATA_DIR, 'tapenaka-otp-challenges.json');

interface OtpChallengeEntry {
  purpose: 'password_reset' | 'email_change' | 'password_change';
  userId: string;
  email: string;
  username: string;
  newEmail?: string;
  newPassword?: string;
  code: string;
  createdAt: number;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
}

function loadOtpChallenges(): Record<string, OtpChallengeEntry> {
  const parsed = readModuleSnapshot<Record<string, OtpChallengeEntry>>(
    'otp_challenges',
    OTP_CHALLENGES_FILE
  );
  if (!parsed) return {};
  const now = Date.now();
  const cleaned: Record<string, OtpChallengeEntry> = {};
  for (const [k, v] of Object.entries(parsed)) {
    if (v && v.expiresAt > now) {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

const otpChallenges: Record<string, OtpChallengeEntry> = loadOtpChallenges();

function saveOtpChallenges(): void {
  const now = Date.now();
  for (const k of Object.keys(otpChallenges)) {
    if (otpChallenges[k].expiresAt <= now) {
      delete otpChallenges[k];
    }
  }
  writeModuleSnapshot('otp_challenges', otpChallenges);
}

function cleanupUserOtpChallenges(userId: string, email?: string): void {
  let dirty = false;
  const cleanEmail = (email || '').trim().toLowerCase();
  for (const [key, entry] of Object.entries(otpChallenges)) {
    if (
      entry.userId === userId ||
      (cleanEmail &&
        (entry.email.trim().toLowerCase() === cleanEmail ||
          (entry.newEmail || '').trim().toLowerCase() === cleanEmail))
    ) {
      delete otpChallenges[key];
      dirty = true;
    }
  }
  if (dirty) saveOtpChallenges();
}

const EMAIL_COOLDOWNS_FILE = path.join(DATA_DIR, 'tapenaka-email-cooldowns.json');
const EMAIL_CHANGE_COOLDOWN_MS = 30 * 86_400_000;

function loadEmailCooldowns(): Record<string, string> {
  const parsed = readModuleSnapshot<Record<string, string>>(
    'email_cooldowns',
    EMAIL_COOLDOWNS_FILE
  );
  return parsed && typeof parsed === 'object' ? parsed : {};
}

const emailChangeTimestamps: Record<string, string> = loadEmailCooldowns();

function saveEmailCooldowns(): void {
  writeModuleSnapshot('email_cooldowns', emailChangeTimestamps);
}

function getUserEmailChangeStatus(userId: string): {
  lastEmailChangedAt: string | null;
  nextEmailChangeAt: string | null;
  blocked: boolean;
  remainingDays: number;
} {
  const lastIso = emailChangeTimestamps[userId] || null;
  if (!lastIso) {
    return { lastEmailChangedAt: null, nextEmailChangeAt: null, blocked: false, remainingDays: 0 };
  }
  const lastMs = new Date(lastIso).getTime();
  if (!Number.isFinite(lastMs)) {
    return { lastEmailChangedAt: null, nextEmailChangeAt: null, blocked: false, remainingDays: 0 };
  }
  const nextMs = lastMs + EMAIL_CHANGE_COOLDOWN_MS;
  const now = Date.now();
  if (nextMs > now) {
    return {
      lastEmailChangedAt: lastIso,
      nextEmailChangeAt: new Date(nextMs).toISOString(),
      blocked: true,
      remainingDays: Math.max(1, Math.ceil((nextMs - now) / 86_400_000)),
    };
  }
  return {
    lastEmailChangedAt: lastIso,
    nextEmailChangeAt: null,
    blocked: false,
    remainingDays: 0,
  };
}

function recordUserEmailChanged(userId: string): void {
  emailChangeTimestamps[userId] = new Date().toISOString();
  saveEmailCooldowns();
}

function cleanupUserEmailCooldown(userId: string): void {
  if (emailChangeTimestamps[userId]) {
    delete emailChangeTimestamps[userId];
    saveEmailCooldowns();
  }
}

function validateUsernameFormat(raw: string): { valid: boolean; clean: string; error?: string } {
  const clean = raw.trim();
  if (clean.length < 3) {
    return { valid: false, clean, error: 'Le pseudo doit contenir au moins 3 caractères.' };
  }
  if (clean.length > 30) {
    return { valid: false, clean, error: 'Le pseudo ne doit pas dépasser 30 caractères.' };
  }
  if (clean.includes('@')) {
    return { valid: false, clean, error: 'Le pseudo ne doit pas contenir le caractère @.' };
  }
  if (!/^[a-zA-Z0-9_.\-\s]+$/.test(clean)) {
    return {
      valid: false,
      clean,
      error: 'Le pseudo ne peut contenir que des lettres, chiffres, espaces, _, - ou .',
    };
  }
  return { valid: true, clean };
}

async function listAllSupabaseAuthUsers(adminSb: SupabaseClient) {
  const all: Array<{
    id: string;
    email?: string;
    email_confirmed_at?: string | null;
    confirmed_at?: string | null;
    deleted_at?: string | null;
    user_metadata?: Record<string, unknown>;
  }> = [];
  for (let page = 1; page <= 10; page += 1) {
    const { data: listData, error } = await adminSb.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) break;
    const batch = listData?.users ?? [];
    all.push(...(batch as typeof all));
    if (batch.length < 1000) break;
  }
  const active = all.filter((u) => !u.deleted_at);
  pruneUserDirectory(new Set(active.map((u) => u.id)));
  return active;
}

async function deleteSupabaseUserAndRelations(
  adminSb: SupabaseClient,
  targetId: string
): Promise<{ ok: boolean; error?: string }> {
  await Promise.allSettled([
    adminSb.from('notifications').delete().or(`recipient_id.eq.${targetId},actor_id.eq.${targetId}`),
    adminSb.from('user_roles').delete().eq('user_id', targetId),
    adminSb.from('user_presence').delete().eq('user_id', targetId),
    adminSb.from('favorites').delete().eq('user_id', targetId),
    adminSb.from('watch_events').delete().eq('user_id', targetId),
    adminSb.from('comments').delete().eq('user_id', targetId),
    adminSb.from('friendships').delete().or(`user_id.eq.${targetId},friend_id.eq.${targetId}`),
    adminSb.from('profiles').delete().eq('id', targetId),
  ]);
  const { error: delErr } = await adminSb.auth.admin.deleteUser(targetId, false);
  if (delErr && !String(delErr.message || '').toLowerCase().includes('not found')) {
    return { ok: false, error: delErr.message };
  }
  return { ok: true };
}

async function isUsernameTaken(username: string, excludeUserId?: string): Promise<boolean> {
  const target = username.trim().toLowerCase();
  if (!target) return false;

  if (!isSupabaseEnabled()) {
    return db.users.some(
      (u) => u.id !== excludeUserId && u.username.trim().toLowerCase() === target
    );
  }

  const adminSb = createAdminClient();
  const reader = adminSb ?? createAnonClient();
  try {
    const { data: rows } = await reader
      .from('profiles')
      .select('id,username')
      .ilike('username', target)
      .limit(10);
    if (
      Array.isArray(rows) &&
      rows.some(
        (r: { id?: string; username?: string }) =>
          String(r.id || '') !== (excludeUserId || '') &&
          String(r.username || '').trim().toLowerCase() === target
      )
    ) {
      return true;
    }
  } catch {
    // Continue to auth check
  }

  if (adminSb) {
    try {
      const users = await listAllSupabaseAuthUsers(adminSb);
      for (const au of users) {
        if (excludeUserId && au.id === excludeUserId) continue;
        const meta = (au.user_metadata ?? {}) as Record<string, unknown>;
        const uName =
          (typeof meta.username === 'string' && meta.username) ||
          (typeof meta.full_name === 'string' && meta.full_name) ||
          '';
        if (uName.trim().toLowerCase() === target) {
          return true;
        }
      }
      return false;
    } catch {
      // Fall back to directory if auth list failed
    }
  }

  if (isUsernameInDirectory(target, excludeUserId)) return true;
  return false;
}

async function findUnconfirmedUserIdByEmail(email: string): Promise<string | null> {
  const target = email.trim().toLowerCase();
  if (!target || !isSupabaseEnabled()) return null;
  const adminSb = createAdminClient();
  if (!adminSb) return null;
  try {
    const users = await listAllSupabaseAuthUsers(adminSb);
    const match = users.find((u) => (u.email || '').trim().toLowerCase() === target);
    if (match && !match.email_confirmed_at && !match.confirmed_at) {
      return match.id;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

async function isEmailTaken(
  email: string,
  options?: { allowUnconfirmed?: boolean }
): Promise<boolean> {
  const target = email.trim().toLowerCase();
  if (!target) return false;

  if (!isSupabaseEnabled()) {
    return db.users.some((u) => u.email.trim().toLowerCase() === target);
  }

  const adminSb = createAdminClient();
  if (adminSb) {
    try {
      const users = await listAllSupabaseAuthUsers(adminSb);
      const match = users.find((u) => (u.email || '').trim().toLowerCase() === target);
      if (!match) return false;
      if (options?.allowUnconfirmed && !match.email_confirmed_at && !match.confirmed_at) {
        return false;
      }
      return true;
    } catch {
      // Fall back to directory if auth list failed
    }
  }

  if (isEmailInDirectory(target)) return true;
  return false;
}

function mapSupabaseSignupError(rawMessage: string): { status: number; message: string } {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('email_exists')
  ) {
    return { status: 409, message: 'Un compte utilise déjà cette adresse email.' };
  }
  if (lower.includes('duplicate') || lower.includes('unique') || lower.includes('profiles_username')) {
    return { status: 409, message: 'Ce pseudo est déjà utilisé. Veuillez en choisir un autre.' };
  }
  if (
    lower.includes('database error saving new user') ||
    lower.includes('database error creating new user')
  ) {
    return {
      status: 400,
      message:
        'Impossible d’enregistrer le profil dans la base Supabase (vérifiez que ce pseudo est unique et que la table profiles / trigger handle_new_user accepte la création du membre).',
    };
  }
  return { status: 400, message: rawMessage };
}

function createSeedDb(): DatabaseShape {
  const now = Date.now();
  const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();

  const alfredId = '11111111-1111-4111-8111-111111111111';
  const mamisoaId = '22222222-2222-4222-8222-222222222222';
  const tahinaId = '33333333-3333-4333-8333-333333333333';

  const filmTrain = FALLBACK_ITEMS[0];
  const filmDisinvited = FALLBACK_ITEMS[1];
  const filmWeird = FALLBACK_ITEMS[2];
  const serieGift = FALLBACK_ITEMS[3];
  const serieSugar = FALLBACK_ITEMS[8];

  return {
    settings: {
      api_origin: DEFAULT_ORIGIN,
      catalogue_api_url: DEFAULT_CATALOGUE_API_URL,
      slider_api_url: DEFAULT_SLIDER_API_URL,
      detail_api_url: DEFAULT_DETAIL_API_URL,
      embed_provider: DEFAULT_ORIGIN,
      tmdb_api_key: DEFAULT_TMDB_API_KEY,
      pinoy_api_url: DEFAULT_PINOY_API_URL,
      pinoy_media_base_url: DEFAULT_PINOY_MEDIA_BASE_URL,
      pinoy_player_template: DEFAULT_PINOY_PLAYER_TEMPLATE,
      pinoy_download_message: DEFAULT_PINOY_DOWNLOAD_MESSAGE,
      film_download_api_url: ENV_FILM_DOWNLOAD_API_URL,
      film_download_api_key: '',
      film_download_message: ENV_FILM_DOWNLOAD_MESSAGE,
      site_name: 'StreamWall',
      favicon_url: '/favicon.ico',
      logo_mode: 'text',
      logo_text: 'StreamWall',
      logo_url: '',
      logo_height: 32,
      players: { ...DEFAULT_PLAYERS },
    },
    users: [
      {
        id: alfredId,
        email: 'alfred@tapenaka.mg',
        passwordHash: hashPassword('tapenaka2026'),
        username: 'alfred',
        avatar: '/src/assets/images/avatar_member_alfred_1794922115601.jpg',
        role: 'admin',
        createdAt: iso(-14 * 86_400_000),
      },
      {
        id: mamisoaId,
        email: 'mamisoa@tapenaka.mg',
        passwordHash: hashPassword('tapenaka2026'),
        username: 'mamisoa',
        avatar: '/src/assets/images/avatar_member_mamisoa_1794922117135.jpg',
        role: 'member',
        createdAt: iso(-10 * 86_400_000),
      },
      {
        id: tahinaId,
        email: 'tahina@tapenaka.mg',
        passwordHash: hashPassword('tapenaka2026'),
        username: 'tahina',
        avatar: null,
        role: 'member',
        createdAt: iso(-6 * 86_400_000),
      },
    ],
    sessions: [],
    resetTokens: [],
    favorites: {
      [alfredId]: [filmTrain, serieGift, filmDisinvited],
      [mamisoaId]: [filmDisinvited, serieSugar],
      [tahinaId]: [filmWeird],
    },
    watchEvents: [
      {
        id: crypto.randomUUID(),
        userId: alfredId,
        item: filmTrain,
        season: 1,
        episode: 1,
        viewedAt: iso(-2 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: mamisoaId,
        item: filmTrain,
        season: 1,
        episode: 1,
        viewedAt: iso(-5 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: tahinaId,
        item: filmTrain,
        season: 1,
        episode: 1,
        viewedAt: iso(-18 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: mamisoaId,
        item: serieGift,
        season: 1,
        episode: 1,
        viewedAt: iso(-1 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: alfredId,
        item: serieGift,
        season: 1,
        episode: 2,
        viewedAt: iso(-26 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: alfredId,
        item: filmDisinvited,
        season: 1,
        episode: 1,
        viewedAt: iso(-48 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: tahinaId,
        item: filmDisinvited,
        season: 1,
        episode: 1,
        viewedAt: iso(-52 * 3_600_000),
      },
      {
        id: crypto.randomUUID(),
        userId: mamisoaId,
        item: serieSugar,
        season: 1,
        episode: 1,
        viewedAt: iso(-72 * 3_600_000),
      },
    ],
    watchProgress: {
      [alfredId]: [
        {
          item: serieGift,
          tmdbId: serieGift.tmdbId ?? '314647',
          season: 1,
          episode: 2,
          updatedAt: iso(-2 * 3_600_000),
          watchedEpisodes: ['S1E1', 'S1E2'],
        },
        {
          item: filmTrain,
          tmdbId: filmTrain.tmdbId ?? '1541560',
          season: 1,
          episode: 1,
          updatedAt: iso(-6 * 3_600_000),
          watchedEpisodes: ['S1E1'],
        },
      ],
      [mamisoaId]: [
        {
          item: serieGift,
          tmdbId: serieGift.tmdbId ?? '314647',
          season: 1,
          episode: 1,
          updatedAt: iso(-1 * 3_600_000),
          watchedEpisodes: ['S1E1'],
        },
      ],
    },
    comments: [
      {
        id: 'c1000000-0000-4000-8000-000000000001',
        itemType: 'film',
        itemId: '24044',
        itemTitle: 'Stop! That! Train!',
        userId: mamisoaId,
        username: 'mamisoa',
        avatar: '/src/assets/images/avatar_member_mamisoa_1794922117135.jpg',
        parentId: null,
        body: "Rythme super fun du début à la fin ! @alfred la qualité TRUEFRENCH passe nickel sur le lecteur membre.",
        createdAt: iso(-4 * 3_600_000),
      },
      {
        id: 'c1000000-0000-4000-8000-000000000002',
        itemType: 'film',
        itemId: '24044',
        itemTitle: 'Stop! That! Train!',
        userId: alfredId,
        username: 'alfred',
        avatar: '/src/assets/images/avatar_member_alfred_1794922115601.jpg',
        parentId: 'c1000000-0000-4000-8000-000000000001',
        body: "Carrément @mamisoa ! J’ai aussi corrigé le proxy HLS pour que tous les serveurs chargent instantanément.",
        createdAt: iso(-3 * 3_600_000),
      },
      {
        id: 'c1000000-0000-4000-8000-000000000003',
        itemType: 'serie',
        itemId: '9650',
        itemTitle: 'GIFT',
        userId: tahinaId,
        username: 'tahina',
        avatar: null,
        parentId: null,
        body: 'Belle découverte dramatique, le premier épisode pose une ambiance très juste.',
        createdAt: iso(-12 * 3_600_000),
      },
    ],
    friendships: [
      { userId: alfredId, friendId: mamisoaId, createdAt: iso(-8 * 86_400_000) },
      { userId: mamisoaId, friendId: alfredId, createdAt: iso(-8 * 86_400_000) },
      { userId: alfredId, friendId: tahinaId, createdAt: iso(-3 * 86_400_000) },
    ],
    presence: {
      [mamisoaId]: {
        userId: mamisoaId,
        lastSeen: iso(-25_000),
        currentItem: serieGift,
        page: '/serie/9650',
      },
    },
    ratings: [
      { userId: alfredId, itemKey: 'film:24044', score: 5, updatedAt: iso(-3 * 3_600_000) },
      { userId: mamisoaId, itemKey: 'film:24044', score: 4, updatedAt: iso(-4 * 3_600_000) },
      { userId: tahinaId, itemKey: 'serie:9650', score: 5, updatedAt: iso(-12 * 3_600_000) },
    ],
    setup: {
      completed: true,
      completedAt: iso(-14 * 86_400_000),
      authMode: 'local',
    },
  };
}

function createFreshInstallDb(): DatabaseShape {
  const envOrigin = (process.env.STREAMWALL_API_ORIGIN || '').trim().replace(/\/+$/, '');
  const envTmdb = (process.env.TMDB_API_KEY || '').trim();
  return {
    setup: {
      completed: false,
    },
    settings: {
      api_origin: envOrigin,
      catalogue_api_url: DEFAULT_CATALOGUE_API_URL,
      slider_api_url: DEFAULT_SLIDER_API_URL,
      detail_api_url: DEFAULT_DETAIL_API_URL,
      embed_provider: envOrigin,
      tmdb_api_key: envTmdb,
      pinoy_api_url: DEFAULT_PINOY_API_URL,
      pinoy_media_base_url: DEFAULT_PINOY_MEDIA_BASE_URL,
      pinoy_player_template: DEFAULT_PINOY_PLAYER_TEMPLATE,
      pinoy_download_message: DEFAULT_PINOY_DOWNLOAD_MESSAGE,
      film_download_api_url: (process.env.FILM_DOWNLOAD_API_URL || '').trim(),
      film_download_api_key: '',
      film_download_message: ENV_FILM_DOWNLOAD_MESSAGE,
      site_name: 'StreamWall',
      favicon_url: '/favicon.ico',
      logo_mode: 'text',
      logo_text: 'StreamWall',
      logo_url: '',
      logo_height: 32,
      runtime_mode: 'debug',
      inspect_redirect_url: 'https://www.google.com',
      players: { ...DEFAULT_PLAYERS },
      supabase: {
        enabled: false,
        url: '',
        anonKey: '',
        serviceRoleKey: '',
      },
    },
    users: [],
    sessions: [],
    resetTokens: [],
    favorites: {},
    watchEvents: [],
    watchProgress: {},
    comments: [],
    friendships: [],
    presence: {},
    ratings: [],
  };
}

function isTestHarnessProcess(): boolean {
  return process.env.TAPENAKA_DISABLE_AUTOSTART === '1' || process.env.NODE_ENV === 'test';
}

function loadDb(): DatabaseShape {
  const parsed = readModuleSnapshot<DatabaseShape>('store', DB_FILE);
  if (parsed && Array.isArray(parsed.users) && parsed.settings) {
    if (!parsed.setup) {
      const hasExistingAccountOrSb =
        parsed.users.some((u) => u.role === 'admin') || Boolean(parsed.settings.supabase?.enabled);
      parsed.setup = {
        completed: hasExistingAccountOrSb,
        completedAt: hasExistingAccountOrSb ? new Date().toISOString() : undefined,
        authMode: parsed.settings.supabase?.enabled ? 'supabase' : 'local',
      };
      saveDb(parsed);
    }
    ensureDefaultFreePlanActive();
    return parsed;
  }
  const initial =
    process.env.TAPENAKA_FRESH_INSTALL === '1' || !isTestHarnessProcess()
      ? createFreshInstallDb()
      : createSeedDb();
  ensureDefaultFreePlanActive();
  saveDb(initial);
  return initial;
}

function saveDb(state: DatabaseShape): void {
  writeModuleSnapshot('store', state);
}

const db: DatabaseShape = loadDb();

function applyRuntimeSupabaseConfigFromDb(): void {
  const sbCfg = db.settings.supabase;
  configureRuntimeSupabase({
    enabled: sbCfg?.enabled,
    url: sbCfg?.url,
    anonKey: sbCfg?.anonKey,
    serviceRoleKey: sbCfg?.serviceRoleKey,
  });
}
applyRuntimeSupabaseConfigFromDb();

function validateSupabaseUrl(
  rawUrl: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.replace(/[\x00-\x1f\x7f]/g, '').trim() : '';
  if (!trimmed) {
    return { ok: true, url: '' };
  }
  const ssrfCheck = validatePinoyApiUrl(trimmed);
  if (!ssrfCheck.ok) {
    return ssrfCheck;
  }
  try {
    const parsed = new URL(ssrfCheck.url);
    if (parsed.protocol !== 'https:') {
      return { ok: false, error: 'L’URL Supabase doit impérativement utiliser HTTPS (ex. https://xyz.supabase.co).' };
    }
    return { ok: true, url: parsed.origin };
  } catch {
    return { ok: false, error: 'URL Supabase invalide (ex. https://xyz.supabase.co).' };
  }
}

function scheduleSupabaseSettingSync(pairs: Record<string, string>): void {
  if (!isSupabaseEnabled() || !isSupabaseHealthyNow()) return;
  void syncCoreSettingsToSupabase(pairs).catch(() => {
    // Non-fatal: SQLite WAL remains strictly authoritative
  });
}

let coreSettingsHydratedFromSb = false;
async function hydrateCoreSettingsFromSupabaseIfUnset(): Promise<void> {
  if (coreSettingsHydratedFromSb) return;
  coreSettingsHydratedFromSb = true;
  if (!isSupabaseEnabled() || !isSupabaseHealthyNow()) return;
  const remote = await hydrateCoreSettingsFromSupabase([
    'api_origin',
    'catalogue_api_url',
    'slider_api_url',
    'detail_api_url',
    'embed_provider',
    'tmdb_api_key',
    'pinoy_api_url',
    'pinoy_media_base_url',
    'pinoy_player_template',
    'pinoy_download_message',
    'film_download_api_url',
    'film_download_message',
    'site_name',
    'favicon_url',
    'logo_mode',
    'logo_text',
    'logo_url',
    'logo_height',
    'show_top_week_plays',
    ...PLAYER_KEYS,
  ]);
  if (Object.keys(remote).length === 0) return;

  let dirty = false;
  const fillIfEmpty = (currentVal: string | undefined, remoteVal: string | undefined, assign: (v: string) => void) => {
    if ((!currentVal || !currentVal.trim()) && remoteVal && remoteVal.trim()) {
      assign(remoteVal.trim());
      dirty = true;
    }
  };
  fillIfEmpty(db.settings.api_origin, remote.api_origin, (v) => {
    db.settings.api_origin = v.replace(/\/+$/, '');
  });
  fillIfEmpty(db.settings.catalogue_api_url, remote.catalogue_api_url, (v) => {
    db.settings.catalogue_api_url = v;
  });
  fillIfEmpty(db.settings.slider_api_url, remote.slider_api_url, (v) => {
    db.settings.slider_api_url = v;
  });
  fillIfEmpty(db.settings.detail_api_url, remote.detail_api_url, (v) => {
    db.settings.detail_api_url = v;
  });
  fillIfEmpty(db.settings.embed_provider, remote.embed_provider, (v) => {
    db.settings.embed_provider = v.replace(/\/+$/, '');
  });
  fillIfEmpty(db.settings.tmdb_api_key, remote.tmdb_api_key, (v) => {
    db.settings.tmdb_api_key = v;
  });
  fillIfEmpty(db.settings.site_name, remote.site_name, (v) => {
    db.settings.site_name = v;
  });
  fillIfEmpty(db.settings.favicon_url, remote.favicon_url, (v) => {
    db.settings.favicon_url = v;
  });
  if (!db.settings.logo_mode && (remote.logo_mode === 'image' || remote.logo_mode === 'text')) {
    db.settings.logo_mode = remote.logo_mode;
    dirty = true;
  }
  fillIfEmpty(db.settings.logo_text, remote.logo_text, (v) => {
    db.settings.logo_text = v;
  });
  fillIfEmpty(db.settings.logo_url, remote.logo_url, (v) => {
    db.settings.logo_url = v;
  });
  if (db.settings.logo_height === undefined && remote.logo_height) {
    const n = Number(remote.logo_height);
    if (Number.isFinite(n)) {
      db.settings.logo_height = normalizeLogoHeight(n);
      dirty = true;
    }
  }
  if (
    db.settings.show_top_week_plays === undefined &&
    (remote.show_top_week_plays === 'true' || remote.show_top_week_plays === 'false')
  ) {
    db.settings.show_top_week_plays = remote.show_top_week_plays === 'true';
    dirty = true;
  }
  if (dirty) {
    saveDb(db);
  }
}

const upstreamCache = new TimedLruCache<unknown>(2_000);
const upstreamCoalescer = new InFlightCoalescer();

function getCached<T>(key: string): T | null {
  return upstreamCache.get(key) as T | null;
}

function getStaleCached<T>(key: string): T | null {
  return upstreamCache.getStale(key) as T | null;
}

function setCached<T>(key: string, value: T, ttlMs: number, staleTtlMs = ttlMs * 3): T {
  return upstreamCache.set(key, value, ttlMs, staleTtlMs) as T;
}

function coalesceUpstream<T>(key: string, fn: () => Promise<T>): Promise<T> {
  return upstreamCoalescer.run(key, fn);
}

// API-First configuration readers: strictly read from SQLite WAL in 0ms without blocking on Supabase health
async function getOrigin(): Promise<string> {
  const raw =
    db.settings.api_origin !== undefined ? db.settings.api_origin : DEFAULT_ORIGIN;
  return String(raw || '').trim().replace(/\/+$/, '');
}

async function getCatalogueApiUrl(): Promise<string> {
  return (db.settings.catalogue_api_url || DEFAULT_CATALOGUE_API_URL).trim() || DEFAULT_CATALOGUE_API_URL;
}

async function getSliderApiUrl(): Promise<string> {
  return (db.settings.slider_api_url || DEFAULT_SLIDER_API_URL).trim() || DEFAULT_SLIDER_API_URL;
}

async function getDetailApiUrl(): Promise<string> {
  return (db.settings.detail_api_url || DEFAULT_DETAIL_API_URL).trim() || DEFAULT_DETAIL_API_URL;
}

function validateCoreEndpointUrl(
  rawUrl: unknown,
  required = false,
  example = '/api/korotoko.php'
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = typeof rawUrl === 'string' ? rawUrl.replace(/[\x00-\x1f\x7f]/g, '').trim() : '';
  if (!trimmed) {
    if (required) return { ok: false, error: "URL d'endpoint API requise." };
    return { ok: true, url: '' };
  }
  if (trimmed.length > 500) {
    return { ok: false, error: "URL d'endpoint API trop longue (max 500 caractères)." };
  }
  if (trimmed.startsWith('/')) {
    if (/^\/[a-zA-Z0-9/._?&=%+-]+$/.test(trimmed) && !trimmed.startsWith('//')) {
      return { ok: true, url: trimmed };
    }
    return {
      ok: false,
      error: `Chemin relatif invalide (ex : ${example}).`,
    };
  }
  return validatePinoyApiUrl(trimmed);
}

function resolveCoreEndpointUrl(endpoint: string, origin: string, fallbackPath: string): string {
  const clean = endpoint.trim() || fallbackPath;
  if (/^https?:\/\//i.test(clean)) return clean;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (!cleanOrigin) return '';
  const rel = clean.startsWith('/') ? clean : `/${clean}`;
  return `${cleanOrigin}${rel}`;
}

function buildCoreEndpointWithParams(
  baseEndpoint: string,
  origin: string,
  fallbackPath: string,
  params: URLSearchParams
): string {
  const resolved = resolveCoreEndpointUrl(baseEndpoint, origin, fallbackPath);
  if (!resolved) return '';
  try {
    const parsed = new URL(resolved);
    for (const [k, v] of params.entries()) {
      parsed.searchParams.set(k, v);
    }
    return parsed.toString();
  } catch {
    const sep = resolved.includes('?') ? '&' : '?';
    return `${resolved}${sep}${params.toString()}`;
  }
}

async function getEmbedProvider(): Promise<string> {
  const raw =
    db.settings.embed_provider !== undefined
      ? db.settings.embed_provider || db.settings.api_origin || ''
      : db.settings.api_origin || DEFAULT_ORIGIN;
  return String(raw || '').trim().replace(/\/+$/, '');
}

function resolveAppOrigin(req: express.Request): string {
  const headerOrigin = String(req.headers.origin || '').trim().replace(/\/+$/, '');
  if (headerOrigin) {
    setBillingAppUrl(headerOrigin);
    return headerOrigin;
  }
  const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) {
    setBillingAppUrl(envUrl);
    return envUrl;
  }
  const host = req.get('x-forwarded-host') || req.get('host');
  const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
  const built = host ? `${proto}://${host}`.replace(/\/+$/, '') : '';
  if (built) setBillingAppUrl(built);
  return built;
}

function dedupTop6History(events: WatchEventRecord[]): WatchEventRecord[] {
  const out: WatchEventRecord[] = [];
  const seen = new Set<string>();
  const sorted = [...events].sort(
    (a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime()
  );
  for (const ev of sorted) {
    const key = `${ev.item.item_type}:${ev.item.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
    if (out.length >= 6) break;
  }
  return out;
}

async function getTmdbApiKey(): Promise<string> {
  const raw =
    db.settings.tmdb_api_key !== undefined
      ? db.settings.tmdb_api_key
      : DEFAULT_TMDB_API_KEY;
  return String(raw || '').trim();
}

async function getPinoyApiUrl(): Promise<string> {
  if (isPinoyModuleDeleted()) return '';
  const pinoyMod = getCustomModule('pinoy');
  if (pinoyMod) {
    if (pinoyMod.endpoints.apiUrl.trim()) {
      return pinoyMod.endpoints.apiUrl.trim();
    }
    const localUrl = (db.settings.pinoy_api_url || DEFAULT_PINOY_API_URL).trim();
    return localUrl || '';
  }
  return (db.settings.pinoy_api_url || DEFAULT_PINOY_API_URL).trim();
}

async function getPinoyMediaBaseUrl(): Promise<string> {
  const pinoyMod = getCustomModule('pinoy');
  if (pinoyMod) {
    return pinoyMod.endpoints.mediaBaseUrl.trim();
  }
  return (db.settings.pinoy_media_base_url ?? DEFAULT_PINOY_MEDIA_BASE_URL).trim();
}

async function getPinoyPlayerTemplate(): Promise<string> {
  const pinoyMod = getCustomModule('pinoy');
  if (pinoyMod) {
    return pinoyMod.player.playerUrlTemplate.trim();
  }
  return (db.settings.pinoy_player_template ?? DEFAULT_PINOY_PLAYER_TEMPLATE).trim();
}

async function getPinoyDownloadMessage(): Promise<string> {
  const pinoyMod = getCustomModule('pinoy');
  if (pinoyMod) {
    return sanitizePinoyDownloadMessage(pinoyMod.player.downloadRestrictionMessage);
  }
  return sanitizePinoyDownloadMessage(
    db.settings.pinoy_download_message ?? DEFAULT_PINOY_DOWNLOAD_MESSAGE
  );
}

async function getFilmDownloadApiUrl(): Promise<string> {
  const raw =
    db.settings.film_download_api_url !== undefined
      ? db.settings.film_download_api_url
      : ENV_FILM_DOWNLOAD_API_URL;
  return String(raw || '').trim();
}

function getFilmDownloadApiKey(): string {
  return (
    db.settings.film_download_api_key ||
    ENV_FILM_DOWNLOAD_API_KEY ||
    process.env.FILM_DOWNLOAD_API_KEY ||
    ''
  ).trim();
}

async function getFilmDownloadMessage(): Promise<string> {
  return sanitizeFilmDownloadMessage(
    db.settings.film_download_message ?? ENV_FILM_DOWNLOAD_MESSAGE
  );
}

async function getPlayerTemplates(): Promise<PlayerTemplates> {
  return db.settings.players;
}

const DEFAULT_INSPECT_REDIRECT_URL = 'https://www.google.com';

const ALLOWED_LOGO_HEIGHTS = [24, 28, 32, 36, 40, 44, 48, 56] as const;

function normalizeLogoHeight(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 32;
  let closest: number = ALLOWED_LOGO_HEIGHTS[2];
  let minDiff = Infinity;
  for (const candidate of ALLOWED_LOGO_HEIGHTS) {
    const diff = Math.abs(num - candidate);
    if (diff < minDiff) {
      minDiff = diff;
      closest = candidate;
    }
  }
  return closest;
}

const DEFAULT_SITE_CONFIG: SiteConfig = {
  siteName: 'StreamWall',
  faviconUrl: '/favicon.ico',
  logoMode: 'text',
  logoText: 'StreamWall',
  logoUrl: '',
  logoHeight: 32,
  showTopWeekPlays: true,
};

function isSetupCompleted(): boolean {
  return Boolean(db.setup?.completed);
}

function getRuntimeMode(): RuntimeMode {
  return db.settings.runtime_mode === 'production' ? 'production' : 'debug';
}

function validateInspectRedirectUrl(
  rawUrl: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  const stripped =
    typeof rawUrl === 'string' ? rawUrl.replace(/[\x00-\x1f\x7f]/g, '').trim() : '';
  if (!stripped) {
    return { ok: true, url: DEFAULT_INSPECT_REDIRECT_URL };
  }
  if (stripped.length > 500 || /\s/.test(stripped)) {
    return { ok: false, error: 'URL de redirection invalide.' };
  }
  const candidate = /^https?:\/\//i.test(stripped) ? stripped : `https://${stripped}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        ok: false,
        error: 'Seuls les liens http:// ou https:// sont autorisés pour la redirection.',
      };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return {
        ok: false,
        error: 'Indiquez un nom de domaine valide (ex. https://www.google.com).',
      };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return {
      ok: false,
      error: 'URL de redirection invalide (ex. https://www.google.com).',
    };
  }
}

function getInspectRedirectUrl(): string {
  const check = validateInspectRedirectUrl(db.settings.inspect_redirect_url);
  return check.ok ? check.url : DEFAULT_INSPECT_REDIRECT_URL;
}

async function getSiteConfig(): Promise<SiteConfig> {
  const guestPlayerNotice = getGuestPlayerNotice();
  const siteName =
    (db.settings.site_name || DEFAULT_SITE_CONFIG.siteName).trim() || DEFAULT_SITE_CONFIG.siteName;
  const logoText = (db.settings.logo_text || siteName).trim() || siteName;
  const logoUrl = (db.settings.logo_url || '').trim();
  const logoMode = db.settings.logo_mode === 'image' && logoUrl ? 'image' : 'text';
  return {
    siteName,
    faviconUrl:
      (db.settings.favicon_url || DEFAULT_SITE_CONFIG.faviconUrl).trim() ||
      DEFAULT_SITE_CONFIG.faviconUrl,
    logoMode,
    logoText,
    logoUrl,
    logoHeight: normalizeLogoHeight(db.settings.logo_height ?? DEFAULT_SITE_CONFIG.logoHeight),
    showTopWeekPlays: db.settings.show_top_week_plays !== false,
    guestPlayerNotice,
    setupRequired: !isSetupCompleted(),
    runtimeMode: getRuntimeMode(),
    inspectRedirectUrl: getInspectRedirectUrl(),
    cacheVersion: getCurrentCacheVersion(),
  };
}

function computeAdminSetupChecklist(): AdminSetupChecklist {
  const originVal = (db.settings.api_origin !== undefined ? db.settings.api_origin : DEFAULT_ORIGIN).trim();
  const catVal = (db.settings.catalogue_api_url ?? DEFAULT_CATALOGUE_API_URL).trim();
  const detailVal = (db.settings.detail_api_url ?? DEFAULT_DETAIL_API_URL).trim();
  const sliderVal = (db.settings.slider_api_url ?? DEFAULT_SLIDER_API_URL).trim();
  const embedVal = (
    db.settings.embed_provider !== undefined
      ? db.settings.embed_provider
      : db.settings.api_origin || DEFAULT_ORIGIN
  ).trim();
  const tmdbVal = (
    db.settings.tmdb_api_key !== undefined ? db.settings.tmdb_api_key : DEFAULT_TMDB_API_KEY
  ).trim();
  const filmDlUrl = String(
    db.settings.film_download_api_url !== undefined
      ? db.settings.film_download_api_url
      : ENV_FILM_DOWNLOAD_API_URL
  ).trim();
  const filmDlKey = getFilmDownloadApiKey();
  const sbSummary = getRuntimeSupabaseSummary();
  const smtpStatus = getAdminSmtpStatus();
  const smtpReady = isSmtpReady();
  const plans = listPlans();
  const freeOfferActive = plans.some((p) => p.tier === 'free' && p.active);
  const billingCfg = getBillingConfig();
  const billingSecrets = getAdminPaymentSecretsStatus();
  const hasProPlan = plans.some((p) => p.tier === 'pro' && p.active);
  const paymentConfigured =
    billingCfg.manualPaymentEnabled ||
    (billingCfg.cryptoGateEnabled && billingSecrets.apiKeyConfigured) ||
    (billingCfg.cryptoPayrEnabled && billingSecrets.cryptoPayrApiKeyConfigured);
  const guestFilmPlayer = (db.settings.players?.player_guest_film || '').trim();
  const guestSeriePlayer = (db.settings.players?.player_guest_serie || '').trim();
  const homeSectionsEnabled = listHomeSections(true).some((s) => s.enabled);

  const items: AdminSetupChecklistItem[] = [
    {
      id: 'api_origin',
      tab: 'api',
      sectionId: 'admin-section-origin',
      fieldKey: 'origin',
      label: 'Domaine source de l’API (api_origin)',
      description: 'URL racine de votre serveur PHP pour le catalogue, les fiches et le slider.',
      severity: 'required',
      completed: Boolean(originVal),
    },
    {
      id: 'core_apis',
      tab: 'api',
      sectionId: 'admin-section-core-apis',
      fieldKey: 'coreApis',
      label: 'Endpoints Catalogue, Détails & Hero Slider',
      description: 'Chemins ou URLs complètes (/api/korotoko.php, /details_api.php, /api/api_slider.php).',
      severity: 'required',
      completed: Boolean(catVal && detailVal && sliderVal),
    },
    {
      id: 'embed_provider',
      tab: 'api',
      sectionId: 'admin-section-embed',
      fieldKey: 'embedProvider',
      label: 'Domaine Embed Provider (Lecteurs)',
      description: 'Domaine de base utilisé pour charger les lecteurs /film/{id} et /tvs/{id}/{s}/{e}.',
      severity: 'required',
      completed: Boolean(embedVal),
    },
    {
      id: 'tmdb_api_key',
      tab: 'api',
      sectionId: 'admin-section-tmdb',
      fieldKey: 'tmdbApiKey',
      label: 'Clé API TheMovieDB (TMDB)',
      description: 'Indispensable pour les affiches, notes, pays de production, casting et épisodes.',
      severity: 'required',
      completed: Boolean(tmdbVal),
    },
    {
      id: 'film_download',
      tab: 'api',
      sectionId: 'admin-section-film-download',
      fieldKey: 'filmDownloadKey',
      label: 'API Téléchargement Films/Épisodes & Clé Bearer',
      description: 'Renseignez l’URL api_f.php et le token Bearer si vous proposez le téléchargement direct.',
      severity: 'recommended',
      completed: Boolean(filmDlUrl && filmDlKey),
    },
    {
      id: 'supabase_keys',
      tab: 'api',
      sectionId: 'admin-section-supabase',
      fieldKey: 'supabase',
      label: 'Clés Supabase complètes',
      description: sbSummary.enabled
        ? 'Vérifiez SUPABASE_URL, SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY.'
        : 'Mode autonome SQLite actif (Supabase désactivé).',
      severity: sbSummary.enabled ? 'required' : 'recommended',
      completed: !sbSummary.enabled || Boolean(sbSummary.url && sbSummary.anonKeyConfigured),
    },
    {
      id: 'emails_gateway',
      tab: 'emails',
      sectionId: 'admin-email-gateway',
      fieldKey: 'smtpGateway',
      label: 'Passerelle Email (SMTP / Resend / Brevo)',
      description:
        'Configurez et activez l’envoi d’emails (codes de vérification à 6 chiffres, bienvenue, reset mot de passe).',
      severity: 'required',
      completed: smtpReady && Boolean(smtpStatus.fromEmail?.trim()),
    },
    {
      id: 'free_offer_default',
      tab: 'offers',
      sectionId: 'admin-offers-plans',
      fieldKey: 'freeOffer',
      label: 'Offre Gratuit par défaut active',
      description: 'Permet aux visiteurs/membres inscrits d’utiliser immédiatement l’offre gratuite.',
      severity: 'required',
      completed: freeOfferActive,
    },
    {
      id: 'payment_gateway',
      tab: 'offers',
      sectionId: 'admin-offers-payments',
      fieldKey: 'paymentGateway',
      label: 'Passerelle de paiement (CryptoGate, CryptoPayr ou Manuel)',
      description: 'Configurez votre clé CryptoGate / CryptoPayr ou vos instructions Mobile Money/Virement pour les offres Pro.',
      severity: hasProPlan ? 'recommended' : 'recommended',
      completed: paymentConfigured,
    },
    {
      id: 'guest_players',
      tab: 'players',
      sectionId: 'admin-players-form',
      fieldKey: 'guestPlayers',
      label: 'Lecteurs par défaut (Visiteurs invités)',
      description: 'Modèles /film/{id} et /tvs/{id}/{s}/{e} pour les visiteurs non connectés.',
      severity: 'required',
      completed: Boolean(guestFilmPlayer && guestSeriePlayer),
    },
    {
      id: 'home_sections',
      tab: 'homeSections',
      fieldKey: 'homeSections',
      label: 'Sections dynamiques de l’accueil',
      description: 'Au moins une section d’accueil (ex. Dernières séries ou Last Manga) active.',
      severity: 'recommended',
      completed: homeSectionsEnabled,
    },
  ];

  const tabCounts: Record<string, number> = {};
  let pendingRequiredCount = 0;
  let pendingRecommendedCount = 0;
  for (const item of items) {
    if (!item.completed) {
      tabCounts[item.tab] = (tabCounts[item.tab] ?? 0) + 1;
      if (item.severity === 'required') pendingRequiredCount += 1;
      else pendingRecommendedCount += 1;
    }
  }

  const missingFields: Record<string, boolean> = {
    origin: !originVal,
    catalogueApiUrl: !catVal,
    detailApiUrl: !detailVal,
    sliderApiUrl: !sliderVal,
    embedProvider: !embedVal,
    tmdbApiKey: !tmdbVal,
    filmDownloadUrl: !filmDlUrl,
    filmDownloadKey: !filmDlKey,
    supabase: sbSummary.enabled && (!sbSummary.url || !sbSummary.anonKeyConfigured),
    smtpGateway: !smtpReady,
    smtpFromEmail: !smtpStatus.fromEmail?.trim(),
    freeOffer: !freeOfferActive,
    cryptoGateApiKey: billingCfg.cryptoGateEnabled && !billingSecrets.apiKeyConfigured,
    cryptoPayrApiKey: billingCfg.cryptoPayrEnabled && !billingSecrets.cryptoPayrApiKeyConfigured,
    guestFilmPlayer: !guestFilmPlayer,
    guestSeriePlayer: !guestSeriePlayer,
  };

  return {
    pendingRequiredCount,
    pendingRecommendedCount,
    totalPendingCount: pendingRequiredCount + pendingRecommendedCount,
    freeOfferActive,
    tabCounts,
    missingFields,
    items,
  };
}

setMailSiteNameResolver(async () => (await getSiteConfig()).siteName);

const FAVICON_MIME_BY_EXT: Record<string, string> = {
  ico: 'image/x-icon',
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

const LOGO_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  svg: 'image/svg+xml',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};

function findUploadedFaviconFile(): { filePath: string; contentType: string } | null {
  try {
    if (!fs.existsSync(DATA_DIR)) return null;
    for (const ext of Object.keys(FAVICON_MIME_BY_EXT)) {
      const candidate = path.join(DATA_DIR, `tapenaka-favicon.${ext}`);
      if (fs.existsSync(candidate)) {
        return { filePath: candidate, contentType: FAVICON_MIME_BY_EXT[ext] };
      }
    }
  } catch {
    // Ignore fs errors
  }
  return null;
}

function findUploadedLogoFile(): { filePath: string; contentType: string } | null {
  try {
    if (!fs.existsSync(DATA_DIR)) return null;
    for (const ext of Object.keys(LOGO_MIME_BY_EXT)) {
      const candidate = path.join(DATA_DIR, `tapenaka-logo.${ext}`);
      if (fs.existsSync(candidate)) {
        return { filePath: candidate, contentType: LOGO_MIME_BY_EXT[ext] };
      }
    }
  } catch {
    // Ignore fs errors
  }
  return null;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

function extractToken(req: express.Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies['tapenaka_session'] || cookies['streamwall_watch'] || null;
}

interface AuthResolution {
  user: UserProfile;
  token: string;
  sbClient: SupabaseClient | null;
}

function enrichUserProfile(user: UserProfile): UserProfile {
  registerUserDirectoryEntry(user.id, user.email, user.username);
  const subscription = getUserSubscription(user.id);
  const ban = getUserBanInfo(user.id);
  const emailCooldown = getUserEmailChangeStatus(user.id);
  return {
    ...user,
    avatar: resolveUserAvatar(user.id, user.avatar),
    isPro: subscription.tier === 'pro',
    subscription,
    theme: getUserTheme(user.id),
    banned: Boolean(ban),
    banReason: ban?.reason || null,
    lastEmailChangedAt: emailCooldown.lastEmailChangedAt,
    nextEmailChangeAt: emailCooldown.nextEmailChangeAt,
  };
}

function touchAuthPresence(
  req: express.Request,
  user: { id: string; username?: string | null; role?: 'admin' | 'member'; isPro?: boolean }
): void {
  try {
    const geo = resolveGeoFromRequest(req);
    const ua = parseUserAgent(String(req.headers['user-agent'] ?? ''));
    const rawHeaderSid = String(req.headers['x-session-id'] ?? '').trim().slice(0, 64);
    const sessionId = rawHeaderSid || `u_${user.id}`;
    touchActiveUserPresence({
      sessionId,
      userId: user.id,
      username: user.username ?? null,
      userRole: user.role === 'admin' ? 'admin' : 'member',
      isPro: Boolean(user.isPro),
      ip: normalizeDisplayIp(getClientIp(req)),
      countryCode: geo.countryCode,
      countryName: geo.countryName,
      region: geo.region,
      city: geo.city,
      geoSource: geo.geoSource,
      deviceType: ua.deviceType,
      os: ua.os,
      browser: ua.browser,
    });
  } catch {
    // Non-fatal
  }
}

async function resolveAuth(req: express.Request): Promise<AuthResolution | null> {
  const token = extractToken(req);
  if (!token) return null;

  const persistent = token.startsWith('sws_') ? getPersistentSession(token) : null;

  if (persistent?.provider === 'supabase') {
    if (isSupabaseEnabled()) {
      const resolved = await resolvePersistentSupabaseSession(token);
      if (!resolved) return null;
      if (isUserBanned(resolved.user.id)) return null;
      const profile = enrichUserProfile(resolved.user);
      touchAuthPresence(req, profile);
      return { user: profile, token, sbClient: resolved.client };
    }
    // If Admin just switched Supabase off, keep active Supabase session valid via cached snapshot
    if (persistent.userSnapshot && !isUserBanned(persistent.userSnapshot.id)) {
      const profile = enrichUserProfile(persistent.userSnapshot);
      touchAuthPresence(req, profile);
      return { user: profile, token, sbClient: null };
    }
    return null;
  }

  if (!token.startsWith('sws_') && isSupabaseEnabled()) {
    const resolved = await sbResolveUser(token);
    if (!resolved) return null;
    if (isUserBanned(resolved.user.id)) return null;
    const profile = enrichUserProfile(resolved.user);
    touchAuthPresence(req, profile);
    return { user: profile, token, sbClient: resolved.client };
  }

  let userId: string | null = null;
  if (persistent && persistent.provider === 'local') {
    userId = persistent.userId;
  } else {
    const legacy = db.sessions.find((s) => s.token === token);
    if (legacy) userId = legacy.userId;
  }

  if (!userId) return null;
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  if (isUserBanned(user.id)) return null;
  const profile = enrichUserProfile({
    id: user.id,
    email: user.email,
    username: user.username,
    avatar: user.avatar,
    role: user.role,
    createdAt: user.createdAt,
  });
  touchAuthPresence(req, profile);
  return {
    token,
    sbClient: null,
    user: profile,
  };
}

function computeLocalRankings(days: number): RankingEntry[] {
  const since = Date.now() - days * 86_400_000;
  const map = new Map<string, { item: Item; viewers: Set<string>; plays: number; lastViewed: number }>();
  for (const ev of db.watchEvents) {
    const ts = new Date(ev.viewedAt).getTime();
    if (ts < since) continue;
    const key = `${ev.item.item_type}:${ev.item.id}`;
    const existing = map.get(key);
    if (existing) {
      existing.viewers.add(ev.userId);
      existing.plays += 1;
      if (ts > existing.lastViewed) existing.lastViewed = ts;
    } else {
      map.set(key, {
        item: ev.item,
        viewers: new Set([ev.userId]),
        plays: 1,
        lastViewed: ts,
      });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.viewers.size - a.viewers.size || b.plays - a.plays || b.lastViewed - a.lastViewed)
    .slice(0, 12)
    .map((r) => ({ item: r.item, viewers: r.viewers.size, plays: r.plays }));
}

function buildTopWeekRankings(
  catalogCandidates: Item[],
  excludedItems: Array<{ item_type: ContentItemType; id: string }> = [],
  limit = 10
): RankingEntry[] {
  const excludedKeys = new Set<string>(
    excludedItems.map((ex) => `${ex.item_type}:${ex.id}`)
  );
  const topWeek: RankingEntry[] = [];
  const pickedWeekKeys = new Set<string>();
  const pushWeekEntry = (entry: RankingEntry | null) => {
    if (!entry || !entry.item?.id || topWeek.length >= limit) return;
    const k = `${entry.item.item_type}:${entry.item.id}`;
    if (excludedKeys.has(k) || pickedWeekKeys.has(k)) return;
    pickedWeekKeys.add(k);
    topWeek.push(entry);
  };

  const playedWeek = getTopPlayedTitles(7, 150);
  for (const stat of playedWeek) {
    let resolvedType: ContentItemType =
      stat.itemType === 'custom' ? 'custom:custom' : stat.itemType;
    let resolvedId = stat.itemId;
    if (stat.itemType === 'pinoy') {
      const m = stat.path.match(/^\/pinoy\/([^/?#]+)$/);
      if (m) resolvedId = decodeURIComponent(m[1]);
    } else if (stat.itemType === 'custom') {
      const m = stat.path.match(/^\/c\/([^/]+)\/([^/?#]+)$/);
      if (m) {
        resolvedType = `custom:${decodeURIComponent(m[1])}`;
        resolvedId = decodeURIComponent(m[2]);
      }
    }

    if (excludedKeys.has(`${resolvedType}:${resolvedId}`)) continue;

    const indexed =
      resolvedType === 'film' || resolvedType === 'serie' || resolvedType === 'anime'
        ? getIndexedCatalogEntry(resolvedType, resolvedId)
        : null;
    const candidate =
      catalogCandidates.find(
        (c) => c.id === resolvedId && c.item_type === resolvedType
      ) ?? null;

    const resolvedItem: Item = indexed
      ? {
          id: indexed.id,
          titre: indexed.titre || stat.title,
          poster: indexed.poster || stat.poster,
          qualite: indexed.qualite,
          langue: indexed.langue,
          item_type: indexed.item_type,
          saison: null,
          genre: indexed.genre,
          annee: indexed.annee,
          tmdbId: indexed.tmdbId,
        }
      : candidate
        ? {
            ...candidate,
            titre: candidate.titre || stat.title,
            poster: candidate.poster || stat.poster,
          }
        : {
            id: resolvedId,
            titre: stat.title,
            poster: stat.poster,
            qualite: null,
            langue: null,
            item_type: resolvedType,
            saison: null,
          };

    pushWeekEntry({
      item: resolvedItem,
      viewers: stat.plays,
      plays: stat.plays,
    });
    if (topWeek.length >= limit) break;
  }

  if (topWeek.length < limit) {
    for (const candidate of catalogCandidates) {
      pushWeekEntry({ item: candidate, viewers: 0, plays: 0 });
      if (topWeek.length >= limit) break;
    }
  }

  return topWeek;
}

interface IndexedCatalogEntry {
  id: string;
  titre: string;
  poster: string | null;
  backdrop: string | null;
  descr: string | null;
  trailer: string | null;
  genre: string | null;
  annee: number | null;
  langue: string | null;
  qualite: string | null;
  tmdbId: string | null;
  item_type: ItemType;
  source: 'films' | 'series';
}

const catalogIndex = new Map<string, IndexedCatalogEntry>();

function indexCatalogEntry(entry: IndexedCatalogEntry): void {
  if (!entry.id) return;
  if (catalogIndex.size > 10_000) {
    const oldest = catalogIndex.keys().next().value;
    if (oldest) catalogIndex.delete(oldest);
  }
  catalogIndex.set(`${entry.item_type}:${entry.id}`, entry);
  const endpointKey = `${entry.source === 'films' ? 'film' : 'serie'}:${entry.id}`;
  if (!catalogIndex.has(endpointKey)) {
    catalogIndex.set(endpointKey, entry);
  }
}

function getIndexedCatalogEntry(type: ItemType, id: string): IndexedCatalogEntry | null {
  return (
    catalogIndex.get(`${type}:${id}`) ??
    (type === 'anime'
      ? catalogIndex.get(`serie:${id}`) ?? catalogIndex.get(`film:${id}`)
      : null) ??
    catalogIndex.get(`film:${id}`) ??
    catalogIndex.get(`serie:${id}`) ??
    null
  );
}

function unindexCatalogEntry(id: string): void {
  if (!id) return;
  catalogIndex.delete(`film:${id}`);
  catalogIndex.delete(`serie:${id}`);
  catalogIndex.delete(`anime:${id}`);
}

function isExplicitlyVisibleFlag(val: unknown): boolean {
  if (val === undefined || val === null || val === '') return true;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const norm = val.trim().toLowerCase();
    if (!norm) return true;
    if (['0', 'false', 'no', 'non', 'off', 'disabled', 'hidden'].includes(norm)) return false;
    if (['1', 'true', 'yes', 'oui', 'on'].includes(norm)) return true;
    const num = Number(norm);
    if (Number.isFinite(num)) return num === 1;
  }
  return true;
}

function isUpstreamItemVisible(
  raw?: Record<string, unknown> | null,
  topLevelVisible?: unknown
): boolean {
  if (!isExplicitlyVisibleFlag(topLevelVisible)) return false;
  if (!raw) return true;
  if ('visible' in raw && !isExplicitlyVisibleFlag(raw.visible)) return false;
  return true;
}

function findIndexedCatalogByTmdb(
  tmdbId: string,
  mediaType: 'film' | 'serie'
): { id: string; item_type: ItemType; titre: string } | null {
  const cleanTmdb = String(tmdbId || '').trim();
  if (!cleanTmdb) return null;
  for (const entry of catalogIndex.values()) {
    if (entry.tmdbId && String(entry.tmdbId) === cleanTmdb) {
      if (mediaType === 'film' && entry.item_type === 'film') {
        return { id: entry.id, item_type: entry.item_type, titre: entry.titre };
      }
      if (mediaType === 'serie' && entry.item_type !== 'film') {
        return { id: entry.id, item_type: entry.item_type, titre: entry.titre };
      }
    }
  }
  return null;
}

function parseKorotokoRow(r: Record<string, unknown>): IndexedCatalogEntry {
  const genre = (r.genre as string) || null;
  const categorie = String(r.categorie ?? '').toLowerCase();
  const isFilm = r.source === 'films' || r.type === 'film' || categorie === 'film';
  const itemType: ItemType = isFilm
    ? 'film'
    : categorie === 'anime' || /anim/i.test(genre ?? '')
      ? 'anime'
      : 'serie';
  const entry: IndexedCatalogEntry = {
    id: String(r.id ?? ''),
    titre: String(r.titre ?? ''),
    poster: (r.poster as string) || null,
    backdrop: (r.backdrop as string) || (r.baggio as string) || null,
    descr: ((r.description as string) || (r.descr as string) || null)?.trim() || null,
    trailer: (r.trailer as string) || null,
    genre,
    annee: r.annee ? Number(r.annee) : null,
    langue: (r.langue as string) || null,
    qualite: (r.qualite as string) || null,
    tmdbId: r.tmdbId ? String(r.tmdbId) : null,
    item_type: itemType,
    source: r.source === 'series' ? 'series' : isFilm ? 'films' : 'series',
  };
  indexCatalogEntry(entry);
  return entry;
}

async function fetchKorotokoPageRaw(
  origin: string,
  categorie: string,
  page: number,
  limit = 50
): Promise<{ pages: number; entries: IndexedCatalogEntry[] }> {
  const p = new URLSearchParams({
    tri: 'recent',
    limit: String(limit),
    page: String(page),
  });
  if (categorie) p.set('categorie', categorie);
  const catalogueEndpoint = await getCatalogueApiUrl();
  const targetUrl = buildCoreEndpointWithParams(
    catalogueEndpoint,
    origin,
    DEFAULT_CATALOGUE_API_URL,
    p
  );
  const res = await fetch(targetUrl, {
    signal: AbortSignal.timeout(9_000),
    headers: { 'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall)' },
  });
  if (!res.ok) return { pages: 1, entries: [] };
  const json = (await res.json()) as {
    pages?: number;
    data?: Array<Record<string, unknown>>;
  };
  const entries = (json.data ?? []).filter((r) => isUpstreamItemVisible(r)).map(parseKorotokoRow);
  return { pages: Math.max(1, Number(json.pages) || 1), entries };
}

async function findCatalogEntryById(
  origin: string,
  type: ItemType,
  id: string
): Promise<IndexedCatalogEntry | null> {
  const existing = getIndexedCatalogEntry(type, id);
  if (existing) return existing;

  const targetNum = Number(id);
  const categoriesToTry =
    type === 'anime' ? ['anime', 'film', 'serie'] : [type === 'film' ? 'film' : 'serie'];

  for (const cat of categoriesToTry) {
    try {
      const p1 = await fetchKorotokoPageRaw(origin, cat, 1, 50);
      const hit1 = p1.entries.find((e) => e.id === id);
      if (hit1) return hit1;

      if (!Number.isFinite(targetNum) || targetNum <= 0 || p1.pages <= 1 || p1.entries.length === 0) {
        continue;
      }

      const minPage1Id = Number(p1.entries[p1.entries.length - 1]?.id ?? 0);
      if (minPage1Id > 0 && targetNum > minPage1Id) {
        continue;
      }

      let low = 2;
      let high = p1.pages;
      let steps = 0;
      while (low <= high && steps < 12) {
        steps += 1;
        const mid = Math.floor((low + high) / 2);
        const pageData = await fetchKorotokoPageRaw(origin, cat, mid, 50);
        const hit = pageData.entries.find((e) => e.id === id);
        if (hit) return hit;
        if (pageData.entries.length === 0) break;

        const firstId = Number(pageData.entries[0]?.id ?? 0);
        const lastId = Number(pageData.entries[pageData.entries.length - 1]?.id ?? 0);
        if (firstId > 0 && targetNum > firstId) {
          high = mid - 1;
        } else if (lastId > 0 && targetNum < lastId) {
          low = mid + 1;
        } else {
          break;
        }
      }
    } catch {
      // Try next category
    }
  }
  return getIndexedCatalogEntry(type, id);
}

async function fetchUpstreamSlider(): Promise<{ items: Slide[]; live: boolean }> {
  const [origin, sliderEndpoint] = await Promise.all([getOrigin(), getSliderApiUrl()]);
  const targetUrl = resolveCoreEndpointUrl(sliderEndpoint, origin, DEFAULT_SLIDER_API_URL);
  if (!targetUrl) {
    return { items: FALLBACK_SLIDER, live: false };
  }
  const cacheKey = `slider:${targetUrl}`;
  const cached = getCached<{ items: Slide[]; live: boolean }>(cacheKey);
  if (cached) return cached;

  return coalesceUpstream(cacheKey, async () => {
    const recheck = getCached<{ items: Slide[]; live: boolean }>(cacheKey);
    if (recheck) return recheck;

    try {
      const res = await fetch(targetUrl, {
        signal: AbortSignal.timeout(9_000),
        headers: { 'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { items?: Array<Record<string, unknown>> };
      const items: Slide[] = (json.items ?? [])
        .filter((r) => isUpstreamItemVisible(r))
        .slice(0, 8)
        .map((r) => {
        const genre = (r.genre as string) || null;
        const t: ItemType = r.type === 'film' ? 'film' : /anim/i.test(genre ?? '') ? 'anime' : 'serie';
        const slide: Slide = {
          id: String(r.id ?? ''),
          titre: String(r.titre ?? ''),
          poster: (r.poster as string) || null,
          qualite: (r.qualite as string) || null,
          langue: (r.langue as string) || null,
          item_type: t,
          saison: null,
          genre,
          annee: r.annee ? Number(r.annee) : null,
          tmdbId: r.tmdbId ? String(r.tmdbId) : null,
          descr: (r.descr as string) || (r.description as string) || null,
          backdrop: (r.backdrop as string) || (r.baggio as string) || null,
          trailer: (r.trailer as string) || null,
        };
        indexCatalogEntry({
          id: slide.id,
          titre: slide.titre,
          poster: slide.poster ?? null,
          backdrop: slide.backdrop ?? null,
          descr: slide.descr ?? null,
          trailer: slide.trailer ?? null,
          genre: slide.genre ?? null,
          annee: slide.annee ?? null,
          langue: slide.langue ?? null,
          qualite: slide.qualite ?? null,
          tmdbId: slide.tmdbId ?? null,
          item_type: t,
          source: t === 'film' ? 'films' : 'series',
        });
        return slide;
      });
      if (items.length > 0) {
        return setCached(cacheKey, { items, live: true }, 120_000, 600_000);
      }
    } catch {
      // Fallback
    }
    return getStaleCached<{ items: Slide[]; live: boolean }>(cacheKey) ?? { items: FALLBACK_SLIDER, live: false };
  });
}

function buildKorotokoParams(f: CatalogueFilters): URLSearchParams {
  const sortMode = f.q ? 'pertinence' : f.sort === 'pertinence' ? 'pertinence' : 'recent';
  const p = new URLSearchParams({
    tri: sortMode,
    limit: '24',
    page: String(Math.max(1, f.page)),
  });
  if (f.q) p.set('titre', f.q);
  if (f.type === 'film' || f.type === 'serie' || f.type === 'anime') {
    p.set('categorie', f.type);
  }
  if (f.genre) p.set('genre', f.genre);
  if (/^\d{4}$/.test(f.year)) p.set('annee', f.year);
  return p;
}

async function fetchUpstreamCatalogue(filters: CatalogueFilters): Promise<CataloguePage> {
  const [origin, catalogueEndpoint] = await Promise.all([getOrigin(), getCatalogueApiUrl()]);
  const params = buildKorotokoParams(filters);
  const targetUrl = buildCoreEndpointWithParams(
    catalogueEndpoint,
    origin,
    DEFAULT_CATALOGUE_API_URL,
    params
  );
  if (!targetUrl) {
    return {
      total: FALLBACK_ITEMS.length,
      page: filters.page,
      pages: 1,
      approximatif: false,
      upstreamStatus: 'fallback',
      items: FALLBACK_ITEMS,
    };
  }
  const cacheKey = `cat:${targetUrl}:${filters.lang}:${filters.sort}`;
  const cached = getCached<CataloguePage>(cacheKey);
  if (cached) return cached;

  return coalesceUpstream(cacheKey, async () => {
    const recheck = getCached<CataloguePage>(cacheKey);
    if (recheck) return recheck;

    try {
      const res = await fetch(targetUrl, {
        signal: AbortSignal.timeout(10_000),
        headers: { 'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall)' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as {
        total?: number;
        page?: number;
        pages?: number;
        approximatif?: boolean;
        data?: Array<Record<string, unknown>>;
      };
      let items: Item[] = (json.data ?? [])
        .filter((r) => isUpstreamItemVisible(r))
        .map((r) => {
          const entry = parseKorotokoRow(r);
        return {
          id: entry.id,
          titre: entry.titre,
          poster: entry.poster,
          qualite: entry.qualite,
          langue: entry.langue,
          item_type: entry.item_type,
          saison: null,
          genre: entry.genre,
          annee: entry.annee,
          tmdbId: entry.tmdbId,
        };
      });

      if (filters.lang === 'vf') {
        items = items.filter((i) => /french|vf/i.test(i.langue ?? ''));
      } else if (filters.lang === 'vostfr') {
        items = items.filter((i) => /vostfr/i.test(i.langue ?? ''));
      }

      if (filters.sort === 'annee_desc') {
        items = [...items].sort((a, b) => (b.annee ?? 0) - (a.annee ?? 0));
      }

      const pageData: CataloguePage = {
        total: json.total ?? items.length,
        page: json.page ?? filters.page,
        pages: Math.max(1, json.pages ?? 1),
        approximatif: Boolean(json.approximatif),
        upstreamStatus: 'live',
        items,
      };
      return setCached(cacheKey, pageData, 90_000, 450_000);
    } catch (err) {
      const stale = getStaleCached<CataloguePage>(cacheKey);
      if (stale) return stale;

      recordErrorLog({
        level: 'warn',
        source: 'upstream',
        message: 'Échec de récupération du catalogue upstream (bascule fallback)',
        route: '/api/catalogue',
        context: { q: filters.q, type: filters.type, page: filters.page },
        err,
      });
      const qLower = filters.q.toLowerCase();
      let filtered = FALLBACK_ITEMS.filter((it) => {
        if (qLower && !it.titre.toLowerCase().includes(qLower)) return false;
        if (filters.type !== 'all' && it.item_type !== filters.type) return false;
        if (
          filters.genre &&
          !(it.genre ?? '')
            .split(',')
            .map((g) => g.trim().toLowerCase())
            .includes(filters.genre.toLowerCase())
        ) {
          return false;
        }
        if (filters.year && String(it.annee ?? '') !== filters.year) return false;
        if (filters.lang === 'vf' && !/french|vf/i.test(it.langue ?? '')) return false;
        if (filters.lang === 'vostfr' && !/vostfr/i.test(it.langue ?? '')) return false;
        return true;
      });
      if (filters.sort === 'annee_desc') {
        filtered = [...filtered].sort((a, b) => (b.annee ?? 0) - (a.annee ?? 0));
      }
      return {
        total: filtered.length,
        page: 1,
        pages: 1,
        approximatif: false,
        upstreamStatus: 'fallback',
        items: filtered,
      };
    }
  });
}

async function fetchUpstreamGenres(): Promise<string[]> {
  const apiKey = (await getTmdbApiKey()).trim();
  if (!apiKey) {
    return FALLBACK_GENRES;
  }

  const cacheKey = `tmdb-genres:fr-FR:${apiKey.slice(0, 6)}`;
  const cached = getCached<string[]>(cacheKey);
  if (cached && cached.length > 0) return cached;

  return coalesceUpstream(cacheKey, async () => {
    const recheck = getCached<string[]>(cacheKey);
    if (recheck && recheck.length > 0) return recheck;

    try {
      const [movieRes, tvRes] = await Promise.all([
        fetch(
          `https://api.themoviedb.org/3/genre/movie/list?language=fr-FR&api_key=${encodeURIComponent(apiKey)}`,
          {
            signal: AbortSignal.timeout(7_000),
            headers: { accept: 'application/json' },
          }
        ),
        fetch(
          `https://api.themoviedb.org/3/genre/tv/list?language=fr-FR&api_key=${encodeURIComponent(apiKey)}`,
          {
            signal: AbortSignal.timeout(7_000),
            headers: { accept: 'application/json' },
          }
        ),
      ]);

      const merged = new Set<string>();
      if (movieRes.ok) {
        const movieJson = (await movieRes.json()) as { genres?: Array<{ id: number; name?: string }> };
        for (const g of movieJson.genres ?? []) {
          const name = String(g.name ?? '').trim();
          if (name) merged.add(name);
        }
      }
      if (tvRes.ok) {
        const tvJson = (await tvRes.json()) as { genres?: Array<{ id: number; name?: string }> };
        for (const g of tvJson.genres ?? []) {
          const name = String(g.name ?? '').trim();
          if (name) merged.add(name);
        }
      }

      const sorted = [...merged].sort((a, b) => a.localeCompare(b, 'fr'));
      if (sorted.length > 0) {
        return setCached(cacheKey, sorted, 6 * 3_600_000, 24 * 3_600_000);
      }
    } catch (err) {
      const stale = getStaleCached<string[]>(cacheKey);
      if (stale && stale.length > 0) return stale;

      recordErrorLog({
        level: 'warn',
        source: 'upstream',
        message: 'Échec de récupération des genres TMDB (bascule fallback)',
        route: '/api/catalogue/genres',
        err,
      });
    }
    return FALLBACK_GENRES;
  });
}

interface RawUpstreamDetailJson {
  success?: boolean;
  visible?: unknown;
  item?: Record<string, unknown> | null;
  cast?: Array<Record<string, unknown>>;
  related?: Array<Record<string, unknown>>;
  players?: Array<Record<string, unknown>>;
  episodes?: Array<Record<string, unknown>>;
}

function parseUpstreamProviderPlayers(rawPlayers: unknown): ProviderDownloadLink[] {
  if (!Array.isArray(rawPlayers)) return [];
  const out: ProviderDownloadLink[] = [];
  const seen = new Set<string>();
  for (const raw of rawPlayers) {
    if (out.length >= 30) break;
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const safeLink = sanitizeExternalDownloadUrl(obj.link ?? obj.url);
    if (!safeLink) continue;

    let provider =
      typeof obj.provider === 'string'
        ? obj.provider.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 64)
        : '';
    if (!provider) {
      try {
        provider = new URL(safeLink).hostname.replace(/^www\./i, '').slice(0, 64);
      } catch {
        provider = 'Lecteur';
      }
    }

    const lang =
      typeof obj.lang === 'string'
        ? obj.lang.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 64)
        : '';

    const key = `${provider.toLowerCase()}::${safeLink}`;
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      provider,
      ...(lang ? { lang } : {}),
      link: safeLink,
    });
  }
  return out;
}

async function queryDetailsApi(
  origin: string,
  lookupId: string,
  endpointType: 'film' | 'serie',
  detailEndpointOverride?: string
): Promise<{ responded: boolean; status: number; json: RawUpstreamDetailJson | null }> {
  const detailEndpoint = detailEndpointOverride ?? (await getDetailApiUrl());
  const targetUrl = buildCoreEndpointWithParams(
    detailEndpoint,
    origin,
    DEFAULT_DETAIL_API_URL,
    new URLSearchParams({ id: lookupId, type: endpointType })
  );
  if (!targetUrl) {
    return { responded: false, status: 503, json: null };
  }
  const res = await fetch(targetUrl, {
    signal: AbortSignal.timeout(10_000),
    headers: { 'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall)' },
  });
  if (res.status >= 500) {
    throw new Error(`HTTP ${res.status}`);
  }
  if (!res.ok) {
    return { responded: true, status: res.status, json: null };
  }
  const json = (await res.json().catch(() => null)) as RawUpstreamDetailJson | null;
  return { responded: true, status: res.status, json };
}

async function fetchUpstreamDetail(
  type: ItemType,
  id: string
): Promise<{
  item: DetailItem | null;
  cast: CastMember[];
  related: Item[];
  episodes: Episode[];
  providerDownloads: ProviderDownloadLink[];
  live: boolean;
}> {
  const [origin, detailEndpoint] = await Promise.all([getOrigin(), getDetailApiUrl()]);
  const resolvedDetailBase = resolveCoreEndpointUrl(detailEndpoint, origin, DEFAULT_DETAIL_API_URL);
  if (!resolvedDetailBase) {
    return { ...buildFallbackDetail(type, id), providerDownloads: [], live: false };
  }
  const cacheKey = `detail:v4:${resolvedDetailBase}:${type}:${id}`;
  const cached = getCached<{
    item: DetailItem | null;
    cast: CastMember[];
    related: Item[];
    episodes: Episode[];
    providerDownloads: ProviderDownloadLink[];
    live: boolean;
  }>(cacheKey);
  if (cached) return cached;

  return coalesceUpstream(cacheKey, async () => {
    const recheck = getCached<{
      item: DetailItem | null;
      cast: CastMember[];
      related: Item[];
      episodes: Episode[];
      providerDownloads: ProviderDownloadLink[];
      live: boolean;
    }>(cacheKey);
    if (recheck) return recheck;

    let usedEndpointType: 'film' | 'serie' = type === 'film' ? 'film' : 'serie';

    try {
      const primaryResp = await queryDetailsApi(origin, id, usedEndpointType, detailEndpoint);
      let json = primaryResp.json;
      let respondedCleanly = primaryResp.responded;

      if ((!json?.item || String(json.item.id ?? '') !== id) && type === 'anime') {
        const filmResp = await queryDetailsApi(origin, id, 'film', detailEndpoint);
        if (filmResp.json?.item && String(filmResp.json.item.id ?? '') === id) {
          json = filmResp.json;
          usedEndpointType = 'film';
          respondedCleanly = filmResp.responded;
        } else {
          respondedCleanly = respondedCleanly && filmResp.responded;
        }
      }

      // When upstream responds cleanly with explicit visible != 1 or success === false or empty item,
      // treat the item as disabled/unavailable in upstream admin — do NOT resurrect from stale index.
      if (json?.success === false || (json && 'visible' in json && !isExplicitlyVisibleFlag(json.visible))) {
        unindexCatalogEntry(id);
        return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
      }

      if (respondedCleanly && !json?.item) {
        unindexCatalogEntry(id);
        return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
      }

      let matchedByExactId = Boolean(json?.item && String(json.item.id ?? '') === id);
      if (matchedByExactId && !isUpstreamItemVisible(json?.item ?? null, json?.visible)) {
        unindexCatalogEntry(id);
        return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
      }

      let indexedFallback: IndexedCatalogEntry | null = null;

      // Upstream details_api.php queries tmdbId BEFORE id; if another title's tmdbId matches our requested id,
      // recover the true catalog entry by its exact id instead of returning the collided title.
      if (!matchedByExactId && json?.item) {
        indexedFallback = await findCatalogEntryById(origin, type, id);
        if (indexedFallback) {
          usedEndpointType = indexedFallback.source === 'films' ? 'film' : 'serie';
          if (indexedFallback.tmdbId) {
            const viaTmdbResp = await queryDetailsApi(
              origin,
              indexedFallback.tmdbId,
              usedEndpointType,
              detailEndpoint
            );
            const viaTmdb = viaTmdbResp.json;
            if (
              viaTmdb?.success === false ||
              (viaTmdb && 'visible' in viaTmdb && !isExplicitlyVisibleFlag(viaTmdb.visible))
            ) {
              unindexCatalogEntry(id);
              return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
            }
            if (viaTmdb?.item && String(viaTmdb.item.id ?? '') === id) {
              if (!isUpstreamItemVisible(viaTmdb.item, viaTmdb.visible)) {
                unindexCatalogEntry(id);
                return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
              }
              json = viaTmdb;
              matchedByExactId = true;
            } else if (
              viaTmdb?.item &&
              String(viaTmdb.item.tmdbId ?? '') === String(indexedFallback.tmdbId)
            ) {
              if (!isUpstreamItemVisible(viaTmdb.item, viaTmdb.visible)) {
                unindexCatalogEntry(id);
                return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
              }
              // Two catalog items share the same tmdbId: keep metadata from indexedFallback and cast/episodes from viaTmdb
              json = viaTmdb;
            }
          }
        }
      }

      if (!matchedByExactId && !indexedFallback) {
        unindexCatalogEntry(id);
        return { item: null, cast: [], related: [], episodes: [], providerDownloads: [], live: true };
      }

      const raw = matchedByExactId ? json?.item : undefined;
      const genre = (raw?.genre as string) || indexedFallback?.genre || null;
      const resolvedType: ItemType = indexedFallback
        ? indexedFallback.item_type
        : usedEndpointType === 'film' || raw?.type === 'film'
          ? 'film'
          : type === 'anime' || raw?.type === 'anime' || /anim/i.test(genre ?? '')
            ? 'anime'
            : 'serie';
      const synopsis =
        ((raw?.descr as string) ||
          (raw?.description as string) ||
          indexedFallback?.descr ||
          null)?.trim() || null;

      const item: DetailItem = {
        id: String(id),
        titre: matchedByExactId
          ? String(raw?.titre ?? indexedFallback?.titre ?? '')
          : String(indexedFallback?.titre ?? ''),
        descr: synopsis,
        qualite: (matchedByExactId ? (raw?.qualite as string) : indexedFallback?.qualite) || null,
        langue: (matchedByExactId ? (raw?.langue as string) : indexedFallback?.langue) || null,
        type: resolvedType,
        tmdbId:
          (matchedByExactId && raw?.tmdbId ? String(raw.tmdbId) : indexedFallback?.tmdbId) || null,
        poster:
          (matchedByExactId ? (raw?.poster as string) : null) || indexedFallback?.poster || null,
        trailer:
          (matchedByExactId ? (raw?.trailer as string) : null) || indexedFallback?.trailer || null,
        backdrop:
          (matchedByExactId ? ((raw?.backdrop as string) || (raw?.baggio as string)) : null) ||
          indexedFallback?.backdrop ||
          null,
        genre,
        annee:
          matchedByExactId && raw?.annee
            ? Number(raw.annee)
            : indexedFallback?.annee ?? null,
        saison: (raw?.saison as string | number | null) ?? null,
        pays:
          matchedByExactId && typeof raw?.pays === 'string' && raw.pays.trim()
            ? raw.pays.trim()
            : null,
      };

      const allowExtrasFromJson = Boolean(
        json?.item &&
          (String(json.item.id ?? '') === id ||
            (indexedFallback?.tmdbId &&
              String(json.item.tmdbId ?? '') === String(indexedFallback.tmdbId)))
      );

      const cast: CastMember[] = allowExtrasFromJson
        ? (json?.cast ?? []).slice(0, 18).map((c) => ({
            nom: String(c.nom ?? ''),
            photo: (c.photo as string) || null,
            role: (c.role as string) || null,
          }))
        : [];

      const related: Item[] = allowExtrasFromJson
        ? (json?.related ?? []).slice(0, 12).map((r) => {
            const relItem: Item = {
              id: String(r.id ?? ''),
              titre: String(r.titre ?? ''),
              poster: (r.poster as string) || null,
              qualite: null,
              langue: null,
              item_type: resolvedType,
              saison: null,
              annee: r.annee ? Number(r.annee) : null,
              tmdbId: r.tmdbId ? String(r.tmdbId) : null,
            };
            indexCatalogEntry({
              id: relItem.id,
              titre: relItem.titre,
              poster: relItem.poster,
              backdrop: null,
              descr: null,
              trailer: null,
              genre: null,
              annee: relItem.annee ?? null,
              langue: null,
              qualite: null,
              tmdbId: relItem.tmdbId ?? null,
              item_type: resolvedType,
              source: resolvedType === 'film' ? 'films' : 'series',
            });
            return relItem;
          })
        : [];

      const episodes: Episode[] = allowExtrasFromJson
        ? (json?.episodes ?? []).map((e, idx) => {
            const epProviders = parseUpstreamProviderPlayers(e.players);
            const epIdNum = Number(e.episode_id);
            return {
              saison: Number(e.saison) || 1,
              episode: Number(e.episode) || idx + 1,
              ...(Number.isInteger(epIdNum) && epIdNum > 0 ? { episodeId: epIdNum } : {}),
              titre: (e.titre as string) || `Épisode ${Number(e.episode) || idx + 1}`,
              url: (e.url as string) || null,
              ...(epProviders.length > 0 ? { providerDownloads: epProviders } : {}),
            };
          })
        : [];

      const providerDownloads: ProviderDownloadLink[] = allowExtrasFromJson
        ? parseUpstreamProviderPlayers(json?.players)
        : [];

      const result = { item, cast, related, episodes, providerDownloads, live: true };
      return setCached(cacheKey, result, 180_000, 900_000);
    } catch (err) {
      const stale = getStaleCached<{
        item: DetailItem | null;
        cast: CastMember[];
        related: Item[];
        episodes: Episode[];
        providerDownloads: ProviderDownloadLink[];
        live: boolean;
      }>(cacheKey);
      if (stale) return stale;

      recordErrorLog({
        level: 'warn',
        source: 'upstream',
        message: `Échec de récupération fiche détail (${type}/${id})`,
        route: `/api/details/${type}/${id}`,
        err,
      });
      const fb = buildFallbackDetail(type, id);
      return { ...fb, providerDownloads: [], live: false };
    }
  });
}

const clientErrorRateMap = new Map<string, { count: number; resetAt: number }>();

function allowClientErrorReport(ip: string): boolean {
  const now = Date.now();
  const entry = clientErrorRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    clientErrorRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= 30) return false;
  entry.count += 1;
  return true;
}

export async function createApiApp(): Promise<express.Express> {
  registerCacheAdapter({
    key: 'catalog',
    label: 'Catalogue, Détails & Téléchargements',
    description: 'Réponses en mémoire du catalogue, fiches films/séries, slider hero et liens protégés.',
    getCount: () => upstreamCache.size + getFilmDownloadsCacheSize(),
    clear: () => {
      upstreamCache.clear();
      clearFilmDownloadsCache();
    },
  });
  registerCacheAdapter({
    key: 'tv',
    label: 'TV en direct (IPTV / M3U)',
    description: 'Playlist agrégée des chaînes TV, pays, catégories et flux associés.',
    getCount: () => getTvCacheSize(),
    clear: () => {
      clearTvCache();
    },
  });
  registerCacheAdapter({
    key: 'custom_apis',
    label: 'Pinoy & APIs personnalisées',
    description: 'Facettes, listes et fiches des modules API personnalisés et Pinoy.',
    getCount: () => getPinoyCacheSize() + getCustomApiCacheSize(),
    clear: () => {
      clearPinoyCache();
      clearCustomApiCache();
    },
  });
  registerCacheAdapter({
    key: 'tmdb_home',
    label: 'TMDB & Sections Accueil',
    description: 'Données enrichies TMDB (pays, casting, notes) et sections dynamiques de la page d’accueil.',
    getCount: () => getTmdbCacheSize() + getHomeSectionApiCacheSize(),
    clear: () => {
      clearTmdbCache();
      clearHomeSectionApiCache();
    },
  });
  registerCacheAdapter({
    key: 'supabase',
    label: 'Profils & Classements Cloud',
    description: 'Cache court terme des profils, classements, commentaires et vue administrateur.',
    getCount: () => getSbCacheSize(),
    clear: () => {
      clearAllSbCaches();
    },
  });

  setActiveMembersCountProvider(() => {
    const dirCount = countActiveDirectoryUsers();
    if (isSupabaseEnabled()) {
      return dirCount;
    }
    const activeLocal = db.users.filter((u) => !isUserBanned(u.id)).length;
    return Math.max(activeLocal, dirCount);
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Express 4 does not catch rejected promises returned by async handlers;
  // automatically forward async rejections to Express error middleware so no request ever drops -> HTTP 520.
  const wrapExpressArg = (arg: unknown): unknown => {
    if (Array.isArray(arg)) return arg.map(wrapExpressArg);
    if (typeof arg !== 'function') return arg;
    const fn = arg as ((...args: unknown[]) => unknown) & {
      handle?: unknown;
      stack?: unknown;
    };
    if (typeof fn.handle === 'function' || Array.isArray(fn.stack)) {
      return arg;
    }
    if (fn.length === 4) {
      return function wrappedErrorMiddleware(
        this: unknown,
        err: unknown,
        req: express.Request,
        res: express.Response,
        next: express.NextFunction
      ) {
        try {
          const out = fn.call(this, err, req, res, next);
          if (out && typeof (out as Promise<unknown>).then === 'function') {
            (out as Promise<unknown>).catch(next);
          }
          return out;
        } catch (syncErr) {
          next(syncErr);
          return undefined;
        }
      };
    }
    return function wrappedHandler(
      this: unknown,
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) {
      try {
        const out = fn.call(this, req, res, next);
        if (out && typeof (out as Promise<unknown>).then === 'function') {
          (out as Promise<unknown>).catch(next);
        }
        return out;
      } catch (syncErr) {
        next(syncErr);
        return undefined;
      }
    };
  };

  for (const method of ['use', 'get', 'post', 'put', 'patch', 'delete', 'all'] as const) {
    const orig = (app[method] as (...args: unknown[]) => unknown).bind(app);
    (app as unknown as Record<string, (...args: unknown[]) => unknown>)[method] = (
      ...args: unknown[]
    ) => {
      if (method === 'get' && args.length === 1 && typeof args[0] === 'string') {
        return orig(...args);
      }
      return orig(...args.map(wrapExpressArg));
    };
  }

  app.use(securityHeadersMiddleware);
  app.use(compression({ threshold: 1024 }));
  app.use('/api', antiBotAndRateLimitMiddleware);

  app.get('/api/health', (_req, res) => {
    const sbSummary = getRuntimeSupabaseSummary();
    res.json({
      ok: true,
      db: 'sqlite',
      apiFirst: true,
      supabase: {
        enabled: sbSummary.enabled,
        status: sbSummary.circuit.status,
      },
      timestamp: new Date().toISOString(),
    });
  });

  // CryptoGate webhook MUST read raw request body before express.json() for HMAC-SHA256 verification
  app.post(
    '/api/webhooks/crypto-gate',
    express.raw({ type: '*/*', limit: '256kb' }),
    (req, res) => {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {});
      const sigHeader = String(
        req.headers['x-webhook-signature'] ||
          req.headers['x-cryptogate-signature'] ||
          req.headers['x-signature'] ||
          req.headers['x-hub-signature-256'] ||
          ''
      );
      const outcome = verifyAndProcessCryptoGateWebhook({ rawBody, signatureHeader: sigHeader });
      res.status(outcome.status).json({ ok: outcome.ok, message: outcome.message });
    }
  );

  // CryptoPayr webhook MUST read raw request body before express.json() for HMAC-SHA256 verification
  app.post(
    '/api/webhooks/cryptopayr',
    express.raw({ type: '*/*', limit: '256kb' }),
    (req, res) => {
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : JSON.stringify(req.body ?? {});
      const sigHeader = String(
        req.headers['x-cryptopayr-signature'] ||
          req.headers['x-webhook-signature'] ||
          req.headers['x-signature'] ||
          req.headers['x-hub-signature-256'] ||
          ''
      );
      const outcome = verifyAndProcessCryptoPayrWebhook({ rawBody, signatureHeader: sigHeader });
      res.status(outcome.status).json({ ok: outcome.ok, message: outcome.message });
    }
  );

  app.use(express.json({ limit: '4mb' }));
  app.use('/api', csrfOriginCheckMiddleware);
  app.use('/api', payloadSanitizerMiddleware);

  app.use('/api', (req, res, next) => {
    res.on('finish', () => {
      if (res.statusCode >= 500 && !res.locals.errorLogged) {
        recordErrorLog({
          level: 'error',
          source: 'api',
          message: `Réponse HTTP ${res.statusCode} sur ${req.method} ${req.originalUrl}`,
          route: req.originalUrl,
          method: req.method,
          statusCode: res.statusCode,
          userAgent: String(req.headers['user-agent'] ?? ''),
        });
      }
    });
    next();
  });

  app.post('/api/client-errors', async (req, res) => {
    const ip = req.ip || 'unknown';
    if (!allowClientErrorReport(ip)) {
      res.status(429).json({ ok: false });
      return;
    }
    const message = String(req.body?.message ?? '').trim();
    if (!message) {
      res.status(400).json({ error: 'Message d’erreur manquant.' });
      return;
    }
    const auth = await resolveAuth(req).catch(() => null);
    const entry = recordErrorLog({
      level: req.body?.level === 'fatal' || req.body?.level === 'warn' ? req.body.level : 'error',
      source: 'client',
      message,
      stack: typeof req.body?.stack === 'string' ? req.body.stack : null,
      route: typeof req.body?.route === 'string' ? req.body.route : null,
      userId: auth?.user.id ?? null,
      userAgent: String(req.headers['user-agent'] ?? ''),
      context:
        req.body?.context && typeof req.body.context === 'object'
          ? (req.body.context as Record<string, unknown>)
          : null,
    });
    res.json({ ok: true, id: entry.id });
  });

  app.get('/api/admin/logs', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json(
      listErrorLogs({
        level: typeof req.query.level === 'string' ? req.query.level : undefined,
        source: typeof req.query.source === 'string' ? req.query.source : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
      })
    );
  });

  app.delete('/api/admin/logs', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const deleted = clearErrorLogs();
    res.json({ ok: true, deleted });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // AUTH ROUTES (Online Supabase when configured, local store otherwise)
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/auth/me', async (req, res) => {
    const auth = await resolveAuth(req);
    res.json({
      user: auth?.user ?? null,
      backend: isSupabaseEnabled() ? 'supabase' : 'local',
    });
  });

  app.get('/api/auth/captcha', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(createCaptchaChallenge(getClientIp(req)));
  });

  app.post('/api/auth/login', async (req, res) => {
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ error: 'Validation du formulaire échouée.' });
      return;
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const clientIp = getClientIp(req);

    const lockState = checkLoginLockout(email, clientIp);
    if (lockState.locked) {
      const mins = Math.max(1, Math.ceil(lockState.retryAfterSeconds / 60));
      res.setHeader('Retry-After', String(lockState.retryAfterSeconds));
      res.status(429).json({
        error: `Compte temporairement verrouillé après 3 tentatives échouées. Réessayez dans ${mins} minute${mins > 1 ? 's' : ''}.`,
        locked: true,
        remainingAttempts: 0,
        retryAfterSeconds: lockState.retryAfterSeconds,
      });
      return;
    }

    const captchaCheck = verifyCaptchaChallenge({
      captchaToken: req.body?.captchaToken,
      captchaAnswer: req.body?.captchaAnswer,
      ip: clientIp,
    });
    if (!captchaCheck.ok) {
      res.status(400).json({ error: captchaCheck.error || 'Code CAPTCHA invalide.' });
      return;
    }

    const handleFailedCredentials = (baseMessage: string) => {
      const nextLock = recordLoginFailure(email, clientIp);
      if (nextLock.locked) {
        recordErrorLog({
          level: 'warn',
          source: 'security',
          message: `Verrouillage connexion 15 min après 3 échecs (${email || 'email vide'})`,
          route: req.originalUrl,
          method: req.method,
          statusCode: 429,
          userAgent: String(req.headers['user-agent'] ?? ''),
        });
        res.setHeader('Retry-After', String(nextLock.retryAfterSeconds));
        res.status(429).json({
          error:
            'Trop de tentatives incorrectes (3/3). Connexion bloquée pendant 15 minutes pour protéger votre compte.',
          locked: true,
          remainingAttempts: 0,
          retryAfterSeconds: nextLock.retryAfterSeconds,
        });
        return;
      }
      res.status(401).json({
        error: `${baseMessage} (${nextLock.remainingAttempts} tentative${nextLock.remainingAttempts > 1 ? 's' : ''} restante${nextLock.remainingAttempts > 1 ? 's' : ''} avant verrouillage).`,
        locked: false,
        remainingAttempts: nextLock.remainingAttempts,
      });
    };

    if (!email || !password) {
      handleFailedCredentials('Veuillez saisir votre email et votre mot de passe.');
      return;
    }

    if (isSupabaseEnabled()) {
      try {
        const sb = createAnonClient();
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error || !data.session) {
          handleFailedCredentials(error?.message || 'Identifiants incorrects.');
          return;
        }
        const accessToken = data.session.access_token;
        const resolved = await sbResolveUser(accessToken);
        if (!resolved) {
          res.status(401).json({ error: 'Impossible de charger votre profil Supabase.' });
          return;
        }
        const ban = getUserBanInfo(resolved.user.id);
        if (ban) {
          res.clearCookie('tapenaka_session', { path: '/' });
          res.status(403).json({
            error: ban.reason
              ? `Votre compte a été suspendu par un administrateur (${ban.reason}).`
              : 'Votre compte a été suspendu par un administrateur.',
          });
          return;
        }
        clearLoginFailures(email, clientIp);
        const enriched = enrichUserProfile(resolved.user);
        const persistent = createPersistentSession({
          userId: resolved.user.id,
          provider: 'supabase',
          sbAccessToken: accessToken,
          sbRefreshToken: data.session.refresh_token || null,
          sbExpiresAtMs: decodeJwtExpiryMs(accessToken) ?? Date.now() + 3_600_000,
          userSnapshot: enriched,
        });
        res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(req));
        res.json({ token: persistent.token, user: enriched });
        return;
      } catch {
        res.status(503).json({
          error:
            'Le service d’authentification Supabase est momentanément indisponible. Réessayez dans quelques instants ou basculez en mode local dans l’administration.',
        });
        return;
      }
    }

    const user = db.users.find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPasswordHash(password, user.passwordHash)) {
      handleFailedCredentials('Identifiants incorrects.');
      return;
    }
    const ban = getUserBanInfo(user.id);
    if (ban) {
      res.status(403).json({
        error: ban.reason
          ? `Votre compte a été suspendu par un administrateur (${ban.reason}).`
          : 'Votre compte a été suspendu par un administrateur.',
      });
      return;
    }
    if (user.emailVerified === false) {
      res.status(403).json({
        error: 'Veuillez confirmer votre adresse email via le code à 6 chiffres reçu avant de vous connecter.',
      });
      return;
    }
    clearLoginFailures(email, clientIp);
    const enriched = enrichUserProfile({
      id: user.id,
      email: user.email,
      username: user.username,
      avatar: user.avatar,
      role: user.role,
      createdAt: user.createdAt,
    });
    const persistent = createPersistentSession({
      userId: user.id,
      provider: 'local',
      userSnapshot: enriched,
    });
    db.sessions.push({ token: persistent.token, userId: user.id, createdAt: persistent.createdAt });
    saveDb(db);
    res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(req));
    res.json({
      token: persistent.token,
      user: enriched,
    });
  });

  app.post('/api/auth/demo-login', (req, res) => {
    if (!isSetupCompleted() || db.users.length === 0 || getRuntimeMode() === 'production') {
      res
        .status(403)
        .json({ error: 'Connexion de démonstration désactivée.' });
      return;
    }
    if (isSupabaseEnabled()) {
      res
        .status(400)
        .json({ error: 'Mode Supabase en ligne actif : connectez-vous avec votre compte Supabase.' });
      return;
    }
    const role = req.body?.role === 'admin' ? 'admin' : 'member';
    const user =
      role === 'admin'
        ? db.users.find((u) => u.role === 'admin') ?? db.users[0]
        : db.users.find((u) => u.role === 'member') ?? db.users[1] ?? db.users[0];
    if (!user) {
      res.status(404).json({ error: 'Compte de démonstration introuvable.' });
      return;
    }
    const enriched = enrichUserProfile({
      id: user.id,
      email: user.email,
      username: user.username,
      avatar: user.avatar,
      role: user.role,
      createdAt: user.createdAt,
    });
    const persistent = createPersistentSession({
      userId: user.id,
      provider: 'local',
      userSnapshot: enriched,
    });
    db.sessions.push({ token: persistent.token, userId: user.id, createdAt: persistent.createdAt });
    saveDb(db);
    res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(req));
    res.json({
      token: persistent.token,
      user: enriched,
    });
  });

  app.get('/api/auth/check-username', async (req, res) => {
    const raw = String(req.query?.username ?? '');
    const check = validateUsernameFormat(raw);
    if (!check.valid) {
      res.json({ available: false, error: check.error });
      return;
    }
    const taken = await isUsernameTaken(check.clean);
    res.json({
      available: !taken,
      ...(taken ? { error: 'Ce pseudo est déjà utilisé.' } : {}),
    });
  });

  async function finalizeAccountCreation(params: {
    email: string;
    password: string;
    username: string;
    promoCode?: string;
    appOrigin: string;
    verifiedByCode: boolean;
    req: express.Request;
    res: express.Response;
  }): Promise<boolean> {
    const { email, password, username, promoCode, appOrigin, verifiedByCode, res } = params;

    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      const sb = createAnonClient();

      if (verifiedByCode && adminSb) {
        const { data: created, error: createErr } = await adminSb.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            username,
            full_name: username,
            display_name: username,
          },
        });
        if (createErr) {
          const mapped = mapSupabaseSignupError(createErr.message);
          res.status(mapped.status).json({ error: mapped.message });
          return false;
        }
        const createdId = created.user?.id;
        let promoActivated: { code: string; planName: string } | null = null;
        if (createdId) {
          registerUserDirectoryEntry(createdId, email, username);
          // Ensure profile row has username & contact_email cleanly synced
          try {
            await adminSb
              .from('profiles')
              .upsert(
                { id: createdId, username, full_name: username, contact_email: email },
                { onConflict: 'id' }
              );
          } catch {
            // Non-fatal if trigger already handled or schema differs
          }
          if (promoCode) {
            const promoRes = redeemPromoCodeForUser({
              code: promoCode,
              userId: createdId,
              email,
              username,
              appUrl: appOrigin,
            });
            if (promoRes.ok && promoRes.code && promoRes.planName) {
              promoActivated = { code: promoRes.code, planName: promoRes.planName };
            }
          }
        }

        const { data: signInData, error: signInErr } = await sb.auth.signInWithPassword({
          email,
          password,
        });
        if (signInErr || !signInData.session) {
          res.status(400).json({
            error:
              signInErr?.message ||
              'Compte créé mais connexion automatique impossible. Essayez de vous connecter.',
          });
          return false;
        }

        if (isSmtpReady()) {
          void sendWelcomeEmail({ to: email, username, appUrl: appOrigin });
        }

        const accessToken = signInData.session.access_token;
        const resolved = await sbResolveUser(accessToken);
        const enriched = resolved?.user ? enrichUserProfile(resolved.user) : null;
        if (resolved?.user) {
          const persistent = createPersistentSession({
            userId: resolved.user.id,
            provider: 'supabase',
            sbAccessToken: accessToken,
            sbRefreshToken: signInData.session.refresh_token || null,
            sbExpiresAtMs: decodeJwtExpiryMs(accessToken) ?? Date.now() + 3_600_000,
            userSnapshot: enriched,
          });
          res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(params.req));
          res.json({
            token: persistent.token,
            user: enriched,
            ...(promoActivated ? { promoActivated } : {}),
          });
          return true;
        }
        res.cookie('tapenaka_session', accessToken, getSessionCookieOptions(params.req));
        res.json({
          token: accessToken,
          user: null,
          ...(promoActivated ? { promoActivated } : {}),
        });
        return true;
      }

      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
          data: {
            username,
            full_name: username,
            display_name: username,
          },
          ...(appOrigin ? { emailRedirectTo: `${appOrigin}/auth` } : {}),
        },
      });
      if (error) {
        const mapped = mapSupabaseSignupError(error.message);
        res.status(mapped.status).json({ error: mapped.message });
        return false;
      }
      if (data.user?.id) {
        registerUserDirectoryEntry(data.user.id, email, username);
        if (adminSb) {
          try {
            await adminSb
              .from('profiles')
              .upsert(
                { id: data.user.id, username, full_name: username, contact_email: email },
                { onConflict: 'id' }
              );
          } catch {
            // Non-fatal
          }
        }
      }
      if (!data.session) {
        res.json({
          token: '',
          user: null,
          requiresConfirmation: true,
          message:
            'Compte créé. Consultez votre boîte mail pour confirmer votre inscription avant de vous connecter.',
        });
        return true;
      }
      let promoActivated: { code: string; planName: string } | null = null;
      if (promoCode && data.user?.id && (verifiedByCode || !isSmtpReady())) {
        const promoRes = redeemPromoCodeForUser({
          code: promoCode,
          userId: data.user.id,
          email,
          username,
          appUrl: appOrigin,
        });
        if (promoRes.ok && promoRes.code && promoRes.planName) {
          promoActivated = { code: promoRes.code, planName: promoRes.planName };
        }
      }
      if (isSmtpReady()) {
        void sendWelcomeEmail({ to: email, username, appUrl: appOrigin });
      }
      const accessToken = data.session.access_token;
      const resolved = await sbResolveUser(accessToken);
      const enriched = resolved?.user ? enrichUserProfile(resolved.user) : null;
      if (resolved?.user) {
        const persistent = createPersistentSession({
          userId: resolved.user.id,
          provider: 'supabase',
          sbAccessToken: accessToken,
          sbRefreshToken: data.session.refresh_token || null,
          sbExpiresAtMs: decodeJwtExpiryMs(accessToken) ?? Date.now() + 3_600_000,
          userSnapshot: enriched,
        });
        res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(params.req));
        res.json({
          token: persistent.token,
          user: enriched,
          ...(promoActivated ? { promoActivated } : {}),
        });
        return true;
      }
      res.cookie('tapenaka_session', accessToken, getSessionCookieOptions(params.req));
      res.json({
        token: accessToken,
        user: null,
        ...(promoActivated ? { promoActivated } : {}),
      });
      return true;
    }

    // Local store mode
    const newUserId = crypto.randomUUID();
    const assignedAvatar = resolveUserAvatar(newUserId);
    const newUser: StoredUser = {
      id: newUserId,
      email,
      passwordHash: hashPassword(password),
      username,
      avatar: assignedAvatar,
      role: db.users.length === 0 ? 'admin' : 'member',
      emailVerified: true,
      createdAt: new Date().toISOString(),
    };
    db.users.push(newUser);
    registerUserDirectoryEntry(newUserId, email, username);

    let promoActivated: { code: string; planName: string } | null = null;
    if (promoCode && (verifiedByCode || !isSmtpReady())) {
      const promoRes = redeemPromoCodeForUser({
        code: promoCode,
        userId: newUserId,
        email,
        username,
        appUrl: appOrigin,
      });
      if (promoRes.ok && promoRes.code && promoRes.planName) {
        promoActivated = { code: promoRes.code, planName: promoRes.planName };
      }
    }

    const enriched = enrichUserProfile({
      id: newUser.id,
      email: newUser.email,
      username: newUser.username,
      avatar: newUser.avatar,
      role: newUser.role,
      createdAt: newUser.createdAt,
    });
    const persistent = createPersistentSession({
      userId: newUser.id,
      provider: 'local',
      userSnapshot: enriched,
    });
    db.sessions.push({ token: persistent.token, userId: newUser.id, createdAt: persistent.createdAt });
    saveDb(db);
    if (isSmtpReady()) {
      void sendWelcomeEmail({ to: email, username, appUrl: appOrigin });
    }
    res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(params.req));
    res.json({
      token: persistent.token,
      user: enriched,
      ...(promoActivated ? { promoActivated } : {}),
    });
    return true;
  }

  app.post('/api/auth/signup', async (req, res) => {
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ error: 'Validation du formulaire échouée.' });
      return;
    }
    const captchaCheck = verifyCaptchaChallenge({
      captchaToken: req.body?.captchaToken,
      captchaAnswer: req.body?.captchaAnswer,
      ip: getClientIp(req),
    });
    if (!captchaCheck.ok) {
      res.status(400).json({ error: captchaCheck.error || 'Code CAPTCHA invalide.' });
      return;
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const usernameCheck = validateUsernameFormat(String(req.body?.username ?? ''));
    if (!usernameCheck.valid) {
      res.status(400).json({ error: usernameCheck.error || 'Pseudo invalide.' });
      return;
    }
    const username = usernameCheck.clean;

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8) {
      res.status(400).json({
        error: 'Veuillez renseigner un email valide et un mot de passe (8 caractères min.).',
      });
      return;
    }

    const smtpReady = isSmtpReady();
    const unconfirmedId = smtpReady ? await findUnconfirmedUserIdByEmail(email) : null;

    if (await isUsernameTaken(username, unconfirmedId ?? undefined)) {
      res.status(409).json({ error: 'Ce pseudo est déjà utilisé. Veuillez en choisir un autre.' });
      return;
    }

    if (await isEmailTaken(email, { allowUnconfirmed: smtpReady })) {
      const unconfirmedPending = !smtpReady ? await findUnconfirmedUserIdByEmail(email) : null;
      res.status(409).json({
        error: unconfirmedPending
          ? 'Une inscription non confirmée existe déjà pour cet email. Finalisez la validation ou supprimez le compte en attente dans Admin → Utilisateurs.'
          : 'Un compte utilise déjà cette adresse email.',
      });
      return;
    }

    const rawPromoCode = typeof req.body?.promoCode === 'string' ? normalizePromoCode(req.body.promoCode) : '';
    let validPromoCode: string | undefined;
    if (rawPromoCode) {
      const promoCheck = validatePromoCode(rawPromoCode, { email });
      if (!promoCheck.valid || !promoCheck.code) {
        res.status(400).json({ error: 'Code promo invalide ou a expiré' });
        return;
      }
      validPromoCode = promoCheck.code;
    }

    const appOrigin = resolveAppOrigin(req);

    // 6-digit verification code flow when email gateway is active
    if (isSmtpReady()) {
      const code = String(crypto.randomInt(100000, 1000000));
      const now = Date.now();
      pendingSignups[email] = {
        email,
        username,
        password,
        ...(validPromoCode ? { promoCode: validPromoCode } : {}),
        code,
        createdAt: now,
        expiresAt: now + 15 * 60_000,
        lastSentAt: now,
        attempts: 0,
      };
      savePendingSignups();

      const mailRes = await sendSignupVerificationEmail({
        to: email,
        username,
        code,
        verifyUrl: appOrigin ? `${appOrigin}/auth` : '',
      });
      if (!mailRes.ok) {
        delete pendingSignups[email];
        savePendingSignups();
        res.status(502).json({
          error: `Échec de l’envoi du code de vérification : ${mailRes.error || 'vérifiez la configuration email en administration.'}`,
        });
        return;
      }

      res.json({
        token: '',
        user: null,
        requiresCode: true,
        requiresConfirmation: true,
        email,
        expiresInMinutes: 15,
        message: `Un code de vérification à 6 chiffres vient d’être envoyé à ${email}.`,
      });
      return;
    }

    if (shouldRequireSignupConfirmation()) {
      res.status(400).json({
        error:
          'La confirmation par email est activée, mais aucune passerelle email (SMTP / Resend / Brevo) n’est configurée en administration.',
      });
      return;
    }

    await finalizeAccountCreation({
      email,
      password,
      username,
      promoCode: validPromoCode,
      appOrigin,
      verifiedByCode: false,
      req,
      res,
    });
  });

  app.post('/api/auth/signup/verify-code', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (!email || code.length !== 6) {
      res.status(400).json({ error: 'Veuillez saisir le code complet à 6 chiffres.' });
      return;
    }

    const pending = pendingSignups[email];
    if (!pending || pending.expiresAt <= Date.now()) {
      if (pending) {
        delete pendingSignups[email];
        savePendingSignups();
      }
      res.status(400).json({
        error: 'Code de vérification expiré ou introuvable. Veuillez recommencer l’inscription.',
      });
      return;
    }

    if (pending.attempts >= 3) {
      delete pendingSignups[email];
      savePendingSignups();
      res.status(429).json({
        error: 'Trop de tentatives incorrectes (3/3). Veuillez demander un nouveau code.',
      });
      return;
    }

    if (pending.code !== code) {
      pending.attempts += 1;
      savePendingSignups();
      const remaining = Math.max(0, 3 - pending.attempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Code à 6 chiffres incorrect (${remaining} tentative${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}).`
            : 'Code incorrect. Veuillez demander un nouveau code.',
      });
      return;
    }

    const unconfirmedGhostId = await findUnconfirmedUserIdByEmail(pending.email);

    if (await isUsernameTaken(pending.username, unconfirmedGhostId ?? undefined)) {
      res.status(409).json({
        error: 'Ce pseudo vient d’être pris entre-temps. Veuillez en choisir un autre.',
      });
      return;
    }
    if (await isEmailTaken(pending.email, { allowUnconfirmed: true })) {
      delete pendingSignups[email];
      savePendingSignups();
      res.status(409).json({ error: 'Un compte utilise déjà cette adresse email.' });
      return;
    }

    // If an unconfirmed ghost account exists for this verified email, remove it before creating the confirmed account
    if (unconfirmedGhostId && isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (adminSb) {
        try {
          await deleteSupabaseUserAndRelations(adminSb, unconfirmedGhostId);
          cleanupUserBillingData(unconfirmedGhostId, pending.email);
        } catch {
          // Non-fatal
        }
      }
    }

    const ok = await finalizeAccountCreation({
      email: pending.email,
      password: pending.password,
      username: pending.username,
      promoCode: pending.promoCode,
      appOrigin: resolveAppOrigin(req),
      verifiedByCode: true,
      req,
      res,
    });
    if (ok) {
      delete pendingSignups[email];
      savePendingSignups();
    }
  });

  app.post('/api/auth/signup/resend-code', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const pending = pendingSignups[email];
    if (!pending || pending.expiresAt <= Date.now()) {
      res.status(400).json({
        error: 'Session d’inscription expirée. Veuillez remplir le formulaire à nouveau.',
      });
      return;
    }

    const waitMs = 20_000 - (Date.now() - pending.lastSentAt);
    if (waitMs > 0) {
      res.status(429).json({
        error: `Patientez ${Math.ceil(waitMs / 1000)}s avant de renvoyer un code.`,
      });
      return;
    }

    const newCode = String(crypto.randomInt(100000, 1000000));
    pending.code = newCode;
    pending.expiresAt = Date.now() + 15 * 60_000;
    pending.lastSentAt = Date.now();
    pending.attempts = 0;
    savePendingSignups();

    const appOrigin = resolveAppOrigin(req);
    const mailRes = await sendSignupVerificationEmail({
      to: pending.email,
      username: pending.username,
      code: newCode,
      verifyUrl: appOrigin ? `${appOrigin}/auth` : '',
    });
    if (!mailRes.ok) {
      res.status(502).json({
        error: `Échec du renvoi du code : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }
    res.json({
      ok: true,
      message: `Un nouveau code à 6 chiffres vient d’être envoyé à ${pending.email}.`,
    });
  });

  app.post('/api/auth/verify-email', async (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    if (!token) {
      res.status(400).json({ error: 'Jeton de confirmation manquant.' });
      return;
    }
    const list = db.verifyTokens ?? [];
    const entry = list.find((t) => t.token === token && t.expiresAt > Date.now());
    if (!entry) {
      res.status(400).json({ error: 'Lien de confirmation invalide ou expiré.' });
      return;
    }
    const user = db.users.find((u) => u.id === entry.userId);
    if (!user) {
      res.status(404).json({ error: 'Compte introuvable.' });
      return;
    }
    user.emailVerified = true;
    db.verifyTokens = list.filter((t) => t.token !== token);
    const enriched = enrichUserProfile({
      id: user.id,
      email: user.email,
      username: user.username,
      avatar: user.avatar,
      role: user.role,
      createdAt: user.createdAt,
    });
    const persistent = createPersistentSession({
      userId: user.id,
      provider: 'local',
      userSnapshot: enriched,
    });
    db.sessions.push({ token: persistent.token, userId: user.id, createdAt: persistent.createdAt });
    saveDb(db);
    if (isSmtpReady()) {
      await sendWelcomeEmail({
        to: user.email,
        username: user.username,
        appUrl: resolveAppOrigin(req),
      });
    }
    res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(req));
    res.json({
      token: persistent.token,
      user: enriched,
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const token = extractToken(req);
    if (token) {
      deletePersistentSession(token);
      invalidateSbUserCache({ token });
    }
    if (!isSupabaseEnabled() && token) {
      db.sessions = db.sessions.filter((s) => s.token !== token);
      saveDb(db);
    }
    res.clearCookie('tapenaka_session', { path: '/' });
    res.clearCookie('streamwall_watch', { path: '/api/public/watch' });
    res.json({ ok: true });
  });

  app.post('/api/auth/forgot-password', async (req, res) => {
    if (isHoneypotTriggered(req.body)) {
      res.status(400).json({ error: 'Validation du formulaire échouée.' });
      return;
    }
    const captchaCheck = verifyCaptchaChallenge({
      captchaToken: req.body?.captchaToken,
      captchaAnswer: req.body?.captchaAnswer,
      ip: getClientIp(req),
    });
    if (!captchaCheck.ok) {
      res.status(400).json({ error: captchaCheck.error || 'Code CAPTCHA invalide.' });
      return;
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Veuillez saisir une adresse email valide.' });
      return;
    }
    if (!isSmtpReady()) {
      res.status(400).json({
        error:
          'Aucune passerelle email (SMTP / Resend / Brevo) n’est configurée en administration pour envoyer le code à 6 chiffres.',
      });
      return;
    }

    let foundUser: { id: string; email: string; username: string } | null = null;
    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (!adminSb) {
        res.status(400).json({
          error:
            'Ajoutez SUPABASE_SERVICE_ROLE_KEY dans vos secrets pour réinitialiser le mot de passe par code à 6 chiffres.',
        });
        return;
      }
      const users = await listAllSupabaseAuthUsers(adminSb);
      const match = users.find((u) => (u.email || '').trim().toLowerCase() === email);
      if (match) {
        const meta = (match.user_metadata ?? {}) as Record<string, unknown>;
        const uname =
          (typeof meta.username === 'string' && meta.username) ||
          (typeof meta.full_name === 'string' && meta.full_name) ||
          email.split('@')[0] ||
          'Membre';
        foundUser = { id: match.id, email, username: uname };
      }
    } else {
      const localUser = db.users.find((u) => u.email.trim().toLowerCase() === email);
      if (localUser) {
        foundUser = { id: localUser.id, email: localUser.email, username: localUser.username };
      }
    }

    if (!foundUser) {
      res.status(404).json({ error: 'Aucun compte trouvé avec cette adresse email.' });
      return;
    }
    if (isUserBanned(foundUser.id)) {
      res.status(403).json({ error: 'Ce compte a été suspendu par un administrateur.' });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();
    const key = `password_reset:${email}`;
    otpChallenges[key] = {
      purpose: 'password_reset',
      userId: foundUser.id,
      email,
      username: foundUser.username,
      code,
      createdAt: now,
      expiresAt: now + 15 * 60_000,
      lastSentAt: now,
      attempts: 0,
    };
    saveOtpChallenges();

    const mailRes = await sendPasswordResetEmail({
      to: email,
      username: foundUser.username,
      code,
    });
    if (!mailRes.ok) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(502).json({
        error: `Échec de l’envoi du code : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }

    res.json({
      ok: true,
      requiresCode: true,
      email,
      expiresInMinutes: 15,
      message: `Un code de réinitialisation à 6 chiffres vient d’être envoyé à ${email}.`,
      resetPath: null,
    });
  });

  app.post('/api/auth/forgot-password/resend-code', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const key = `password_reset:${email}`;
    const challenge = otpChallenges[key];
    if (!challenge || challenge.expiresAt <= Date.now()) {
      res.status(400).json({
        error: 'Session de réinitialisation expirée. Veuillez recommencer.',
      });
      return;
    }
    const waitMs = 20_000 - (Date.now() - challenge.lastSentAt);
    if (waitMs > 0) {
      res.status(429).json({
        error: `Patientez ${Math.ceil(waitMs / 1000)}s avant de renvoyer un code.`,
      });
      return;
    }

    const newCode = String(crypto.randomInt(100000, 1000000));
    challenge.code = newCode;
    challenge.expiresAt = Date.now() + 15 * 60_000;
    challenge.lastSentAt = Date.now();
    challenge.attempts = 0;
    saveOtpChallenges();

    const mailRes = await sendPasswordResetEmail({
      to: challenge.email,
      username: challenge.username,
      code: newCode,
    });
    if (!mailRes.ok) {
      res.status(502).json({
        error: `Échec du renvoi du code : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }
    res.json({
      ok: true,
      message: `Un nouveau code à 6 chiffres vient d’être envoyé à ${challenge.email}.`,
    });
  });

  app.post('/api/auth/reset-password/verify-code', async (req, res) => {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const code = String(req.body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    const password = String(req.body?.password ?? '');
    if (!email || code.length !== 6) {
      res.status(400).json({ error: 'Veuillez saisir l’adresse email et le code à 6 chiffres.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Le nouveau mot de passe doit contenir au moins 8 caractères.' });
      return;
    }

    const key = `password_reset:${email}`;
    const challenge = otpChallenges[key];
    if (!challenge || challenge.expiresAt <= Date.now()) {
      if (challenge) {
        delete otpChallenges[key];
        saveOtpChallenges();
      }
      res.status(400).json({
        error: 'Code expiré ou introuvable. Veuillez demander un nouveau code.',
      });
      return;
    }

    if (challenge.attempts >= 3) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(429).json({
        error: 'Trop de tentatives incorrectes (3/3). Veuillez demander un nouveau code.',
      });
      return;
    }

    if (challenge.code !== code) {
      challenge.attempts += 1;
      saveOtpChallenges();
      const remaining = Math.max(0, 3 - challenge.attempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Code à 6 chiffres incorrect (${remaining} tentative${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}).`
            : 'Code incorrect. Veuillez demander un nouveau code.',
      });
      return;
    }

    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (!adminSb) {
        res.status(400).json({ error: 'Clé SUPABASE_SERVICE_ROLE_KEY requise.' });
        return;
      }
      const { error } = await adminSb.auth.admin.updateUserById(challenge.userId, { password });
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
    } else {
      const user = db.users.find((u) => u.id === challenge.userId);
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }
      user.passwordHash = hashPassword(password);
      saveDb(db);
    }

    delete otpChallenges[key];
    saveOtpChallenges();
    res.json({
      ok: true,
      message: 'Mot de passe réinitialisé avec succès. Vous pouvez maintenant vous connecter.',
    });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const token = String(req.body?.token ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }

    const auth = await resolveAuth(req);
    if (isSmtpReady() && !token) {
      res.status(400).json({
        error: 'La modification de mot de passe nécessite une validation par code à 6 chiffres envoyé par email.',
      });
      return;
    }

    if (isSupabaseEnabled()) {
      if (!auth?.sbClient) {
        res.status(401).json({ error: 'Session requise pour changer votre mot de passe.' });
        return;
      }
      const { error } = await auth.sbClient.auth.updateUser({ password });
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.json({ ok: true });
      return;
    }

    if (token) {
      const record = db.resetTokens.find((t) => t.token === token && t.expiresAt > Date.now());
      if (!record) {
        res.status(400).json({ error: 'Code ou jeton invalide ou expiré.' });
        return;
      }
      const user = db.users.find((u) => u.id === record.userId);
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }
      user.passwordHash = hashPassword(password);
      db.resetTokens = db.resetTokens.filter((t) => t.token !== token);
      saveDb(db);
      res.json({ ok: true });
      return;
    }
    if (auth) {
      const localUser = db.users.find((u) => u.id === auth.user.id);
      if (localUser) {
        localUser.passwordHash = hashPassword(password);
        saveDb(db);
      }
      res.json({ ok: true });
      return;
    }
    res.status(401).json({ error: 'Session ou validation par code requise.' });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // DISCOVERY, HOME, CATALOGUE, SUGGESTIONS & DETAILS
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/home', async (req, res) => {
    const auth = await resolveAuth(req);

    const getHomeBase = async () => {
      const origin = await getOrigin();
      const homeBaseKey = `home:base:v6:${origin}`;
      const cachedBase = getCached<{
        upstreamStatus: 'live' | 'fallback';
        slider: Slide[];
        latest: Item[];
      }>(homeBaseKey);
      if (cachedBase) return { ...cachedBase, origin };

      const computed = await coalesceUpstream(homeBaseKey, async () => {
        const recheck = getCached<{
          upstreamStatus: 'live' | 'fallback';
          slider: Slide[];
          latest: Item[];
        }>(homeBaseKey);
        if (recheck) return recheck;

        const [sliderRes, catRes] = await Promise.all([
          fetchUpstreamSlider(),
          fetchUpstreamCatalogue({
            q: '',
            type: 'all',
            genre: '',
            year: '',
            lang: '',
            sort: 'recent',
            page: 1,
          }),
        ]);

        const basePayload = {
          upstreamStatus: (
            sliderRes.live || catRes.upstreamStatus === 'live'
              ? 'live'
              : 'fallback'
          ) as 'live' | 'fallback',
          slider: sliderRes.items,
          latest: catRes.items.slice(0, 12),
        };
        return setCached(homeBaseKey, basePayload, 30_000, 180_000);
      });
      return { ...computed, origin };
    };

    const base = await getHomeBase();

    const topWeekSec = getHomeSection(BUILTIN_TOP_WEEK_ID);
    const topWeekActive =
      !isBuiltinTopWeekDeleted() && (topWeekSec ? topWeekSec.enabled : true);
    const catalogCandidates: Item[] = [...base.latest, ...base.slider, ...FALLBACK_ITEMS];
    const topWeek: RankingEntry[] = topWeekActive
      ? buildTopWeekRankings(catalogCandidates, topWeekSec?.excludedItems ?? [], 10)
      : [];

    const enabledSectionsRaw = listHomeSections(false);
    let anyApiSectionLive = false;
    const resolvedSections = await Promise.all(
      enabledSectionsRaw.map(async (sec): Promise<HomeCustomSection> => {
        if (sec.sourceMode === 'top_week') {
          return { ...sec, items: [] };
        }
        if (sec.sourceMode === 'api' && sec.apiConfig) {
          const apiRes = await fetchHomeSectionApiItems(sec.apiConfig, base.origin);
          if (apiRes.live) anyApiSectionLive = true;
          for (const it of apiRes.items) {
            if (it.item_type === 'film' || it.item_type === 'serie' || it.item_type === 'anime') {
              indexCatalogEntry({
                id: it.id,
                titre: it.titre,
                poster: it.poster ?? null,
                backdrop: null,
                descr: null,
                trailer: null,
                genre: it.genre ?? null,
                annee: it.annee ?? null,
                langue: it.langue ?? null,
                qualite: it.qualite ?? null,
                tmdbId: it.tmdbId ?? null,
                item_type: it.item_type,
                source: it.item_type === 'film' ? 'films' : 'series',
              });
            }
          }
          return {
            ...sec,
            items: apiRes.items.slice(0, 18),
          };
        }
        return {
          ...sec,
          items: sec.items.slice(0, 18),
        };
      })
    );

    const builtinLastSeriesSec = resolvedSections.find((s) => s.id === BUILTIN_LAST_SERIES_ID);
    const lastSeries: LastSeriesItem[] = builtinLastSeriesSec
      ? builtinLastSeriesSec.items.slice(0, 18).map((it) => ({
          ...it,
          dernier_episode: it.dernier_episode ?? null,
          total_episodes: it.total_episodes ?? null,
        }))
      : [];

    const customSections = resolvedSections.filter(
      (s) => s.id !== BUILTIN_TOP_WEEK_ID && s.items.length > 0
    );

    let forYou: Item[] = [];
    let continueWatching: WatchProgress[] = [];
    let friendsActivity: {
      username: string;
      avatar: string | null;
      isPro?: boolean;
      item: Item;
      viewedAt: string;
    }[] = [];

    if (auth) {
      continueWatching = (db.watchProgress[auth.user.id] ?? [])
        .slice()
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 6);

      let sourceItems: Item[] = [];
      let seenKeys = new Set<string>();

      if (isSupabaseEnabled() && auth.sbClient && isSupabaseHealthyNow()) {
        try {
          const { data: rows } = await auth.sbClient
            .from('watch_events')
            .select('item_id,item_type,item')
            .eq('user_id', auth.user.id)
            .order('viewed_at', { ascending: false })
            .limit(40);
          const list = (rows ?? []) as { item_id: string; item_type: ItemType; item: Item }[];
          seenKeys = new Set(list.map((r) => `${r.item_type}:${r.item_id}`));
          sourceItems = [
            ...new Map(list.map((r) => [`${r.item_type}:${r.item_id}`, r.item])).values(),
          ].slice(0, 3);
        } catch {
          // Fall back to local watch events when Supabase fails transiently
        }
      }
      if (sourceItems.length === 0) {
        const userWatches = db.watchEvents
          .filter((w) => w.userId === auth.user.id)
          .sort((a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime());
        seenKeys = new Set(userWatches.map((w) => `${w.item.item_type}:${w.item.id}`));
        sourceItems = [
          ...new Map(userWatches.map((w) => [`${w.item.item_type}:${w.item.id}`, w.item])).values(),
        ].slice(0, 3);
      }

      const relatedLists = await Promise.all(
        sourceItems.map(async (src) => {
          if (src.item_type !== 'film' && src.item_type !== 'serie' && src.item_type !== 'anime') {
            return [];
          }
          const d = await fetchUpstreamDetail(src.item_type, src.id);
          return d.related;
        })
      );

      const picked = new Set<string>();
      for (let i = 0; forYou.length < 6 && i < 12; i++) {
        for (const list of relatedLists) {
          const candidate = list[i];
          if (!candidate) continue;
          const k = `${candidate.item_type}:${candidate.id}`;
          if (seenKeys.has(k) || picked.has(k)) continue;
          picked.add(k);
          forYou.push(candidate);
          if (forYou.length >= 6) break;
        }
      }

      if (!isSupabaseEnabled()) {
        const friendIds = new Set(
          db.friendships.filter((f) => f.userId === auth.user.id).map((f) => f.friendId)
        );
        if (friendIds.size > 0) {
          const friendEvents = db.watchEvents
            .filter((w) => friendIds.has(w.userId))
            .sort((a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime());
          const seenFriendItems = new Set<string>();
          for (const ev of friendEvents) {
            const dedup = `${ev.userId}:${ev.item.item_type}:${ev.item.id}`;
            if (seenFriendItems.has(dedup)) continue;
            seenFriendItems.add(dedup);
            const friendUser = db.users.find((u) => u.id === ev.userId);
            if (friendUser) {
              friendsActivity.push({
                username: friendUser.username,
                avatar: resolveUserAvatar(friendUser.id, friendUser.avatar),
                isPro: isUserPro(friendUser.id),
                item: ev.item,
                viewedAt: ev.viewedAt,
              });
            }
            if (friendsActivity.length >= 6) break;
          }
        }
      }
    }

    res.setHeader('Vary', 'Authorization, Cookie');
    if (!auth && !extractToken(req)) {
      res.setHeader('Cache-Control', 'public, max-age=5, s-maxage=30, stale-while-revalidate=60');
    } else {
      res.setHeader('Cache-Control', 'private, no-store');
    }

    const resolvedUpstreamStatus: 'live' | 'fallback' =
      base.upstreamStatus === 'live' || anyApiSectionLive ? 'live' : 'fallback';

    res.json({
      upstreamStatus: resolvedUpstreamStatus,
      slider: base.slider,
      latest: base.latest,
      lastSeries,
      forYou,
      continueWatching,
      friendsActivity,
      week: topWeek.slice(0, 10),
      topWeekSection: topWeekSec
        ? {
            ...topWeekSec,
            items: [],
            excludedItems: undefined,
          }
        : null,
      customSections,
    });
  });

  app.get('/api/catalogue', async (req, res) => {
    const auth = await resolveAuth(req);
    const isAdmin = auth?.user.role === 'admin';
    const maxPageForRole = isAdmin ? 250 : auth ? 10 : 2;
    const requestedPage = Math.max(1, Number(req.query.page) || 1);

    if (!auth && requestedPage > 2) {
      res.status(401).json({
        error: 'Connectez-vous pour consulter au-delà de la page 2.',
        requiresAuth: true,
        maxPage: 2,
      });
      return;
    }
    if (auth && !isAdmin && requestedPage > 10) {
      res.status(403).json({
        error: 'La navigation est limitée à 10 pages maximum pour protéger le catalogue.',
        maxPage: 10,
      });
      return;
    }

    const filters: CatalogueFilters = {
      q: String(req.query.q ?? '').trim().slice(0, 100),
      type: ['all', 'film', 'serie', 'anime'].includes(String(req.query.type))
        ? String(req.query.type)
        : 'all',
      genre: String(req.query.genre ?? '').trim().slice(0, 60),
      year: /^\d{4}$/.test(String(req.query.year ?? '')) ? String(req.query.year) : '',
      lang: ['vf', 'vostfr'].includes(String(req.query.lang)) ? String(req.query.lang) : '',
      sort: ['recent', 'pertinence', 'annee_desc'].includes(String(req.query.sort))
        ? (String(req.query.sort) as CatalogueFilters['sort'])
        : 'recent',
      page: Math.min(maxPageForRole, requestedPage),
    };
    const page = await fetchUpstreamCatalogue(filters);

    res.setHeader('Vary', 'Authorization, Cookie');
    if (auth) {
      res.setHeader('Cache-Control', 'private, no-cache');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    }

    res.json(
      auth && !isAdmin
        ? {
            ...page,
            pages: Math.min(page.pages, 10),
          }
        : page
    );
  });

  app.get('/api/catalogue/genres', async (_req, res) => {
    const genres = await fetchUpstreamGenres();
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
    res.json({ genres });
  });

  app.get('/api/pinoy/facets', async (_req, res) => {
    if (!isPinoyModuleActive()) {
      res.status(404).json({ error: 'Module Pinoy désactivé ou supprimé.' });
      return;
    }
    const pinoyMod = getCustomModule('pinoy');
    const apiUrl = await getPinoyApiUrl();
    const facets = await fetchPinoyFacets(apiUrl, pinoyMod);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, must-revalidate');
    res.json({
      ...facets,
      module: pinoyMod ? toPublicCustomModule(pinoyMod) : null,
    });
  });

  app.get('/api/pinoy/list', async (req, res) => {
    if (!isPinoyModuleActive()) {
      res.status(404).json({ error: 'Module Pinoy désactivé ou supprimé.' });
      return;
    }
    const pinoyMod = getCustomModule('pinoy');
    const [apiUrl, mediaBaseUrl] = await Promise.all([getPinoyApiUrl(), getPinoyMediaBaseUrl()]);
    const defaultSort = pinoyMod?.filters.defaultSort || 'recent';
    const allowedSorts = new Set(
      pinoyMod?.filters.sortOptions?.length
        ? pinoyMod.filters.sortOptions.map((s) => s.value)
        : ['recent', 'oldest', 'az', 'za', 'note']
    );
    const rawSort = String(req.query.sort ?? defaultSort).trim();
    const sort = allowedSorts.has(rawSort) ? rawSort : defaultSort;

    const filters: PinoyListFilters = {
      q: String(req.query.q ?? '').trim().slice(0, 120),
      genre: String(req.query.genre ?? '').trim().slice(0, 80),
      pays: /^[A-Za-z0-9._-]{1,16}$/.test(String(req.query.pays ?? '').trim())
        ? String(req.query.pays).trim()
        : '',
      annee: /^\d{4}$/.test(String(req.query.annee ?? '').trim())
        ? String(req.query.annee).trim()
        : '',
      sort,
      page: Math.max(1, Math.min(500, Number(req.query.page) || 1)),
    };
    const data = await fetchPinoyList(apiUrl, filters, mediaBaseUrl, pinoyMod);
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, must-revalidate');
    res.json({
      ...data,
      module: pinoyMod ? toPublicCustomModule(pinoyMod) : null,
    });
  });

  app.get('/api/pinoy/detail/:slug', async (req, res) => {
    if (!isPinoyModuleActive()) {
      res.status(404).json({ error: 'Module Pinoy désactivé ou supprimé.' });
      return;
    }
    const slug = String(req.params.slug ?? '').trim().slice(0, 200);
    if (!slug || !/^[a-zA-Z0-9._-]+$/.test(slug)) {
      res.status(400).json({ error: 'Identifiant de film Pinoy invalide.' });
      return;
    }
    const pinoyMod = getCustomModule('pinoy');
    const [auth, apiUrl, mediaBaseUrl, playerTemplate, downloadMessage] = await Promise.all([
      resolveAuth(req),
      getPinoyApiUrl(),
      getPinoyMediaBaseUrl(),
      getPinoyPlayerTemplate(),
      getPinoyDownloadMessage(),
    ]);
    const similarLimit = pinoyMod ? pinoyMod.endpoints.similarLimit : 12;
    const detail = await fetchPinoyDetail(
      apiUrl,
      slug,
      similarLimit,
      mediaBaseUrl,
      playerTemplate,
      pinoyMod
    );
    if (detail.status === 'live' && !detail.film) {
      res.status(404).json({ error: 'Film Pinoy introuvable.' });
      return;
    }

    const useProxy = pinoyMod?.player.useSameOriginProxy !== false;
    const hasCustomPlayer = Boolean(
      (pinoyMod ? pinoyMod.player.playerUrlTemplate : playerTemplate).trim()
    );
    const effectiveEmbed = detail.players.embed.map((src, index) => {
      if (index === 0 && useProxy && hasCustomPlayer && detail.film) {
        return {
          ...src,
          url: `/api/public/watch/pinoy/${detail.film.id}/${encodeURIComponent(detail.film.slug)}`,
        };
      }
      return src;
    });

    const proOnly = pinoyMod ? pinoyMod.player.downloadProOnly : true;
    const canDownload = !proOnly || Boolean(auth && (auth.user.role === 'admin' || auth.user.isPro));
    const hasDownloads = detail.players.download.length > 0;
    const pubMod = pinoyMod ? toPublicCustomModule(pinoyMod) : null;
    const responsePayload: PinoyDetailResponse = canDownload
      ? {
          ...detail,
          module: pubMod,
          players: {
            ...detail.players,
            embed: effectiveEmbed,
          },
          downloadLocked: false,
        }
      : {
          ...detail,
          module: pubMod,
          players: {
            ...detail.players,
            embed: effectiveEmbed,
            download: [],
          },
          ...(hasDownloads
            ? {
                lockedDownloads: detail.players.download.map((dl) => ({
                  provider: dl.provider,
                  quality: dl.quality,
                  language: dl.language,
                })),
              }
            : {}),
          downloadLocked: hasDownloads,
          ...(hasDownloads ? { downloadMessage } : {}),
        };

    res.setHeader('Vary', 'Authorization, Cookie');
    res.setHeader('Cache-Control', auth ? 'private, no-store' : 'private, no-cache');
    res.json(responsePayload);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // DYNAMIC CUSTOM API MODULES (Public Facets, List, Detail & Same-Origin Player)
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/custom/:slug/facets', async (req, res) => {
    const mod = getCustomModule(String(req.params.slug ?? ''));
    if (!mod || !mod.enabled) {
      res.status(404).json({ error: 'Module catalogue introuvable ou désactivé.' });
      return;
    }
    const facets = await fetchCustomFacets(mod);
    res.setHeader('Cache-Control', 'public, max-age=180, s-maxage=600, stale-while-revalidate=1800');
    res.json(facets);
  });

  app.get('/api/custom/:slug/list', async (req, res) => {
    const mod = getCustomModule(String(req.params.slug ?? ''));
    if (!mod || !mod.enabled) {
      res.status(404).json({ error: 'Module catalogue introuvable ou désactivé.' });
      return;
    }
    const allowedSorts = new Set(mod.filters.sortOptions.map((s) => s.value));
    const rawSort = String(req.query.sort ?? mod.filters.defaultSort).trim();
    const sort = allowedSorts.has(rawSort) ? rawSort : mod.filters.defaultSort;

    const data = await fetchCustomList(mod, {
      q: String(req.query.q ?? '').trim().slice(0, 120),
      genre: String(req.query.genre ?? '').trim().slice(0, 80),
      pays: /^[A-Za-z0-9._-]{1,16}$/.test(String(req.query.pays ?? '').trim())
        ? String(req.query.pays).trim()
        : '',
      annee: /^\d{4}$/.test(String(req.query.annee ?? '').trim())
        ? String(req.query.annee).trim()
        : '',
      sort,
      page: Math.max(1, Math.min(500, Number(req.query.page) || 1)),
    });
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json(data);
  });

  app.get('/api/custom/:slug/detail/:itemKey', async (req, res) => {
    const mod = getCustomModule(String(req.params.slug ?? ''));
    if (!mod || !mod.enabled) {
      res.status(404).json({ error: 'Module catalogue introuvable ou désactivé.' });
      return;
    }
    const itemKey = String(req.params.itemKey ?? '').trim().slice(0, 200);
    if (!itemKey || !/^[a-zA-Z0-9._-]+$/.test(itemKey)) {
      res.status(400).json({ error: 'Identifiant de contenu invalide.' });
      return;
    }

    const [auth, detail] = await Promise.all([
      resolveAuth(req),
      fetchCustomDetail(mod, itemKey),
    ]);
    if (detail.status === 'live' && !detail.item) {
      res.status(404).json({ error: 'Contenu introuvable.' });
      return;
    }

    const canDownload = !mod.player.downloadProOnly || Boolean(auth && (auth.user.role === 'admin' || auth.user.isPro));
    const hasDownloads = detail.players.download.length > 0;
    const responsePayload: CustomApiDetailResponse = canDownload
      ? {
          ...detail,
          downloadLocked: false,
        }
      : {
          ...detail,
          players: {
            ...detail.players,
            download: [],
          },
          ...(hasDownloads
            ? {
                lockedDownloads: detail.players.download.map((dl) => ({
                  provider: dl.provider,
                  quality: dl.quality,
                  language: dl.language,
                })),
              }
            : {}),
          downloadLocked: hasDownloads,
          ...(hasDownloads ? { downloadMessage: mod.player.downloadRestrictionMessage } : {}),
        };

    res.setHeader('Vary', 'Authorization, Cookie');
    res.setHeader('Cache-Control', auth ? 'private, no-store' : 'private, no-cache');
    res.json(responsePayload);
  });

  app.get('/api/suggestions', async (req, res) => {
    const type = ['all', 'film', 'serie', 'anime'].includes(String(req.query.type))
      ? String(req.query.type)
      : 'all';
    const genre = String(req.query.genre ?? '').trim().slice(0, 60);
    const randomPage = Math.floor(Math.random() * 5) + 1;
    const cat = await fetchUpstreamCatalogue({
      q: '',
      type,
      genre,
      year: '',
      lang: '',
      sort: 'recent',
      page: randomPage,
    });
    const pool = cat.items.length > 0 ? [...cat.items] : [...FALLBACK_ITEMS];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    res.json({
      upstreamStatus: cat.upstreamStatus,
      spotlight: pool[0] ?? null,
      items: pool.slice(0, 12),
    });
  });

  app.get('/api/details/:type/:id', async (req, res) => {
    const rawType = String(req.params.type);
    const type: ItemType = ['film', 'serie', 'anime'].includes(rawType)
      ? (rawType as ItemType)
      : 'film';
    const id = String(req.params.id).slice(0, 24);
    const auth = await resolveAuth(req);
    const [tmdbApiKey, detailOrigin, detailEndpoint] = await Promise.all([
      getTmdbApiKey(),
      getOrigin(),
      getDetailApiUrl(),
    ]);
    const detailCacheKey = `enriched-detail:v5:${detailOrigin}:${detailEndpoint}:${type}:${id}:${tmdbApiKey.slice(0, 6)}`;

    type CachedDetailPayload = Omit<DetailResponse, 'rating'>;
    let baseDetail = getCached<CachedDetailPayload>(detailCacheKey);

    if (!baseDetail) {
      baseDetail = await coalesceUpstream<CachedDetailPayload | null>(detailCacheKey, async () => {
        const recheck = getCached<CachedDetailPayload>(detailCacheKey);
        if (recheck) return recheck;

        const detail = await fetchUpstreamDetail(type, id);
        if (!detail.item) {
          return null;
        }

        const effectiveEnrichType: ItemType =
          type === 'anime' || detail.item.type === 'anime'
            ? 'anime'
            : detail.item.type === 'film'
              ? 'film'
              : type;

        const enriched = await enrichDetailWithTmdb({
          type: effectiveEnrichType,
          item: detail.item,
          upstreamEpisodes: detail.episodes,
          apiKey: tmdbApiKey,
        });

        const firstGenre = enriched.item.genre?.split(',')[0]?.trim() ?? '';
        let sameGenre: Item[] = [];
        if (firstGenre) {
          const cat = await fetchUpstreamCatalogue({
            q: '',
            type,
            genre: firstGenre,
            year: '',
            lang: '',
            sort: 'recent',
            page: 1,
          });
          sameGenre = cat.items.filter((x) => x.id !== String(enriched.item.id)).slice(0, 6);
        }

        const built: CachedDetailPayload = {
          item: enriched.item,
          cast: detail.cast,
          related: detail.related,
          sameGenre,
          episodes: enriched.episodes,
          seasonsMeta: enriched.seasonsMeta,
          tmdbRating: enriched.tmdbRating,
          ...(detail.providerDownloads.length > 0
            ? { providerDownloads: detail.providerDownloads }
            : {}),
        };
        return setCached(detailCacheKey, built, 180_000, 900_000);
      });
    }

    if (!baseDetail) {
      res.status(404).json({ error: 'Catalogue introuvable' });
      return;
    }

    const itemKey = `${type}:${id}`;
    const itemRatings = db.ratings.filter((r) => r.itemKey === itemKey);
    const count = itemRatings.length;
    const average =
      count > 0
        ? Math.round((itemRatings.reduce((sum, r) => sum + r.score, 0) / count) * 10) / 10
        : null;
    const myScore = auth
      ? (itemRatings.find((r) => r.userId === auth.user.id)?.score ?? null)
      : null;

    const isFilmDetail = type === 'film' || baseDetail.item?.type === 'film';
    const rawNumericId = /^\d+$/.test(id)
      ? Number(id)
      : /^\d+$/.test(String(baseDetail.item?.id ?? ''))
        ? Number(baseDetail.item?.id)
        : 0;
    const numericFilmId = isFilmDetail && rawNumericId > 0 ? rawNumericId : 0;
    const canDownload = Boolean(
      auth && (auth.user.role === 'admin' || canPlanAccessFilmDownloads(auth.user.id))
    );
    let filmDownloads: Awaited<ReturnType<typeof fetchFilmDownloads>> = [];
    if (numericFilmId > 0) {
      const [dlUrl, dlKey] = await Promise.all([
        getFilmDownloadApiUrl(),
        Promise.resolve(getFilmDownloadApiKey()),
      ]);
      if (dlUrl && dlKey) {
        filmDownloads = await fetchFilmDownloads(
          numericFilmId,
          {
            apiUrl: dlUrl,
            apiKey: dlKey,
          },
          (errInfo) => {
            recordErrorLog({
              level: 'warn',
              source: 'upstream',
              message: errInfo.reason,
              route: req.originalUrl,
              method: req.method,
              statusCode: errInfo.statusCode ?? null,
              context: {
                filmId: numericFilmId,
                apiUrl: dlUrl,
              },
            });
          }
        );
      }
    }
    const hasDownloads = filmDownloads.length > 0;
    const downloadLocked = hasDownloads && !canDownload;
    const downloadMessage = downloadLocked ? await getFilmDownloadMessage() : undefined;

    res.setHeader('Vary', 'Authorization, Cookie');
    res.setHeader('Cache-Control', 'private, no-cache');

    res.json({
      item: baseDetail.item,
      cast: baseDetail.cast,
      related: baseDetail.related,
      sameGenre: baseDetail.sameGenre,
      episodes: baseDetail.episodes,
      seasonsMeta: baseDetail.seasonsMeta,
      tmdbRating: baseDetail.tmdbRating,
      rating: { average, count, myScore },
      ...(baseDetail.providerDownloads?.length
        ? { providerDownloads: baseDetail.providerDownloads }
        : {}),
      ...(hasDownloads
        ? {
            downloads: canDownload ? filmDownloads : [],
            ...(downloadLocked
              ? {
                  lockedDownloads: filmDownloads.map(({ id: dlId, filename, quality, lang }) => ({
                    id: dlId,
                    filename,
                    quality,
                    ...(lang ? { lang } : {}),
                  })),
                }
              : {}),
            downloadCount: filmDownloads.length,
            downloadLocked,
            ...(downloadMessage ? { downloadMessage } : {}),
          }
        : {}),
    });
  });

  app.post('/api/downloads/episodes', async (req, res) => {
    const ip = getClientIp(req);
    const rl = consumeRateLimit(`ep_downloads:${ip}`, 60, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Trop de requêtes. Réessayez dans un instant.' });
      return;
    }

    const serieId = Number(req.body?.serieId);
    const rawEpisodes = Array.isArray(req.body?.episodes) ? req.body.episodes : [];
    if (!Number.isInteger(serieId) || serieId < 1 || rawEpisodes.length === 0) {
      res.status(400).json({ error: 'Paramètres invalides.' });
      return;
    }

    const sanitizedEpisodes: Array<{ saison: number; episode: number; episodeId?: number }> = [];
    for (const rawEp of rawEpisodes.slice(0, 100)) {
      if (!rawEp || typeof rawEp !== 'object') continue;
      const obj = rawEp as Record<string, unknown>;
      const saison = Number(obj.saison);
      const episode = Number(obj.episode);
      const episodeId = Number(obj.episodeId);
      if (
        Number.isInteger(saison) &&
        saison >= 0 &&
        saison <= 500 &&
        Number.isInteger(episode) &&
        episode >= 0 &&
        episode <= 5000
      ) {
        sanitizedEpisodes.push({
          saison,
          episode,
          ...(Number.isInteger(episodeId) && episodeId >= 1 ? { episodeId } : {}),
        });
      }
    }

    if (sanitizedEpisodes.length === 0) {
      res.status(400).json({ error: 'Aucun épisode valide fourni.' });
      return;
    }

    const [auth, dlUrl, dlKey] = await Promise.all([
      resolveAuth(req),
      getFilmDownloadApiUrl(),
      Promise.resolve(getFilmDownloadApiKey()),
    ]);

    res.setHeader('Vary', 'Authorization, Cookie');
    res.setHeader('Cache-Control', 'private, no-cache');

    if (!dlUrl || !dlKey) {
      const emptyPayload: EpisodeDownloadsBatchResponse = { serieId, items: {} };
      res.json(emptyPayload);
      return;
    }

    const canDownload = Boolean(
      auth && (auth.user.role === 'admin' || canPlanAccessFilmDownloads(auth.user.id))
    );

    const rawResults = await fetchEpisodesDownloadsBatch(
      { serieId, episodes: sanitizedEpisodes },
      { apiUrl: dlUrl, apiKey: dlKey },
      (errInfo) => {
        recordErrorLog({
          level: 'warn',
          source: 'upstream',
          message: errInfo.reason,
          route: req.originalUrl,
          method: req.method,
          statusCode: errInfo.statusCode ?? null,
          context: {
            serieId,
            apiUrl: dlUrl,
          },
        });
      }
    );

    const hasAny = Object.keys(rawResults).length > 0;
    const downloadMessage = hasAny && !canDownload ? await getFilmDownloadMessage() : undefined;

    const items: Record<string, EpisodeDownloadAvailability> = {};
    for (const [key, entry] of Object.entries(rawResults)) {
      items[key] = canDownload
        ? {
            saison: entry.saison,
            episode: entry.episode,
            count: entry.downloads.length,
            downloads: entry.downloads,
            downloadLocked: false,
          }
        : {
            saison: entry.saison,
            episode: entry.episode,
            count: entry.downloads.length,
            downloads: [],
            lockedDownloads: entry.downloads.map(({ id: dlId, filename, quality, lang }) => ({
              id: dlId,
              filename,
              quality,
              ...(lang ? { lang } : {}),
            })),
            downloadLocked: true,
            ...(downloadMessage ? { downloadMessage } : {}),
          };
    }

    const payload: EpisodeDownloadsBatchResponse = { serieId, items };
    res.json(payload);
  });

  // ─────────────────────────────────────────────────────────────────────────
  // PROTECTED DOWNLOAD LINKS (/linprotect/:token -> CAPTCHA -> Redirect)
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/linprotect/inspect', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Connexion requise pour accéder aux téléchargements.',
        requiresAuth: true,
        requiresPro: true,
      });
      return;
    }
    if (auth.user.role !== 'admin' && !canPlanAccessFilmDownloads(auth.user.id)) {
      res.status(403).json({
        error: await getFilmDownloadMessage(),
        requiresPro: true,
      });
      return;
    }

    const token = String(req.query.token ?? '').trim();
    const decrypted = decryptProtectedLink(token);
    if (!decrypted.ok) {
      res.status(decrypted.expired ? 410 : 400).json({ error: decrypted.error });
      return;
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      ok: true,
      filename: decrypted.data.filename,
      quality: decrypted.data.quality,
      challenge: createCaptchaChallenge(getClientIp(req)),
    });
  });

  app.post('/api/linprotect/unlock', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Connexion requise pour déverrouiller ce lien.',
        requiresAuth: true,
        requiresPro: true,
      });
      return;
    }
    if (auth.user.role !== 'admin' && !canPlanAccessFilmDownloads(auth.user.id)) {
      res.status(403).json({
        error: await getFilmDownloadMessage(),
        requiresPro: true,
      });
      return;
    }

    const token = String(req.body?.token ?? '').trim();
    const decrypted = decryptProtectedLink(token);
    if (!decrypted.ok) {
      res.status(decrypted.expired ? 410 : 400).json({ error: decrypted.error });
      return;
    }

    const ip = getClientIp(req);
    if (req.body?.humanChecked !== true) {
      res.status(400).json({
        error: 'Veuillez confirmer la vérification humaine avant de continuer.',
        challenge: createCaptchaChallenge(ip),
      });
      return;
    }

    const captchaCheck = verifyCaptchaChallenge({
      captchaToken: req.body?.captchaToken,
      captchaAnswer: req.body?.captchaAnswer,
      ip,
    });
    if (!captchaCheck.ok) {
      res.status(400).json({
        error: captchaCheck.error || 'Code de sécurité incorrect.',
        challenge: createCaptchaChallenge(ip),
      });
      return;
    }

    const rawMeta =
      req.body?.meta && typeof req.body.meta === 'object'
        ? (req.body.meta as Record<string, unknown>)
        : {};
    const rawMetaType = String(rawMeta.itemType ?? '').trim();
    const trackedType = (
      ['film', 'serie', 'anime', 'pinoy', 'custom'].includes(rawMetaType)
        ? rawMetaType
        : 'film'
    ) as 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
    const trackedId =
      String(rawMeta.itemId ?? '').trim().slice(0, 120) ||
      String(decrypted.data.filmId || 1);
    const trackedTitle =
      stripDangerousText(rawMeta.title ?? '', 160) || decrypted.data.filename;
    const trackedPoster = typeof rawMeta.poster === 'string' ? rawMeta.poster : null;

    recordDownloadEvent({
      channel: 'link_protect',
      provider: '1fichier',
      itemType: trackedType,
      itemId: trackedId,
      title: trackedTitle,
      poster: trackedPoster,
      viewerKey: `u:${auth.user.id}`,
      req,
    });

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({
      ok: true,
      url: decrypted.data.url,
      filename: decrypted.data.filename,
      quality: decrypted.data.quality,
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // PLAYER LAUNCH & SAME-ORIGIN STREAM PROXY
  // ─────────────────────────────────────────────────────────────────────────
  app.post('/api/player/open', async (req, res) => {
    const auth = await resolveAuth(req);
    const rawItem = req.body?.item as Item | undefined;
    if (!rawItem || !rawItem.id || !rawItem.titre) {
      res.status(400).json({ error: 'Titre invalide' });
      return;
    }
    const tmdb = req.body?.tmdb ? String(req.body.tmdb).replace(/\D/g, '') : null;
    const season = Math.max(1, Math.min(500, Number(req.body?.season) || 1));
    const episode = Math.max(1, Math.min(5000, Number(req.body?.episode) || 1));

    const templates = await getPlayerTemplates();
    const isMember = Boolean(auth);
    const { template: planTpl, plan } = resolvePlanTemplateForUser(
      auth?.user.id ?? null,
      rawItem.item_type,
      templates
    );

    let resolvedPath = fillTemplate(planTpl, {
      id: rawItem.id,
      tmdb: tmdb || rawItem.tmdbId || null,
      s: season,
      e: episode,
    });

    if (!resolvedPath) {
      const fallbackTpl =
        plan.tier === 'pro'
          ? rawItem.item_type === 'film'
            ? templates.player_member_film
            : templates.player_member_serie
          : rawItem.item_type === 'film'
            ? templates.player_guest_film
            : templates.player_guest_serie;
      resolvedPath = fillTemplate(fallbackTpl, {
        id: rawItem.id,
        tmdb: tmdb || rawItem.tmdbId || null,
        s: season,
        e: episode,
      });
    }

    if (!resolvedPath && !isMember) {
      resolvedPath = fillTemplate(
        rawItem.item_type === 'film' ? templates.player_member_film : templates.player_member_serie,
        { id: rawItem.id, tmdb, s: season, e: episode }
      );
    }

    if (!resolvedPath) {
      res.status(400).json({ error: 'Lecteur indisponible pour ce titre.' });
      return;
    }

    const rawTypeStr = String(rawItem.item_type || 'film');
    const normalizedPlayType = (
      rawTypeStr.startsWith('custom:') ? 'custom' : rawTypeStr
    ) as 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
    recordPlayEvent({
      itemType: normalizedPlayType,
      itemId: String(rawItem.id),
      title: rawItem.titre,
      poster: rawItem.poster ?? null,
      moduleSlug: rawTypeStr.startsWith('custom:') ? rawTypeStr.slice(7) : null,
      req,
    });

    if (auth) {
      if (isSupabaseEnabled() && auth.sbClient && isSupabaseHealthyNow()) {
        try {
          await auth.sbClient.from('watch_events').insert({
            user_id: auth.user.id,
            item_id: rawItem.id,
            item_type: rawItem.item_type,
            item: rawItem,
          });
          invalidateSbMemberCache(auth.user.id);
        } catch {
          // Non-fatal if Supabase watch_events insert fails transiently
        }
      }
      db.watchEvents.unshift({
        id: crypto.randomUUID(),
        userId: auth.user.id,
        item: rawItem,
        season,
        episode,
        viewedAt: new Date().toISOString(),
      });
      if (db.watchEvents.length > 500) db.watchEvents = db.watchEvents.slice(0, 500);

      // Watch history tracking — keep the 6 most recent watched titles
      const list = db.watchProgress[auth.user.id] ?? [];
      const epCode = `S${season}E${episode}`;
      const idx = list.findIndex(
        (p) => p.item.id === rawItem.id && p.item.item_type === rawItem.item_type
      );
      let entry: WatchProgress;
      if (idx >= 0) {
        const prev = list[idx];
        const watchedSet = new Set([...prev.watchedEpisodes, epCode]);
        list.splice(idx, 1);
        entry = {
          item: rawItem,
          tmdbId: tmdb || rawItem.tmdbId || prev.tmdbId,
          season,
          episode,
          updatedAt: new Date().toISOString(),
          watchedEpisodes: [...watchedSet],
        };
      } else {
        entry = {
          item: rawItem,
          tmdbId: tmdb || rawItem.tmdbId || null,
          season,
          episode,
          updatedAt: new Date().toISOString(),
          watchedEpisodes: [epCode],
        };
      }
      list.unshift(entry);
      db.watchProgress[auth.user.id] = list.slice(0, 6);
      saveDb(db);

      res.cookie('streamwall_watch', auth.token, getSessionCookieOptions(req, {
        path: '/api/public/watch',
        maxAge: 35 * 86_400_000,
      }));
    }

    const embedProvider = await getEmbedProvider();
    const normalizedForProxy = stripOriginFromTemplate(resolvedPath, embedProvider);
    const finalUrl = isFullUrlTemplate(normalizedForProxy)
      ? normalizedForProxy
      : `/api/public/watch/${normalizedForProxy.replace(/^\/+/, '')}`;

    res.json({
      url: finalUrl,
      member: isMember,
      season,
      episode,
    });
  });

  app.all(['/player/proxy/*', '/proxy/*', '/report.php', '/pinoy_report.php', '/api/loader.php'], async (req, res) => {
    const embedProvider = await getEmbedProvider();
    let upstreamBase = embedProvider;
    const refererHeader = String(req.headers.referer ?? '');
    if (req.path === '/pinoy_report.php' || refererHeader.includes('/api/public/watch/pinoy/')) {
      const pinoyTpl = await getPinoyPlayerTemplate();
      if (pinoyTpl) {
        try {
          upstreamBase = new URL(pinoyTpl.replace(/\{id\}/gi, '1').replace(/\{slug\}/gi, 'film')).origin;
        } catch {
          upstreamBase = embedProvider;
        }
      }
    } else {
      const customMatch = refererHeader.match(/\/api\/public\/watch\/custom\/([a-z0-9-]+)\//i);
      if (customMatch) {
        const customMod = getCustomModule(customMatch[1]);
        if (customMod?.player.playerUrlTemplate) {
          try {
            upstreamBase = new URL(
              customMod.player.playerUrlTemplate
                .replace(/\{id\}/gi, '1')
                .replace(/\{slug\}/gi, 'item')
            ).origin;
          } catch {
            upstreamBase = embedProvider;
          }
        }
      }
    }

    const cleanBase = String(upstreamBase || '').trim().replace(/\/+$/, '');
    const rawRel = String(req.originalUrl || '');
    if (!cleanBase || !rawRel.startsWith('/') || rawRel.startsWith('//') || /[\r\n]/.test(rawRel)) {
      res.status(400).json({ error: 'Invalid player proxy target' });
      return;
    }

    let baseUrlObj: URL;
    let targetUrlObj: URL;
    try {
      baseUrlObj = new URL(cleanBase);
      targetUrlObj = new URL(rawRel, baseUrlObj);
      if (targetUrlObj.origin !== baseUrlObj.origin || !/^https?:$/.test(targetUrlObj.protocol)) {
        res.status(400).json({ error: 'Invalid player proxy target' });
        return;
      }
    } catch {
      res.status(502).json({ error: 'Upstream player resolver not configured' });
      return;
    }

    const isReportEndpoint = req.path === '/report.php' || req.path === '/pinoy_report.php';
    // Slow resolver proxies (e.g. /player/proxy/sx/sx.php) can take 60s+ to respond.
    // Keep timeout below httpServer.requestTimeout (120s) and Cloudflare's 100s origin limit.
    const timeoutMs = isReportEndpoint ? 20_000 : 95_000;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
    const onClientClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const contentTypeHeader = req.headers['content-type']
        ? String(req.headers['content-type'])
        : undefined;
      let forwardBody: string | undefined;
      if (!['GET', 'HEAD'].includes(req.method)) {
        const isJsonBody = contentTypeHeader?.toLowerCase().includes('application/json');
        if (isJsonBody) {
          forwardBody = JSON.stringify(req.body ?? {});
        } else if (
          contentTypeHeader?.toLowerCase().includes('application/x-www-form-urlencoded') &&
          req.body &&
          typeof req.body === 'object' &&
          Object.keys(req.body as Record<string, unknown>).length > 0
        ) {
          const params = new URLSearchParams();
          for (const [k, v] of Object.entries(req.body as Record<string, unknown>)) {
            if (v !== undefined && v !== null) params.append(k, String(v));
          }
          forwardBody = params.toString();
        } else if (!req.readableEnded) {
          const chunks: Buffer[] = [];
          let totalBytes = 0;
          const maxBytes = 1024 * 1024;
          for await (const chunk of req) {
            const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += b.length;
            if (totalBytes > maxBytes) {
              res.status(413).json({ error: 'Request payload too large' });
              return;
            }
            chunks.push(b);
          }
          forwardBody = Buffer.concat(chunks).toString('utf8');
        } else {
          forwardBody = JSON.stringify(req.body ?? {});
        }
      }

      const upstream = await fetch(targetUrlObj.toString(), {
        method: req.method,
        headers: {
          'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall Proxy)',
          referer: `${baseUrlObj.origin}/`,
          origin: baseUrlObj.origin,
          ...(req.headers.accept ? { accept: String(req.headers.accept) } : {}),
          ...(contentTypeHeader ? { 'content-type': contentTypeHeader } : {}),
        },
        body: forwardBody,
        signal: controller.signal,
      });
      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (!res.headersSent) {
        res
          .status(upstream.status)
          .setHeader('content-type', contentType)
          .setHeader('cache-control', 'no-store')
          .send(buf);
      }
    } catch (err) {
      if (res.headersSent || (controller.signal.aborted && !timedOut)) {
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `[PlayerProxy] ${req.method} ${req.path} failed (${timedOut ? `timeout after ${timeoutMs}ms` : message})`
      );
      if (timedOut) {
        res.status(504).json({ error: 'Upstream player resolver timed out' });
      } else {
        res.status(502).json({ error: 'Upstream player resolver unreachable' });
      }
    } finally {
      clearTimeout(timer);
      res.off('close', onClientClose);
    }
  });

  const renderEmbedFallbackHtml = (): string => `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    body { margin: 0; height: 100vh; display: grid; place-items: center; background: #0b0e17; color: #f3f4f6; font-family: system-ui, sans-serif; text-align: center; padding: 24px; }
    .box { max-width: 440px; border: 1px solid rgba(255,255,255,0.12); border-radius: 14px; padding: 28px; background: #131826; }
    h2 { margin: 0 0 8px; font-size: 18px; color: #f5b938; }
    p { margin: 0 0 18px; font-size: 13px; line-height: 1.5; color: #9ca3af; }
    .reload-btn { display: inline-flex; align-items: center; justify-content: center; gap: 8px; border: 0; border-radius: 10px; background: #f5b938; color: #0b0e17; font-size: 13px; font-weight: 700; padding: 10px 18px; cursor: pointer; transition: opacity 0.15s ease; }
    .reload-btn:hover { opacity: 0.9; }
    .reload-btn:disabled { opacity: 0.6; cursor: wait; }
  </style>
</head>
<body>
  <div class="box">
    <h2>Player ne répond pas</h2>
    <p>Le lecteur vidéo n’a pas répondu dans le délai imparti.</p>
    <button type="button" class="reload-btn" onclick="this.disabled=true;this.textContent='Chargement…';window.location.reload();">Recharger</button>
  </div>
</body>
</html>`;

  app.get(['/api/public/watch/pinoy/:id', '/api/public/watch/pinoy/:id/:slug'], async (req, res) => {
    if (!isPinoyModuleActive()) {
      res.status(404).send('Lecteur Pinoy désactivé ou supprimé');
      return;
    }
    const rawId = String(req.params.id ?? '').trim();
    if (!/^\d{1,12}$/.test(rawId)) {
      res.status(400).send('Identifiant Pinoy invalide');
      return;
    }
    const rawSlug = String(req.params.slug ?? 'film').trim().slice(0, 200);
    const safeSlug = /^[a-zA-Z0-9._-]+$/.test(rawSlug) ? rawSlug : 'film';

    const [playerTemplate, mediaBaseUrl] = await Promise.all([
      getPinoyPlayerTemplate(),
      getPinoyMediaBaseUrl(),
    ]);
    const targetUrl = resolvePinoyPlayerUrl(playerTemplate, {
      id: Number(rawId),
      slug: safeSlug,
    });
    if (!targetUrl) {
      res.status(404).send('Lecteur Pinoy non configuré');
      return;
    }

    try {
      const parsedTarget = new URL(targetUrl);
      const upstreamOrigin = parsedTarget.origin;
      const effectiveMediaOrigin = (mediaBaseUrl || upstreamOrigin).replace(/\/+$/, '');
      const upstream = await fetch(targetUrl, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall Proxy)',
          referer: `${upstreamOrigin}/`,
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      let html = await upstream.text();
      html = html.replace(/(["'])\/assets\//g, '$1/api/embed-assets/');
      html = html.replace(/url\(\s*\/assets\//gi, 'url(/api/embed-assets/');
      html = html.replace(/(["'(])\/uploads\//g, `$1${effectiveMediaOrigin}/uploads/`);
      res
        .status(200)
        .setHeader('content-type', 'text/html; charset=utf-8')
        .setHeader('cache-control', 'private, no-store')
        .send(html);
    } catch {
      res
        .status(200)
        .setHeader('content-type', 'text/html; charset=utf-8')
        .setHeader('cache-control', 'private, no-store')
        .send(renderEmbedFallbackHtml());
    }
  });

  app.get(
    ['/api/public/watch/custom/:slug/:id', '/api/public/watch/custom/:slug/:id/:itemKey'],
    async (req, res) => {
      const mod = getCustomModule(String(req.params.slug ?? ''));
      if (!mod || !mod.enabled) {
        res.status(404).send('Lecteur introuvable');
        return;
      }
      const rawId = String(req.params.id ?? '').trim().slice(0, 120);
      const rawItemKey = String(req.params.itemKey ?? rawId).trim().slice(0, 200);
      if (!rawId || !/^[a-zA-Z0-9._-]+$/.test(rawId) || !/^[a-zA-Z0-9._-]+$/.test(rawItemKey)) {
        res.status(400).send('Identifiant lecteur invalide');
        return;
      }
      const targetUrl = resolveCustomPlayerUrl(mod.player.playerUrlTemplate, {
        id: rawId,
        slug: rawItemKey,
        routeKey: rawItemKey,
      });
      if (!targetUrl) {
        res.status(404).send('Modèle de lecteur non configuré');
        return;
      }
      try {
        const parsedTarget = new URL(targetUrl);
        const upstreamOrigin = parsedTarget.origin;
        const effectiveMediaOrigin = (mod.endpoints.mediaBaseUrl || upstreamOrigin).replace(/\/+$/, '');
        const upstream = await fetch(targetUrl, {
          headers: {
            'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall Proxy)',
            referer: `${upstreamOrigin}/`,
          },
          signal: AbortSignal.timeout(12_000),
        });
        if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
        let html = await upstream.text();
        html = html.replace(/(["'])\/assets\//g, '$1/api/embed-assets/');
        html = html.replace(/url\(\s*\/assets\//gi, 'url(/api/embed-assets/');
        html = html.replace(/(["'(])\/uploads\//g, `$1${effectiveMediaOrigin}/uploads/`);
        res
          .status(200)
          .setHeader('content-type', 'text/html; charset=utf-8')
          .setHeader('cache-control', 'private, no-store')
          .send(html);
      } catch {
        res
          .status(200)
          .setHeader('content-type', 'text/html; charset=utf-8')
          .setHeader('cache-control', 'private, no-store')
          .send(renderEmbedFallbackHtml());
      }
    }
  );

  app.get('/api/embed-assets/*', async (req, res) => {
    const assetPath = String((req.params as Record<string, string>)[0] ?? '').replace(/^\/+/, '');
    if (!assetPath || assetPath.includes('..')) {
      res.status(400).end();
      return;
    }
    const embedProvider = await getEmbedProvider();
    try {
      const upstream = await fetch(`${embedProvider}/assets/${assetPath}`, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall Proxy)',
          referer: `${embedProvider}/`,
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isJs = /javascript|ecmascript/i.test(contentType) || /\.m?js(\?|$)/i.test(assetPath);
      const isCss = /text\/css/i.test(contentType) || /\.css(\?|$)/i.test(assetPath);
      if (isJs || isCss) {
        let text = await upstream.text();
        if (isJs) {
          const t = await getPlayerTemplates();
          const allTemplates = [
            t.player_guest_film,
            t.player_guest_serie,
            t.player_member_film,
            t.player_member_serie,
            ...getAllPlanTemplates(),
          ];
          text = rewriteEmbedNavigationUrls(text, allTemplates, embedProvider);
        } else {
          text = text.replace(/url\(\s*\/assets\//gi, 'url(/api/embed-assets/');
        }
        res
          .status(200)
          .setHeader('content-type', contentType)
          .setHeader('cache-control', 'private, no-cache')
          .send(text);
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res
        .status(200)
        .setHeader('content-type', contentType)
        .setHeader('cache-control', 'public, max-age=3600')
        .send(buf);
    } catch {
      res.status(502).end();
    }
  });

  app.get('/api/public/watch/*', async (req, res) => {
    const splat = String((req.params as Record<string, string>)[0] ?? '').replace(/^\/+|\/+$/g, '');
    const t = await getPlayerTemplates();
    const embedProvider = await getEmbedProvider();
    const planTemplates = getAllPlanTemplates();
    const allTemplates = [
      t.player_guest_film,
      t.player_guest_serie,
      t.player_member_film,
      t.player_member_serie,
      ...planTemplates,
    ];
    const isGuestPath =
      matchesTemplate(t.player_guest_film, splat, embedProvider) ||
      matchesTemplate(t.player_guest_serie, splat, embedProvider);
    const isMemberPath =
      matchesTemplate(t.player_member_film, splat, embedProvider) ||
      matchesTemplate(t.player_member_serie, splat, embedProvider);
    const isPlanPath = planTemplates.some((tpl) => matchesTemplate(tpl, splat, embedProvider));

    if (!isGuestPath && !isMemberPath && !isPlanPath) {
      res.status(404).send('Lecteur introuvable');
      return;
    }

    try {
      const upstream = await fetch(`${embedProvider}/${splat}`, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall Proxy)',
          referer: `${embedProvider}/`,
        },
        signal: AbortSignal.timeout(12_000),
      });
      if (!upstream.ok) throw new Error(`HTTP ${upstream.status}`);
      let html = await upstream.text();
      // Do NOT inject <base href> so relative fetch('/player/proxy/...'), fetch('/report.php'), and fetch('/api/loader.php') hit our same-origin proxy cleanly without CORS errors!
      html = rewriteEmbedNavigationUrls(html, allTemplates, embedProvider);
      res
        .status(200)
        .setHeader('content-type', 'text/html; charset=utf-8')
        .setHeader('cache-control', 'private, no-store')
        .send(html);
    } catch {
      res
        .status(200)
        .setHeader('content-type', 'text/html; charset=utf-8')
        .setHeader('cache-control', 'private, no-store')
        .send(renderEmbedFallbackHtml());
    }
  });

  // ─────────────────────────────────────────────────────────────────────────
  // MEMBER DATA, FAVORITES, PROGRESS, PROFILE, RATINGS, COMMENTS & FRIENDS
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/member', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    const progress = (db.watchProgress[auth.user.id] ?? [])
      .slice()
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, 6);

    const mapFriendRequests = (userId: string) => {
      const { incoming, outgoing } = listUserFriendRequests(userId);
      return {
        incomingFriendRequests: incoming.map((r) => ({
          ...r,
          fromAvatar: resolveUserAvatar(r.fromUserId, r.fromAvatar),
          fromIsPro: isUserPro(r.fromUserId),
          toAvatar: resolveUserAvatar(r.toUserId, r.toAvatar),
          toIsPro: isUserPro(r.toUserId),
        })),
        outgoingFriendRequests: outgoing.map((r) => ({
          ...r,
          fromAvatar: resolveUserAvatar(r.fromUserId, r.fromAvatar),
          fromIsPro: isUserPro(r.fromUserId),
          toAvatar: resolveUserAvatar(r.toUserId, r.toAvatar),
          toIsPro: isUserPro(r.toUserId),
        })),
      };
    };

    const mergeFavoriteItems = (primary: Item[], secondary: Item[]): Item[] => {
      const seen = new Set<string>();
      const out: Item[] = [];
      for (const fav of [...primary, ...secondary]) {
        if (!fav || fav.id === undefined || fav.id === null) continue;
        const normId = String(fav.id).trim();
        const normType = String(fav.item_type || '').trim();
        if (!normId || !normType) continue;
        const key = `${normType}:${normId}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ ...fav, id: normId });
        }
      }
      return out;
    };

    if (isSupabaseEnabled() && auth.sbClient && isSupabaseHealthyNow()) {
      try {
        const sbData = await sbGetMemberData(auth.sbClient, auth.user);
        const enrichedFriends = sbData.friends.map((f) => ({
          ...f,
          avatar: resolveUserAvatar(f.id, f.avatar),
          isPro: isUserPro(f.id),
        }));
        const mergedFavorites = mergeFavoriteItems(sbData.favorites, db.favorites[auth.user.id] ?? []);
        const localHistory = db.watchEvents.filter((w) => w.userId === auth.user.id);
        res.json({
          ...sbData,
          favorites: mergedFavorites,
          profile: auth.user,
          friends: enrichedFriends,
          ...mapFriendRequests(auth.user.id),
          progress,
          history: dedupTop6History(sbData.history.length > 0 ? sbData.history : localHistory),
        });
        return;
      } catch {
        // Fall through cleanly to local SQLite member data
      }
    }

    const favorites = mergeFavoriteItems(db.favorites[auth.user.id] ?? [], []);
    const history = dedupTop6History(db.watchEvents.filter((w) => w.userId === auth.user.id));

    const friendLinks = db.friendships.filter((f) => f.userId === auth.user.id);
    const friends = friendLinks
      .map((link) => {
        const fu = db.users.find((u) => u.id === link.friendId);
        if (!fu) return null;
        const recent = db.watchEvents
          .filter((w) => w.userId === fu.id)
          .sort((a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime())[0];
        return {
          id: fu.id,
          username: fu.username,
          avatar: resolveUserAvatar(fu.id, fu.avatar),
          isPro: isUserPro(fu.id),
          online: false,
          currentItem: null,
          recentWatch: recent ? { item: recent.item, viewedAt: recent.viewedAt } : null,
        };
      })
      .filter(Boolean);

    res.json({
      profile: auth.user,
      favorites,
      progress,
      history,
      friends,
      ...mapFriendRequests(auth.user.id),
    });
  });

  app.post('/api/favorites/toggle', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const rawItem = req.body?.item as Item | undefined;
    const normalizedId =
      rawItem?.id !== undefined && rawItem?.id !== null ? String(rawItem.id).trim() : '';
    const normalizedTitle = typeof rawItem?.titre === 'string' ? rawItem.titre.trim() : '';
    const normalizedType = String(rawItem?.item_type || '').trim();
    if (
      !rawItem ||
      !normalizedId ||
      !normalizedTitle ||
      !/^(film|serie|anime|pinoy|custom:[a-z0-9-]+)$/.test(normalizedType)
    ) {
      res.status(400).json({ error: 'Titre invalide' });
      return;
    }

    const item: Item = {
      ...rawItem,
      id: normalizedId,
      titre: normalizedTitle,
      item_type: normalizedType as Item['item_type'],
    };

    const mergeFavoritesList = (primary: Item[], secondary: Item[]): Item[] => {
      const seen = new Set<string>();
      const out: Item[] = [];
      for (const fav of [...primary, ...secondary]) {
        if (!fav || fav.id === undefined || fav.id === null) continue;
        const normId = String(fav.id).trim();
        const normType = String(fav.item_type || '').trim();
        if (!normId || !normType) continue;
        const key = `${normType}:${normId}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ ...fav, id: normId });
        }
      }
      return out;
    };

    if (isSupabaseEnabled() && auth.sbClient && isSupabaseHealthyNow()) {
      try {
        const localList = db.favorites[auth.user.id] ?? [];
        const existsLocally = localList.some(
          (f) => String(f.id).trim() === item.id && f.item_type === item.item_type
        );

        const { data: existing, error: selectErr } = await auth.sbClient
          .from('favorites')
          .select('item_id')
          .eq('user_id', auth.user.id)
          .eq('item_type', item.item_type)
          .eq('item_id', item.id)
          .maybeSingle();

        if ((!selectErr && existing) || existsLocally) {
          if (!selectErr && existing) {
            await auth.sbClient
              .from('favorites')
              .delete()
              .eq('user_id', auth.user.id)
              .eq('item_type', item.item_type)
              .eq('item_id', item.id);
          }
          if (existsLocally) {
            db.favorites[auth.user.id] = localList.filter(
              (f) => !(String(f.id).trim() === item.id && f.item_type === item.item_type)
            );
            saveDb(db);
          }
          invalidateSbMemberCache(auth.user.id);
          const sbData = await sbGetMemberData(auth.sbClient, auth.user);
          const merged = mergeFavoritesList(sbData.favorites, db.favorites[auth.user.id] ?? []);
          res.json({ saved: false, favorites: merged });
          return;
        }

        const { error: insertErr } = await auth.sbClient.from('favorites').insert({
          user_id: auth.user.id,
          item_type: item.item_type,
          item_id: item.id,
          item,
        });
        if (insertErr) {
          db.favorites[auth.user.id] = [
            item,
            ...localList.filter(
              (f) => !(String(f.id).trim() === item.id && f.item_type === item.item_type)
            ),
          ];
          saveDb(db);
        }
        invalidateSbMemberCache(auth.user.id);
        const sbData = await sbGetMemberData(auth.sbClient, auth.user);
        const merged = mergeFavoritesList(sbData.favorites, db.favorites[auth.user.id] ?? []);
        res.json({ saved: true, favorites: merged });
        return;
      } catch {
        // Fall back to local SQLite favorites toggle when Supabase fails transiently
      }
    }

    const current = db.favorites[auth.user.id] ?? [];
    const exists = current.some(
      (f) => String(f.id).trim() === item.id && f.item_type === item.item_type
    );
    db.favorites[auth.user.id] = exists
      ? current.filter((f) => !(String(f.id).trim() === item.id && f.item_type === item.item_type))
      : [item, ...current];
    saveDb(db);
    res.json({ saved: !exists, favorites: db.favorites[auth.user.id] });
  });

  app.delete('/api/progress/:type/:id', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const { type, id } = req.params;
    db.watchProgress[auth.user.id] = (db.watchProgress[auth.user.id] ?? []).filter(
      (p) => !(p.item.item_type === type && p.item.id === id)
    );
    saveDb(db);
    res.json({ ok: true });
  });

  app.delete('/api/history', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    db.watchEvents = db.watchEvents.filter((w) => w.userId !== auth.user.id);
    db.watchProgress[auth.user.id] = [];
    saveDb(db);
    res.json({ ok: true });
  });

  app.put('/api/profile', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    // Username is immutable once created
    if (
      typeof req.body?.username === 'string' &&
      req.body.username.trim() &&
      req.body.username.trim().toLowerCase() !== auth.user.username.toLowerCase()
    ) {
      res.status(403).json({ error: 'Le pseudo est définitif et ne peut plus être modifié.' });
      return;
    }

    // No photo uploads: users pick a curated avatar ID or get a random avatar
    const requestedAvatar =
      typeof req.body?.avatar === 'string' ? req.body.avatar.trim() : null;
    const chosenAvatar = setUserAvatarChoice(auth.user.id, requestedAvatar);

    if (isSupabaseEnabled() && auth.sbClient) {
      const refreshed = await sbResolveUser(auth.token, { skipCache: true });
      res.json({
        profile: enrichUserProfile(
          refreshed?.user ?? { ...auth.user, avatar: chosenAvatar }
        ),
      });
      return;
    }

    const user = db.users.find((u) => u.id === auth.user.id);
    if (!user) {
      res.status(404).json({ error: 'Utilisateur introuvable' });
      return;
    }
    user.avatar = chosenAvatar;
    for (const c of db.comments) {
      if (c.userId === user.id) {
        c.avatar = chosenAvatar;
      }
    }
    saveDb(db);
    res.json({
      profile: enrichUserProfile({
        id: user.id,
        email: user.email,
        username: user.username,
        avatar: chosenAvatar,
        role: user.role,
        createdAt: user.createdAt,
      }),
    });
  });

  function formatEmailCooldownError(status: ReturnType<typeof getUserEmailChangeStatus>): string {
    const lastStr = status.lastEmailChangedAt
      ? new Date(status.lastEmailChangedAt).toLocaleDateString('fr-FR')
      : '';
    const nextStr = status.nextEmailChangeAt
      ? new Date(status.nextEmailChangeAt).toLocaleDateString('fr-FR')
      : '';
    return `Vous avez déjà modifié votre adresse email${lastStr ? ` le ${lastStr}` : ''}. Une seule modification par mois est autorisée${nextStr ? ` (prochaine modification possible le ${nextStr}, dans ${status.remainingDays} jour${status.remainingDays > 1 ? 's' : ''})` : ''}.`;
  }

  async function handleEmailChangeCodeRequest(req: express.Request, res: express.Response) {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const cooldown = getUserEmailChangeStatus(auth.user.id);
    if (cooldown.blocked) {
      res.status(429).json({ error: formatEmailCooldownError(cooldown) });
      return;
    }
    const newEmail = String(req.body?.email ?? '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
      res.status(400).json({ error: 'Veuillez indiquer une adresse email valide.' });
      return;
    }
    const previousEmail = auth.user.email.trim().toLowerCase();
    if (newEmail === previousEmail) {
      res.status(400).json({ error: 'Cette adresse email est déjà associée à votre compte.' });
      return;
    }
    if (await isEmailTaken(newEmail)) {
      res.status(409).json({ error: 'Cette adresse email est déjà utilisée par un autre compte.' });
      return;
    }
    if (!isSmtpReady()) {
      res.status(400).json({
        error:
          'Aucune passerelle email (SMTP / Resend / Brevo) n’est configurée en administration pour envoyer le code à 6 chiffres.',
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();
    const key = `email_change:${auth.user.id}`;
    otpChallenges[key] = {
      purpose: 'email_change',
      userId: auth.user.id,
      email: newEmail,
      newEmail,
      username: auth.user.username,
      code,
      createdAt: now,
      expiresAt: now + 15 * 60_000,
      lastSentAt: now,
      attempts: 0,
    };
    saveOtpChallenges();

    const mailRes = await sendEmailChangeVerificationEmail({
      to: newEmail,
      oldEmail: auth.user.email,
      username: auth.user.username,
      code,
    });
    if (!mailRes.ok) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(502).json({
        error: `Échec de l’envoi du code de confirmation : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }

    res.json({
      ok: true,
      requiresCode: true,
      requiresConfirmation: true,
      email: newEmail,
      expiresInMinutes: 15,
      message: `Un code de confirmation à 6 chiffres vient d’être envoyé à ${newEmail}.`,
    });
  }

  app.put('/api/profile/email', handleEmailChangeCodeRequest);
  app.post('/api/profile/email/request-code', handleEmailChangeCodeRequest);

  app.post('/api/profile/email/resend-code', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const cooldown = getUserEmailChangeStatus(auth.user.id);
    if (cooldown.blocked) {
      res.status(429).json({ error: formatEmailCooldownError(cooldown) });
      return;
    }
    const key = `email_change:${auth.user.id}`;
    const challenge = otpChallenges[key];
    if (!challenge || challenge.expiresAt <= Date.now() || !challenge.newEmail) {
      res.status(400).json({
        error: 'Demande de changement d’email expirée. Veuillez recommencer.',
      });
      return;
    }
    const waitMs = 20_000 - (Date.now() - challenge.lastSentAt);
    if (waitMs > 0) {
      res.status(429).json({
        error: `Patientez ${Math.ceil(waitMs / 1000)}s avant de renvoyer un code.`,
      });
      return;
    }

    const newCode = String(crypto.randomInt(100000, 1000000));
    challenge.code = newCode;
    challenge.expiresAt = Date.now() + 15 * 60_000;
    challenge.lastSentAt = Date.now();
    challenge.attempts = 0;
    saveOtpChallenges();

    const mailRes = await sendEmailChangeVerificationEmail({
      to: challenge.newEmail,
      oldEmail: auth.user.email,
      username: auth.user.username,
      code: newCode,
    });
    if (!mailRes.ok) {
      res.status(502).json({
        error: `Échec du renvoi du code : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }
    res.json({
      ok: true,
      message: `Un nouveau code à 6 chiffres vient d’être envoyé à ${challenge.newEmail}.`,
    });
  });

  app.post('/api/profile/email/verify-code', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const cooldown = getUserEmailChangeStatus(auth.user.id);
    if (cooldown.blocked) {
      res.status(429).json({ error: formatEmailCooldownError(cooldown) });
      return;
    }
    const code = String(req.body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      res.status(400).json({ error: 'Veuillez saisir le code complet à 6 chiffres.' });
      return;
    }

    const key = `email_change:${auth.user.id}`;
    const challenge = otpChallenges[key];
    if (!challenge || challenge.expiresAt <= Date.now() || !challenge.newEmail) {
      if (challenge) {
        delete otpChallenges[key];
        saveOtpChallenges();
      }
      res.status(400).json({
        error: 'Code expiré ou introuvable. Veuillez redemander un code.',
      });
      return;
    }

    if (challenge.attempts >= 3) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(429).json({
        error: 'Trop de tentatives incorrectes (3/3). Veuillez redemander un code.',
      });
      return;
    }

    if (challenge.code !== code) {
      challenge.attempts += 1;
      saveOtpChallenges();
      const remaining = Math.max(0, 3 - challenge.attempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Code à 6 chiffres incorrect (${remaining} tentative${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}).`
            : 'Code incorrect. Veuillez redemander un code.',
      });
      return;
    }

    const newEmail = challenge.newEmail;
    if (await isEmailTaken(newEmail)) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(409).json({ error: 'Cette adresse email est déjà utilisée par un autre compte.' });
      return;
    }

    let updatedBase: UserProfile = { ...auth.user, email: newEmail };
    if (isSupabaseEnabled() && auth.sbClient) {
      const adminSb = createAdminClient();
      if (!adminSb) {
        res.status(400).json({
          error: 'Clé SUPABASE_SERVICE_ROLE_KEY requise pour valider le changement d’adresse email.',
        });
        return;
      }
      const { error: adminErr } = await adminSb.auth.admin.updateUserById(auth.user.id, {
        email: newEmail,
        email_confirm: true,
      });
      if (adminErr) {
        res.status(400).json({ error: adminErr.message });
        return;
      }
      try {
        await adminSb.from('profiles').update({ contact_email: newEmail }).eq('id', auth.user.id);
      } catch {
        // Non-fatal
      }
      registerUserDirectoryEntry(auth.user.id, newEmail, auth.user.username);
    } else {
      const user = db.users.find((u) => u.id === auth.user.id);
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }
      user.email = newEmail;
      saveDb(db);
      registerUserDirectoryEntry(user.id, newEmail, user.username);
      updatedBase = {
        id: user.id,
        email: user.email,
        username: user.username,
        avatar: user.avatar,
        role: user.role,
        createdAt: user.createdAt,
      };
    }

    recordUserEmailChanged(auth.user.id);
    const updatedProfile = enrichUserProfile(updatedBase);
    delete otpChallenges[key];
    saveOtpChallenges();
    res.json({
      ok: true,
      profile: updatedProfile,
      message: 'Adresse email vérifiée et mise à jour avec succès.',
    });
  });

  app.post('/api/profile/password/request-code', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const newPassword = String(req.body?.newPassword ?? '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }
    if (!isSmtpReady()) {
      res.status(400).json({
        error:
          'Aucune passerelle email (SMTP / Resend / Brevo) n’est configurée en administration pour envoyer le code à 6 chiffres.',
      });
      return;
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const now = Date.now();
    const key = `password_change:${auth.user.id}`;
    otpChallenges[key] = {
      purpose: 'password_change',
      userId: auth.user.id,
      email: auth.user.email,
      username: auth.user.username,
      newPassword,
      code,
      createdAt: now,
      expiresAt: now + 15 * 60_000,
      lastSentAt: now,
      attempts: 0,
    };
    saveOtpChallenges();

    const mailRes = await sendPasswordChangeVerificationEmail({
      to: auth.user.email,
      username: auth.user.username,
      code,
    });
    if (!mailRes.ok) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(502).json({
        error: `Échec de l’envoi du code de confirmation : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }

    res.json({
      ok: true,
      requiresCode: true,
      email: auth.user.email,
      expiresInMinutes: 15,
      message: `Un code de confirmation à 6 chiffres vient d’être envoyé à ${auth.user.email}.`,
    });
  });

  app.post('/api/profile/password/resend-code', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const key = `password_change:${auth.user.id}`;
    const challenge = otpChallenges[key];
    if (!challenge || challenge.expiresAt <= Date.now()) {
      res.status(400).json({
        error: 'Demande de changement de mot de passe expirée. Veuillez recommencer.',
      });
      return;
    }
    const waitMs = 20_000 - (Date.now() - challenge.lastSentAt);
    if (waitMs > 0) {
      res.status(429).json({
        error: `Patientez ${Math.ceil(waitMs / 1000)}s avant de renvoyer un code.`,
      });
      return;
    }

    const newCode = String(crypto.randomInt(100000, 1000000));
    challenge.code = newCode;
    challenge.expiresAt = Date.now() + 15 * 60_000;
    challenge.lastSentAt = Date.now();
    challenge.attempts = 0;
    saveOtpChallenges();

    const mailRes = await sendPasswordChangeVerificationEmail({
      to: auth.user.email,
      username: auth.user.username,
      code: newCode,
    });
    if (!mailRes.ok) {
      res.status(502).json({
        error: `Échec du renvoi du code : ${mailRes.error || 'vérifiez la configuration email.'}`,
      });
      return;
    }
    res.json({
      ok: true,
      message: `Un nouveau code à 6 chiffres vient d’être envoyé à ${auth.user.email}.`,
    });
  });

  app.post('/api/profile/password/verify-code', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const code = String(req.body?.code ?? '').replace(/\D/g, '').slice(0, 6);
    if (code.length !== 6) {
      res.status(400).json({ error: 'Veuillez saisir le code complet à 6 chiffres.' });
      return;
    }

    const key = `password_change:${auth.user.id}`;
    const challenge = otpChallenges[key];
    if (!challenge || challenge.expiresAt <= Date.now() || !challenge.newPassword) {
      if (challenge) {
        delete otpChallenges[key];
        saveOtpChallenges();
      }
      res.status(400).json({
        error: 'Code expiré ou introuvable. Veuillez redemander un code.',
      });
      return;
    }

    if (challenge.attempts >= 3) {
      delete otpChallenges[key];
      saveOtpChallenges();
      res.status(429).json({
        error: 'Trop de tentatives incorrectes (3/3). Veuillez redemander un code.',
      });
      return;
    }

    if (challenge.code !== code) {
      challenge.attempts += 1;
      saveOtpChallenges();
      const remaining = Math.max(0, 3 - challenge.attempts);
      res.status(400).json({
        error:
          remaining > 0
            ? `Code à 6 chiffres incorrect (${remaining} tentative${remaining > 1 ? 's' : ''} restante${remaining > 1 ? 's' : ''}).`
            : 'Code incorrect. Veuillez redemander un code.',
      });
      return;
    }

    const nextPassword = challenge.newPassword;
    if (isSupabaseEnabled() && auth.sbClient) {
      const adminSb = createAdminClient();
      if (adminSb) {
        const { error } = await adminSb.auth.admin.updateUserById(auth.user.id, {
          password: nextPassword,
        });
        if (error) {
          res.status(400).json({ error: error.message });
          return;
        }
      } else {
        const { error } = await auth.sbClient.auth.updateUser({ password: nextPassword });
        if (error) {
          res.status(400).json({ error: error.message });
          return;
        }
      }
    } else {
      const user = db.users.find((u) => u.id === auth.user.id);
      if (!user) {
        res.status(404).json({ error: 'Utilisateur introuvable.' });
        return;
      }
      user.passwordHash = hashPassword(nextPassword);
      saveDb(db);
    }

    delete otpChallenges[key];
    saveOtpChallenges();
    res.json({
      ok: true,
      message: 'Mot de passe vérifié et mis à jour avec succès.',
    });
  });

  async function handleSelfAccountDelete(req: express.Request, res: express.Response) {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    const confirmationText = String(req.body?.confirmationText ?? '').trim().toUpperCase();
    if (confirmationText !== 'SUPPRIMER') {
      res.status(400).json({
        error: 'Veuillez saisir SUPPRIMER pour confirmer la suppression définitive de votre compte.',
      });
      return;
    }

    if (auth.user.role === 'admin') {
      res.status(403).json({
        error: 'Un compte administrateur ne peut pas être supprimé.',
      });
      return;
    }

    const targetId = auth.user.id;
    const deletedEmail = auth.user.email.trim().toLowerCase();

    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (!adminSb) {
        res.status(400).json({
          error:
            'Ajoutez SUPABASE_SERVICE_ROLE_KEY dans vos secrets pour permettre la suppression définitive du compte.',
        });
        return;
      }

      const delRes = await deleteSupabaseUserAndRelations(adminSb, targetId);
      if (!delRes.ok) {
        res.status(400).json({ error: delRes.error || 'Suppression du compte impossible.' });
        return;
      }
    } else {
      const targetUser = db.users.find((u) => u.id === targetId);
      if (!targetUser) {
        res.status(404).json({ error: 'Compte introuvable.' });
        return;
      }
      if (targetUser.role === 'admin') {
        res.status(403).json({
          error: 'Un compte administrateur ne peut pas être supprimé.',
        });
        return;
      }
      db.users = db.users.filter((u) => u.id !== targetId);
      db.sessions = db.sessions.filter((s) => s.userId !== targetId);
      db.resetTokens = db.resetTokens.filter((t) => t.userId !== targetId);
      db.verifyTokens = (db.verifyTokens ?? []).filter((t) => t.userId !== targetId);
      delete db.favorites[targetId];
      delete db.watchProgress[targetId];
      db.watchEvents = db.watchEvents.filter((w) => w.userId !== targetId);
      db.comments = db.comments.filter((c) => c.userId !== targetId);
      db.friendships = db.friendships.filter((f) => f.userId !== targetId && f.friendId !== targetId);
      delete db.presence[targetId];
      db.ratings = db.ratings.filter((r) => r.userId !== targetId);
      saveDb(db);
    }

    revokeAllSessionsForUser(targetId);
    if (deletedEmail && pendingSignups[deletedEmail]) {
      delete pendingSignups[deletedEmail];
      savePendingSignups();
    }
    cleanupUserOtpChallenges(targetId, deletedEmail || undefined);
    cleanupUserBillingData(targetId, deletedEmail || undefined);
    cleanupUserNotifications(targetId);
    cleanupUserFriendRequests(targetId);
    deletePushSubscriptionsForUser(targetId);
    cleanupUserEmailCooldown(targetId);

    res.clearCookie('tapenaka_session', { path: '/' });
    res.clearCookie('streamwall_watch', { path: '/api/public/watch' });
    res.json({ ok: true, message: 'Votre compte a été supprimé définitivement.' });
  }

  app.delete('/api/profile', handleSelfAccountDelete);
  app.post('/api/profile/delete', handleSelfAccountDelete);

  app.post('/api/ratings', (_req, res) => {
    res.status(410).json({ error: 'La notation des titres a été désactivée.' });
  });

  app.get('/api/comments/:type/:id', async (req, res) => {
    const { type, id } = req.params;
    const auth = await resolveAuth(req);

    res.setHeader('Vary', 'Authorization, Cookie');
    if (!auth && !extractToken(req)) {
      res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=45');
    } else {
      res.setHeader('Cache-Control', 'private, no-cache');
    }

    if (isSupabaseEnabled() && isSupabaseHealthyNow()) {
      try {
        const comments = (await sbGetComments(auth?.sbClient ?? null, type, id)).map((c) => ({
          ...c,
          avatar: resolveUserAvatar(c.userId, c.avatar),
          isPro: isUserPro(c.userId),
        }));
        if (comments.length > 0 || isSupabaseHealthyNow()) {
          res.json({ comments });
          return;
        }
      } catch {
        // Fall through cleanly to local SQLite comments
      }
    }

    const list = db.comments
      .filter((c) => c.itemType === type && c.itemId === id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .map((c) => ({
        ...c,
        avatar: resolveUserAvatar(c.userId, c.avatar),
        isPro: isUserPro(c.userId),
      }));
    res.json({ comments: list });
  });

  app.post('/api/comments', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise pour commenter' });
      return;
    }
    const rawItemType = String(req.body?.itemType ?? '').trim().toLowerCase();
    const itemType = (
      ['film', 'serie', 'anime', 'pinoy'].includes(rawItemType) ||
      /^custom:[a-z0-9][a-z0-9-]{1,40}$/.test(rawItemType)
        ? rawItemType
        : 'film'
    ) as CommentRecord['itemType'];
    const itemId = stripDangerousText(req.body?.itemId ?? '', 160);
    const itemTitle = stripDangerousText(req.body?.itemTitle ?? '', 120);
    const body = stripDangerousText(req.body?.body ?? '', 1000);
    const parentId = req.body?.parentId ? stripDangerousText(req.body.parentId, 80) : null;

    if (!itemId || !body) {
      res.status(400).json({ error: 'Commentaire vide' });
      return;
    }

    const dispatchCommentNotifications = async () => {
      const notified = new Set<string>([auth.user.id]);
      const titleLabel = itemTitle || `${itemType} #${itemId}`;
      const excerpt = body.slice(0, 120);
      const link = getContentDetailPath(itemType, itemId);

      try {
        if (parentId) {
          let parentAuthorId: string | null = null;
          if (isSupabaseEnabled() && auth.sbClient) {
            const reader = createAdminClient() ?? auth.sbClient;
            const { data: pRow } = await reader
              .from('comments')
              .select('user_id')
              .eq('id', parentId)
              .maybeSingle();
            if (pRow?.user_id) parentAuthorId = String(pRow.user_id);
          } else {
            parentAuthorId = db.comments.find((c) => c.id === parentId)?.userId ?? null;
          }

          if (parentAuthorId && !notified.has(parentAuthorId)) {
            notified.add(parentAuthorId);
            createNotification({
              userId: parentAuthorId,
              kind: 'comment_reply',
              title: `@${auth.user.username} a répondu à votre commentaire`,
              message: `Sur « ${titleLabel} » : ${excerpt}`,
              link,
            });
          }
        }

        const mentionMatches = [...body.matchAll(/@([\w.-]+)/g)].map((m) =>
          m[1].toLowerCase()
        );
        const uniqueHandles = [...new Set(mentionMatches)];
        for (const handle of uniqueHandles) {
          let mentionedId: string | null = null;
          if (isSupabaseEnabled() && auth.sbClient) {
            const reader = createAdminClient() ?? auth.sbClient;
            const { data: pMatches } = await reader
              .from('profiles')
              .select('id,username')
              .ilike('username', handle)
              .limit(1);
            if (pMatches && pMatches[0]?.id) {
              mentionedId = String(pMatches[0].id);
            }
          } else {
            mentionedId =
              db.users.find((u) => u.username.replace(/\s+/g, '').toLowerCase() === handle || u.username.toLowerCase() === handle)?.id ??
              null;
          }

          if (mentionedId && !notified.has(mentionedId)) {
            notified.add(mentionedId);
            createNotification({
              userId: mentionedId,
              kind: 'comment_mention',
              title: `@${auth.user.username} vous a mentionné`,
              message: `Dans « ${titleLabel} » : ${excerpt}`,
              link,
            });
          }
        }
      } catch {
        // Never fail comment creation on notification dispatch
      }
    };

    if (isSupabaseEnabled() && auth.sbClient) {
      const { data, error } = await auth.sbClient
        .from('comments')
        .insert({
          item_type: itemType,
          item_id: itemId,
          user_id: auth.user.id,
          parent_id: parentId,
          body,
        })
        .select('id,created_at')
        .single();
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      invalidateSbCommentsCache(itemType, itemId);
      await dispatchCommentNotifications();
      res.json({
        comment: {
          id: data.id,
          itemType,
          itemId,
          itemTitle: itemTitle || undefined,
          userId: auth.user.id,
          username: auth.user.username,
          avatar: auth.user.avatar,
          isPro: auth.user.isPro,
          parentId,
          body,
          createdAt: data.created_at,
        },
      });
      return;
    }

    const comment: CommentRecord = {
      id: crypto.randomUUID(),
      itemType,
      itemId,
      itemTitle: itemTitle || undefined,
      userId: auth.user.id,
      username: auth.user.username,
      avatar: auth.user.avatar,
      isPro: auth.user.isPro,
      parentId,
      body,
      createdAt: new Date().toISOString(),
    };
    db.comments.push(comment);
    saveDb(db);
    await dispatchCommentNotifications();
    res.json({ comment });
  });

  app.delete('/api/comments/:commentId', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    if (isSupabaseEnabled() && auth.sbClient) {
      const { error } = await auth.sbClient
        .from('comments')
        .delete()
        .eq('id', req.params.commentId);
      if (error) {
        res.status(403).json({ error: error.message });
        return;
      }
      invalidateSbCommentsCache();
      res.json({ ok: true });
      return;
    }

    const target = db.comments.find((c) => c.id === req.params.commentId);
    if (!target) {
      res.status(404).json({ error: 'Commentaire introuvable' });
      return;
    }
    if (target.userId !== auth.user.id && auth.user.role !== 'admin') {
      res.status(403).json({ error: 'Suppression non autorisée' });
      return;
    }
    db.comments = db.comments.filter((c) => c.id !== target.id && c.parentId !== target.id);
    saveDb(db);
    res.json({ ok: true });
  });

  app.get('/api/members/search', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.json({ members: [] });
      return;
    }
    const q = String(req.query.q ?? '').trim();

    if (isSupabaseEnabled() && auth.sbClient) {
      const { data } = await auth.sbClient.rpc('search_members', { q });
      res.json({
        members: ((data ?? []) as { id: string; username: string }[]).map((m) => ({
          id: m.id,
          username: m.username,
          avatar: resolveUserAvatar(m.id),
          isPro: isUserPro(m.id),
        })),
      });
      return;
    }

    const qLower = q.toLowerCase();
    const matches = db.users
      .filter((u) => u.username && u.username.toLowerCase().startsWith(qLower))
      .slice(0, 8)
      .map((u) => ({
        id: u.id,
        username: u.username,
        avatar: resolveUserAvatar(u.id, u.avatar),
        isPro: isUserPro(u.id),
      }));
    res.json({ members: matches });
  });

  const ensureMutualFriendship = async (
    userA: string,
    userB: string,
    sbClient?: import('@supabase/supabase-js').SupabaseClient | null
  ) => {
    if (isSupabaseEnabled() && sbClient) {
      const adminSb = createAdminClient();
      const writer = adminSb ?? sbClient;
      await writer
        .from('friendships')
        .upsert(
          [
            { user_id: userA, friend_id: userB },
            { user_id: userB, friend_id: userA },
          ],
          { onConflict: 'user_id,friend_id', ignoreDuplicates: true }
        );
      invalidateSbMemberCache(userA);
      invalidateSbMemberCache(userB);
      return;
    }

    const nowIso = new Date().toISOString();
    let changed = false;
    if (!db.friendships.some((f) => f.userId === userA && f.friendId === userB)) {
      db.friendships.push({ userId: userA, friendId: userB, createdAt: nowIso });
      changed = true;
    }
    if (!db.friendships.some((f) => f.userId === userB && f.friendId === userA)) {
      db.friendships.push({ userId: userB, friendId: userA, createdAt: nowIso });
      changed = true;
    }
    if (changed) saveDb(db);
  };

  const removeMutualFriendship = async (
    userA: string,
    userB: string,
    sbClient?: import('@supabase/supabase-js').SupabaseClient | null
  ) => {
    if (isSupabaseEnabled() && sbClient) {
      const writer = createAdminClient() ?? sbClient;
      await writer.from('friendships').delete().eq('user_id', userA).eq('friend_id', userB);
      await writer.from('friendships').delete().eq('user_id', userB).eq('friend_id', userA);
      clearFriendRequestsBetween(userA, userB);
      invalidateSbMemberCache(userA);
      invalidateSbMemberCache(userB);
      return;
    }

    db.friendships = db.friendships.filter(
      (f) => !((f.userId === userA && f.friendId === userB) || (f.userId === userB && f.friendId === userA))
    );
    saveDb(db);
    clearFriendRequestsBetween(userA, userB);
  };

  app.post('/api/friends', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const friendId = String(req.body?.friendId ?? '').trim();
    if (!friendId || friendId === auth.user.id) {
      res.status(400).json({ error: 'Membre invalide' });
      return;
    }

    let targetStub: { id: string; username: string; avatar: string | null; isPro: boolean } | null = null;
    let alreadyFriends = false;

    if (isSupabaseEnabled() && auth.sbClient) {
      const reader = createAdminClient() ?? auth.sbClient;
      const { data: targetProfile } = await reader
        .from('profiles')
        .select('id,username')
        .eq('id', friendId)
        .maybeSingle();
      if (!targetProfile?.id) {
        res.status(404).json({ error: 'Membre introuvable' });
        return;
      }
      targetStub = {
        id: String(targetProfile.id),
        username: String(targetProfile.username || 'Membre'),
        avatar: resolveUserAvatar(String(targetProfile.id), null),
        isPro: isUserPro(String(targetProfile.id)),
      };
      const { data: existingLink } = await auth.sbClient
        .from('friendships')
        .select('friend_id')
        .eq('user_id', auth.user.id)
        .eq('friend_id', friendId)
        .maybeSingle();
      alreadyFriends = Boolean(existingLink);
    } else {
      const fu = db.users.find((u) => u.id === friendId);
      if (!fu) {
        res.status(404).json({ error: 'Membre introuvable' });
        return;
      }
      targetStub = {
        id: fu.id,
        username: fu.username,
        avatar: resolveUserAvatar(fu.id, fu.avatar),
        isPro: isUserPro(fu.id),
      };
      alreadyFriends = db.friendships.some(
        (f) => f.userId === auth.user.id && f.friendId === friendId
      );
    }

    const result = createOrMatchFriendRequest({
      fromUser: {
        id: auth.user.id,
        username: auth.user.username,
        avatar: resolveUserAvatar(auth.user.id, auth.user.avatar),
        isPro: Boolean(auth.user.isPro),
      },
      toUser: targetStub,
      alreadyFriends,
    });

    if (result.outcome === 'already_friends') {
      res.json({ ok: true, status: 'already_friends', request: null });
      return;
    }

    if (result.outcome === 'matched_accept') {
      await ensureMutualFriendship(auth.user.id, targetStub.id, auth.sbClient);
      createNotification({
        userId: targetStub.id,
        kind: 'friend_accepted',
        title: 'Demande d’ami acceptée',
        message: `@${auth.user.username} a accepté votre demande d’ami.`,
        link: '/profil#amis',
        dedupKey: `friend-acc:${result.request.id}`,
      });
      res.json({ ok: true, status: 'accepted', request: result.request });
      return;
    }

    if (result.outcome === 'created') {
      createNotification({
        userId: targetStub.id,
        kind: 'friend_request',
        title: 'Nouvelle demande d’ami',
        message: `@${auth.user.username} souhaite vous ajouter en ami.`,
        link: '/profil#amis',
        dedupKey: `friend-req:${result.request.id}`,
      });
    }

    res.json({
      ok: true,
      status: 'pending',
      alreadyPending: result.outcome === 'already_pending',
      request: result.request,
    });
  });

  app.post('/api/friends/requests/:requestId/accept', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    const outcome = acceptFriendRequest(req.params.requestId, auth.user.id);
    if (outcome.ok === false) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    await ensureMutualFriendship(outcome.request.fromUserId, auth.user.id, auth.sbClient);
    createNotification({
      userId: outcome.request.fromUserId,
      kind: 'friend_accepted',
      title: 'Demande d’ami acceptée',
      message: `@${auth.user.username} a accepté votre demande d’ami.`,
      link: '/profil#amis',
      dedupKey: `friend-acc:${outcome.request.id}`,
    });

    res.json({ ok: true, request: outcome.request });
  });

  app.post('/api/friends/requests/:requestId/decline', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    const outcome = declineFriendRequest(req.params.requestId, auth.user.id);
    if (outcome.ok === false) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json({ ok: true, request: outcome.request });
  });

  app.delete('/api/friends/requests/:requestId', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    const outcome = cancelFriendRequest(req.params.requestId, auth.user.id);
    if (outcome.ok === false) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }

    res.json({ ok: true });
  });

  app.delete('/api/friends/:friendId', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }

    await removeMutualFriendship(auth.user.id, req.params.friendId, auth.sbClient);
    res.json({ ok: true });
  });

  // Live presence heartbeat: strictly in-memory Map update (zero SQLite/Supabase writes).
  app.post('/api/presence/heartbeat', async (req, res) => {
    const ip = getClientIp(req);
    const rl = consumeRateLimit(`presence_hb:${ip}`, 120, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ ok: false });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const auth = await resolveAuth(req).catch(() => null);
    const sessionId =
      (typeof body.sessionId === 'string' ? body.sessionId : '') ||
      String(req.headers['x-session-id'] ?? '');
    recordRealtimeHeartbeat({
      sessionId: sessionId.trim().slice(0, 64) || undefined,
      path: typeof body.path === 'string' ? body.path : typeof body.page === 'string' ? body.page : undefined,
      title: typeof body.title === 'string' ? body.title : undefined,
      timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
      req,
      user: auth?.user ?? null,
    });
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // ADMIN CONSOLE ROUTES
  // ─────────────────────────────────────────────────────────────────────────
  async function requireAdmin(
    req: express.Request,
    res: express.Response
  ): Promise<AuthResolution | null> {
    const auth = await resolveAuth(req);
    if (!auth || auth.user.role !== 'admin') {
      res.status(403).json({ error: 'Accès réservé aux administrateurs.' });
      return null;
    }
    return auth;
  }

  app.get('/api/admin/overview', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const onlineUsersMap = getOnlineMemberPresence();
    const activeStats = getActivePresenceStats();

    if (isSupabaseEnabled() && auth.sbClient && isSupabaseHealthyNow()) {
      try {
        const sbOverview = await sbGetAdminOverview(auth.sbClient);
        const sbReader = createAdminClient() ?? auth.sbClient;
        const { data: commentRows } = await sbReader
          .from('comments')
          .select('id,item_type,item_id,user_id,parent_id,body,created_at')
          .order('created_at', { ascending: false })
          .limit(25);

        const enrichedUsers = sbOverview.users.map((u) => {
          registerUserDirectoryEntry(u.id, u.email, u.username);
          const subscription = getUserSubscription(u.id);
          const ban = getUserBanInfo(u.id);
          const liveInfo = onlineUsersMap.get(u.id);
          const online = !ban && (Boolean(liveInfo) || Boolean(u.online));
          return {
            ...u,
            online,
            lastSeen: liveInfo?.lastSeen ?? u.lastSeen,
            currentPage: liveInfo?.currentPage ?? u.currentPage,
            avatar: resolveUserAvatar(u.id, u.avatar),
            isPro: subscription.tier === 'pro',
            subscription,
            banned: Boolean(ban),
            bannedAt: ban?.bannedAt ?? null,
            banReason: ban?.reason ?? null,
          };
        });

        const recentComments: CommentRecord[] = (
          (commentRows ?? []) as Array<{
            id: string;
            item_type: ItemType;
            item_id: string;
            user_id: string;
            parent_id: string | null;
            body: string;
            created_at: string;
          }>
        ).map((c) => {
          const author = enrichedUsers.find((u) => u.id === c.user_id);
          return {
            id: c.id,
            itemType: c.item_type,
            itemId: c.item_id,
            userId: c.user_id,
            username: author?.username || 'Membre',
            avatar: resolveUserAvatar(c.user_id, author?.avatar ?? null),
            isPro: isUserPro(c.user_id),
            parentId: c.parent_id,
            body: c.body,
            createdAt: c.created_at,
          };
        });

        res.json({ ...sbOverview, users: enrichedUsers, recentComments, activeStats });
        return;
      } catch {
        // Fall back gracefully to SQLite overview + warning when Supabase is unhealthy
      }
    }

    const users = db.users.map((u) => {
      registerUserDirectoryEntry(u.id, u.email, u.username);
      const plays = db.watchEvents.filter((w) => w.userId === u.id).length;
      const subscription = getUserSubscription(u.id);
      const ban = getUserBanInfo(u.id);
      const liveInfo = onlineUsersMap.get(u.id);
      const online = !ban && Boolean(liveInfo);
      return {
        id: u.id,
        email: u.email,
        username: u.username,
        avatar: resolveUserAvatar(u.id, u.avatar),
        isAdmin: u.role === 'admin',
        isPro: subscription.tier === 'pro',
        subscription,
        createdAt: u.createdAt,
        lastSeen: liveInfo?.lastSeen ?? null,
        online,
        currentItem: null,
        currentPage: liveInfo?.currentPage ?? null,
        plays,
        banned: Boolean(ban),
        bannedAt: ban?.bannedAt ?? null,
        banReason: ban?.reason ?? null,
      };
    });

    const recentComments = [...db.comments]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 25)
      .map((c) => ({
        ...c,
        avatar: resolveUserAvatar(c.userId, c.avatar),
        isPro: isUserPro(c.userId),
      }));

    res.json({
      users,
      top7: computeLocalRankings(7),
      top30: computeLocalRankings(30),
      recentComments,
      activeStats,
      source: 'local',
      warning: null,
    });
  });

  app.get('/api/admin/users/:userId/history', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    if (isSupabaseEnabled() && auth.sbClient) {
      const sbReader = createAdminClient() ?? auth.sbClient;
      const { data, error } = await sbReader
        .from('watch_events')
        .select('id,user_id,item,viewed_at')
        .eq('user_id', req.params.userId)
        .order('viewed_at', { ascending: false })
        .limit(100);
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      const history = (
        (data ?? []) as { id: string; user_id: string; item: Item; viewed_at: string }[]
      ).map((r) => ({
        id: r.id,
        userId: r.user_id,
        item: r.item,
        season: 1,
        episode: 1,
        viewedAt: r.viewed_at,
      }));
      res.json({ history });
      return;
    }

    const rows = db.watchEvents
      .filter((w) => w.userId === req.params.userId)
      .sort((a, b) => new Date(b.viewedAt).getTime() - new Date(a.viewedAt).getTime())
      .slice(0, 100);
    res.json({ history: rows });
  });

  app.post('/api/admin/users/:userId/role', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (!adminSb) {
        res.status(400).json({
          error: 'Ajoutez SUPABASE_SERVICE_ROLE_KEY dans vos secrets pour modifier les rôles depuis ici.',
        });
        return;
      }
      if (req.params.userId === auth.user.id) {
        res.status(400).json({ error: 'Impossible de retirer votre propre rôle administrateur.' });
        return;
      }
      const nextRole = req.body?.role === 'admin' ? 'admin' : 'user';
      if (nextRole === 'admin') {
        await adminSb
          .from('user_roles')
          .upsert({ user_id: req.params.userId, role: 'admin' }, { onConflict: 'user_id,role' });
      } else {
        await adminSb
          .from('user_roles')
          .delete()
          .eq('user_id', req.params.userId)
          .eq('role', 'admin');
      }
      invalidateSbUserCache({ userId: req.params.userId });
      invalidateSbAdminOverviewCache();
      res.json({ ok: true, role: nextRole === 'admin' ? 'admin' : 'member' });
      return;
    }

    const target = db.users.find((u) => u.id === req.params.userId);
    if (!target) {
      res.status(404).json({ error: 'Utilisateur introuvable' });
      return;
    }
    if (target.id === auth.user.id) {
      res.status(400).json({ error: 'Vous ne pouvez pas retirer votre propre rôle administrateur.' });
      return;
    }
    target.role = req.body?.role === 'admin' ? 'admin' : 'member';
    saveDb(db);
    res.json({ ok: true, role: target.role });
  });

  app.post('/api/admin/users/:userId/ban', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const targetId = String(req.params.userId || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }
    if (targetId === auth.user.id) {
      res.status(400).json({ error: 'Impossible de bannir votre propre compte administrateur.' });
      return;
    }

    const shouldBan = Boolean(req.body?.banned);
    const reason = String(req.body?.reason ?? '').trim().slice(0, 240);

    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (adminSb) {
        const { error: sbErr } = await adminSb.auth.admin.updateUserById(targetId, {
          ban_duration: shouldBan ? '876000h' : 'none',
        });
        if (sbErr) {
          res.status(400).json({ error: sbErr.message });
          return;
        }
      }
    } else {
      const target = db.users.find((u) => u.id === targetId);
      if (!target) {
        res.status(404).json({ error: 'Utilisateur introuvable' });
        return;
      }
      if (shouldBan) {
        db.sessions = db.sessions.filter((s) => s.userId !== targetId);
        delete db.presence[targetId];
        saveDb(db);
      }
    }

    if (shouldBan) {
      revokeAllSessionsForUser(targetId);
      invalidateSbUserCache({ userId: targetId });
      invalidateSbAdminOverviewCache();
      const record = banUser(targetId, auth.user.id, reason);
      res.json({ ok: true, banned: true, bannedAt: record.bannedAt, banReason: record.reason });
    } else {
      invalidateSbUserCache({ userId: targetId });
      invalidateSbAdminOverviewCache();
      unbanUser(targetId);
      res.json({ ok: true, banned: false, bannedAt: null, banReason: null });
    }
  });

  app.post('/api/admin/users/:userId/revoke-pro', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const targetId = String(req.params.userId || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }
    const subscription = assignUserPlan({
      userId: targetId,
      planId: 'free',
      durationDays: 0,
      source: 'admin_manual',
      autoRenew: false,
      appUrl: resolveAppOrigin(req),
    });
    res.json({ ok: true, subscription });
  });

  app.delete('/api/admin/users/:userId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const targetId = String(req.params.userId || '').trim();
    if (!targetId) {
      res.status(400).json({ error: 'Identifiant utilisateur invalide.' });
      return;
    }
    if (targetId === auth.user.id) {
      res.status(400).json({ error: 'Vous ne pouvez pas supprimer votre propre compte administrateur.' });
      return;
    }

    let deletedEmail = '';
    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (!adminSb) {
        res.status(400).json({
          error:
            'Ajoutez la clé secrète SUPABASE_SERVICE_ROLE_KEY dans vos secrets pour supprimer définitivement un compte Supabase Auth.',
        });
        return;
      }
      try {
        const { data: uData } = await adminSb.auth.admin.getUserById(targetId);
        deletedEmail = (uData?.user?.email || '').trim().toLowerCase();
      } catch {
        // Ignore lookup error
      }
      const delRes = await deleteSupabaseUserAndRelations(adminSb, targetId);
      if (!delRes.ok) {
        res.status(400).json({ error: delRes.error || 'Suppression impossible' });
        return;
      }
    } else {
      const targetUser = db.users.find((u) => u.id === targetId);
      if (!targetUser) {
        res.status(404).json({ error: 'Utilisateur introuvable' });
        return;
      }
      deletedEmail = targetUser.email.trim().toLowerCase();
      db.users = db.users.filter((u) => u.id !== targetId);
      db.sessions = db.sessions.filter((s) => s.userId !== targetId);
      db.resetTokens = db.resetTokens.filter((t) => t.userId !== targetId);
      db.verifyTokens = (db.verifyTokens ?? []).filter((t) => t.userId !== targetId);
      delete db.favorites[targetId];
      delete db.watchProgress[targetId];
      db.watchEvents = db.watchEvents.filter((w) => w.userId !== targetId);
      db.comments = db.comments.filter((c) => c.userId !== targetId);
      db.friendships = db.friendships.filter((f) => f.userId !== targetId && f.friendId !== targetId);
      delete db.presence[targetId];
      db.ratings = db.ratings.filter((r) => r.userId !== targetId);
      saveDb(db);
    }

    revokeAllSessionsForUser(targetId);
    if (deletedEmail && pendingSignups[deletedEmail]) {
      delete pendingSignups[deletedEmail];
      savePendingSignups();
    }
    cleanupUserOtpChallenges(targetId, deletedEmail || undefined);
    cleanupUserBillingData(targetId, deletedEmail || undefined);
    cleanupUserNotifications(targetId);
    cleanupUserFriendRequests(targetId);
    deletePushSubscriptionsForUser(targetId);
    cleanupUserEmailCooldown(targetId);
    invalidateSbAdminOverviewCache();
    res.json({ ok: true });
  });

  app.get('/api/site/navigation', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(getSiteNavigation());
  });

  app.get('/api/admin/navigation', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json(getSiteNavigation());
  });

  app.put('/api/admin/navigation', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const outcome = updateSiteNavigation(req.body ?? {});
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    bumpClientCacheVersion('Mise à jour des menus de navigation');
    res.json(outcome.navigation);
  });

  app.post('/api/admin/navigation/reset', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const reset = resetSiteNavigation();
    bumpClientCacheVersion('Réinitialisation des menus de navigation');
    res.json(reset);
  });

  app.get('/api/admin/custom-modules', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({ modules: listCustomModules(true) });
  });

  app.post('/api/admin/custom-modules/test', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const validated = validateCustomModuleDraft(req.body ?? {});
    if (!validated.ok) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const report = await testCustomModuleConfig(validated.module);
    res.json(report);
  });

  app.post('/api/admin/custom-modules', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const outcome = upsertCustomModule(body, {
      syncMenu: body.syncMenu !== false,
      showDesktop: body.showDesktop !== false,
      showMobile: body.showMobile !== false,
      showFooter: body.showFooter !== false,
    });
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    if (outcome.module.slug === 'pinoy') {
      db.settings.pinoy_api_url = outcome.module.endpoints.apiUrl;
      db.settings.pinoy_media_base_url = outcome.module.endpoints.mediaBaseUrl;
      db.settings.pinoy_player_template = outcome.module.player.playerUrlTemplate;
      db.settings.pinoy_download_message = outcome.module.player.downloadRestrictionMessage;
      saveDb(db);
      clearPinoyCache();
    }
    clearCustomApiCache(outcome.module.slug);
    bumpClientCacheVersion(`Module personnalisé: ${outcome.module.name}`);
    res.json({ module: outcome.module, navigation: getSiteNavigation() });
  });

  app.put('/api/admin/custom-modules/:slug', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const body = { ...(req.body ?? {}), slug: req.body?.slug ?? req.params.slug } as Record<string, unknown>;
    const outcome = upsertCustomModule(body, {
      syncMenu: body.syncMenu !== false,
      showDesktop: body.showDesktop !== false,
      showMobile: body.showMobile !== false,
      showFooter: body.showFooter !== false,
    });
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    if (outcome.module.slug === 'pinoy') {
      db.settings.pinoy_api_url = outcome.module.endpoints.apiUrl;
      db.settings.pinoy_media_base_url = outcome.module.endpoints.mediaBaseUrl;
      db.settings.pinoy_player_template = outcome.module.player.playerUrlTemplate;
      db.settings.pinoy_download_message = outcome.module.player.downloadRestrictionMessage;
      saveDb(db);
      clearPinoyCache();
    }
    clearCustomApiCache(outcome.module.slug);
    bumpClientCacheVersion(`Modification module: ${outcome.module.name}`);
    res.json({ module: outcome.module, navigation: getSiteNavigation() });
  });

  app.delete('/api/admin/custom-modules/:slug', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawSlug = String(req.params.slug ?? '');
    const ok = deleteCustomModule(rawSlug);
    if (!ok) {
      res.status(404).json({ error: 'Module introuvable.' });
      return;
    }
    if (rawSlug.trim().toLowerCase() === 'pinoy' || rawSlug.trim() === 'mod_pinoy_builtin') {
      clearPinoyCache();
    }
    clearCustomApiCache();
    bumpClientCacheVersion(`Suppression module: ${rawSlug}`);
    res.json({ ok: true, navigation: getSiteNavigation() });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // ADMIN CUSTOM HOMEPAGE SECTIONS (Manual & Dynamic API sections, max 18 items)
  // ─────────────────────────────────────────────────────────────────────────
  const getAdminTopWeekPreview = (): RankingEntry[] => {
    const topWeekSec = getHomeSection(BUILTIN_TOP_WEEK_ID);
    const indexedPool: Item[] = [];
    for (const entry of catalogIndex.values()) {
      indexedPool.push({
        id: entry.id,
        titre: entry.titre,
        poster: entry.poster,
        qualite: entry.qualite,
        langue: entry.langue,
        item_type: entry.item_type,
        saison: null,
        genre: entry.genre,
        annee: entry.annee,
        tmdbId: entry.tmdbId,
      });
      if (indexedPool.length >= 60) break;
    }
    return buildTopWeekRankings(
      [...indexedPool, ...FALLBACK_ITEMS],
      topWeekSec?.excludedItems ?? [],
      10
    );
  };

  app.get('/api/admin/home-sections', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({
      sections: listHomeSections(true),
      maxItems: MAX_ITEMS_PER_HOME_SECTION,
      maxSections: MAX_HOME_SECTIONS,
      builtinLastSeriesDeleted: isBuiltinLastSeriesDeleted(),
      builtinTopWeekDeleted: isBuiltinTopWeekDeleted(),
      topWeekPreview: getAdminTopWeekPreview(),
    });
  });

  app.post('/api/admin/home-sections/test-api', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const validation = sanitizeHomeSectionApiConfig(req.body?.apiConfig, true);
    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }
    const result = await testHomeSectionApiConfig(validation.apiConfig, await getOrigin());
    res.json(result);
  });

  app.post('/api/admin/home-sections/restore-builtin', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const target = req.body?.target === 'top_week' ? 'top_week' : 'last_series';
    const outcome =
      target === 'top_week'
        ? restoreBuiltinTopWeekSection()
        : restoreBuiltinLastSeriesSection();
    clearHomeSectionApiCache();
    upstreamCache.deleteByPrefix('home:base:');
    bumpClientCacheVersion('Restauration section accueil');
    res.json({
      section: outcome.section,
      sections: listHomeSections(true),
      builtinLastSeriesDeleted: isBuiltinLastSeriesDeleted(),
      builtinTopWeekDeleted: isBuiltinTopWeekDeleted(),
      topWeekPreview: getAdminTopWeekPreview(),
    });
  });

  app.post('/api/admin/home-sections', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const outcome = upsertHomeSection(req.body ?? {});
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    clearHomeSectionApiCache();
    upstreamCache.deleteByPrefix('home:base:');
    bumpClientCacheVersion('Mise à jour des sections d’accueil');
    res.json({
      section: outcome.section,
      sections: listHomeSections(true),
      builtinLastSeriesDeleted: isBuiltinLastSeriesDeleted(),
      builtinTopWeekDeleted: isBuiltinTopWeekDeleted(),
      topWeekPreview: getAdminTopWeekPreview(),
    });
  });

  app.put('/api/admin/home-sections/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const payload = { ...(req.body ?? {}), id: req.params.id };
    const outcome = upsertHomeSection(payload);
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    clearHomeSectionApiCache();
    upstreamCache.deleteByPrefix('home:base:');
    bumpClientCacheVersion('Mise à jour d’une section d’accueil');
    res.json({
      section: outcome.section,
      sections: listHomeSections(true),
      builtinLastSeriesDeleted: isBuiltinLastSeriesDeleted(),
      builtinTopWeekDeleted: isBuiltinTopWeekDeleted(),
      topWeekPreview: getAdminTopWeekPreview(),
    });
  });

  app.delete('/api/admin/home-sections/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const ok = deleteHomeSection(String(req.params.id ?? ''));
    if (!ok) {
      res.status(404).json({ error: 'Section accueil introuvable.' });
      return;
    }
    clearHomeSectionApiCache();
    upstreamCache.deleteByPrefix('home:base:');
    bumpClientCacheVersion('Suppression d’une section d’accueil');
    res.json({
      ok: true,
      sections: listHomeSections(true),
      builtinLastSeriesDeleted: isBuiltinLastSeriesDeleted(),
      builtinTopWeekDeleted: isBuiltinTopWeekDeleted(),
      topWeekPreview: getAdminTopWeekPreview(),
    });
  });

  app.get('/api/setup/status', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const site = await getSiteConfig();
    res.json({
      setupRequired: !isSetupCompleted(),
      hasAdmin: db.users.some((u) => u.role === 'admin'),
      supabaseConfigured: isSupabaseEnabled(),
      siteName: site.siteName,
      runtimeMode: getRuntimeMode(),
    });
  });

  app.post('/api/setup/test-supabase', async (req, res) => {
    if (isSetupCompleted()) {
      const auth = await requireAdmin(req, res);
      if (!auth) return;
    }

    let overrideUrl: string | undefined;
    if (typeof req.body?.url === 'string' && req.body.url.trim()) {
      const check = validateSupabaseUrl(req.body.url);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      overrideUrl = check.url;
    }
    const overrideAnon =
      typeof req.body?.anonKey === 'string' && req.body.anonKey.trim()
        ? req.body.anonKey.trim()
        : undefined;
    const overrideService =
      typeof req.body?.serviceRoleKey === 'string' && req.body.serviceRoleKey.trim()
        ? req.body.serviceRoleKey.trim()
        : undefined;

    const report = await testSupabaseConnection({
      url: overrideUrl,
      anonKey: overrideAnon,
      serviceRoleKey: overrideService,
    });
    res.json({ report });
  });

  app.post('/api/setup/complete', async (req, res) => {
    if (isSetupCompleted()) {
      res.status(409).json({
        error: 'L’installation initiale est déjà terminée. Connectez-vous avec votre compte administrateur.',
      });
      return;
    }

    const rawSiteName = String(req.body?.siteName ?? 'StreamWall').trim().slice(0, 60) || 'StreamWall';
    const rawAuthMode = req.body?.authMode === 'supabase' ? 'supabase' : 'local';
    const rawUsername = String(req.body?.username ?? '').trim();
    const rawEmail = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    const usernameCheck = validateUsernameFormat(rawUsername);
    if (!usernameCheck.valid) {
      res.status(400).json({ error: usernameCheck.error || 'Pseudo administrateur invalide.' });
      return;
    }
    if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      res.status(400).json({ error: 'Adresse email administrateur invalide.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe administrateur doit contenir au moins 8 caractères.' });
      return;
    }

    let nextSbUrl = '';
    let nextSbAnon = '';
    let nextSbService = '';
    if (rawAuthMode === 'supabase') {
      const urlCheck = validateSupabaseUrl(req.body?.supabaseUrl);
      if (!urlCheck.ok || !urlCheck.url) {
        res.status(400).json({
          error: !urlCheck.ok ? urlCheck.error : 'Renseignez SUPABASE_URL pour activer Supabase.',
        });
        return;
      }
      nextSbUrl = urlCheck.url;
      nextSbAnon = typeof req.body?.supabaseAnonKey === 'string' ? req.body.supabaseAnonKey.trim() : '';
      nextSbService =
        typeof req.body?.supabaseServiceRoleKey === 'string'
          ? req.body.supabaseServiceRoleKey.trim()
          : '';
      if (!nextSbAnon || nextSbAnon.length < 6 || /[\r\n\0]/.test(nextSbAnon)) {
        res.status(400).json({ error: 'Renseignez une clé SUPABASE_ANON_KEY valide.' });
        return;
      }
      if (nextSbService && (nextSbService.length < 6 || /[\r\n\0]/.test(nextSbService))) {
        res.status(400).json({ error: 'Clé SUPABASE_SERVICE_ROLE_KEY invalide.' });
        return;
      }
    }

    db.settings.site_name = rawSiteName;
    db.settings.runtime_mode = 'debug';
    db.settings.inspect_redirect_url =
      db.settings.inspect_redirect_url || DEFAULT_INSPECT_REDIRECT_URL;
    db.settings.supabase =
      rawAuthMode === 'supabase'
        ? {
            enabled: true,
            url: nextSbUrl,
            anonKey: nextSbAnon,
            serviceRoleKey: nextSbService,
          }
        : {
            enabled: false,
            url: '',
            anonKey: '',
            serviceRoleKey: '',
          };
    applyRuntimeSupabaseConfigFromDb();

    let adminUserId: string = crypto.randomUUID();
    let sessionProvider: 'local' | 'supabase' = 'local';
    let sbAccessToken: string | null = null;
    let sbRefreshToken: string | null = null;
    let sbExpiresAtMs: number | null = null;

    if (rawAuthMode === 'supabase') {
      const adminSb = createAdminClient();
      const anonSb = createAnonClient();
      if (adminSb) {
        const { data: created, error: createErr } = await adminSb.auth.admin.createUser({
          email: rawEmail,
          password,
          email_confirm: true,
          user_metadata: {
            username: usernameCheck.clean,
            full_name: usernameCheck.clean,
            display_name: usernameCheck.clean,
          },
        });
        if (createErr && !String(createErr.message || '').toLowerCase().includes('already')) {
          res.status(400).json({
            error: `Erreur Supabase lors de la création de l’administrateur : ${createErr.message}`,
          });
          return;
        }
        if (created?.user?.id) {
          adminUserId = created.user.id;
        } else {
          const allSb = await listAllSupabaseAuthUsers(adminSb);
          const match = allSb.find((u) => (u.email || '').toLowerCase() === rawEmail);
          if (match) adminUserId = match.id;
        }
        try {
          await adminSb.from('profiles').upsert(
            {
              id: adminUserId,
              username: usernameCheck.clean,
              full_name: usernameCheck.clean,
              contact_email: rawEmail,
            },
            { onConflict: 'id' }
          );
          await adminSb
            .from('user_roles')
            .upsert({ user_id: adminUserId, role: 'admin' }, { onConflict: 'user_id,role' });
        } catch {
          // Non-fatal if SQL schema differs; local session + role remains authoritative
        }
      }

      if (anonSb) {
        const { data: signInData } = await anonSb.auth.signInWithPassword({
          email: rawEmail,
          password,
        });
        if (signInData?.session) {
          sessionProvider = 'supabase';
          sbAccessToken = signInData.session.access_token;
          sbRefreshToken = signInData.session.refresh_token || null;
          sbExpiresAtMs = decodeJwtExpiryMs(sbAccessToken) ?? Date.now() + 3_600_000;
          if (signInData.user?.id) {
            adminUserId = signInData.user.id;
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    const existingLocalIdx = db.users.findIndex(
      (u) => u.email.toLowerCase() === rawEmail || u.id === adminUserId
    );
    const localAdmin: StoredUser = {
      id: adminUserId,
      email: rawEmail,
      passwordHash: hashPassword(password),
      username: usernameCheck.clean,
      avatar: resolveUserAvatar(adminUserId),
      role: 'admin',
      emailVerified: true,
      createdAt: nowIso,
    };
    if (existingLocalIdx >= 0) {
      db.users[existingLocalIdx] = localAdmin;
    } else {
      db.users.unshift(localAdmin);
    }
    registerUserDirectoryEntry(adminUserId, rawEmail, usernameCheck.clean);
    ensureDefaultFreePlanActive();

    db.setup = {
      completed: true,
      completedAt: nowIso,
      authMode: rawAuthMode,
    };
    saveDb(db);

    const enriched = enrichUserProfile({
      id: localAdmin.id,
      email: localAdmin.email,
      username: localAdmin.username,
      avatar: localAdmin.avatar,
      role: 'admin',
      createdAt: localAdmin.createdAt,
    });
    const persistent = createPersistentSession({
      userId: localAdmin.id,
      provider: sessionProvider,
      sbAccessToken,
      sbRefreshToken,
      sbExpiresAtMs,
      userSnapshot: enriched,
    });
    db.sessions.push({
      token: persistent.token,
      userId: localAdmin.id,
      createdAt: persistent.createdAt,
    });
    saveDb(db);
    res.cookie('tapenaka_session', persistent.token, getSessionCookieOptions(req));
    res.json({
      ok: true,
      token: persistent.token,
      user: enriched,
      redirectTo: '/admin?tab=api',
    });
  });

  app.get('/api/site/config', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json(await getSiteConfig());
  });

  app.get('/api/site/favicon', (_req, res) => {
    const uploaded = findUploadedFaviconFile();
    if (uploaded) {
      res
        .status(200)
        .setHeader('content-type', uploaded.contentType)
        .setHeader('cache-control', 'public, max-age=300')
        .send(fs.readFileSync(uploaded.filePath));
      return;
    }
    const fallback = path.join(__dirname, 'public', 'favicon.ico');
    if (fs.existsSync(fallback)) {
      res.sendFile(fallback);
      return;
    }
    res.status(404).end();
  });

  app.get('/api/site/logo', (_req, res) => {
    const uploaded = findUploadedLogoFile();
    if (uploaded) {
      res
        .status(200)
        .setHeader('content-type', uploaded.contentType)
        .setHeader('x-content-type-options', 'nosniff')
        .setHeader('cache-control', 'public, max-age=300');
      if (uploaded.contentType === 'image/svg+xml') {
        res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
      }
      res.send(fs.readFileSync(uploaded.filePath));
      return;
    }
    res.status(404).end();
  });

  app.get('/api/admin/checklist', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    ensureDefaultFreePlanActive();
    res.json(computeAdminSetupChecklist());
  });

  app.get('/api/admin/settings', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    ensureDefaultFreePlanActive();
    res.json({
      origin: await getOrigin(),
      catalogueApiUrl: await getCatalogueApiUrl(),
      sliderApiUrl: await getSliderApiUrl(),
      detailApiUrl: await getDetailApiUrl(),
      embedProvider: await getEmbedProvider(),
      players: await getPlayerTemplates(),
      tmdbApiKey: await getTmdbApiKey(),
      pinoyApiUrl: await getPinoyApiUrl(),
      pinoyMediaBaseUrl: await getPinoyMediaBaseUrl(),
      pinoyPlayerTemplate: await getPinoyPlayerTemplate(),
      pinoyDownloadMessage: await getPinoyDownloadMessage(),
      filmDownload: {
        apiUrl: await getFilmDownloadApiUrl(),
        apiKeyConfigured: Boolean(getFilmDownloadApiKey()),
        apiKeyMask: maskFilmDownloadToken(getFilmDownloadApiKey()),
        message: await getFilmDownloadMessage(),
      },
      smtp: getAdminSmtpStatus(),
      site: await getSiteConfig(),
      runtimeMode: getRuntimeMode(),
      inspectRedirectUrl: getInspectRedirectUrl(),
      setupCompleted: isSetupCompleted(),
      checklist: computeAdminSetupChecklist(),
      supabase: getRuntimeSupabaseSummary(),
      supabaseServiceRoleConfigured: Boolean(createAdminClient()),
      persistence: getPersistenceSummary(),
    });
  });

  app.put('/api/admin/settings/runtime-mode', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const mode: RuntimeMode =
      req.body?.runtimeMode === 'production' ? 'production' : 'debug';
    const urlCheck = validateInspectRedirectUrl(req.body?.inspectRedirectUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ error: urlCheck.error });
      return;
    }

    db.settings.runtime_mode = mode;
    db.settings.inspect_redirect_url = urlCheck.url;
    saveDb(db);
    bumpClientCacheVersion('Changement du mode d’exécution');

    res.json({
      runtimeMode: mode,
      inspectRedirectUrl: urlCheck.url,
      site: await getSiteConfig(),
    });
  });

  app.put('/api/admin/settings/supabase', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const prev = db.settings.supabase ?? {};
    const prevSummary = getRuntimeSupabaseSummary();

    let nextUrl = prev.url ?? '';
    if (req.body?.clearUrl) {
      nextUrl = '';
    } else if (typeof req.body?.url === 'string') {
      const urlCheck = validateSupabaseUrl(req.body.url);
      if (!urlCheck.ok) {
        res.status(400).json({ error: urlCheck.error });
        return;
      }
      nextUrl = urlCheck.url;
    }

    let nextAnonKey = prev.anonKey ?? '';
    if (req.body?.clearAnonKey) {
      nextAnonKey = '';
    } else if (typeof req.body?.anonKey === 'string') {
      const trimmed = req.body.anonKey.trim();
      if (trimmed) {
        if (trimmed.length < 6 || trimmed.length > 1024 || /[\r\n\0]/.test(trimmed)) {
          res.status(400).json({ error: 'Clé publique Supabase (Anon/Publishable) invalide.' });
          return;
        }
        nextAnonKey = trimmed;
      }
    }

    let nextServiceRoleKey = prev.serviceRoleKey ?? '';
    if (req.body?.clearServiceRoleKey) {
      nextServiceRoleKey = '';
    } else if (typeof req.body?.serviceRoleKey === 'string') {
      const trimmed = req.body.serviceRoleKey.trim();
      if (trimmed) {
        if (trimmed.length < 6 || trimmed.length > 1024 || /[\r\n\0]/.test(trimmed)) {
          res.status(400).json({ error: 'Clé secrète SUPABASE_SERVICE_ROLE_KEY invalide.' });
          return;
        }
        nextServiceRoleKey = trimmed;
      }
    }

    const nextEnabled =
      typeof req.body?.enabled === 'boolean'
        ? req.body.enabled
        : prev.enabled !== undefined
          ? prev.enabled
          : prevSummary.enabled;

    const envUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const envAnon = (
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();

    if (nextEnabled && (!(nextUrl || envUrl) || !(nextAnonKey || envAnon))) {
      res.status(400).json({
        error: 'Renseignez SUPABASE_URL et SUPABASE_ANON_KEY avant d’activer Supabase.',
      });
      return;
    }

    db.settings.supabase = {
      enabled: nextEnabled,
      url: nextUrl,
      anonKey: nextAnonKey,
      serviceRoleKey: nextServiceRoleKey,
    };
    saveDb(db);
    applyRuntimeSupabaseConfigFromDb();
    invalidateSbSettingsCache();
    upstreamCache.deleteByPrefix('home:');

    let synced: boolean | null = null;
    if (req.body?.syncSettings && isSupabaseEnabled()) {
      synced = await syncCoreSettingsToSupabase({
        api_origin: db.settings.api_origin,
        catalogue_api_url: db.settings.catalogue_api_url || DEFAULT_CATALOGUE_API_URL,
        slider_api_url: db.settings.slider_api_url || DEFAULT_SLIDER_API_URL,
        detail_api_url: db.settings.detail_api_url || DEFAULT_DETAIL_API_URL,
        embed_provider: db.settings.embed_provider || db.settings.api_origin || DEFAULT_ORIGIN,
        tmdb_api_key: db.settings.tmdb_api_key || DEFAULT_TMDB_API_KEY,
        site_name: db.settings.site_name || DEFAULT_SITE_CONFIG.siteName,
        favicon_url: db.settings.favicon_url || DEFAULT_SITE_CONFIG.faviconUrl,
        ...db.settings.players,
      });
    }

    res.json({
      supabase: getRuntimeSupabaseSummary(),
      supabaseServiceRoleConfigured: Boolean(createAdminClient()),
      persistence: getPersistenceSummary(),
      backend: isSupabaseEnabled() ? 'supabase' : 'local',
      ...(synced !== null ? { synced } : {}),
    });
  });

  app.post('/api/admin/settings/supabase/test', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    let overrideUrl: string | undefined;
    if (typeof req.body?.url === 'string' && req.body.url.trim()) {
      const check = validateSupabaseUrl(req.body.url);
      if (!check.ok) {
        res.status(400).json({ error: check.error });
        return;
      }
      overrideUrl = check.url;
    }
    const overrideAnon =
      typeof req.body?.anonKey === 'string' && req.body.anonKey.trim()
        ? req.body.anonKey.trim()
        : undefined;
    const overrideService =
      typeof req.body?.serviceRoleKey === 'string' && req.body.serviceRoleKey.trim()
        ? req.body.serviceRoleKey.trim()
        : undefined;

    const report = await testSupabaseConnection({
      url: overrideUrl,
      anonKey: overrideAnon,
      serviceRoleKey: overrideService,
    });
    res.json({
      report,
      supabase: getRuntimeSupabaseSummary(),
    });
  });

  app.post('/api/admin/settings/supabase/reset-circuit', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    resetSupabaseCircuit();
    res.json({
      supabase: getRuntimeSupabaseSummary(),
    });
  });

  app.put('/api/admin/settings/site', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const current = await getSiteConfig();
    const rawName = String(req.body?.siteName ?? current.siteName).trim().slice(0, 60);
    if (!rawName) {
      res.status(400).json({ error: 'Le nom du site ne peut pas être vide.' });
      return;
    }

    let nextFaviconUrl = current.faviconUrl || '/favicon.ico';
    const uploadDataUrl =
      typeof req.body?.faviconUploadDataUrl === 'string'
        ? req.body.faviconUploadDataUrl.trim()
        : '';

    if (uploadDataUrl) {
      const m = uploadDataUrl.match(
        /^data:image\/(x-icon|vnd\.microsoft\.icon|png|svg\+xml|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i
      );
      if (!m) {
        res.status(400).json({
          error: 'Format de favicon non supporté. Utilisez ICO, PNG, SVG, JPG ou WEBP.',
        });
        return;
      }
      const mimeSub = m[1].toLowerCase();
      const ext =
        mimeSub === 'svg+xml'
          ? 'svg'
          : mimeSub === 'x-icon' || mimeSub === 'vnd.microsoft.icon'
            ? 'ico'
            : mimeSub === 'jpeg'
              ? 'jpg'
              : mimeSub;
      const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > 1_500_000) {
        res.status(400).json({ error: 'Le fichier favicon doit faire moins de 1,5 Mo.' });
        return;
      }
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        for (const oldExt of Object.keys(FAVICON_MIME_BY_EXT)) {
          const oldPath = path.join(DATA_DIR, `tapenaka-favicon.${oldExt}`);
          if (fs.existsSync(oldPath)) {
            try {
              fs.unlinkSync(oldPath);
            } catch {
              // Ignore cleanup failure
            }
          }
        }
        fs.writeFileSync(path.join(DATA_DIR, `tapenaka-favicon.${ext}`), buf);
      } catch (err) {
        recordErrorLog({
          level: 'error',
          source: 'api',
          message: 'Échec écriture favicon sur disque',
          route: req.originalUrl,
          method: req.method,
          statusCode: 500,
          err,
        });
        res.status(500).json({ error: 'Impossible d’enregistrer le fichier favicon sur le serveur.' });
        return;
      }
      nextFaviconUrl = `/api/site/favicon?v=${Date.now()}`;
    } else if (typeof req.body?.faviconUrl === 'string') {
      const rawUrl = req.body.faviconUrl.trim();
      if (!rawUrl) {
        nextFaviconUrl = '/favicon.ico';
      } else if (/^(\/[^\s"'<>]+|https?:\/\/[^\s"'<>]+)$/i.test(rawUrl)) {
        nextFaviconUrl = rawUrl;
      } else {
        res.status(400).json({
          error: 'URL de favicon invalide (ex. /favicon.ico ou https://exemple.com/icon.png).',
        });
        return;
      }
    }

    let nextLogoUrl = current.logoUrl || '';
    const logoUploadDataUrl =
      typeof req.body?.logoUploadDataUrl === 'string' ? req.body.logoUploadDataUrl.trim() : '';

    if (logoUploadDataUrl) {
      const m = logoUploadDataUrl.match(
        /^data:image\/(png|svg\+xml|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i
      );
      if (!m) {
        res.status(400).json({
          error: 'Format de logo non supporté. Utilisez PNG, SVG, JPG ou WEBP.',
        });
        return;
      }
      const mimeSub = m[1].toLowerCase();
      const ext = mimeSub === 'svg+xml' ? 'svg' : mimeSub === 'jpeg' ? 'jpg' : mimeSub;
      const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
      if (buf.length === 0 || buf.length > 1_500_000) {
        res.status(400).json({ error: 'Le fichier logo doit faire moins de 1,5 Mo.' });
        return;
      }
      if (ext === 'svg') {
        const svgText = buf.toString('utf8');
        if (/<\s*script\b|\bon[a-z]+\s*=|javascript\s*:|<\s*foreignObject\b/i.test(svgText)) {
          res.status(400).json({
            error: 'Le fichier SVG contient des éléments actifs non autorisés.',
          });
          return;
        }
      }
      try {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        for (const oldExt of Object.keys(LOGO_MIME_BY_EXT)) {
          const oldPath = path.join(DATA_DIR, `tapenaka-logo.${oldExt}`);
          if (fs.existsSync(oldPath)) {
            try {
              fs.unlinkSync(oldPath);
            } catch {
              // Ignore cleanup failure
            }
          }
        }
        fs.writeFileSync(path.join(DATA_DIR, `tapenaka-logo.${ext}`), buf);
      } catch (err) {
        recordErrorLog({
          level: 'error',
          source: 'api',
          message: 'Échec écriture logo sur disque',
          route: req.originalUrl,
          method: req.method,
          statusCode: 500,
          err,
        });
        res.status(500).json({ error: 'Impossible d’enregistrer le fichier logo sur le serveur.' });
        return;
      }
      nextLogoUrl = `/api/site/logo?v=${Date.now()}`;
    } else if (typeof req.body?.logoUrl === 'string') {
      const rawLogoUrl = req.body.logoUrl.trim();
      if (!rawLogoUrl) {
        nextLogoUrl = '';
      } else if (/^(\/[^\s"'<>]+|https?:\/\/[^\s"'<>]+)$/i.test(rawLogoUrl)) {
        nextLogoUrl = rawLogoUrl;
      } else {
        res.status(400).json({
          error: 'URL de logo invalide (ex. /api/site/logo ou https://exemple.com/logo.png).',
        });
        return;
      }
    }

    const nextLogoMode: 'text' | 'image' =
      req.body?.logoMode === 'image' && nextLogoUrl
        ? 'image'
        : req.body?.logoMode === 'text'
          ? 'text'
          : logoUploadDataUrl && nextLogoUrl
            ? 'image'
            : current.logoMode === 'image' && nextLogoUrl
              ? 'image'
              : 'text';

    if (req.body?.logoMode === 'image' && !nextLogoUrl) {
      res.status(400).json({
        error: 'Importez un fichier logo ou indiquez une URL d’image avant d’activer le mode logo image.',
      });
      return;
    }

    const nextLogoText =
      typeof req.body?.logoText === 'string'
        ? stripDangerousText(req.body.logoText, 60) || rawName
        : (current.logoText || rawName).trim() || rawName;
    const nextLogoHeight = normalizeLogoHeight(req.body?.logoHeight ?? current.logoHeight);

    db.settings.site_name = rawName;
    db.settings.favicon_url = nextFaviconUrl;
    db.settings.logo_mode = nextLogoMode;
    db.settings.logo_text = nextLogoText;
    db.settings.logo_url = nextLogoUrl;
    db.settings.logo_height = nextLogoHeight;
    if (typeof req.body?.showTopWeekPlays === 'boolean') {
      db.settings.show_top_week_plays = req.body.showTopWeekPlays;
    }
    saveDb(db);
    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({
      site_name: rawName,
      favicon_url: nextFaviconUrl,
      logo_mode: nextLogoMode,
      logo_text: nextLogoText,
      logo_url: nextLogoUrl,
      logo_height: String(nextLogoHeight),
      show_top_week_plays: String(db.settings.show_top_week_plays !== false),
    });
    bumpClientCacheVersion('Mise à jour identité du site');

    res.json({
      site: await getSiteConfig(),
    });
  });

  app.get('/api/admin/notifications', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({
      broadcasts: listAdminBroadcasts(),
      guestNotifications: listGuestNotifications(),
      pushStats: getPushStats(),
      guestPlayerNotice: getGuestPlayerNotice(),
    });
  });

  app.put('/api/admin/notifications/guest-player-notice', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const guestPlayerNotice = updateGuestPlayerNotice(req.body ?? {});
    res.json({ ok: true, guestPlayerNotice });
  });

  app.delete('/api/admin/notifications/guest/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const ok = deleteGuestNotification(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Notification invité introuvable.' });
      return;
    }
    res.json({ ok: true, guestNotifications: listGuestNotifications() });
  });

  app.post('/api/admin/notifications', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const rawTarget = String(req.body?.target ?? 'all');
    const target: AdminNotificationTarget = ['all', 'pro', 'free', 'guest', 'user'].includes(rawTarget)
      ? (rawTarget as AdminNotificationTarget)
      : 'all';
    const title = String(req.body?.title ?? '').trim().slice(0, 240);
    const message = String(req.body?.message ?? '').trim().slice(0, 5000);
    const rawLink = String(req.body?.link ?? '/').trim();
    const link = rawLink && /^(\/[^\s"'<>]*|https?:\/\/[^\s"'<>]+)$/i.test(rawLink) ? rawLink : '/';

    if (!title || !message) {
      res.status(400).json({ error: 'Renseignez un titre et un message pour la notification.' });
      return;
    }

    const sendPush = req.body?.sendPush !== false;
    let sentCount = 0;
    let pushRecipientIds: string[] = [];

    if (target === 'guest') {
      createGuestNotification({
        kind: 'admin_announcement',
        title,
        message,
        link,
      });
      sentCount = 1;
    } else {
      let knownUserIds: string[] = [];
      if (isSupabaseEnabled() && auth.sbClient && isSupabaseHealthyNow()) {
        try {
          const sbOverview = await sbGetAdminOverview(auth.sbClient);
          knownUserIds = sbOverview.users.map((u) => u.id);
        } catch {
          knownUserIds = [];
        }
      }
      if (knownUserIds.length === 0) {
        knownUserIds = [...new Set([...db.users.map((u) => u.id), ...listUserDirectoryIds()])];
      }

      let recipientIds: string[] = [];
      if (target === 'user') {
        const requested: string[] = Array.isArray(req.body?.userIds)
          ? (req.body.userIds as unknown[]).map((x) => String(x).trim()).filter(Boolean)
          : [];
        const single = req.body?.userId ? String(req.body.userId).trim() : '';
        const rawSelected: string[] = [...new Set(single ? [...requested, single] : requested)];
        if (rawSelected.length === 0) {
          res.status(400).json({ error: 'Sélectionnez au moins un utilisateur cible.' });
          return;
        }
        const knownSet = new Set(knownUserIds);
        recipientIds = knownSet.size > 0 ? rawSelected.filter((id) => knownSet.has(id)) : rawSelected;
        if (recipientIds.length === 0) {
          res.status(404).json({ error: 'Aucun utilisateur valide trouvé dans la sélection.' });
          return;
        }
      } else if (target === 'pro') {
        recipientIds = knownUserIds.filter((id) => isUserPro(id));
      } else if (target === 'free') {
        recipientIds = knownUserIds.filter((id) => !isUserPro(id));
      } else {
        recipientIds = knownUserIds;
      }

      pushRecipientIds = recipientIds;

      for (const userId of recipientIds) {
        const created = createNotification({
          userId,
          kind: 'admin_announcement',
          title,
          message,
          link,
          skipPush: true,
        });
        if (created) sentCount += 1;
      }

      if (target === 'all') {
        createGuestNotification({
          kind: 'admin_announcement',
          title,
          message,
          link,
        });
      }
    }

    let pushResult = { attempted: 0, sent: 0, failed: 0, removed: 0 };
    if (sendPush) {
      const pushPayload = {
        title,
        body: message,
        url: link,
        tag: `admin-${target}-${Date.now()}`,
      };
      if (target === 'all') {
        pushResult = await sendPushToAll(pushPayload);
      } else if (target === 'guest') {
        pushResult = await sendPushToGuests(pushPayload);
      } else {
        pushResult = await sendPushToUsers(pushRecipientIds, pushPayload);
      }
    }

    const broadcast = recordAdminBroadcast({
      target,
      recipientCount: sentCount,
      title,
      message,
      link,
    });

    res.json({ ok: true, sentCount, broadcast, pushResult, pushStats: getPushStats() });
  });

  app.put('/api/admin/settings/smtp', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const status = updateAdminSmtpConfig({
      provider: req.body?.provider,
      enabled: req.body?.enabled,
      host: req.body?.host,
      port: req.body?.port,
      secure: req.body?.secure,
      user: req.body?.user,
      pass: req.body?.pass,
      clearPass: req.body?.clearPass,
      resendApiKey: req.body?.resendApiKey,
      clearResendApiKey: req.body?.clearResendApiKey,
      brevoApiKey: req.body?.brevoApiKey,
      clearBrevoApiKey: req.body?.clearBrevoApiKey,
      fromName: req.body?.fromName,
      fromEmail: req.body?.fromEmail,
      requireSignupConfirmation: req.body?.requireSignupConfirmation,
      statusNotifications: req.body?.statusNotifications,
    });
    res.json({ smtp: status });
  });

  app.post('/api/admin/settings/smtp/test', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const to = String(req.body?.to ?? auth.user.email ?? '').trim();
    if (!to.includes('@')) {
      res.status(400).json({ error: 'Indiquez une adresse email de destination valide.' });
      return;
    }
    const result = await sendTestEmail(to);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Échec de l’envoi email.' });
      return;
    }
    res.json({ ok: true, message: `Email de test envoyé à ${to}.` });
  });

  app.post('/api/admin/settings/smtp/brevo-verify', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const apiKey = typeof req.body?.brevoApiKey === 'string' && req.body.brevoApiKey.trim()
      ? req.body.brevoApiKey.trim()
      : undefined;
    const fromEmail = typeof req.body?.fromEmail === 'string'
      ? req.body.fromEmail.trim()
      : undefined;
    const result = await verifyBrevoConfiguration({ apiKey, fromEmail });
    res.json(result);
  });

  app.get('/api/admin/mail/templates', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({ templates: listEmailTemplates() });
  });

  app.put('/api/admin/mail/templates/:key', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const key = String(req.params.key || '') as EmailTemplateKey;
    if (!EMAIL_TEMPLATE_KEYS.includes(key)) {
      res.status(404).json({ error: 'Template email introuvable.' });
      return;
    }
    const updated = updateEmailTemplate(key, {
      subject: typeof req.body?.subject === 'string' ? req.body.subject : undefined,
      heading: typeof req.body?.heading === 'string' ? req.body.heading : undefined,
      body: typeof req.body?.body === 'string' ? req.body.body : undefined,
      ctaLabel: typeof req.body?.ctaLabel === 'string' ? req.body.ctaLabel : undefined,
      bgColor: typeof req.body?.bgColor === 'string' ? req.body.bgColor : undefined,
      cardBgColor: typeof req.body?.cardBgColor === 'string' ? req.body.cardBgColor : undefined,
      textColor: typeof req.body?.textColor === 'string' ? req.body.textColor : undefined,
      accentColor: typeof req.body?.accentColor === 'string' ? req.body.accentColor : undefined,
      useCustomHtml: typeof req.body?.useCustomHtml === 'boolean' ? req.body.useCustomHtml : undefined,
      customHtml: typeof req.body?.customHtml === 'string' ? req.body.customHtml : undefined,
      enabled: typeof req.body?.enabled === 'boolean' ? req.body.enabled : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Template email introuvable.' });
      return;
    }
    res.json({ template: updated });
  });

  app.post('/api/admin/mail/templates/:key/reset', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const key = String(req.params.key || '') as EmailTemplateKey;
    if (!EMAIL_TEMPLATE_KEYS.includes(key)) {
      res.status(404).json({ error: 'Template email introuvable.' });
      return;
    }
    const template = resetEmailTemplate(key);
    res.json({ template });
  });

  app.post('/api/admin/mail/templates/:key/test', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const key = String(req.params.key || '') as EmailTemplateKey;
    if (!EMAIL_TEMPLATE_KEYS.includes(key)) {
      res.status(404).json({ error: 'Template email introuvable.' });
      return;
    }
    const to = String(req.body?.to ?? auth.user.email ?? '').trim();
    if (!to.includes('@')) {
      res.status(400).json({ error: 'Indiquez une adresse email de destination valide.' });
      return;
    }
    const result = await sendTemplateTestEmail({
      to,
      templateKey: key,
      appUrl: resolveAppOrigin(req),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Échec de l’envoi du test.' });
      return;
    }
    res.json({ ok: true, message: `Aperçu du template envoyé à ${to}.` });
  });

  app.get('/api/admin/mail/logs', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const status = req.query.status ? String(req.query.status) : 'all';
    const q = req.query.q ? String(req.query.q) : '';
    res.json({ logs: listMailLogs({ status, q }) });
  });

  app.delete('/api/admin/mail/logs', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    clearMailLogs();
    res.json({ ok: true });
  });

  app.put('/api/admin/settings/embed-provider', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const raw = String(req.body?.embedProvider ?? '').trim();
    if (!/^https?:\/\/[^/\s]+\/?$/i.test(raw)) {
      res
        .status(400)
        .json({ error: 'Indiquez uniquement le domaine racine, ex. https://streamwall.behoririka.mg/' });
      return;
    }
    const clean = raw.replace(/\/+$/, '');
    db.settings.embed_provider = clean;
    saveDb(db);
    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({ embed_provider: clean });
    res.json({ embedProvider: clean });
  });

  app.put('/api/admin/settings/tmdb', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawKey = String(req.body?.tmdbApiKey ?? '').trim();
    if (rawKey && !/^[a-zA-Z0-9._-]{12,128}$/.test(rawKey)) {
      res.status(400).json({ error: 'Clé API TMDB invalide.' });
      return;
    }
    const nextKey = rawKey || DEFAULT_TMDB_API_KEY;
    db.settings.tmdb_api_key = nextKey;
    saveDb(db);
    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({ tmdb_api_key: nextKey });
    upstreamCache.clear();
    clearTmdbCache();
    res.json({ tmdbApiKey: nextKey });
  });

  app.put('/api/admin/settings/origin', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const raw = String(req.body?.origin ?? '').trim();
    if (!/^https?:\/\/[^/\s]+\/?$/i.test(raw)) {
      res
        .status(400)
        .json({ error: 'Indiquez uniquement le domaine racine, ex. https://streamwall.behoririka.mg' });
      return;
    }
    const clean = raw.replace(/\/+$/, '');
    db.settings.api_origin = clean;
    saveDb(db);
    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({ api_origin: clean });
    upstreamCache.clear();
    clearHomeSectionApiCache();
    bumpClientCacheVersion('Mise à jour du domaine API');
    res.json({ origin: clean });
  });

  app.put('/api/admin/settings/core-apis', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const rawCat =
      req.body?.catalogueApiUrl !== undefined
        ? String(req.body.catalogueApiUrl).trim()
        : await getCatalogueApiUrl();
    const rawSlider =
      req.body?.sliderApiUrl !== undefined
        ? String(req.body.sliderApiUrl).trim()
        : await getSliderApiUrl();
    const rawDetail =
      req.body?.detailApiUrl !== undefined
        ? String(req.body.detailApiUrl).trim()
        : await getDetailApiUrl();

    const nextCatInput = rawCat || DEFAULT_CATALOGUE_API_URL;
    const nextSliderInput = rawSlider || DEFAULT_SLIDER_API_URL;
    const nextDetailInput = rawDetail || DEFAULT_DETAIL_API_URL;

    const catCheck = validateCoreEndpointUrl(nextCatInput, true, DEFAULT_CATALOGUE_API_URL);
    if (!catCheck.ok) {
      res.status(400).json({ error: `API Catalogue : ${catCheck.error}` });
      return;
    }

    const sliderCheck = validateCoreEndpointUrl(nextSliderInput, true, DEFAULT_SLIDER_API_URL);
    if (!sliderCheck.ok) {
      res.status(400).json({ error: `API Hero Slider : ${sliderCheck.error}` });
      return;
    }

    const detailCheck = validateCoreEndpointUrl(nextDetailInput, true, DEFAULT_DETAIL_API_URL);
    if (!detailCheck.ok) {
      res.status(400).json({ error: `API Fiche Détail : ${detailCheck.error}` });
      return;
    }

    db.settings.catalogue_api_url = catCheck.url;
    db.settings.slider_api_url = sliderCheck.url;
    db.settings.detail_api_url = detailCheck.url;
    saveDb(db);

    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({
      catalogue_api_url: catCheck.url,
      slider_api_url: sliderCheck.url,
      detail_api_url: detailCheck.url,
    });
    upstreamCache.clear();
    clearHomeSectionApiCache();
    bumpClientCacheVersion('Mise à jour des APIs principales');
    res.json({
      catalogueApiUrl: catCheck.url,
      sliderApiUrl: sliderCheck.url,
      detailApiUrl: detailCheck.url,
    });
  });

  app.put('/api/admin/settings/pinoy', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const currentApiUrl = await getPinoyApiUrl();
    const currentMediaBaseUrl = await getPinoyMediaBaseUrl();
    const currentPlayerTemplate = await getPinoyPlayerTemplate();
    const currentDownloadMessage = await getPinoyDownloadMessage();

    const nextRawApiUrl =
      req.body?.pinoyApiUrl !== undefined ? String(req.body.pinoyApiUrl).trim() : currentApiUrl;
    const nextRawMediaBaseUrl =
      req.body?.pinoyMediaBaseUrl !== undefined
        ? String(req.body.pinoyMediaBaseUrl).trim()
        : currentMediaBaseUrl;
    const nextRawPlayerTemplate =
      req.body?.pinoyPlayerTemplate !== undefined
        ? String(req.body.pinoyPlayerTemplate).trim()
        : currentPlayerTemplate;
    const nextDownloadMessage =
      req.body?.pinoyDownloadMessage !== undefined
        ? sanitizePinoyDownloadMessage(req.body.pinoyDownloadMessage)
        : currentDownloadMessage;

    const apiValidation = validatePinoyApiUrl(nextRawApiUrl);
    if (!apiValidation.ok) {
      res.status(400).json({ error: apiValidation.error });
      return;
    }

    const mediaValidation = validatePinoyMediaBaseUrl(nextRawMediaBaseUrl);
    if (!mediaValidation.ok) {
      res.status(400).json({ error: mediaValidation.error });
      return;
    }

    const playerValidation = validatePinoyPlayerTemplate(nextRawPlayerTemplate);
    if (!playerValidation.ok) {
      res.status(400).json({ error: playerValidation.error });
      return;
    }

    db.settings.pinoy_api_url = apiValidation.url;
    db.settings.pinoy_media_base_url = mediaValidation.url;
    db.settings.pinoy_player_template = playerValidation.template;
    db.settings.pinoy_download_message = nextDownloadMessage;
    saveDb(db);
    syncPinoyModuleFromSettings({
      apiUrl: apiValidation.url,
      mediaBaseUrl: mediaValidation.url,
      playerUrlTemplate: playerValidation.template,
      downloadRestrictionMessage: nextDownloadMessage,
    });
    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({
      pinoy_api_url: apiValidation.url,
      pinoy_media_base_url: mediaValidation.url,
      pinoy_player_template: playerValidation.template,
      pinoy_download_message: nextDownloadMessage,
    });
    clearPinoyCache();
    res.json({
      pinoyApiUrl: apiValidation.url,
      pinoyMediaBaseUrl: mediaValidation.url,
      pinoyPlayerTemplate: playerValidation.template,
      pinoyDownloadMessage: nextDownloadMessage,
    });
  });

  app.put('/api/admin/settings/film-download', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const currentUrl = await getFilmDownloadApiUrl();
    const currentMessage = await getFilmDownloadMessage();

    const nextRawUrl =
      req.body?.apiUrl !== undefined ? String(req.body.apiUrl).trim() : currentUrl;
    const urlValidation = validateFilmDownloadApiUrl(nextRawUrl);
    if (!urlValidation.ok) {
      res.status(400).json({ error: urlValidation.error });
      return;
    }

    const nextMessage =
      req.body?.message !== undefined
        ? sanitizeFilmDownloadMessage(req.body.message)
        : currentMessage;

    const clearApiKey = Boolean(req.body?.clearApiKey);
    const rawNewKey =
      typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
    if (rawNewKey && (rawNewKey.length < 6 || rawNewKey.length > 512 || /[\r\n\0]/.test(rawNewKey))) {
      res.status(400).json({ error: 'Clé API invalide (6 à 512 caractères sans retour à la ligne).' });
      return;
    }

    db.settings.film_download_api_url = urlValidation.url;
    db.settings.film_download_message = nextMessage;
    if (clearApiKey) {
      db.settings.film_download_api_key = '';
    } else if (rawNewKey) {
      db.settings.film_download_api_key = rawNewKey;
    }
    saveDb(db);

    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync({
      film_download_api_url: urlValidation.url,
      film_download_message: nextMessage,
    });
    clearFilmDownloadsCache();

    const effectiveKey = getFilmDownloadApiKey();
    res.json({
      filmDownload: {
        apiUrl: urlValidation.url,
        apiKeyConfigured: Boolean(effectiveKey),
        apiKeyMask: maskFilmDownloadToken(effectiveKey),
        message: nextMessage,
      },
    });
  });

  app.post('/api/admin/settings/film-download/test', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;

    const rawUrl =
      req.body?.apiUrl !== undefined
        ? String(req.body.apiUrl).trim()
        : await getFilmDownloadApiUrl();
    const urlValidation = validateFilmDownloadApiUrl(rawUrl);
    if (!urlValidation.ok) {
      res.status(400).json({ error: urlValidation.error });
      return;
    }

    const rawKey =
      typeof req.body?.apiKey === 'string' && req.body.apiKey.trim()
        ? req.body.apiKey.trim()
        : getFilmDownloadApiKey();
    const filmIdNum = Number(req.body?.filmId);
    const safeFilmId = Number.isInteger(filmIdNum) && filmIdNum >= 1 ? filmIdNum : 1;

    const report = await testFilmDownloadApi(safeFilmId, {
      apiUrl: urlValidation.url,
      apiKey: rawKey,
    });
    res.json(report);
  });

  app.put('/api/admin/settings/players', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const nextPlayers = { ...(await getPlayerTemplates()) };
    for (const key of PLAYER_KEYS as readonly PlayerKey[]) {
      if (req.body?.[key] === undefined) continue;
      const val = String(req.body[key] ?? '').trim();
      if (!TEMPLATE_RE.test(val)) {
        res.status(400).json({ error: `Modèle invalide pour ${key} (ex: /film/{id})` });
        return;
      }
      nextPlayers[key] = val;
    }

    db.settings.players = nextPlayers;
    saveDb(db);
    invalidateSbSettingsCache();
    scheduleSupabaseSettingSync(
      Object.fromEntries(PLAYER_KEYS.map((k) => [k, nextPlayers[k]]))
    );
    res.json({ players: nextPlayers });
  });

  app.post('/api/admin/health-check', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const [currentOrigin, currentEmbed, currentPinoyUrl, savedCatalogueUrl, savedSliderUrl, savedDetailUrl] =
      await Promise.all([
        getOrigin(),
        getEmbedProvider(),
        getPinoyApiUrl(),
        getCatalogueApiUrl(),
        getSliderApiUrl(),
        getDetailApiUrl(),
      ]);
    const candidateOrigin = String(req.body?.origin ?? currentOrigin)
      .trim()
      .replace(/\/+$/, '');

    const rawCatOverride =
      typeof req.body?.catalogueApiUrl === 'string' && req.body.catalogueApiUrl.trim()
        ? req.body.catalogueApiUrl.trim()
        : savedCatalogueUrl;
    const rawSliderOverride =
      typeof req.body?.sliderApiUrl === 'string' && req.body.sliderApiUrl.trim()
        ? req.body.sliderApiUrl.trim()
        : savedSliderUrl;
    const rawDetailOverride =
      typeof req.body?.detailApiUrl === 'string' && req.body.detailApiUrl.trim()
        ? req.body.detailApiUrl.trim()
        : savedDetailUrl;

    const catCheck = validateCoreEndpointUrl(rawCatOverride, true, DEFAULT_CATALOGUE_API_URL);
    if (!catCheck.ok) {
      res.status(400).json({ error: `API Catalogue : ${catCheck.error}` });
      return;
    }
    const sliderCheck = validateCoreEndpointUrl(rawSliderOverride, true, DEFAULT_SLIDER_API_URL);
    if (!sliderCheck.ok) {
      res.status(400).json({ error: `API Hero Slider : ${sliderCheck.error}` });
      return;
    }
    const detailCheck = validateCoreEndpointUrl(rawDetailOverride, true, DEFAULT_DETAIL_API_URL);
    if (!detailCheck.ok) {
      res.status(400).json({ error: `API Fiche Détail : ${detailCheck.error}` });
      return;
    }

    const sliderResolved = resolveCoreEndpointUrl(
      sliderCheck.url,
      candidateOrigin,
      DEFAULT_SLIDER_API_URL
    );
    const catalogueResolved = buildCoreEndpointWithParams(
      catCheck.url,
      candidateOrigin,
      DEFAULT_CATALOGUE_API_URL,
      new URLSearchParams({ limit: '2', page: '1', tri: 'recent' })
    );
    const detailResolved = buildCoreEndpointWithParams(
      detailCheck.url,
      candidateOrigin,
      DEFAULT_DETAIL_API_URL,
      new URLSearchParams({ id: '24044', type: 'film' })
    );

    const targets: { name: string; url: string }[] = [
      { name: 'Hero Slider (À la une)', url: sliderResolved },
      { name: 'Catalogue & Tous les films', url: catalogueResolved },
      {
        name: 'Accueil historique',
        url: candidateOrigin ? `${candidateOrigin}/api_home.php?type=all&q=` : '',
      },
      { name: 'Fiche détail', url: detailResolved },
      { name: 'Embed Film', url: currentEmbed ? `${currentEmbed}/film/54552` : '' },
      { name: 'Embed Série', url: currentEmbed ? `${currentEmbed}/tvs/658/1/1` : '' },
      ...(currentPinoyUrl
        ? [
            {
              name: 'API Films Pinoy',
              url: `${currentPinoyUrl.split('?')[0]}?action=facets`,
            },
          ]
        : []),
    ];

    const endpoints: EndpointCheck[] = await Promise.all(
      targets.map(async (t) => {
        if (!t.url) {
          return {
            name: t.name,
            endpoint: '(Non configuré)',
            ok: false,
            status: null,
            latencyMs: 0,
            detail: 'Renseignez d’abord le domaine principal ou l’URL',
          };
        }
        const started = Date.now();
        try {
          const r = await fetch(t.url, {
            signal: AbortSignal.timeout(7_000),
            headers: { 'user-agent': 'Mozilla/5.0 (Tapenaka Diagnostic)' },
          });
          const latencyMs = Date.now() - started;
          return {
            name: t.name,
            endpoint: t.url,
            ok: r.ok,
            status: r.status,
            latencyMs,
            detail: r.ok ? 'Réponse HTTP valide' : `Erreur HTTP ${r.status}`,
          };
        } catch (err) {
          return {
            name: t.name,
            endpoint: t.url,
            ok: false,
            status: null,
            latencyMs: Date.now() - started,
            detail: err instanceof Error ? err.message : 'Délai dépassé / 522',
          };
        }
      })
    );

    res.json({
      origin: candidateOrigin,
      checkedAt: new Date().toISOString(),
      endpoints,
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // WEB ANALYTICS & REAL-TIME TRAFFIC ROUTES (PRIVACY-PRESERVING)
  // ─────────────────────────────────────────────────────────────────────────
  app.post('/api/analytics/collect', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const visitorId = String(body.visitorId ?? '').trim().slice(0, 64);
    const sessionId = String(body.sessionId ?? '').trim().slice(0, 64);
    if (!visitorId || !sessionId) {
      res.status(400).json({ ok: false });
      return;
    }
    const auth = await resolveAuth(req).catch(() => null);
    recordAnalyticsCollect({
      visitorId,
      sessionId,
      path: String(body.path ?? '/'),
      title: String(body.title ?? 'StreamWall'),
      screenResolution: body.screenResolution ? String(body.screenResolution) : undefined,
      timezone: body.timezone ? String(body.timezone) : undefined,
      req,
      user: auth?.user ?? null,
    });
    res.json({ ok: true });
  });

  // Real-time dwell pings disabled to prevent concurrent visitor write bursts.
  app.post('/api/analytics/ping', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/analytics/play', (req, res) => {
    const ip = getClientIp(req);
    const rl = consumeRateLimit(`play_event:${ip}`, 90, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ ok: false, error: 'Trop de requêtes' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawType = String(body.itemType ?? '').trim();
    if (!['film', 'serie', 'anime', 'pinoy', 'custom'].includes(rawType)) {
      res.status(400).json({ ok: false, error: 'Type de contenu invalide' });
      return;
    }
    const itemId = String(body.itemId ?? '').trim().slice(0, 120);
    const title = String(body.title ?? '').trim().slice(0, 160);
    if (!itemId || !title) {
      res.status(400).json({ ok: false, error: 'Paramètres manquants' });
      return;
    }
    recordPlayEvent({
      itemType: rawType as 'film' | 'serie' | 'anime' | 'pinoy' | 'custom',
      itemId,
      title,
      poster: typeof body.poster === 'string' ? body.poster : null,
      slug: typeof body.slug === 'string' ? body.slug : null,
      moduleSlug: typeof body.moduleSlug === 'string' ? body.moduleSlug : null,
      req,
    });
    res.json({ ok: true });
  });

  app.post('/api/analytics/download', async (req, res) => {
    const ip = getClientIp(req);
    const rl = consumeRateLimit(`dl_event:${ip}`, 90, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ ok: false, error: 'Trop de requêtes' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawChannel = String(body.channel ?? 'providers').trim();
    if (rawChannel !== 'providers' && rawChannel !== 'link_protect') {
      res.status(400).json({ ok: false, error: 'Canal de téléchargement invalide' });
      return;
    }
    const rawType = String(body.itemType ?? '').trim();
    if (!['film', 'serie', 'anime', 'pinoy', 'custom'].includes(rawType)) {
      res.status(400).json({ ok: false, error: 'Type de contenu invalide' });
      return;
    }
    const itemId = String(body.itemId ?? '').trim().slice(0, 120);
    const title = stripDangerousText(body.title ?? '', 160);
    if (!itemId || !title) {
      res.status(400).json({ ok: false, error: 'Paramètres manquants' });
      return;
    }
    const auth = await resolveAuth(req).catch(() => null);
    recordDownloadEvent({
      channel: rawChannel,
      provider: typeof body.provider === 'string' ? body.provider : null,
      itemType: rawType as 'film' | 'serie' | 'anime' | 'pinoy' | 'custom',
      itemId,
      title,
      poster: typeof body.poster === 'string' ? body.poster : null,
      slug: typeof body.slug === 'string' ? body.slug : null,
      moduleSlug: typeof body.moduleSlug === 'string' ? body.moduleSlug : null,
      viewerKey: auth ? `u:${auth.user.id}` : null,
      req,
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/analytics', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawPeriod = String(req.query.period ?? '30d');
    const allowedPeriods: AnalyticsPeriodKey[] = [
      'today',
      'yesterday',
      '7d',
      '30d',
      '90d',
      'year',
      'custom',
    ];
    const period: AnalyticsPeriodKey = allowedPeriods.includes(rawPeriod as AnalyticsPeriodKey)
      ? (rawPeriod as AnalyticsPeriodKey)
      : '30d';
    const customStart = req.query.start ? String(req.query.start).slice(0, 10) : undefined;
    const customEnd = req.query.end ? String(req.query.end).slice(0, 10) : undefined;
    res.json(computeAnalyticsDashboard(period, customStart, customEnd));
  });

  app.get('/api/admin/analytics/plays', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawPeriod = String(req.query.period ?? '7d');
    const allowedPeriods: AnalyticsPeriodKey[] = [
      'today',
      'yesterday',
      '7d',
      '30d',
      '90d',
      'year',
      'custom',
    ];
    const period: AnalyticsPeriodKey = allowedPeriods.includes(rawPeriod as AnalyticsPeriodKey)
      ? (rawPeriod as AnalyticsPeriodKey)
      : '7d';
    const customStart = req.query.start ? String(req.query.start).slice(0, 10) : undefined;
    const customEnd = req.query.end ? String(req.query.end).slice(0, 10) : undefined;
    res.json(computePlayReport(period, customStart, customEnd));
  });

  app.get('/api/admin/analytics/downloads', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawPeriod = String(req.query.period ?? '7d');
    const allowedPeriods: AnalyticsPeriodKey[] = [
      'today',
      'yesterday',
      '7d',
      '30d',
      '90d',
      'year',
      'custom',
    ];
    const period: AnalyticsPeriodKey = allowedPeriods.includes(rawPeriod as AnalyticsPeriodKey)
      ? (rawPeriod as AnalyticsPeriodKey)
      : '7d';
    const customStart = req.query.start ? String(req.query.start).slice(0, 10) : undefined;
    const customEnd = req.query.end ? String(req.query.end).slice(0, 10) : undefined;
    res.json(computeDownloadReport(period, customStart, customEnd));
  });

  app.get('/api/admin/analytics/realtime', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json(computeRealtimeAnalytics());
  });

  // ─────────────────────────────────────────────────────────────────────────
  // SUBSCRIPTION PLANS, CRYPTOGATE & MANUAL PAYMENTS, MANUAL PRO ASSIGNMENT
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/billing/plans', (_req, res) => {
    res.setHeader('Cache-Control', 'private, no-cache');
    res.json({
      plans: listPlans(false),
      config: getBillingConfig(),
    });
  });

  app.get('/api/billing/me', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    await Promise.all([
      syncPendingCryptoGateOrdersForUser(auth.user.id),
      syncPendingCryptoPayrOrdersForUser(auth.user.id),
    ]);
    res.json({
      subscription: getUserSubscription(auth.user.id),
      orders: listUserOrders(auth.user.id),
    });
  });

  app.post('/api/billing/checkout/crypto-gate', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const planId = String(req.body?.planId ?? '').trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0];
    const originUrl = process.env.APP_URL || (host ? `${proto}://${host}` : '');
    const result = await createCryptoGateOrder({
      userId: auth.user.id,
      username: auth.user.username,
      userEmail: auth.user.email,
      planId,
      originUrl,
    });
    if (result.error || !result.order) {
      res.status(400).json({ error: result.error || 'Paiement impossible.' });
      return;
    }
    res.json({ order: result.order });
  });

  app.post('/api/billing/checkout/cryptopayr', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const rl = consumeRateLimit(`checkout_cryptopayr:${auth.user.id}`, 12, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Trop de tentatives de paiement. Patientez quelques instants.' });
      return;
    }
    const planId = String(req.body?.planId ?? '').trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0];
    const originUrl = process.env.APP_URL || (host ? `${proto}://${host}` : '');
    const result = await createCryptoPayrOrder({
      userId: auth.user.id,
      username: auth.user.username,
      userEmail: auth.user.email,
      planId,
      originUrl,
    });
    if (result.error || !result.order) {
      res.status(400).json({ error: result.error || 'Paiement CryptoPayr impossible.' });
      return;
    }
    res.json({ order: result.order });
  });

  app.post('/api/billing/checkout/manual', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const result = createManualOrder({
      userId: auth.user.id,
      username: auth.user.username,
      userEmail: auth.user.email,
      planId: String(req.body?.planId ?? ''),
      manualChannel: String(req.body?.manualChannel ?? 'Mobile Money / Virement'),
      manualReference: String(req.body?.manualReference ?? ''),
      note: req.body?.note ? String(req.body.note) : undefined,
    });
    if (result.error || !result.order) {
      res.status(400).json({ error: result.error || 'Commande impossible.' });
      return;
    }
    res.json({ order: result.order });
  });

  app.post('/api/billing/promo-codes/validate', (req, res) => {
    const rl = consumeRateLimit(`promo_validate:${getClientIp(req)}`, 30, 60_000);
    if (!rl.allowed) {
      res.status(429).json({
        valid: false,
        message: 'Trop de vérifications. Veuillez patienter quelques instants.',
      });
      return;
    }
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const check = validatePromoCode(code);
    res.json({
      valid: check.valid,
      ...(check.valid
        ? {
            code: check.code,
            planId: check.planId,
            planName: check.planName,
            durationDays: check.durationDays ?? null,
          }
        : {}),
      message: check.message,
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // NOTIFICATIONS & USER THEME PREFERENCES
  // ─────────────────────────────────────────────────────────────────────────
  app.put('/api/profile/theme', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const raw = req.body as { presetId?: string; mode?: 'dark' | 'light'; accentHex?: string } | null;
    if (!raw || !raw.accentHex) {
      const theme = setUserTheme(auth.user.id, null);
      res.json({ theme });
      return;
    }
    const saved = setUserTheme(auth.user.id, {
      presetId: String(raw.presetId || 'custom'),
      mode: raw.mode === 'light' ? 'light' : 'dark',
      accentHex: String(raw.accentHex),
    });
    res.json({ theme: saved });
  });

  app.get('/api/notifications', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      const guestNotifs = listGuestNotifications();
      res.json({
        notifications: guestNotifs,
        unreadCount: guestNotifs.length,
        guest: true,
      });
      return;
    }
    ensureExpiryWarningNotification(auth.user.id);
    res.json(listUserNotifications(auth.user.id));
  });

  app.post('/api/notifications/read-all', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    markAllNotificationsRead(auth.user.id);
    res.json(listUserNotifications(auth.user.id));
  });

  app.post('/api/notifications/:id/read', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    markNotificationRead(auth.user.id, req.params.id);
    res.json(listUserNotifications(auth.user.id));
  });

  app.delete('/api/notifications/:id', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const deleted = deleteUserNotification(auth.user.id, req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Notification introuvable.' });
      return;
    }
    res.json(listUserNotifications(auth.user.id));
  });

  app.delete('/api/notifications', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    const onlyRead = req.query.readOnly === '1';
    clearUserNotifications(auth.user.id, onlyRead);
    res.json(listUserNotifications(auth.user.id));
  });

  app.get('/api/push/vapid-public-key', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800, stale-while-revalidate=3600');
    res.json({ publicKey: getVapidPublicKey() });
  });

  app.post('/api/push/subscribe', async (req, res) => {
    const auth = await resolveAuth(req);
    const endpoint = String(req.body?.endpoint ?? '').trim();
    const p256dh = String(req.body?.keys?.p256dh ?? '').trim();
    const authKey = String(req.body?.keys?.auth ?? '').trim();

    if (!/^https:\/\/.+/i.test(endpoint) || !p256dh || !authKey) {
      res.status(400).json({ error: 'Abonnement Push Web invalide.' });
      return;
    }

    const userId = auth?.user.id ?? null;
    const isPro = userId ? isUserPro(userId) : false;
    upsertPushSubscription({
      endpoint,
      p256dh,
      auth: authKey,
      userId,
      isPro,
      userAgent: String(req.headers['user-agent'] ?? ''),
    });

    res.json({ ok: true });
  });

  app.post('/api/push/unsubscribe', (req, res) => {
    const endpoint = String(req.body?.endpoint ?? '').trim();
    if (!endpoint) {
      res.status(400).json({ error: 'Endpoint manquant.' });
      return;
    }
    removePushSubscription(endpoint);
    res.json({ ok: true });
  });

  app.post('/api/push/test', async (req, res) => {
    const auth = await resolveAuth(req);
    const endpoint = String(req.body?.endpoint ?? '').trim();
    const site = await getSiteConfig();
    const payload = {
      title: `${site.siteName} · Test Push PWA`,
      body: 'Les notifications Push Web sont bien activées sur cet appareil !',
      url: auth ? '/profil' : '/',
      tag: `test-push-${Date.now()}`,
    };

    if (endpoint) {
      const result = await sendPushToEndpoint(endpoint, payload);
      if (result.attempted === 0) {
        res.status(404).json({ error: 'Abonnement introuvable pour cet appareil. Réactivez les notifications.' });
        return;
      }
      res.json({ ok: result.sent > 0, ...result });
      return;
    }

    if (auth) {
      const result = await sendPushToUsers([auth.user.id], payload);
      res.json({ ok: result.sent > 0, ...result });
      return;
    }

    res.status(400).json({ error: 'Aucun appareil ciblé pour le test Push.' });
  });

  app.get('/api/privacy', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({ privacy: getPrivacyPageConfig() });
  });

  app.get('/api/admin/privacy', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({ privacy: getPrivacyPageConfig() });
  });

  app.put('/api/admin/privacy', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const privacy = updatePrivacyPageConfig(req.body);
    res.json({ privacy });
  });

  app.post('/api/admin/privacy/reset', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const privacy = resetPrivacyPageConfig();
    res.json({ privacy });
  });

  app.get('/api/admin/billing', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({
      plans: listPlans(true),
      config: getBillingConfig(),
      orders: listAllOrders(),
      secrets: getAdminPaymentSecretsStatus(),
      promoCodes: listPromoCodes(),
    });
  });

  app.post('/api/admin/billing/promo-codes', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = upsertPromoCode({
      id: body.id ? String(body.id) : undefined,
      code: String(body.code ?? ''),
      planId: String(body.planId ?? ''),
      durationDays:
        body.durationDays !== undefined && body.durationDays !== null && body.durationDays !== ''
          ? Number(body.durationDays)
          : null,
      maxUses:
        body.maxUses !== undefined && body.maxUses !== null && body.maxUses !== ''
          ? Number(body.maxUses)
          : null,
      expiresAt:
        typeof body.expiresAt === 'string' && body.expiresAt.trim() ? body.expiresAt.trim() : null,
      active: body.active !== false,
      description: typeof body.description === 'string' ? body.description : undefined,
    });
    if (result.error || !result.promo) {
      res.status(400).json({ error: result.error || 'Code promo invalide.' });
      return;
    }
    res.json({ promo: result.promo });
  });

  app.delete('/api/admin/billing/promo-codes/:promoId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const result = deletePromoCode(req.params.promoId);
    if (!result.ok) {
      res.status(404).json({ error: result.error || 'Code promo introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  app.put('/api/admin/billing/secrets', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const secrets = updateAdminPaymentSecrets({
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      webhookSecret: typeof body.webhookSecret === 'string' ? body.webhookSecret : undefined,
      clearApiKey: body.clearApiKey === true,
      clearWebhookSecret: body.clearWebhookSecret === true,
      cryptoPayrApiKey:
        typeof body.cryptoPayrApiKey === 'string' ? body.cryptoPayrApiKey : undefined,
      cryptoPayrWebhookSecret:
        typeof body.cryptoPayrWebhookSecret === 'string'
          ? body.cryptoPayrWebhookSecret
          : undefined,
      clearCryptoPayrApiKey: body.clearCryptoPayrApiKey === true,
      clearCryptoPayrWebhookSecret: body.clearCryptoPayrWebhookSecret === true,
    });
    res.json({
      secrets,
      config: getBillingConfig(),
    });
  });

  app.post('/api/admin/billing/plans', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const result = upsertPlan({
      id: body.id ? String(body.id) : undefined,
      tier: body.tier === 'pro' ? 'pro' : 'free',
      name: String(body.name ?? ''),
      description: String(body.description ?? ''),
      price: Number(body.price ?? 0),
      currency: String(body.currency ?? 'EUR'),
      billingCycle: String(body.billingCycle ?? 'monthly') as
        | 'none'
        | 'monthly'
        | 'quarterly'
        | 'yearly'
        | 'lifetime'
        | 'custom',
      durationDays: Number(body.durationDays ?? 30),
      autoRenew: Boolean(body.autoRenew),
      active: body.active !== false,
      features: Array.isArray(body.features) ? body.features.map(String) : [],
      players: {
        film: String((body.players as Record<string, unknown> | undefined)?.film ?? ''),
        serie: String((body.players as Record<string, unknown> | undefined)?.serie ?? ''),
      },
      filmDownloadsEnabled:
        typeof body.filmDownloadsEnabled === 'boolean' ? body.filmDownloadsEnabled : undefined,
    });
    if (result.error || !result.plan) {
      res.status(400).json({ error: result.error || 'Offre invalide.' });
      return;
    }
    res.json({ plan: result.plan });
  });

  app.delete('/api/admin/billing/plans/:planId', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const result = deletePlan(req.params.planId);
    if (!result.ok) {
      res.status(400).json({ error: result.error || 'Suppression impossible.' });
      return;
    }
    res.json({ ok: true });
  });

  app.put('/api/admin/billing/config', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const config = updateBillingConfig((req.body ?? {}) as Record<string, unknown>);
    res.json({ config });
  });

  app.post('/api/admin/billing/orders/:orderId/review', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const action = req.body?.action === 'reject' ? 'reject' : 'approve';
    const result = reviewOrder(req.params.orderId, action);
    if (result.error || !result.order) {
      res.status(404).json({ error: result.error || 'Commande introuvable.' });
      return;
    }
    res.json({ order: result.order, subscription: result.subscription ?? null });
  });

  app.post('/api/admin/users/:userId/subscription', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const targetId = String(req.params.userId || '').trim();
    const planId = String(req.body?.planId ?? 'pro');
    const durationDays =
      req.body?.durationDays !== undefined && req.body?.durationDays !== ''
        ? Number(req.body.durationDays)
        : undefined;
    const expiresAt =
      req.body?.expiresAt !== undefined
        ? req.body.expiresAt
          ? String(req.body.expiresAt)
          : null
        : undefined;

    let targetEmail: string | undefined;
    let targetUsername: string | undefined;
    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (adminSb) {
        const { data: uRes } = await adminSb.auth.admin.getUserById(targetId).catch(() => ({ data: null }));
        if (uRes?.user) {
          targetEmail = uRes.user.email ?? undefined;
          const meta = (uRes.user.user_metadata ?? {}) as Record<string, unknown>;
          targetUsername =
            (typeof meta.username === 'string' && meta.username) ||
            targetEmail?.split('@')[0];
        }
      }
    } else {
      const localUser = db.users.find((u) => u.id === targetId);
      if (localUser) {
        targetEmail = localUser.email;
        targetUsername = localUser.username;
      }
    }

    const subscription = assignUserPlan({
      userId: targetId,
      planId,
      durationDays,
      expiresAt,
      source: 'admin_manual',
      autoRenew: Boolean(req.body?.autoRenew),
      replaceExisting: Boolean(req.body?.replaceExisting),
      userEmail: targetEmail,
      username: targetUsername,
      appUrl: resolveAppOrigin(req),
    });
    res.json({ subscription });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // CONFIGURABLE POPUPS (PUBLIC + ADMIN)
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/popups/active', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
    res.json({ popups: listActivePopups() });
  });

  app.post('/api/popups/:id/track', (req, res) => {
    const ev = req.body?.event === 'click' ? 'click' : 'impression';
    trackPopupEvent(req.params.id, ev);
    res.json({ ok: true });
  });

  app.get('/api/popups/asset/:filename', (req, res) => {
    const asset = resolvePopupAssetFile(req.params.filename);
    if (!asset) {
      res.status(404).end();
      return;
    }
    res
      .status(200)
      .setHeader('content-type', asset.contentType)
      .setHeader('cache-control', 'public, max-age=86400')
      .send(fs.readFileSync(asset.filePath));
  });

  app.get('/api/admin/popups', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({ popups: listAllPopups() });
  });

  app.post('/api/admin/popups', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const result = upsertPopup((req.body ?? {}) as Record<string, unknown>);
    if (result.error || !result.popup) {
      res.status(400).json({ error: result.error || 'Configuration du popup invalide.' });
      return;
    }
    res.json({ popup: result.popup });
  });

  app.delete('/api/admin/popups/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const ok = deletePopup(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Popup introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // TMDB SUGGESTIONS, BROKEN LINK REPORTS & MISSING TITLE REQUESTS
  // ─────────────────────────────────────────────────────────────────────────
  const reportRateLimit = new Map<string, number[]>();
  function checkSubmissionRateLimit(key: string, maxPerWindow = 10, windowMs = 900_000): boolean {
    const now = Date.now();
    const recent = (reportRateLimit.get(key) ?? []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxPerWindow) return false;
    recent.push(now);
    reportRateLimit.set(key, recent);
    return true;
  }

  app.get('/api/tmdb/search', async (req, res) => {
    const query = String(req.query.q ?? '').trim();
    const typeFilter = String(req.query.type ?? 'all').trim().toLowerCase();
    if (query.length < 2) {
      res.json({ results: [] });
      return;
    }

    const cacheKey = `tmdb_search:${typeFilter}:${query.toLowerCase()}`;
    const cached = getCached<{ results: unknown[] }>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const tmdbKey = await getTmdbApiKey();
    if (!tmdbKey) {
      res.json({ results: [] });
      return;
    }

    const endpoint =
      typeFilter === 'film'
        ? 'search/movie'
        : typeFilter === 'serie' || typeFilter === 'anime'
          ? 'search/tv'
          : 'search/multi';

    try {
      const url = new URL(`https://api.themoviedb.org/3/${endpoint}`);
      url.searchParams.set('api_key', tmdbKey);
      url.searchParams.set('language', 'fr-FR');
      url.searchParams.set('include_adult', 'false');
      url.searchParams.set('query', query);

      const upstream = await fetch(url.toString(), { signal: AbortSignal.timeout(5000) });
      if (!upstream.ok) {
        res.json({ results: [] });
        return;
      }
      const json = (await upstream.json()) as { results?: Array<Record<string, unknown>> };
      const rawResults = Array.isArray(json.results) ? json.results : [];

      const results = rawResults
        .filter((r) => {
          if (endpoint === 'search/multi') {
            return r.media_type === 'movie' || r.media_type === 'tv';
          }
          return true;
        })
        .slice(0, 8)
        .map((r) => {
          const isMovie =
            endpoint === 'search/movie' || (endpoint === 'search/multi' && r.media_type === 'movie');
          const mediaType: 'film' | 'serie' = isMovie ? 'film' : 'serie';
          const title = String(r.title || r.name || r.original_title || r.original_name || '').trim();
          const originalTitleRaw = String(r.original_title || r.original_name || '').trim();
          const originalTitle =
            originalTitleRaw && originalTitleRaw.toLowerCase() !== title.toLowerCase()
              ? originalTitleRaw
              : null;
          const dateStr = String(r.release_date || r.first_air_date || '').trim();
          const yearMatch = dateStr.match(/^(\d{4})/);
          const year = yearMatch ? Number(yearMatch[1]) : null;
          const posterPath = typeof r.poster_path === 'string' && r.poster_path ? r.poster_path : null;
          const tmdbId = String(r.id ?? '');
          const overview = typeof r.overview === 'string' && r.overview.trim() ? r.overview.trim() : null;
          const existingCatalogItem = findIndexedCatalogByTmdb(tmdbId, mediaType);

          return {
            tmdbId,
            mediaType,
            title,
            originalTitle,
            year,
            overview,
            posterUrl: posterPath ? `https://image.tmdb.org/t/p/w185${posterPath}` : null,
            existingCatalogItem,
          };
        })
        .filter((x) => x.tmdbId && x.title);

      const payload = setCached(cacheKey, { results }, 300_000);
      res.json(payload);
    } catch {
      res.json({ results: [] });
    }
  });

  app.post('/api/reports/broken', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Connecte-toi pour pouvoir demander ou signaler un contenu.',
      });
      return;
    }

    const rateKey = `rep:u:${auth.user.id}`;
    if (!checkSubmissionRateLimit(rateKey, 10, 900_000)) {
      res.status(429).json({
        error: 'Trop de signalements envoyés récemment. Veuillez patienter quelques minutes.',
      });
      return;
    }

    const itemId = stripDangerousText(req.body?.itemId ?? '', 80);
    const itemTitle = stripDangerousText(req.body?.itemTitle ?? '', 180);
    const reason = stripDangerousText(req.body?.reason ?? '', 120);
    if (!itemId || !itemTitle || !reason) {
      res.status(400).json({ error: 'Informations du signalement incomplètes.' });
      return;
    }

    const season =
      req.body?.season !== undefined && req.body?.season !== null && req.body?.season !== ''
        ? Number(req.body.season)
        : null;
    const episode =
      req.body?.episode !== undefined && req.body?.episode !== null && req.body?.episode !== ''
        ? Number(req.body.episode)
        : null;

    const report = createBrokenReport({
      itemType: req.body?.itemType,
      itemId,
      itemTitle,
      season,
      episode,
      reason,
      comment: stripDangerousText(req.body?.comment ?? '', 400),
      userId: auth.user.id,
      username: auth.user.username,
    });

    if (auth.user.email) {
      const origin = resolveAppOrigin(req);
      const epText =
        report.season && report.episode ? ` (S${report.season}·É${report.episode})` : '';
      void sendBrokenReportStatusEmail({
        to: auth.user.email,
        username: auth.user.username,
        itemTitle: `${report.itemTitle}${epText}`,
        reason: report.reason,
        status: report.status,
        actionUrl: `${origin}${getContentDetailPath(report.itemType, report.itemId)}`,
      }).catch(() => {});
    }

    res.json({ ok: true, report });
  });

  app.get('/api/reports/mine', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    res.json({ reports: listUserBrokenReports(auth.user.id) });
  });

  app.post('/api/reports/:id/messages', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise' });
      return;
    }
    if (!checkSubmissionRateLimit(`repmsg:u:${auth.user.id}`, 30, 900_000)) {
      res.status(429).json({
        error: 'Trop de messages envoyés récemment. Merci de patienter quelques minutes.',
      });
      return;
    }
    const report = getBrokenReportById(req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }
    if (!report.userId || report.userId !== auth.user.id) {
      res.status(403).json({ error: 'Accès refusé à ce ticket.' });
      return;
    }
    const body = stripDangerousText(req.body?.body ?? '', 1500);
    if (!body) {
      res.status(400).json({ error: 'Le message ne peut pas être vide.' });
      return;
    }
    const updated = addBrokenReportMessage({
      reportId: report.id,
      authorRole: 'member',
      authorUserId: auth.user.id,
      authorName: auth.user.username,
      body,
    });
    if (!updated) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }
    res.json({ ok: true, report: updated });
  });

  app.get('/api/requests', async (req, res) => {
    const auth = await resolveAuth(req);
    const visitorKeyHeader = String(req.headers['x-visitor-id'] || '').trim();
    const viewerKey = auth
      ? `u:${auth.user.id}`
      : visitorKeyHeader
        ? `v:${visitorKeyHeader}`
        : `ip:${req.ip || 'anon'}`;
    const requests = listContentRequests(viewerKey);
    res.json({ requests });
  });

  app.post('/api/requests', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Connecte-toi pour pouvoir demander ou signaler un contenu.',
      });
      return;
    }

    const viewerKey = `u:${auth.user.id}`;
    if (!checkSubmissionRateLimit(`req:${viewerKey}`, 12, 900_000)) {
      res.status(429).json({
        error: 'Vous avez envoyé plusieurs demandes récemment. Merci de patienter quelques minutes.',
      });
      return;
    }

    const title = stripDangerousText(req.body?.title ?? '', 160);
    if (title.length < 2) {
      res.status(400).json({ error: 'Veuillez saisir un titre d’au moins 2 caractères.' });
      return;
    }

    const yearRaw = req.body?.year !== undefined && req.body?.year !== null && req.body?.year !== ''
      ? Number(req.body.year)
      : null;

    const result = createOrVoteContentRequest({
      mediaType: req.body?.mediaType,
      title,
      year: yearRaw,
      tmdbId: req.body?.tmdbId ? stripDangerousText(req.body.tmdbId, 24) : null,
      tmdbPosterUrl: req.body?.tmdbPosterUrl ? String(req.body.tmdbPosterUrl) : null,
      tmdbOverview: req.body?.tmdbOverview ? stripDangerousText(req.body.tmdbOverview, 600) : null,
      note: stripDangerousText(req.body?.note ?? '', 400),
      userId: auth.user.id,
      username: auth.user.username,
      viewerKey,
    });

    if (!result.merged && auth.user.email) {
      const origin = resolveAppOrigin(req);
      void sendContentRequestStatusEmail({
        to: auth.user.email,
        username: auth.user.username,
        title: result.request.title,
        mediaTypeLabel: TYPE_LABELS[result.request.mediaType] || 'Titre',
        status: result.request.status,
        actionUrl: `${origin}/demandes`,
      }).catch(() => {});
    }

    res.json({ ok: true, request: result.request, merged: result.merged });
  });

  app.post('/api/requests/:id/vote', async (req, res) => {
    const auth = await resolveAuth(req);
    if (!auth) {
      res.status(401).json({
        error: 'Connecte-toi pour pouvoir demander ou signaler un contenu.',
      });
      return;
    }
    const viewerKey = `u:${auth.user.id}`;
    const updated = toggleVoteContentRequest(req.params.id, viewerKey);
    if (!updated) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    res.json({ ok: true, request: updated });
  });

  app.get('/api/admin/requests', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.json({
      brokenReports: listBrokenReports(),
      contentRequests: listContentRequests(),
      counts: countPendingRequestsAndReports(),
    });
  });

  async function resolveUserContactById(
    userId: string
  ): Promise<{ email?: string; username?: string }> {
    const cleanId = String(userId || '').trim();
    if (!cleanId) return {};
    if (isSupabaseEnabled()) {
      const adminSb = createAdminClient();
      if (adminSb) {
        const { data: uRes } = await adminSb.auth.admin
          .getUserById(cleanId)
          .catch(() => ({ data: null }));
        if (uRes?.user) {
          const email = uRes.user.email ?? undefined;
          const meta = (uRes.user.user_metadata ?? {}) as Record<string, unknown>;
          const username =
            (typeof meta.username === 'string' && meta.username) || email?.split('@')[0];
          return { email, username };
        }
      }
    }
    const localUser = db.users.find((u) => u.id === cleanId);
    return localUser ? { email: localUser.email, username: localUser.username } : {};
  }

  app.put('/api/admin/reports/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const before = listBrokenReports().find((r) => r.id === req.params.id);
    const updated = updateBrokenReportStatus(
      req.params.id,
      req.body?.status,
      typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined
    );
    if (!updated) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }

    if (updated.userId && before?.status !== updated.status) {
      const epText =
        updated.season && updated.episode ? ` (S${updated.season}·É${updated.episode})` : '';
      const detailPath = getContentDetailPath(updated.itemType, updated.itemId);
      if (updated.status === 'resolved' || updated.status === 'rejected') {
        createNotification({
          userId: updated.userId,
          kind: 'admin_announcement',
          title:
            updated.status === 'resolved'
              ? 'Signalement traité'
              : 'Signalement examiné',
          message:
            updated.status === 'resolved'
              ? `Votre signalement pour « ${updated.itemTitle}${epText} » a été corrigé.${updated.adminNote ? ` Note : ${updated.adminNote}` : ''}`
              : `Votre signalement pour « ${updated.itemTitle}${epText} » a été fermé.${updated.adminNote ? ` Note : ${updated.adminNote}` : ''}`,
          link: '/demandes?tab=reports',
        });
      }

      const contact = await resolveUserContactById(updated.userId);
      if (contact.email) {
        const origin = resolveAppOrigin(req);
        void sendBrokenReportStatusEmail({
          to: contact.email,
          username: contact.username || updated.username,
          itemTitle: `${updated.itemTitle}${epText}`,
          reason: updated.reason,
          status: updated.status,
          adminNote: updated.adminNote,
          actionUrl: `${origin}${detailPath}`,
        }).catch(() => {});
      }
    }

    res.json({ report: updated });
  });

  app.post('/api/admin/reports/:id/messages', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const report = getBrokenReportById(req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }
    const body = stripDangerousText(req.body?.body ?? '', 1500);
    if (!body) {
      res.status(400).json({ error: 'Le message ne peut pas être vide.' });
      return;
    }
    const updated = addBrokenReportMessage({
      reportId: report.id,
      authorRole: 'admin',
      authorUserId: auth.user.id,
      authorName: auth.user.username || 'Équipe',
      body,
    });
    if (!updated) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }

    if (updated.userId) {
      const epText =
        updated.season && updated.episode ? ` (S${updated.season}·É${updated.episode})` : '';
      createNotification({
        userId: updated.userId,
        kind: 'admin_announcement',
        title: 'Réponse à votre signalement',
        message: `L’équipe a répondu à votre ticket « ${updated.itemTitle}${epText} » : ${body.slice(0, 180)}`,
        link: '/demandes?tab=reports',
      });
    }

    res.json({ ok: true, report: updated });
  });

  app.delete('/api/admin/reports/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const ok = deleteBrokenReport(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Signalement introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  app.put('/api/admin/requests/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const before = listContentRequests().find((r) => r.id === req.params.id);
    const updated = updateContentRequestStatus(req.params.id, {
      status: req.body?.status,
      adminNote: typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined,
      resolvedItemUrl:
        req.body?.resolvedItemUrl !== undefined ? req.body.resolvedItemUrl : undefined,
    });
    if (!updated) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }

    if (updated.userId && before?.status !== updated.status) {
      const targetPath = updated.resolvedItemUrl || '/demandes';
      if (updated.status === 'added' || updated.status === 'rejected') {
        createNotification({
          userId: updated.userId,
          kind: 'admin_announcement',
          title:
            updated.status === 'added'
              ? 'Titre ajouté au catalogue !'
              : 'Mise à jour de votre demande',
          message:
            updated.status === 'added'
              ? `Bonne nouvelle : « ${updated.title} » vient d’être ajouté au catalogue.${updated.adminNote ? ` ${updated.adminNote}` : ''}`
              : `Votre demande pour « ${updated.title} » n’a pas pu être retenue.${updated.adminNote ? ` Raison : ${updated.adminNote}` : ''}`,
          link: targetPath,
        });
      }

      const contact = await resolveUserContactById(updated.userId);
      if (contact.email) {
        const origin = resolveAppOrigin(req);
        const actionUrl = /^https?:\/\//i.test(targetPath)
          ? targetPath
          : `${origin}${targetPath.startsWith('/') ? '' : '/'}${targetPath}`;
        void sendContentRequestStatusEmail({
          to: contact.email,
          username: contact.username || updated.username,
          title: updated.title,
          mediaTypeLabel: TYPE_LABELS[updated.mediaType] || 'Titre',
          status: updated.status,
          adminNote: updated.adminNote,
          actionUrl,
        }).catch(() => {});
      }
    }

    res.json({ request: updated });
  });

  app.delete('/api/admin/requests/:id', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const ok = deleteContentRequest(req.params.id);
    if (!ok) {
      res.status(404).json({ error: 'Demande introuvable.' });
      return;
    }
    res.json({ ok: true });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // LIVE TV (IPTV-ORG + CUSTOM M3U) ROUTES
  // ─────────────────────────────────────────────────────────────────────────
  function rewriteM3u8Playlist(body: string, baseUrl: string, refQuery: string): string {
    const toProxyUrl = (rawRef: string): string => {
      try {
        const resolved = new URL(rawRef, baseUrl);
        if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') return rawRef;
        return `/api/tv/stream-proxy?url=${encodeURIComponent(resolved.toString())}${refQuery}`;
      } catch {
        return rawRef;
      }
    };

    return body
      .split(/\r?\n/)
      .map((line) => {
        const trimmed = line.trim();
        if (!trimmed) return line;
        if (trimmed.startsWith('#')) {
          return line.replace(/URI="([^"]+)"/gi, (_m, uri: string) => {
            return `URI="${toProxyUrl(uri)}"`;
          });
        }
        return toProxyUrl(trimmed);
      })
      .join('\n');
  }

  app.get('/api/tv/meta', async (req, res) => {
    const cfg = getTvPublicConfig();
    if (!cfg.allowGuestAccess) {
      const auth = await resolveAuth(req).catch(() => null);
      if (!auth) {
        res.status(401).json({ error: 'Connexion requise pour accéder à la TV en direct.' });
        return;
      }
    }
    const country = typeof req.query.country === 'string' ? req.query.country : undefined;
    const meta = await getTvPublicMeta(country);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json(meta);
  });

  app.get('/api/tv/channels', async (req, res) => {
    const cfg = getTvPublicConfig();
    if (!cfg.allowGuestAccess) {
      const auth = await resolveAuth(req).catch(() => null);
      if (!auth) {
        res.status(401).json({ error: 'Connexion requise pour accéder aux chaînes TV.' });
        return;
      }
    }
    const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100) : '';
    const country = typeof req.query.country === 'string' ? req.query.country.slice(0, 12) : cfg.defaultCountry;
    const category = typeof req.query.category === 'string' ? req.query.category.slice(0, 40) : 'all';
    const idsRaw = typeof req.query.ids === 'string' ? req.query.ids : '';
    const ids = idsRaw
      ? idsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 200)
      : undefined;
    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 60);

    const payload = await queryTvChannels({ q, country, category, ids, page, limit });
    res.json(payload);
  });

  app.get('/api/tv/state', async (req, res) => {
    const auth = await resolveAuth(req).catch(() => null);
    if (!auth) {
      res.json({
        favoriteIds: [],
        recentIds: [],
        favoriteChannels: [],
        recentChannels: [],
      });
      return;
    }
    const state = await getHydratedTvUserState(auth.user.id);
    res.json(state);
  });

  app.post('/api/tv/favorite', async (req, res) => {
    const auth = await resolveAuth(req).catch(() => null);
    if (!auth) {
      res.status(401).json({ error: 'Connexion requise pour enregistrer vos favoris TV sur votre compte.' });
      return;
    }
    const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';
    if (!channelId) {
      res.status(400).json({ error: 'Identifiant de chaîne manquant.' });
      return;
    }
    const result = toggleTvFavorite(auth.user.id, channelId);
    res.json(result);
  });

  app.post('/api/tv/recent', async (req, res) => {
    const auth = await resolveAuth(req).catch(() => null);
    if (!auth) {
      res.json({ ok: true, guest: true, recentIds: [] });
      return;
    }
    const channelId = typeof req.body?.channelId === 'string' ? req.body.channelId.trim() : '';
    if (!channelId) {
      res.status(400).json({ error: 'Identifiant de chaîne manquant.' });
      return;
    }
    const recentIds = recordTvRecent(auth.user.id, channelId);
    res.json({ ok: true, recentIds });
  });

  app.get('/api/tv/stream-proxy', async (req, res) => {
    const ip = getClientIp(req);
    const rl = consumeRateLimit(`tv_proxy:${ip}`, 360, 60_000);
    if (!rl.allowed) {
      res.status(429).json({ error: 'Trop de requêtes sur le relais TV.' });
      return;
    }

    const cfg = getTvAdminConfig();
    if (!cfg.enabled || !cfg.allowStreamProxy) {
      res.status(403).json({ error: 'Le relais de flux TV est désactivé.' });
      return;
    }
    if (!cfg.allowGuestAccess) {
      const auth = await resolveAuth(req).catch(() => null);
      if (!auth) {
        res.status(401).json({ error: 'Connexion requise pour lire ce flux TV.' });
        return;
      }
    }

    const rawTarget = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawTarget) {
      res.status(400).json({ error: 'Paramètre url manquant.' });
      return;
    }

    const refParam = typeof req.query.ref === 'string' ? req.query.ref.trim() : '';
    const refCheck = refParam ? validateExternalTvUrl(refParam, { allowEmpty: true }) : null;
    const safeReferer = refCheck && refCheck.ok && refCheck.url ? refCheck.url : '';
    const refQuery = safeReferer ? `&ref=${encodeURIComponent(safeReferer)}` : '';

    try {
      let currentUrl = (await assertSafePublicOutboundUrl(rawTarget)).toString();
      let upstream: globalThis.Response | null = null;
      for (let hop = 0; hop < 4; hop++) {
        const headers: Record<string, string> = {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          Accept: '*/*',
        };
        if (safeReferer) headers.Referer = safeReferer;

        const resp = await fetch(currentUrl, {
          method: 'GET',
          headers,
          redirect: 'manual',
          signal: AbortSignal.timeout(15_000),
        });

        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc) {
            upstream = resp;
            break;
          }
          const nextResolved = new URL(loc, currentUrl).toString();
          currentUrl = (await assertSafePublicOutboundUrl(nextResolved)).toString();
          continue;
        }
        upstream = resp;
        break;
      }

      if (!upstream) {
        res.status(502).json({ error: 'Redirection invalide sur le flux TV.' });
        return;
      }

      if (!upstream.ok) {
        res.status(upstream.status).json({ error: `Flux TV indisponible (${upstream.status}).` });
        return;
      }

      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const isPlaylist =
        currentUrl.toLowerCase().includes('.m3u8') ||
        contentType.includes('mpegurl') ||
        contentType.includes('m3u');

      res.setHeader('Cache-Control', 'no-store');
      if (isPlaylist) {
        const text = await upstream.text();
        if (text.length > 2 * 1024 * 1024) {
          res.status(502).json({ error: 'Playlist HLS trop volumineuse.' });
          return;
        }
        const rewritten = rewriteM3u8Playlist(text, currentUrl, refQuery);
        res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        res.status(200).send(rewritten);
        return;
      }

      const lenHeader = Number(upstream.headers.get('content-length') || 0);
      if (Number.isFinite(lenHeader) && lenHeader > 30 * 1024 * 1024) {
        res.status(502).json({ error: 'Segment vidéo trop volumineux.' });
        return;
      }
      const arrBuf = await upstream.arrayBuffer();
      if (arrBuf.byteLength > 30 * 1024 * 1024) {
        res.status(502).json({ error: 'Segment vidéo trop volumineux.' });
        return;
      }
      res.setHeader('Content-Type', contentType || 'video/mp2t');
      res.status(200).send(Buffer.from(arrBuf));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur de lecture du flux TV.';
      res.status(msg.includes('bloquée') || msg.includes('invalide') ? 400 : 502).json({
        error: msg,
      });
    }
  });

  app.get('/api/admin/tv', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const config = getTvAdminConfig();
    const dataset = await getTvDataset(false);
    const nav = getSiteNavigation();
    const navItem =
      nav.items.find((i) => i.id === 'nav_tv' || i.systemKey === 'tv' || i.path === '/tv') ?? null;
    res.json({
      config,
      navItem,
      stats: {
        totalChannels: dataset.channels.length,
        countriesCount: dataset.countries.length,
        categoriesCount: dataset.categories.length,
        sourceStatus: dataset.sourceStatus,
        lastUpdatedAt: dataset.fetchedAt,
        error: dataset.error ?? null,
      },
    });
  });

  app.put('/api/admin/tv', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const outcome = updateTvAdminConfig(body);
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    const navigation =
      body.syncMenu === false
        ? getSiteNavigation()
        : syncTvNavigationMenu({
            enabled: outcome.config.enabled,
            label: outcome.config.menuLabel,
          });
    const stats = getTvStatsSnapshot();
    if (outcome.config.enabled && stats.totalChannels === 0) {
      // Warm IPTV dataset asynchronously so saving BO parameters never stalls behind upstream downloads
      void getTvDataset(false).catch(() => {});
    }
    bumpClientCacheVersion('Mise à jour TV en direct');
    res.json({
      config: outcome.config,
      navigation,
      stats,
    });
  });

  app.post('/api/admin/tv/refresh', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const dataset = await getTvDataset(true);
    bumpClientCacheVersion('Actualisation des chaînes TV');
    res.json({
      ok: dataset.sourceStatus === 'live',
      stats: {
        totalChannels: dataset.channels.length,
        countriesCount: dataset.countries.length,
        categoriesCount: dataset.categories.length,
        sourceStatus: dataset.sourceStatus,
        lastUpdatedAt: dataset.fetchedAt,
        error: dataset.error ?? null,
      },
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // ADS (<head> / </body>), SMARTLINK & CACHE MANAGEMENT
  // ─────────────────────────────────────────────────────────────────────────
  app.get('/api/ads/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const auth = await resolveAuth(req).catch(() => null);
    const isAdminCaller = auth?.user?.role === 'admin';
    const previewGuest = isAdminCaller && req.query.previewGuest === '1';
    const viewer = previewGuest
      ? { isMember: false, isPro: false, isAdmin: false }
      : {
          isMember: Boolean(auth?.user),
          isPro: Boolean(auth?.user?.isPro),
          isAdmin: isAdminCaller,
        };
    res.json(getPublicAdsConfig(viewer));
  });

  app.get('/api/admin/ads', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ config: getAdsConfig() });
  });

  app.put('/api/admin/ads', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const outcome = updateAdsConfig(req.body ?? {});
    if (!outcome.ok) {
      res.status(400).json({ error: outcome.error });
      return;
    }
    const cacheVersion = bumpClientCacheVersion('Mise à jour des publicités & Smartlink');
    res.json({ config: outcome.config, cacheVersion });
  });

  app.get('/api/cache/version', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.json({ version: getCurrentCacheVersion() });
  });

  app.get('/api/admin/cache', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json(getCacheStats());
  });

  app.post('/api/admin/cache/purge', async (req, res) => {
    const auth = await requireAdmin(req, res);
    if (!auth) return;
    const rawScope = String(req.body?.scope ?? 'all').trim();
    const allowedScopes = new Set([
      'all',
      'catalog',
      'tv',
      'custom_apis',
      'tmdb_home',
      'supabase',
      'client_only',
    ]);
    if (!allowedScopes.has(rawScope)) {
      res.status(400).json({ error: 'Périmètre de purge invalide.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 120) : undefined;
    const outcome = purgeCaches(rawScope as import('./src/shared/types.ts').CachePurgeScope, reason);
    res.json({
      ok: true,
      clearedScopes: outcome.clearedScopes,
      stats: outcome.stats,
    });
  });

  // Non-blocking boot hydration from Supabase so an unhealthy Supabase instance never delays server startup
  void hydrateModulesFromSupabase();
  void hydrateCoreSettingsFromSupabaseIfUnset();

  // Global API error middleware (captures uncaught Express route exceptions & body parser errors cleanly)
  app.use(
    '/api',
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const errObj =
        err && typeof err === 'object'
          ? (err as { status?: unknown; statusCode?: unknown; type?: unknown })
          : null;
      const rawStatus = Number(errObj?.status ?? errObj?.statusCode);
      const errType = typeof errObj?.type === 'string' ? errObj.type : '';

      if (errType === 'entity.too.large' || rawStatus === 413) {
        if (!res.headersSent) {
          res.status(413).json({
            error: 'La requête ou le fichier envoyé est trop volumineux (limite 4 Mo).',
          });
        }
        return;
      }

      if (
        (err instanceof SyntaxError && rawStatus === 400) ||
        errType === 'entity.parse.failed'
      ) {
        if (!res.headersSent) {
          res.status(400).json({ error: 'Format JSON de la requête invalide.' });
        }
        return;
      }

      const statusCode =
        Number.isInteger(rawStatus) && rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      res.locals.errorLogged = true;
      recordErrorLog({
        level: statusCode >= 500 ? 'fatal' : 'warn',
        source: 'api',
        message: err instanceof Error ? err.message : 'Erreur interne non interceptée',
        stack: err instanceof Error ? err.stack ?? null : null,
        route: req.originalUrl,
        method: req.method,
        statusCode,
        userAgent: String(req.headers['user-agent'] ?? ''),
        context:
          req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : null,
        err,
      });
      if (!res.headersSent) {
        res.status(statusCode).json({
          error:
            statusCode >= 500
              ? 'Erreur interne du serveur.'
              : err instanceof Error
                ? err.message
                : 'Requête invalide.',
        });
      }
    }
  );

  // Guard: if an embedded player navigates to a root-relative player route (e.g. /tvspro/564/1/2)
  // via dynamic JS instead of a rewritten link, redirect it back into /api/public/watch/
  // rather than letting the SPA catch-all load the StreamWall app inside the player iframe.
  const SPA_ROUTE_PREFIXES = new Set([
    'film',
    'serie',
    'anime',
    'pinoy',
    'tv',
    'c',
    'catalogue',
    'profil',
    'auth',
    'admin',
    'setup',
    'demandes',
    'communaute',
    'offres',
    'tarifs',
    'confidentialite',
  ]);
  app.use(async (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    if (req.path.startsWith('/api/') || req.path.startsWith('/assets/')) {
      next();
      return;
    }
    const referer = String(req.headers.referer ?? '');
    const fetchDest = String(req.headers['sec-fetch-dest'] ?? '').toLowerCase();
    const candidate = req.path.replace(/^\/+|\/+$/g, '');
    if (!candidate || candidate.includes('..') || !/^[a-z0-9_./-]+$/i.test(candidate)) {
      next();
      return;
    }
    const firstSeg = candidate.split('/')[0]?.toLowerCase() ?? '';
    const isSpaOverlap = SPA_ROUTE_PREFIXES.has(firstSeg);
    const fromWatchReferer = referer.includes('/api/public/watch/');
    if (!fromWatchReferer && (isSpaOverlap || fetchDest !== 'iframe')) {
      next();
      return;
    }
    const t = await getPlayerTemplates();
    const embedProvider = await getEmbedProvider();
    const allTemplates = [
      t.player_guest_film,
      t.player_guest_serie,
      t.player_member_film,
      t.player_member_serie,
      ...getAllPlanTemplates(),
    ];
    if (!allTemplates.some((tpl) => matchesTemplate(tpl, candidate, embedProvider))) {
      next();
      return;
    }
    const qIdx = req.originalUrl.indexOf('?');
    const search = qIdx >= 0 ? req.originalUrl.slice(qIdx) : '';
    res.redirect(302, `/api/public/watch/${candidate}${search}`);
  });

  const escapeXml = (value: string): string =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');

  const resolveSeoOrigin = (req: express.Request): string => {
    const envUrl = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\/[a-z0-9.:-]+$/i.test(envUrl)) {
      return envUrl;
    }
    const rawHost = String(req.get('x-forwarded-host') || req.get('host') || '')
      .split(',')[0]
      .trim();
    const safeHost = /^[a-z0-9.:-]+$/i.test(rawHost) ? rawHost : '';
    const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'https')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const safeProto = rawProto === 'http' ? 'http' : 'https';
    return safeHost ? `${safeProto}://${safeHost}` : 'http://localhost:3000';
  };

  app.get('/robots.txt', (req, res) => {
    const origin = resolveSeoOrigin(req);
    const lines = [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /setup',
      'Disallow: /profil',
      'Disallow: /favoris',
      'Disallow: /auth',
      'Disallow: /reset-password',
      'Disallow: /linprotect/',
      'Disallow: /api/',
      '',
      `Sitemap: ${origin}/sitemap.xml`,
      '',
    ];
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(lines.join('\n'));
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = resolveSeoOrigin(req);
    const today = new Date().toISOString().slice(0, 10);
    const urls: Array<{ path: string; changefreq: string; priority: string; lastmod?: string }> = [
      { path: '/', changefreq: 'daily', priority: '1.0', lastmod: today },
      { path: '/catalogue', changefreq: 'daily', priority: '0.9', lastmod: today },
      { path: '/tv', changefreq: 'daily', priority: '0.8', lastmod: today },
      { path: '/suggestion', changefreq: 'weekly', priority: '0.7', lastmod: today },
      { path: '/demandes', changefreq: 'weekly', priority: '0.6', lastmod: today },
      { path: '/abonnement', changefreq: 'monthly', priority: '0.6', lastmod: today },
      { path: '/confidentialite', changefreq: 'yearly', priority: '0.3', lastmod: today },
    ];
    try {
      if (isPinoyModuleActive()) {
        urls.splice(2, 0, { path: '/pinoy', changefreq: 'daily', priority: '0.8', lastmod: today });
      }
      const customMods = listCustomModules(false);
      for (const mod of customMods) {
        const slug = String(mod.slug || '').trim();
        if (slug && /^[a-z0-9-]+$/i.test(slug)) {
          urls.push({
            path: `/c/${encodeURIComponent(slug)}`,
            changefreq: 'daily',
            priority: '0.8',
            lastmod: today,
          });
        }
      }
    } catch {
      // Keep static core routes if module stores are unavailable.
    }

    const body = urls
      .map((u) => {
        const loc = escapeXml(`${origin}${u.path}`);
        return [
          '  <url>',
          `    <loc>${loc}</loc>`,
          u.lastmod ? `    <lastmod>${escapeXml(u.lastmod)}</lastmod>` : '',
          `    <changefreq>${u.changefreq}</changefreq>`,
          `    <priority>${u.priority}</priority>`,
          '  </url>',
        ]
          .filter(Boolean)
          .join('\n');
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(xml);
  });

  return app;
}

async function startServer() {
  installProcessErrorHandlers();
  const app = await createApiApp();

  // ─────────────────────────────────────────────────────────────────────────
  // FRONTEND SERVING
  // ─────────────────────────────────────────────────────────────────────────
  const httpServer = http.createServer(app);
  // Keep persistent connections open longer than reverse-proxy/Cloudflare idle pools
  // so Node does not close an idle socket mid-request (prevents upstream 520 resets).
  httpServer.keepAliveTimeout = 75_000;
  httpServer.headersTimeout = 80_000;
  httpServer.requestTimeout = 120_000;
  const distPath = path.join(__dirname, 'dist');
  if (process.env.NODE_ENV === 'production' && fs.existsSync(distPath)) {
    const assetsPath = path.join(distPath, 'assets');
    if (fs.existsSync(assetsPath)) {
      app.use(
        '/assets',
        express.static(assetsPath, {
          maxAge: '365d',
          immutable: true,
        })
      );
    }
    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (base === 'index.html' || base === 'sw.js' || base === 'manifest.json') {
            res.setHeader('Cache-Control', 'no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Tapenaka — StreamWall listening on http://0.0.0.0:${PORT} (DB: SQLite + ${
        isSupabaseEnabled() ? 'Supabase Online' : 'Local Mode'
      })`
    );
  });

  let shuttingDown = false;
  const gracefulShutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      flushAnalyticsNow();
    } catch {
      // Non-fatal
    }
    httpServer.close(() => {
      process.exit(0);
    });
    const forceTimer = setTimeout(() => process.exit(0), 5_000);
    if (typeof forceTimer.unref === 'function') forceTimer.unref();
  };
  process.on('SIGTERM', gracefulShutdown);
  process.on('SIGINT', gracefulShutdown);
}

if (process.env.TAPENAKA_DISABLE_AUTOSTART !== '1') {
  startServer();
}

export function resetToFreshInstallForTest(): void {
  if (!isTestHarnessProcess()) return;
  const fresh = createFreshInstallDb();
  db.setup = fresh.setup;
  db.settings = fresh.settings;
  db.users = [];
  db.sessions = [];
  saveDb(db);
  applyRuntimeSupabaseConfigFromDb();
  ensureDefaultFreePlanActive();
}

export function restoreSeededDbForTest(): void {
  if (!isTestHarnessProcess()) return;
  const seeded = createSeedDb();
  db.setup = seeded.setup;
  db.settings = seeded.settings;
  db.users = seeded.users;
  db.sessions = seeded.sessions;
  saveDb(db);
  applyRuntimeSupabaseConfigFromDb();
  ensureDefaultFreePlanActive();
}

