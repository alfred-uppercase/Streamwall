import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdminBroadcastRecord,
  AdminNotificationTarget,
  AdminOverview,
  AdminPaymentSecretsStatus,
  AdminSetupChecklist,
  AdminSmtpSettings,
  AdminSmtpStatus,
  AdsConfig,
  ApiHealthReport,
  BillingConfig,
  BillingCycle,
  BrokenReportRecord,
  BrokenReportStatus,
  CachePurgeScope,
  CacheStatsResponse,
  CatalogueFilters,
  CataloguePage,
  CommentRecord,
  ContentRequestRecord,
  ContentRequestStatus,
  CustomApiDetailResponse,
  CustomApiFacetsResponse,
  CustomApiListResponse,
  CustomApiModuleConfig,
  CustomApiTestReport,
  DetailResponse,
  EmailTemplateConfig,
  EmailTemplateKey,
  EpisodeDownloadsBatchResponse,
  ErrorLogListResponse,
  FilmDownloadAdminConfig,
  FilmDownloadItem,
  FriendRecord,
  FriendRequestRecord,
  GuestPlayerNoticeConfig,
  HomeCustomSection,
  HomePayload,
  HomeSectionApiConfig,
  HomeSectionApiTestResult,
  Item,
  MailLogEntry,
  NotificationRecord,
  PaymentOrder,
  PinoyDetailResponse,
  PinoyFacetsResponse,
  PinoyListFilters,
  PinoyListResponse,
  PlanTier,
  PlayerTemplates,
  PopupConfig,
  PrivacyPageConfig,
  PromoCodeRecord,
  PromoCodeValidationResult,
  ProtectedLinkChallenge,
  ProtectedLinkInspectResponse,
  ProtectedLinkUnlockResponse,
  PublicAdsConfig,
  PushDispatchResult,
  PushStats,
  RankingEntry,
  RuntimeMode,
  SetupStatusResponse,
  SiteConfig,
  SiteNavigationConfig,
  SubscriptionPlan,
  SupabaseAdminConfig,
  SupabaseTestReport,
  TmdbSearchSuggestion,
  TvAdminConfig,
  TvChannelsResponse,
  TvPublicMetaResponse,
  TvUserStateResponse,
  UserProfile,
  UserSubscription,
  UserThemePreference,
  WatchEventRecord,
  WatchProgress,
} from '../shared/types';
import type {
  AnalyticsDashboardPayload,
  AnalyticsPeriodKey,
  DownloadChannel,
  DownloadReportPayload,
  PlayReportPayload,
  RealtimePayload,
} from '../shared/analyticsTypes';

const STORAGE_TOKEN_KEY = 'tapenaka_auth_token';

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(STORAGE_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) localStorage.setItem(STORAGE_TOKEN_KEY, token);
    else localStorage.removeItem(STORAGE_TOKEN_KEY);
  } catch {
    // Ignore storage errors
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  try {
    const sid = sessionStorage.getItem('tapenaka_sid');
    if (sid && !headers.has('x-session-id')) {
      headers.set('x-session-id', sid);
    }
  } catch {
    // Ignore storage errors
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `Erreur (${res.status})`;
    try {
      const errJson = (await res.json()) as { error?: string };
      if (errJson?.error) message = errJson.error;
    } catch {
      // Keep fallback message
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export interface MemberPayload {
  profile: UserProfile;
  favorites: Item[];
  progress: WatchProgress[];
  history: WatchEventRecord[];
  friends: FriendRecord[];
  incomingFriendRequests?: FriendRequestRecord[];
  outgoingFriendRequests?: FriendRequestRecord[];
}

export const api = {
  me: () => apiRequest<{ user: UserProfile | null; backend?: 'supabase' | 'local' }>('/api/auth/me'),
  captcha: () =>
    apiRequest<{ captchaToken: string; svgDataUri: string; expiresInSeconds: number }>(
      '/api/auth/captcha'
    ),
  login: (
    email: string,
    password: string,
    security?: { captchaToken: string; captchaAnswer: string; website?: string }
  ) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...security }),
    }),
  demoLogin: (role: 'admin' | 'member') =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),
  signup: (
    username: string,
    email: string,
    password: string,
    security?: { captchaToken: string; captchaAnswer: string; website?: string; promoCode?: string }
  ) =>
    apiRequest<{
      token: string;
      user: UserProfile | null;
      requiresCode?: boolean;
      requiresConfirmation?: boolean;
      email?: string;
      expiresInMinutes?: number;
      message?: string;
      promoActivated?: { code: string; planName: string };
    }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ username, email, password, ...security }),
    }),
  checkUsername: (username: string) =>
    apiRequest<{ available: boolean; error?: string }>(
      `/api/auth/check-username?username=${encodeURIComponent(username)}`
    ),
  validatePromoCode: (code: string) =>
    apiRequest<PromoCodeValidationResult>('/api/billing/promo-codes/validate', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  verifySignupCode: (email: string, code: string) =>
    apiRequest<{
      token: string;
      user: UserProfile;
      promoActivated?: { code: string; planName: string };
    }>('/api/auth/signup/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email, code }),
    }),
  resendSignupCode: (email: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/signup/resend-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyEmail: (token: string) =>
    apiRequest<{ token: string; user: UserProfile }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token }),
    }),
  logout: () =>
    apiRequest<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),
  forgotPassword: (
    email: string,
    security?: { captchaToken: string; captchaAnswer: string; website?: string }
  ) =>
    apiRequest<{
      ok?: boolean;
      requiresCode?: boolean;
      email?: string;
      expiresInMinutes?: number;
      message: string;
      resetPath: string | null;
    }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email, ...security }),
    }),
  resendForgotPasswordCode: (email: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/forgot-password/resend-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyForgotPasswordCode: (email: string, code: string, password: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/auth/reset-password/verify-code', {
      method: 'POST',
      body: JSON.stringify({ email, code, password }),
    }),
  resetPassword: (password: string, token?: string | null) =>
    apiRequest<{ ok: boolean }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ password, token: token ?? '' }),
    }),
  home: () => apiRequest<HomePayload>('/api/home'),
  catalogue: (filters: CatalogueFilters) => {
    const p = new URLSearchParams({
      q: filters.q,
      type: filters.type,
      genre: filters.genre,
      year: filters.year,
      lang: filters.lang,
      sort: filters.sort,
      page: String(filters.page),
    });
    return apiRequest<CataloguePage>(`/api/catalogue?${p.toString()}`);
  },
  genres: () => apiRequest<{ genres: string[] }>('/api/catalogue/genres'),
  pinoyFacets: () => apiRequest<PinoyFacetsResponse>('/api/pinoy/facets'),
  pinoyList: (filters: PinoyListFilters) => {
    const p = new URLSearchParams({
      q: filters.q,
      genre: filters.genre,
      pays: filters.pays,
      annee: filters.annee,
      sort: filters.sort,
      page: String(filters.page),
    });
    return apiRequest<PinoyListResponse>(`/api/pinoy/list?${p.toString()}`);
  },
  pinoyDetail: (slug: string) =>
    apiRequest<PinoyDetailResponse>(`/api/pinoy/detail/${encodeURIComponent(slug)}`),
  siteNavigation: () => apiRequest<SiteNavigationConfig>('/api/site/navigation'),
  customFacets: (slug: string) =>
    apiRequest<CustomApiFacetsResponse>(`/api/custom/${encodeURIComponent(slug)}/facets`),
  customList: (
    slug: string,
    filters: {
      q: string;
      genre: string;
      pays: string;
      annee: string;
      sort: string;
      page: number;
    }
  ) => {
    const p = new URLSearchParams({
      q: filters.q,
      genre: filters.genre,
      pays: filters.pays,
      annee: filters.annee,
      sort: filters.sort,
      page: String(filters.page),
    });
    return apiRequest<CustomApiListResponse>(
      `/api/custom/${encodeURIComponent(slug)}/list?${p.toString()}`
    );
  },
  customDetail: (slug: string, itemKey: string) =>
    apiRequest<CustomApiDetailResponse>(
      `/api/custom/${encodeURIComponent(slug)}/detail/${encodeURIComponent(itemKey)}`
    ),
  suggestions: (type: string, genre: string) => {
    const p = new URLSearchParams({ type, genre });
    return apiRequest<{ upstreamStatus: 'live' | 'fallback'; spotlight: Item | null; items: Item[] }>(
      `/api/suggestions?${p.toString()}`
    );
  },
  details: (type: string, id: string) =>
    apiRequest<DetailResponse>(`/api/details/${encodeURIComponent(type)}/${encodeURIComponent(id)}`),
  episodeDownloads: (payload: {
    serieId: number;
    episodes: Array<{ saison: number; episode: number; episodeId?: number }>;
  }) =>
    apiRequest<EpisodeDownloadsBatchResponse>('/api/downloads/episodes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  inspectProtectedLink: (token: string) =>
    apiRequest<ProtectedLinkInspectResponse>(
      `/api/linprotect/inspect?token=${encodeURIComponent(token)}`
    ),
  unlockProtectedLink: async (payload: {
    token: string;
    captchaToken: string;
    captchaAnswer: string;
    humanChecked: boolean;
    meta?: {
      itemType?: string;
      itemId?: string;
      title?: string;
      poster?: string | null;
    };
  }): Promise<ProtectedLinkUnlockResponse> => {
    const authToken = getStoredToken();
    const headers = new Headers({ 'Content-Type': 'application/json' });
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    const res = await fetch('/api/linprotect/unlock', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      challenge?: ProtectedLinkChallenge;
    } & Partial<ProtectedLinkUnlockResponse>;
    if (!res.ok) {
      const err = new Error(data.error || `Erreur (${res.status})`) as Error & {
        status?: number;
        challenge?: ProtectedLinkChallenge;
      };
      err.status = res.status;
      if (data.challenge) err.challenge = data.challenge;
      throw err;
    }
    return data as ProtectedLinkUnlockResponse;
  },
  openPlayer: (payload: { item: Item; tmdb: string | null; season: number; episode: number }) =>
    apiRequest<{ url: string; member: boolean; season: number; episode: number }>(
      '/api/player/open',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  member: () => apiRequest<MemberPayload>('/api/member'),
  toggleFavorite: (item: Item) =>
    apiRequest<{ saved: boolean; favorites: Item[] }>('/api/favorites/toggle', {
      method: 'POST',
      body: JSON.stringify({ item }),
    }),
  removeProgress: (type: string, id: string) =>
    apiRequest<{ ok: boolean }>(
      `/api/progress/${encodeURIComponent(type)}/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  clearHistory: () => apiRequest<{ ok: boolean }>('/api/history', { method: 'DELETE' }),
  updateProfile: (avatar: string | null) =>
    apiRequest<{ profile: UserProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({ avatar }),
    }),
  updateEmail: (email: string) =>
    apiRequest<{
      ok?: boolean;
      requiresCode?: boolean;
      email?: string;
      expiresInMinutes?: number;
      profile?: UserProfile;
      message: string;
      requiresConfirmation?: boolean;
    }>('/api/profile/email', {
      method: 'PUT',
      body: JSON.stringify({ email }),
    }),
  requestEmailChangeCode: (email: string) =>
    apiRequest<{
      ok: boolean;
      requiresCode: boolean;
      email: string;
      expiresInMinutes: number;
      message: string;
    }>('/api/profile/email/request-code', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resendEmailChangeCode: () =>
    apiRequest<{ ok: boolean; message: string }>('/api/profile/email/resend-code', {
      method: 'POST',
    }),
  verifyEmailChangeCode: (code: string) =>
    apiRequest<{ ok: boolean; profile: UserProfile; message: string }>(
      '/api/profile/email/verify-code',
      {
        method: 'POST',
        body: JSON.stringify({ code }),
      }
    ),
  requestPasswordChangeCode: (newPassword: string) =>
    apiRequest<{
      ok: boolean;
      requiresCode: boolean;
      email: string;
      expiresInMinutes: number;
      message: string;
    }>('/api/profile/password/request-code', {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    }),
  resendPasswordChangeCode: () =>
    apiRequest<{ ok: boolean; message: string }>('/api/profile/password/resend-code', {
      method: 'POST',
    }),
  verifyPasswordChangeCode: (code: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/profile/password/verify-code', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  deleteMyAccount: (confirmationText: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/profile', {
      method: 'DELETE',
      body: JSON.stringify({ confirmationText }),
    }),
  updateTheme: (theme: UserThemePreference | null) =>
    apiRequest<{ theme: UserThemePreference | null }>('/api/profile/theme', {
      method: 'PUT',
      body: JSON.stringify(theme),
    }),
  notifications: () =>
    apiRequest<{ notifications: NotificationRecord[]; unreadCount: number }>('/api/notifications'),
  markNotificationRead: (id: string) =>
    apiRequest<{ notifications: NotificationRecord[]; unreadCount: number }>(
      `/api/notifications/${encodeURIComponent(id)}/read`,
      { method: 'POST' }
    ),
  markAllNotificationsRead: () =>
    apiRequest<{ notifications: NotificationRecord[]; unreadCount: number }>(
      '/api/notifications/read-all',
      { method: 'POST' }
    ),
  deleteNotification: (id: string) =>
    apiRequest<{ notifications: NotificationRecord[]; unreadCount: number }>(
      `/api/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  clearNotifications: (readOnly = false) =>
    apiRequest<{ notifications: NotificationRecord[]; unreadCount: number }>(
      `/api/notifications${readOnly ? '?readOnly=1' : ''}`,
      { method: 'DELETE' }
    ),
  comments: (type: string, id: string) =>
    apiRequest<{ comments: CommentRecord[] }>(
      `/api/comments/${encodeURIComponent(type)}/${encodeURIComponent(id)}`
    ),
  addComment: (payload: {
    itemType: string;
    itemId: string;
    itemTitle?: string;
    body: string;
    parentId: string | null;
  }) =>
    apiRequest<{ comment: CommentRecord }>('/api/comments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteComment: (commentId: string) =>
    apiRequest<{ ok: boolean }>(`/api/comments/${encodeURIComponent(commentId)}`, {
      method: 'DELETE',
    }),
  searchMembers: (q: string) =>
    apiRequest<{ members: { id: string; username: string; avatar: string | null; isPro?: boolean }[] }>(
      `/api/members/search?q=${encodeURIComponent(q)}`
    ),
  addFriend: (friendId: string) =>
    apiRequest<{
      ok: boolean;
      status?: 'pending' | 'accepted' | 'already_friends';
      alreadyPending?: boolean;
      request?: FriendRequestRecord | null;
    }>('/api/friends', {
      method: 'POST',
      body: JSON.stringify({ friendId }),
    }),
  acceptFriendRequest: (requestId: string) =>
    apiRequest<{ ok: boolean; request: FriendRequestRecord }>(
      `/api/friends/requests/${encodeURIComponent(requestId)}/accept`,
      { method: 'POST' }
    ),
  declineFriendRequest: (requestId: string) =>
    apiRequest<{ ok: boolean; request: FriendRequestRecord }>(
      `/api/friends/requests/${encodeURIComponent(requestId)}/decline`,
      { method: 'POST' }
    ),
  cancelFriendRequest: (requestId: string) =>
    apiRequest<{ ok: boolean }>(`/api/friends/requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
    }),
  removeFriend: (friendId: string) =>
    apiRequest<{ ok: boolean }>(`/api/friends/${encodeURIComponent(friendId)}`, {
      method: 'DELETE',
    }),
  adminOverview: () => apiRequest<AdminOverview>('/api/admin/overview'),
  adminUserHistory: (userId: string) =>
    apiRequest<{ history: WatchEventRecord[] }>(
      `/api/admin/users/${encodeURIComponent(userId)}/history`
    ),
  adminSetUserRole: (userId: string, role: 'admin' | 'member') =>
    apiRequest<{ ok: boolean; role: 'admin' | 'member' }>(
      `/api/admin/users/${encodeURIComponent(userId)}/role`,
      {
        method: 'POST',
        body: JSON.stringify({ role }),
      }
    ),
  adminBanUser: (userId: string, banned: boolean, reason?: string) =>
    apiRequest<{ ok: boolean; banned: boolean; bannedAt: string | null; banReason: string | null }>(
      `/api/admin/users/${encodeURIComponent(userId)}/ban`,
      {
        method: 'POST',
        body: JSON.stringify({ banned, reason }),
      }
    ),
  adminRevokeUserPro: (userId: string) =>
    apiRequest<{ ok: boolean; subscription: UserSubscription }>(
      `/api/admin/users/${encodeURIComponent(userId)}/revoke-pro`,
      { method: 'POST' }
    ),
  adminDeleteUser: (userId: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
  setupStatus: () => apiRequest<SetupStatusResponse>('/api/setup/status'),
  setupTestSupabase: (payload: {
    url?: string;
    anonKey?: string;
    serviceRoleKey?: string;
  }) =>
    apiRequest<{ report: SupabaseTestReport }>('/api/setup/test-supabase', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setupComplete: (payload: {
    siteName: string;
    authMode: 'local' | 'supabase';
    supabaseUrl?: string;
    supabaseAnonKey?: string;
    supabaseServiceRoleKey?: string;
    username: string;
    email: string;
    password: string;
  }) =>
    apiRequest<{
      ok: boolean;
      token: string;
      user: UserProfile;
      redirectTo: string;
    }>('/api/setup/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  siteConfig: () => apiRequest<SiteConfig>('/api/site/config'),
  adminChecklist: () => apiRequest<AdminSetupChecklist>('/api/admin/checklist'),
  adminSettings: () =>
    apiRequest<{
      origin: string;
      catalogueApiUrl?: string;
      sliderApiUrl?: string;
      detailApiUrl?: string;
      embedProvider: string;
      players: PlayerTemplates;
      tmdbApiKey: string;
      pinoyApiUrl?: string;
      pinoyMediaBaseUrl?: string;
      pinoyPlayerTemplate?: string;
      pinoyDownloadMessage?: string;
      filmDownload?: FilmDownloadAdminConfig;
      smtp: AdminSmtpStatus;
      site: SiteConfig;
      runtimeMode?: RuntimeMode;
      inspectRedirectUrl?: string;
      setupCompleted?: boolean;
      checklist?: AdminSetupChecklist;
      supabase?: SupabaseAdminConfig;
      supabaseServiceRoleConfigured?: boolean;
      persistence?: {
        engine: 'sqlite';
        file: string;
        supabaseMirror: boolean;
        modules: { key: string; updatedAt: string }[];
      };
    }>('/api/admin/settings'),
  adminSaveRuntimeMode: (payload: {
    runtimeMode: RuntimeMode;
    inspectRedirectUrl: string;
  }) =>
    apiRequest<{
      runtimeMode: RuntimeMode;
      inspectRedirectUrl: string;
      site: SiteConfig;
    }>('/api/admin/settings/runtime-mode', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminSaveSupabase: (payload: {
    enabled?: boolean;
    url?: string;
    clearUrl?: boolean;
    anonKey?: string;
    clearAnonKey?: boolean;
    serviceRoleKey?: string;
    clearServiceRoleKey?: boolean;
    syncSettings?: boolean;
  }) =>
    apiRequest<{
      supabase: SupabaseAdminConfig;
      supabaseServiceRoleConfigured: boolean;
      persistence: {
        engine: 'sqlite';
        file: string;
        supabaseMirror: boolean;
        modules: { key: string; updatedAt: string }[];
      };
      backend: 'supabase' | 'local';
      synced?: boolean;
    }>('/api/admin/settings/supabase', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminTestSupabase: (payload?: {
    url?: string;
    anonKey?: string;
    serviceRoleKey?: string;
  }) =>
    apiRequest<{
      report: SupabaseTestReport;
      supabase: SupabaseAdminConfig;
    }>('/api/admin/settings/supabase/test', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  adminResetSupabaseCircuit: () =>
    apiRequest<{ supabase: SupabaseAdminConfig }>('/api/admin/settings/supabase/reset-circuit', {
      method: 'POST',
    }),
  adminSaveSiteConfig: (payload: {
    siteName?: string;
    faviconUrl?: string;
    faviconUploadDataUrl?: string | null;
    logoMode?: 'text' | 'image';
    logoText?: string;
    logoUrl?: string;
    logoUploadDataUrl?: string | null;
    logoHeight?: number;
    showTopWeekPlays?: boolean;
  }) =>
    apiRequest<{ site: SiteConfig }>('/api/admin/settings/site', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminNotificationHistory: () =>
    apiRequest<{
      broadcasts: AdminBroadcastRecord[];
      guestNotifications?: NotificationRecord[];
      pushStats?: PushStats;
      guestPlayerNotice?: GuestPlayerNoticeConfig;
    }>('/api/admin/notifications'),
  adminSaveGuestPlayerNotice: (payload: GuestPlayerNoticeConfig) =>
    apiRequest<{ ok: boolean; guestPlayerNotice: GuestPlayerNoticeConfig }>(
      '/api/admin/notifications/guest-player-notice',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  adminDeleteGuestNotification: (id: string) =>
    apiRequest<{ ok: boolean; guestNotifications: NotificationRecord[] }>(
      `/api/admin/notifications/guest/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  adminSendNotification: (payload: {
    target: AdminNotificationTarget;
    userIds?: string[];
    title: string;
    message: string;
    link?: string;
    sendPush?: boolean;
  }) =>
    apiRequest<{
      ok: boolean;
      sentCount: number;
      broadcast: AdminBroadcastRecord;
      pushResult?: PushDispatchResult;
      pushStats?: PushStats;
    }>('/api/admin/notifications', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pushVapidKey: () => apiRequest<{ publicKey: string }>('/api/push/vapid-public-key'),
  pushSubscribe: (sub: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  }) =>
    apiRequest<{ ok: boolean }>('/api/push/subscribe', {
      method: 'POST',
      body: JSON.stringify(sub),
    }),
  pushUnsubscribe: (endpoint: string) =>
    apiRequest<{ ok: boolean }>('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint }),
    }),
  pushTest: (endpoint?: string | null) =>
    apiRequest<{ ok: boolean; attempted: number; sent: number; failed: number }>('/api/push/test', {
      method: 'POST',
      body: JSON.stringify({ endpoint: endpoint || undefined }),
    }),
  privacy: () => apiRequest<{ privacy: PrivacyPageConfig }>('/api/privacy'),
  adminPrivacy: () => apiRequest<{ privacy: PrivacyPageConfig }>('/api/admin/privacy'),
  adminSavePrivacy: (payload: PrivacyPageConfig) =>
    apiRequest<{ privacy: PrivacyPageConfig }>('/api/admin/privacy', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminResetPrivacy: () =>
    apiRequest<{ privacy: PrivacyPageConfig }>('/api/admin/privacy/reset', {
      method: 'POST',
    }),
  adminErrorLogs: (params?: { level?: string; source?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.level) qs.set('level', params.level);
    if (params?.source) qs.set('source', params.source);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<ErrorLogListResponse>(`/api/admin/logs${suffix}`);
  },
  adminClearErrorLogs: () =>
    apiRequest<{ ok: boolean; deleted: number }>('/api/admin/logs', {
      method: 'DELETE',
    }),
  adminSaveOrigin: (origin: string) =>
    apiRequest<{ origin: string }>('/api/admin/settings/origin', {
      method: 'PUT',
      body: JSON.stringify({ origin }),
    }),
  adminSaveCoreApis: (payload: {
    catalogueApiUrl: string;
    sliderApiUrl: string;
    detailApiUrl: string;
  }) =>
    apiRequest<{
      catalogueApiUrl: string;
      sliderApiUrl: string;
      detailApiUrl: string;
    }>('/api/admin/settings/core-apis', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminHomeSections: () =>
    apiRequest<{
      sections: HomeCustomSection[];
      maxItems: number;
      maxSections: number;
      builtinLastSeriesDeleted?: boolean;
      builtinTopWeekDeleted?: boolean;
      topWeekPreview?: RankingEntry[];
    }>('/api/admin/home-sections'),
  adminSaveHomeSection: (payload: Partial<HomeCustomSection>) =>
    apiRequest<{
      section: HomeCustomSection;
      sections: HomeCustomSection[];
      builtinLastSeriesDeleted?: boolean;
      builtinTopWeekDeleted?: boolean;
      topWeekPreview?: RankingEntry[];
    }>(
      payload.id
        ? `/api/admin/home-sections/${encodeURIComponent(payload.id)}`
        : '/api/admin/home-sections',
      {
        method: payload.id ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      }
    ),
  adminDeleteHomeSection: (id: string) =>
    apiRequest<{
      ok: boolean;
      sections: HomeCustomSection[];
      builtinLastSeriesDeleted?: boolean;
      builtinTopWeekDeleted?: boolean;
      topWeekPreview?: RankingEntry[];
    }>(`/api/admin/home-sections/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminRestoreBuiltinHomeSection: (target: 'last_series' | 'top_week' = 'last_series') =>
    apiRequest<{
      section: HomeCustomSection;
      sections: HomeCustomSection[];
      builtinLastSeriesDeleted?: boolean;
      builtinTopWeekDeleted?: boolean;
      topWeekPreview?: RankingEntry[];
    }>('/api/admin/home-sections/restore-builtin', {
      method: 'POST',
      body: JSON.stringify({ target }),
    }),
  adminTestHomeSectionApi: (apiConfig: HomeSectionApiConfig) =>
    apiRequest<HomeSectionApiTestResult>('/api/admin/home-sections/test-api', {
      method: 'POST',
      body: JSON.stringify({ apiConfig }),
    }),
  adminSaveFilmDownload: (payload: {
    apiUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    message?: string;
  }) =>
    apiRequest<{ filmDownload: FilmDownloadAdminConfig }>('/api/admin/settings/film-download', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminTestFilmDownload: (payload?: { apiUrl?: string; apiKey?: string; filmId?: number }) =>
    apiRequest<{
      ok: boolean;
      statusCode: number;
      count: number;
      sample: FilmDownloadItem | null;
      message: string;
    }>('/api/admin/settings/film-download/test', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  adminNavigation: () => apiRequest<SiteNavigationConfig>('/api/admin/navigation'),
  adminSaveNavigation: (payload: Pick<SiteNavigationConfig, 'items'>) =>
    apiRequest<SiteNavigationConfig>('/api/admin/navigation', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminResetNavigation: () =>
    apiRequest<SiteNavigationConfig>('/api/admin/navigation/reset', {
      method: 'POST',
    }),
  adminCustomModules: () =>
    apiRequest<{ modules: CustomApiModuleConfig[] }>('/api/admin/custom-modules'),
  adminSaveCustomModule: (
    payload: Partial<CustomApiModuleConfig> & {
      syncMenu?: boolean;
      showDesktop?: boolean;
      showMobile?: boolean;
      showFooter?: boolean;
    }
  ) =>
    apiRequest<{ module: CustomApiModuleConfig; navigation: SiteNavigationConfig }>(
      '/api/admin/custom-modules',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  adminDeleteCustomModule: (slug: string) =>
    apiRequest<{ ok: boolean; navigation: SiteNavigationConfig }>(
      `/api/admin/custom-modules/${encodeURIComponent(slug)}`,
      { method: 'DELETE' }
    ),
  adminTestCustomModule: (payload: Partial<CustomApiModuleConfig>) =>
    apiRequest<CustomApiTestReport>('/api/admin/custom-modules/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminSaveEmbedProvider: (embedProvider: string) =>
    apiRequest<{ embedProvider: string }>('/api/admin/settings/embed-provider', {
      method: 'PUT',
      body: JSON.stringify({ embedProvider }),
    }),
  adminSaveSmtp: (payload: Partial<AdminSmtpSettings>) =>
    apiRequest<{ smtp: AdminSmtpStatus }>('/api/admin/settings/smtp', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminTestSmtp: (to: string) =>
    apiRequest<{ ok: boolean; message: string }>('/api/admin/settings/smtp/test', {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),
  adminVerifyBrevo: (payload: { brevoApiKey?: string; fromEmail?: string }) =>
    apiRequest<import('../shared/types').BrevoVerificationResult>(
      '/api/admin/settings/smtp/brevo-verify',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  adminEmailTemplates: () =>
    apiRequest<{ templates: EmailTemplateConfig[] }>('/api/admin/mail/templates'),
  adminSaveEmailTemplate: (
    key: EmailTemplateKey,
    patch: Partial<
      Pick<
        EmailTemplateConfig,
        | 'subject'
        | 'heading'
        | 'body'
        | 'ctaLabel'
        | 'bgColor'
        | 'cardBgColor'
        | 'textColor'
        | 'accentColor'
        | 'useCustomHtml'
        | 'customHtml'
        | 'enabled'
      >
    >
  ) =>
    apiRequest<{ template: EmailTemplateConfig }>(
      `/api/admin/mail/templates/${encodeURIComponent(key)}`,
      {
        method: 'PUT',
        body: JSON.stringify(patch),
      }
    ),
  adminResetEmailTemplate: (key: EmailTemplateKey) =>
    apiRequest<{ template: EmailTemplateConfig }>(
      `/api/admin/mail/templates/${encodeURIComponent(key)}/reset`,
      { method: 'POST' }
    ),
  adminTestEmailTemplate: (key: EmailTemplateKey, to: string) =>
    apiRequest<{ ok: boolean; message: string }>(
      `/api/admin/mail/templates/${encodeURIComponent(key)}/test`,
      {
        method: 'POST',
        body: JSON.stringify({ to }),
      }
    ),
  adminMailLogs: (params?: { status?: string; q?: string }) => {
    const p = new URLSearchParams();
    if (params?.status) p.set('status', params.status);
    if (params?.q) p.set('q', params.q);
    const qs = p.toString();
    return apiRequest<{ logs: MailLogEntry[] }>(`/api/admin/mail/logs${qs ? `?${qs}` : ''}`);
  },
  adminClearMailLogs: () =>
    apiRequest<{ ok: boolean }>('/api/admin/mail/logs', { method: 'DELETE' }),
  adminSaveTmdbKey: (tmdbApiKey: string) =>
    apiRequest<{ tmdbApiKey: string }>('/api/admin/settings/tmdb', {
      method: 'PUT',
      body: JSON.stringify({ tmdbApiKey }),
    }),
  adminSavePlayers: (players: PlayerTemplates) =>
    apiRequest<{ players: PlayerTemplates }>('/api/admin/settings/players', {
      method: 'PUT',
      body: JSON.stringify(players),
    }),
  adminHealthCheck: (
    origin?: string,
    overrides?: { catalogueApiUrl?: string; sliderApiUrl?: string; detailApiUrl?: string }
  ) =>
    apiRequest<ApiHealthReport>('/api/admin/health-check', {
      method: 'POST',
      body: JSON.stringify({
        origin,
        ...(overrides?.catalogueApiUrl ? { catalogueApiUrl: overrides.catalogueApiUrl } : {}),
        ...(overrides?.sliderApiUrl ? { sliderApiUrl: overrides.sliderApiUrl } : {}),
        ...(overrides?.detailApiUrl ? { detailApiUrl: overrides.detailApiUrl } : {}),
      }),
    }),
  adminAnalytics: (params: { period: AnalyticsPeriodKey; start?: string; end?: string }) => {
    const p = new URLSearchParams({ period: params.period });
    if (params.start) p.set('start', params.start);
    if (params.end) p.set('end', params.end);
    return apiRequest<AnalyticsDashboardPayload>(`/api/admin/analytics?${p.toString()}`);
  },
  adminPlayReport: (params: { period: AnalyticsPeriodKey; start?: string; end?: string }) => {
    const p = new URLSearchParams({ period: params.period });
    if (params.start) p.set('start', params.start);
    if (params.end) p.set('end', params.end);
    return apiRequest<PlayReportPayload>(`/api/admin/analytics/plays?${p.toString()}`);
  },
  adminDownloadReport: (params: { period: AnalyticsPeriodKey; start?: string; end?: string }) => {
    const p = new URLSearchParams({ period: params.period });
    if (params.start) p.set('start', params.start);
    if (params.end) p.set('end', params.end);
    return apiRequest<DownloadReportPayload>(`/api/admin/analytics/downloads?${p.toString()}`);
  },
  adminRealtime: () => apiRequest<RealtimePayload>('/api/admin/analytics/realtime'),
  recordPlayEvent: (payload: {
    itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
    itemId: string;
    title: string;
    poster?: string | null;
    slug?: string | null;
    moduleSlug?: string | null;
  }) => {
    void fetch('/api/analytics/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  },
  recordDownloadEvent: (payload: {
    channel: DownloadChannel;
    provider?: string | null;
    itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
    itemId: string;
    title: string;
    poster?: string | null;
    slug?: string | null;
    moduleSlug?: string | null;
  }) => {
    const token = getStoredToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    void fetch('/api/analytics/download', {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  },

  // Billing & Subscriptions
  billingPlans: () =>
    apiRequest<{ plans: SubscriptionPlan[]; config: BillingConfig }>('/api/billing/plans'),
  billingMe: () =>
    apiRequest<{ subscription: UserSubscription; orders: PaymentOrder[] }>('/api/billing/me'),
  checkoutCryptoGate: (planId: string) =>
    apiRequest<{ order: PaymentOrder }>('/api/billing/checkout/crypto-gate', {
      method: 'POST',
      body: JSON.stringify({ planId }),
    }),
  checkoutCryptoPayr: (planId: string) =>
    apiRequest<{ order: PaymentOrder }>('/api/billing/checkout/cryptopayr', {
      method: 'POST',
      body: JSON.stringify({ planId }),
    }),
  checkoutManual: (payload: {
    planId: string;
    manualChannel: string;
    manualReference: string;
    note?: string;
  }) =>
    apiRequest<{ order: PaymentOrder }>('/api/billing/checkout/manual', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminBilling: () =>
    apiRequest<{
      plans: SubscriptionPlan[];
      config: BillingConfig;
      orders: PaymentOrder[];
      secrets: AdminPaymentSecretsStatus;
      promoCodes: PromoCodeRecord[];
    }>('/api/admin/billing'),
  adminSavePromoCode: (payload: {
    id?: string;
    code: string;
    planId: string;
    durationDays?: number | null;
    maxUses?: number | null;
    expiresAt?: string | null;
    active: boolean;
    description?: string;
  }) =>
    apiRequest<{ promo: PromoCodeRecord }>('/api/admin/billing/promo-codes', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminDeletePromoCode: (promoId: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/billing/promo-codes/${encodeURIComponent(promoId)}`, {
      method: 'DELETE',
    }),
  adminSavePaymentSecrets: (payload: {
    apiKey?: string;
    webhookSecret?: string;
    clearApiKey?: boolean;
    clearWebhookSecret?: boolean;
    cryptoPayrApiKey?: string;
    cryptoPayrWebhookSecret?: string;
    clearCryptoPayrApiKey?: boolean;
    clearCryptoPayrWebhookSecret?: boolean;
  }) =>
    apiRequest<{ secrets: AdminPaymentSecretsStatus; config: BillingConfig }>(
      '/api/admin/billing/secrets',
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  adminSavePlan: (plan: {
    id?: string;
    tier: PlanTier;
    name: string;
    description: string;
    price: number;
    currency: string;
    billingCycle: BillingCycle;
    durationDays: number;
    autoRenew: boolean;
    active: boolean;
    features: string[];
    players: { film: string; serie: string };
    filmDownloadsEnabled?: boolean;
  }) =>
    apiRequest<{ plan: SubscriptionPlan }>('/api/admin/billing/plans', {
      method: 'POST',
      body: JSON.stringify(plan),
    }),
  adminDeletePlan: (planId: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/billing/plans/${encodeURIComponent(planId)}`, {
      method: 'DELETE',
    }),
  adminSaveBillingConfig: (config: Partial<BillingConfig>) =>
    apiRequest<{ config: BillingConfig }>('/api/admin/billing/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    }),
  adminReviewOrder: (orderId: string, action: 'approve' | 'reject') =>
    apiRequest<{ order: PaymentOrder; subscription: UserSubscription | null }>(
      `/api/admin/billing/orders/${encodeURIComponent(orderId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      }
    ),
  adminAssignUserSubscription: (
    userId: string,
    payload: { planId: string; durationDays?: number; autoRenew?: boolean; replaceExisting?: boolean }
  ) =>
    apiRequest<{ subscription: UserSubscription }>(
      `/api/admin/users/${encodeURIComponent(userId)}/subscription`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // Configurable Popups
  activePopups: () => apiRequest<{ popups: PopupConfig[] }>('/api/popups/active'),
  trackPopupEvent: (id: string, event: 'impression' | 'click') =>
    apiRequest<{ ok: boolean }>(`/api/popups/${encodeURIComponent(id)}/track`, {
      method: 'POST',
      body: JSON.stringify({ event }),
    }),
  adminPopups: () => apiRequest<{ popups: PopupConfig[] }>('/api/admin/popups'),
  adminSavePopup: (payload: Partial<PopupConfig> & { imageUploadDataUrl?: string | null }) =>
    apiRequest<{ popup: PopupConfig }>('/api/admin/popups', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  adminDeletePopup: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/popups/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // TMDB Search, Broken Stream Reports & Missing Content Requests
  tmdbSearch: (q: string, type: string = 'all') =>
    apiRequest<{ results: TmdbSearchSuggestion[] }>(
      `/api/tmdb/search?q=${encodeURIComponent(q)}&type=${encodeURIComponent(type)}`
    ),
  reportBrokenStream: (payload: {
    itemType: string;
    itemId: string;
    itemTitle: string;
    season?: number | null;
    episode?: number | null;
    reason: string;
    comment?: string;
    guestName?: string;
  }) =>
    apiRequest<{ ok: boolean; report: BrokenReportRecord }>('/api/reports/broken', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  myReports: () => apiRequest<{ reports: BrokenReportRecord[] }>('/api/reports/mine'),
  replyReport: (id: string, body: string) =>
    apiRequest<{ ok: boolean; report: BrokenReportRecord }>(
      `/api/reports/${encodeURIComponent(id)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      }
    ),
  contentRequests: () => apiRequest<{ requests: ContentRequestRecord[] }>('/api/requests'),
  submitContentRequest: (payload: {
    mediaType: string;
    title: string;
    year?: number | null;
    tmdbId?: string | null;
    tmdbPosterUrl?: string | null;
    tmdbOverview?: string | null;
    note?: string;
    guestName?: string;
    visitorKey?: string;
  }) =>
    apiRequest<{ ok: boolean; request: ContentRequestRecord; merged: boolean }>('/api/requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  voteContentRequest: (id: string, visitorKey?: string) =>
    apiRequest<{ ok: boolean; request: ContentRequestRecord }>(
      `/api/requests/${encodeURIComponent(id)}/vote`,
      {
        method: 'POST',
        body: JSON.stringify({ visitorKey }),
      }
    ),
  adminRequests: () =>
    apiRequest<{
      brokenReports: BrokenReportRecord[];
      contentRequests: ContentRequestRecord[];
      counts: { pendingReports: number; pendingRequests: number; totalPending: number };
    }>('/api/admin/requests'),
  adminUpdateReport: (
    id: string,
    payload: { status: BrokenReportStatus; adminNote?: string }
  ) =>
    apiRequest<{ report: BrokenReportRecord }>(
      `/api/admin/reports/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  adminReplyReport: (id: string, body: string) =>
    apiRequest<{ ok: boolean; report: BrokenReportRecord }>(
      `/api/admin/reports/${encodeURIComponent(id)}/messages`,
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      }
    ),
  adminDeleteReport: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/reports/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminUpdateRequest: (
    id: string,
    payload: {
      status: ContentRequestStatus;
      adminNote?: string;
      resolvedItemUrl?: string | null;
    }
  ) =>
    apiRequest<{ request: ContentRequestRecord }>(
      `/api/admin/requests/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),
  adminDeleteRequest: (id: string) =>
    apiRequest<{ ok: boolean }>(`/api/admin/requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Live TV (IPTV-org)
  tvMeta: (country?: string) => {
    const qs = country ? `?country=${encodeURIComponent(country)}` : '';
    return apiRequest<TvPublicMetaResponse>(`/api/tv/meta${qs}`);
  },
  tvChannels: (params: {
    q?: string;
    country?: string;
    category?: string;
    ids?: string[];
    page?: number;
    limit?: number;
  }) => {
    const p = new URLSearchParams();
    if (params.q) p.set('q', params.q);
    if (params.country) p.set('country', params.country);
    if (params.category) p.set('category', params.category);
    if (params.ids && params.ids.length > 0) p.set('ids', params.ids.join(','));
    if (params.page) p.set('page', String(params.page));
    if (params.limit) p.set('limit', String(params.limit));
    return apiRequest<TvChannelsResponse>(`/api/tv/channels?${p.toString()}`);
  },
  tvState: () => apiRequest<TvUserStateResponse>('/api/tv/state'),
  tvToggleFavorite: (channelId: string) =>
    apiRequest<{ isFavorite: boolean; favoriteIds: string[] }>('/api/tv/favorite', {
      method: 'POST',
      body: JSON.stringify({ channelId }),
    }),
  tvRecordRecent: (channelId: string) =>
    apiRequest<{ ok: boolean; recentIds: string[] }>('/api/tv/recent', {
      method: 'POST',
      body: JSON.stringify({ channelId }),
    }),
  adminTv: () =>
    apiRequest<{
      config: TvAdminConfig;
      navItem: import('../shared/types').MenuLinkConfig | null;
      stats: {
        totalChannels: number;
        countriesCount: number;
        categoriesCount: number;
        sourceStatus: 'live' | 'stale' | 'unconfigured' | 'error';
        lastUpdatedAt: string | null;
        error: string | null;
      };
    }>('/api/admin/tv'),
  adminSaveTv: (payload: Partial<TvAdminConfig> & { syncMenu?: boolean }) =>
    apiRequest<{
      config: TvAdminConfig;
      navigation: SiteNavigationConfig;
      stats: {
        totalChannels: number;
        countriesCount: number;
        categoriesCount: number;
        sourceStatus: 'live' | 'stale' | 'unconfigured' | 'error';
        lastUpdatedAt: string | null;
        error: string | null;
      };
    }>('/api/admin/tv', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  adminRefreshTv: () =>
    apiRequest<{
      ok: boolean;
      stats: {
        totalChannels: number;
        countriesCount: number;
        categoriesCount: number;
        sourceStatus: 'live' | 'stale' | 'unconfigured' | 'error';
        lastUpdatedAt: string | null;
        error: string | null;
      };
    }>('/api/admin/tv/refresh', { method: 'POST' }),

  // Ads, Smartlink & Cache Management
  adsConfig: (options?: { previewGuest?: boolean }) =>
    apiRequest<PublicAdsConfig>(
      options?.previewGuest ? '/api/ads/config?previewGuest=1' : '/api/ads/config'
    ),
  adminAds: () => apiRequest<{ config: AdsConfig }>('/api/admin/ads'),
  adminSaveAds: (payload: Partial<AdsConfig>) =>
    apiRequest<{ config: AdsConfig; cacheVersion: string }>('/api/admin/ads', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  cacheVersion: () => apiRequest<{ version: string }>('/api/cache/version'),
  adminCacheStats: () => apiRequest<CacheStatsResponse>('/api/admin/cache'),
  adminPurgeCache: (scope: CachePurgeScope = 'all', reason?: string) =>
    apiRequest<{ ok: boolean; clearedScopes: string[]; stats: CacheStatsResponse }>(
      '/api/admin/cache/purge',
      {
        method: 'POST',
        body: JSON.stringify({ scope, reason }),
      }
    ),
};

interface AuthContextValue {
  user: UserProfile | null;
  backend: 'supabase' | 'local';
  loading: boolean;
  isMember: boolean;
  isAdmin: boolean;
  isPro: boolean;
  setSession: (token: string, user: UserProfile) => void;
  refreshUser: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const WatchingItemContext = createContext<Item | null>(null);
const SetWatchingItemContext = createContext<(item: Item | null) => void>(() => {});
const EMPTY_FAVORITES_SET = new Set<string>();
const FavoritesSetContext = createContext<Set<string>>(EMPTY_FAVORITES_SET);

function WatchingProvider({ children }: { children: React.ReactNode }) {
  const [watchingItem, setWatchingItem] = useState<Item | null>(null);
  const location = useLocation();

  useEffect(() => {
    setWatchingItem(null);
  }, [location.pathname]);

  return (
    <SetWatchingItemContext.Provider value={setWatchingItem}>
      <WatchingItemContext.Provider value={watchingItem}>
        {children}
      </WatchingItemContext.Provider>
    </SetWatchingItemContext.Provider>
  );
}

function FavoritesSetProvider({
  isMember,
  children,
}: {
  isMember: boolean;
  children: React.ReactNode;
}) {
  const memberQuery = useQuery({
    queryKey: ['member'],
    queryFn: () => api.member(),
    enabled: isMember,
    staleTime: 300_000,
  });

  const prevRef = useRef<{ sig: string; set: Set<string> }>({
    sig: '',
    set: EMPTY_FAVORITES_SET,
  });

  const favoritesSet = useMemo(() => {
    const list = memberQuery.data?.favorites;
    if (!isMember || !list || list.length === 0) {
      return EMPTY_FAVORITES_SET;
    }
    const keys = list.map((f) => `${f.item_type}:${String(f.id)}`);
    const sig = keys.join('|');
    if (sig === prevRef.current.sig) {
      return prevRef.current.set;
    }
    const next = new Set(keys);
    prevRef.current = { sig, set: next };
    return next;
  }, [isMember, memberQuery.data?.favorites]);

  return (
    <FavoritesSetContext.Provider value={favoritesSet}>
      {children}
    </FavoritesSetContext.Provider>
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [backend, setBackend] = useState<'supabase' | 'local'>('local');
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.me();
      setUser(res.user);
      if (res.backend) setBackend(res.backend);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const setSession = useCallback(
    (token: string, nextUser: UserProfile) => {
      setStoredToken(token);
      setUser(nextUser);
      void queryClient.invalidateQueries();
    },
    [queryClient]
  );

  const signOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Ignore network error on logout
    }
    setStoredToken(null);
    setUser(null);
    queryClient.clear();
  }, [queryClient]);

  const isMember = Boolean(user);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      backend,
      loading,
      isMember,
      isAdmin: user?.role === 'admin',
      isPro: Boolean(user?.isPro),
      setSession,
      refreshUser,
      signOut,
    }),
    [user, backend, loading, isMember, setSession, refreshUser, signOut]
  );

  return (
    <AuthContext.Provider value={value}>
      <WatchingProvider>
        <FavoritesSetProvider isMember={isMember}>{children}</FavoritesSetProvider>
      </WatchingProvider>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function useWatchingItem(): Item | null {
  return useContext(WatchingItemContext);
}

export function useSetWatchingItem(): (item: Item | null) => void {
  return useContext(SetWatchingItemContext);
}

export function useFavoritesSet(): Set<string> {
  return useContext(FavoritesSetContext);
}
