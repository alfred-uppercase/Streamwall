import crypto from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_PLAYERS,
  PLAYER_KEYS,
  TEMPLATE_RE,
  type AdminUserSummary,
  type CommentRecord,
  type FriendRecord,
  type Item,
  type ItemType,
  type PlayerKey,
  type PlayerTemplates,
  type RankingEntry,
  type SiteConfig,
  type SupabaseAdminConfig,
  type SupabaseCircuitStatus,
  type SupabaseTestReport,
  type UserProfile,
  type WatchEventRecord,
} from '../shared/types.ts';
import { InFlightCoalescer, TimedLruCache } from './cacheUtils.ts';

export interface RuntimeSupabaseSettings {
  enabled?: boolean;
  url?: string;
  anonKey?: string;
  serviceRoleKey?: string;
}

const SUPABASE_TIMEOUT_MS = 2_500;
const CIRCUIT_FAILURE_THRESHOLD = 2;
const CIRCUIT_COOLDOWN_MS = 45_000;

let runtimeSupabaseConfig: RuntimeSupabaseSettings = {};

let circuitConsecutiveFailures = 0;
let circuitOpenUntilMs = 0;
let circuitLastError: string | null = null;
let circuitLastLatencyMs: number | null = null;
let circuitLastCheckedAt: string | null = null;
let circuitLastHealthyAt: string | null = null;

function getProcessEnvSupabase() {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
  return { url, key, serviceKey };
}

function getSupabaseEnv() {
  const env = getProcessEnvSupabase();
  const adminUrl = (runtimeSupabaseConfig.url ?? '').trim().replace(/\/+$/, '');
  const adminKey = (runtimeSupabaseConfig.anonKey ?? '').trim();
  const adminServiceKey = (runtimeSupabaseConfig.serviceRoleKey ?? '').trim();

  return {
    url: adminUrl || env.url,
    key: adminKey || env.key,
    serviceKey: adminServiceKey || env.serviceKey,
  };
}

export function isSupabaseEnabled(): boolean {
  if (runtimeSupabaseConfig.enabled === false) {
    return false;
  }
  const { url, key } = getSupabaseEnv();
  return Boolean(url && key);
}

export function isSupabaseHealthyNow(): boolean {
  if (!isSupabaseEnabled()) return false;
  if (circuitOpenUntilMs > Date.now()) return false;
  return true;
}

function recordSupabaseSuccess(latencyMs: number): void {
  const nowIso = new Date().toISOString();
  circuitConsecutiveFailures = 0;
  circuitOpenUntilMs = 0;
  circuitLastError = null;
  circuitLastLatencyMs = latencyMs;
  circuitLastCheckedAt = nowIso;
  circuitLastHealthyAt = nowIso;
}

function recordSupabaseFailure(message: string, latencyMs: number | null): void {
  const now = Date.now();
  circuitConsecutiveFailures += 1;
  circuitLastError = message.slice(0, 240);
  circuitLastLatencyMs = latencyMs;
  circuitLastCheckedAt = new Date(now).toISOString();
  if (circuitConsecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
    circuitOpenUntilMs = now + CIRCUIT_COOLDOWN_MS;
  }
}

export function resetSupabaseCircuit(): void {
  circuitConsecutiveFailures = 0;
  circuitOpenUntilMs = 0;
  circuitLastError = null;
  circuitLastCheckedAt = new Date().toISOString();
}

export function maskSupabaseKey(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.length <= 10) return `${clean.slice(0, 2)}••••${clean.slice(-2)}`;
  return `${clean.slice(0, 8)}••••••${clean.slice(-4)}`;
}

export function configureRuntimeSupabase(cfg: RuntimeSupabaseSettings): void {
  const next: RuntimeSupabaseSettings = {
    enabled: typeof cfg.enabled === 'boolean' ? cfg.enabled : undefined,
    url: typeof cfg.url === 'string' ? cfg.url.trim().replace(/\/+$/, '') : undefined,
    anonKey: typeof cfg.anonKey === 'string' ? cfg.anonKey.trim() : undefined,
    serviceRoleKey: typeof cfg.serviceRoleKey === 'string' ? cfg.serviceRoleKey.trim() : undefined,
  };
  const changed =
    next.enabled !== runtimeSupabaseConfig.enabled ||
    next.url !== runtimeSupabaseConfig.url ||
    next.anonKey !== runtimeSupabaseConfig.anonKey ||
    next.serviceRoleKey !== runtimeSupabaseConfig.serviceRoleKey;

  runtimeSupabaseConfig = next;
  if (changed) {
    resetSupabaseCircuit();
    sbUserCache.clear();
    sbRankingsCache.clear();
    sbMemberCache.clear();
    sbCommentsCache.clear();
    sbAdminOverviewCache.clear();
    sbSettingsCache.clear();
  }
}

export function getRuntimeSupabaseSummary(): SupabaseAdminConfig {
  const env = getProcessEnvSupabase();
  const effective = getSupabaseEnv();
  const hasAdminFields = Boolean(
    (runtimeSupabaseConfig.url ?? '').trim() ||
      (runtimeSupabaseConfig.anonKey ?? '').trim() ||
      (runtimeSupabaseConfig.serviceRoleKey ?? '').trim()
  );
  const hasEnvFallback = Boolean(env.url && env.key);
  const source: SupabaseAdminConfig['source'] = hasAdminFields
    ? 'admin'
    : hasEnvFallback
      ? 'env'
      : 'none';
  const enabled = isSupabaseEnabled();

  let status: SupabaseCircuitStatus = 'disabled';
  if (enabled) {
    if (circuitOpenUntilMs > Date.now()) {
      status = 'open';
    } else if (circuitConsecutiveFailures > 0 || circuitLastError) {
      status = 'degraded';
    } else {
      status = 'healthy';
    }
  }

  return {
    enabled,
    url: effective.url,
    anonKeyConfigured: Boolean(effective.key),
    anonKeyMask: maskSupabaseKey(effective.key),
    serviceRoleKeyConfigured: Boolean(effective.serviceKey),
    serviceRoleKeyMask: maskSupabaseKey(effective.serviceKey),
    source,
    hasEnvFallback,
    circuit: {
      status,
      consecutiveFailures: circuitConsecutiveFailures,
      openUntil: circuitOpenUntilMs > Date.now() ? new Date(circuitOpenUntilMs).toISOString() : null,
      lastError: circuitLastError,
      lastLatencyMs: circuitLastLatencyMs,
      lastCheckedAt: circuitLastCheckedAt,
      lastHealthyAt: circuitLastHealthyAt,
    },
  };
}

function isOpaqueSupabaseKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function createSupabaseFetch(apiKey: string): typeof fetch {
  return async (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined
    );
    if (init?.headers) {
      new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    }
    if (isOpaqueSupabaseKey(apiKey) && headers.get('Authorization') === `Bearer ${apiKey}`) {
      headers.delete('Authorization');
    }
    headers.set('apikey', apiKey);
    const signal =
      init?.signal ??
      (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(SUPABASE_TIMEOUT_MS)
        : undefined);
    const started = Date.now();
    try {
      const response = await fetch(input, { ...init, headers, signal });
      const latency = Date.now() - started;
      if (response.status >= 500) {
        recordSupabaseFailure(`HTTP ${response.status}`, latency);
      } else {
        recordSupabaseSuccess(latency);
      }
      return response;
    } catch (err) {
      const latency = Date.now() - started;
      recordSupabaseFailure(
        err instanceof Error ? err.message : 'Erreur réseau Supabase',
        latency
      );
      throw err;
    }
  };
}

export function createAnonClient(): SupabaseClient {
  const { url, key } = getSupabaseEnv();
  return createClient(url, key, {
    global: { fetch: createSupabaseFetch(key) },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createUserClient(accessToken: string): SupabaseClient {
  const { url, key } = getSupabaseEnv();
  return createClient(url, key, {
    global: {
      fetch: createSupabaseFetch(key),
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function createAdminClient(): SupabaseClient | null {
  if (!isSupabaseEnabled()) return null;
  const { url, serviceKey } = getSupabaseEnv();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    global: { fetch: createSupabaseFetch(serviceKey) },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function testSupabaseConnection(overrides?: {
  url?: string;
  anonKey?: string;
  serviceRoleKey?: string;
}): Promise<SupabaseTestReport> {
  const current = getSupabaseEnv();
  const url = (overrides?.url?.trim() || current.url).replace(/\/+$/, '');
  const anonKey = overrides?.anonKey?.trim() || current.key;
  const serviceKey = overrides?.serviceRoleKey?.trim() || current.serviceKey;
  const checkedAt = new Date().toISOString();

  if (!url || !anonKey) {
    return {
      ok: false,
      url,
      latencyMs: 0,
      authHealthOk: false,
      restOk: false,
      serviceRoleOk: serviceKey ? false : null,
      message: 'Renseignez SUPABASE_URL et SUPABASE_ANON_KEY pour tester la connexion.',
      checkedAt,
    };
  }

  const started = Date.now();
  let authHealthOk = false;
  let restOk = false;
  let serviceRoleOk: boolean | null = serviceKey ? false : null;
  const details: string[] = [];

  try {
    const authRes = await fetch(`${url}/auth/v1/health`, {
      headers: { apikey: anonKey },
      signal: AbortSignal.timeout(3_000),
    });
    authHealthOk = authRes.ok;
    if (!authRes.ok) details.push(`Auth HTTP ${authRes.status}`);
  } catch (err) {
    details.push(`Auth: ${err instanceof Error ? err.message : 'inaccessible'}`);
  }

  try {
    const restHeaders: Record<string, string> = { apikey: anonKey };
    if (!isOpaqueSupabaseKey(anonKey)) {
      restHeaders.Authorization = `Bearer ${anonKey}`;
    }
    const restRes = await fetch(`${url}/rest/v1/app_settings?select=key&limit=1`, {
      headers: restHeaders,
      signal: AbortSignal.timeout(3_000),
    });
    // 200 or 401/403 (if RLS restricts anonymous reads) still proves PostgREST is healthy; 5xx means unhealthy
    restOk = restRes.status < 500;
    if (!restOk) details.push(`PostgREST HTTP ${restRes.status}`);
  } catch (err) {
    details.push(`PostgREST: ${err instanceof Error ? err.message : 'inaccessible'}`);
  }

  if (serviceKey) {
    try {
      const srvHeaders: Record<string, string> = { apikey: serviceKey };
      if (!isOpaqueSupabaseKey(serviceKey)) {
        srvHeaders.Authorization = `Bearer ${serviceKey}`;
      }
      const srvRes = await fetch(`${url}/auth/v1/admin/users?page=1&per_page=1`, {
        headers: srvHeaders,
        signal: AbortSignal.timeout(3_000),
      });
      serviceRoleOk = srvRes.ok;
      if (!srvRes.ok) details.push(`Service Role HTTP ${srvRes.status}`);
    } catch (err) {
      serviceRoleOk = false;
      details.push(`Service Role: ${err instanceof Error ? err.message : 'inaccessible'}`);
    }
  }

  const latencyMs = Date.now() - started;
  const ok = authHealthOk && restOk && (serviceRoleOk === null || serviceRoleOk);

  // Only update live circuit state if testing the active URL
  if (url === current.url) {
    if (ok) {
      recordSupabaseSuccess(latencyMs);
    } else if (!authHealthOk || !restOk) {
      recordSupabaseFailure(details.join(' · ') || 'Supabase unhealthy', latencyMs);
    }
  }

  return {
    ok,
    url,
    latencyMs,
    authHealthOk,
    restOk,
    serviceRoleOk,
    message: ok
      ? `Connexion Supabase opérationnelle (${latencyMs} ms).`
      : details.join(' · ') || 'Supabase injoignable ou en erreur.',
    checkedAt,
  };
}

export async function syncCoreSettingsToSupabase(pairs: Record<string, string>): Promise<boolean> {
  if (!isSupabaseEnabled() || !isSupabaseHealthyNow()) return false;
  const client = createAdminClient();
  if (!client) return false;
  const now = new Date().toISOString();
  const rows = Object.entries(pairs)
    .filter(([, v]) => typeof v === 'string')
    .map(([key, value]) => ({ key, value, updated_at: now }));
  if (rows.length === 0) return true;
  try {
    const { error } = await client.from('app_settings').upsert(rows, { onConflict: 'key' });
    return !error;
  } catch {
    return false;
  }
}

export async function hydrateCoreSettingsFromSupabase(keys: string[]): Promise<Record<string, string>> {
  if (!isSupabaseEnabled() || !isSupabaseHealthyNow() || keys.length === 0) return {};
  try {
    const sb = createAdminClient() ?? createAnonClient();
    const { data, error } = await sb
      .from('app_settings')
      .select('key,value')
      .in('key', keys);
    if (error || !Array.isArray(data)) return {};
    const out: Record<string, string> = {};
    for (const row of data as { key: string; value: string }[]) {
      if (typeof row?.key === 'string' && typeof row?.value === 'string') {
        out[row.key] = row.value;
      }
    }
    return out;
  } catch {
    return {};
  }
}

const SB_USER_CACHE_TTL_MS = 30_000;
const SB_USER_NEGATIVE_TTL_MS = 15_000;
const sbUserCache = new Map<string, { expiresAt: number; user: UserProfile | null }>();
const sbCoalescer = new InFlightCoalescer();

const sbRankingsCache = new TimedLruCache<RankingEntry[]>(20);
const sbMemberCache = new TimedLruCache<{
  profile: UserProfile;
  favorites: Item[];
  history: WatchEventRecord[];
  friends: FriendRecord[];
}>(500);
const sbCommentsCache = new TimedLruCache<CommentRecord[]>(500);
const sbAdminOverviewCache = new TimedLruCache<{
  users: AdminUserSummary[];
  top7: RankingEntry[];
  top30: RankingEntry[];
  source: 'supabase_auth' | 'supabase_rpc' | 'supabase_profiles';
  warning: string | null;
}>(8);

export function invalidateSbRankingsCache(): void {
  sbRankingsCache.clear();
}

export function invalidateSbMemberCache(userId?: string): void {
  if (userId) {
    sbMemberCache.delete(userId);
  } else {
    sbMemberCache.clear();
  }
}

export function invalidateSbCommentsCache(itemType?: string, itemId?: string): void {
  if (itemType && itemId) {
    sbCommentsCache.delete(`${itemType}:${itemId}`);
  } else {
    sbCommentsCache.clear();
  }
}

export function invalidateSbAdminOverviewCache(): void {
  sbAdminOverviewCache.clear();
}

export function clearAllSbCaches(): void {
  sbUserCache.clear();
  sbRankingsCache.clear();
  sbMemberCache.clear();
  sbCommentsCache.clear();
  sbAdminOverviewCache.clear();
}

export function getSbCacheSize(): number {
  return (
    sbUserCache.size +
    sbRankingsCache.size +
    sbMemberCache.size +
    sbCommentsCache.size +
    sbAdminOverviewCache.size
  );
}

function hashTokenKey(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function isLikelyValidJwt(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function invalidateSbUserCache(target?: { token?: string; userId?: string }): void {
  if (!target) {
    sbUserCache.clear();
    return;
  }
  if (target.token) {
    sbUserCache.delete(hashTokenKey(target.token));
  }
  if (target.userId) {
    for (const [k, entry] of sbUserCache.entries()) {
      if (entry.user?.id === target.userId) {
        sbUserCache.delete(k);
      }
    }
    sbMemberCache.delete(target.userId);
  }
}

export async function sbResolveUser(
  token: string | null,
  options?: { skipCache?: boolean }
): Promise<{ user: UserProfile; client: SupabaseClient } | null> {
  if (!token || !isSupabaseEnabled()) return null;
  if (!isLikelyValidJwt(token)) return null;

  const cacheKey = hashTokenKey(token);
  if (!options?.skipCache) {
    const hit = sbUserCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      if (!hit.user) return null;
      return { user: hit.user, client: createUserClient(token) };
    }
    if (hit) sbUserCache.delete(cacheKey);
  }

  if (!isSupabaseHealthyNow()) {
    const stale = sbUserCache.get(cacheKey);
    if (stale?.user) {
      return { user: stale.user, client: createUserClient(token) };
    }
    return null;
  }

  return sbCoalescer.run(`auth:${cacheKey}`, async () => {
    try {
      const client = createUserClient(token);
      const { data: authData, error } = await client.auth.getUser(token);
      if (error || !authData.user) {
        if (sbUserCache.size > 500) sbUserCache.clear();
        sbUserCache.set(cacheKey, {
          expiresAt: Date.now() + SB_USER_NEGATIVE_TTL_MS,
          user: null,
        });
        return null;
      }

    const uid = authData.user.id;
    const adminSb = createAdminClient();
    const dbReader = adminSb ?? client;

    const [profileRes, rpcRoleRes, tableRoleRes] = await Promise.all([
      dbReader.from('profiles').select('*').eq('id', uid).maybeSingle(),
      client.rpc('has_role', { _user_id: uid, _role: 'admin' }),
      dbReader
        .from('user_roles')
        .select('role')
        .eq('user_id', uid)
        .eq('role', 'admin')
        .maybeSingle(),
    ]);

    const profileRow = (profileRes.data ?? null) as Record<string, unknown> | null;
    const appMeta = (authData.user.app_metadata ?? {}) as Record<string, unknown>;
    const userMeta = (authData.user.user_metadata ?? {}) as Record<string, unknown>;

    const isAdmin = Boolean(
      rpcRoleRes.data === true ||
        tableRoleRes.data?.role === 'admin' ||
        profileRow?.role === 'admin' ||
        profileRow?.is_admin === true ||
        appMeta.role === 'admin' ||
        userMeta.role === 'admin' ||
        (Array.isArray(appMeta.roles) && appMeta.roles.includes('admin'))
    );

    let avatarUrl: string | null = null;
    const avatarPath =
      typeof profileRow?.avatar_path === 'string'
        ? profileRow.avatar_path
        : typeof profileRow?.avatar_url === 'string'
          ? profileRow.avatar_url
          : null;
    if (avatarPath) {
      if (/^https?:\/\//i.test(avatarPath)) {
        avatarUrl = avatarPath;
      } else {
        const signed = await client.storage.from('avatars').createSignedUrl(avatarPath, 3600);
        avatarUrl = signed.data?.signedUrl ?? null;
      }
    }

    const username =
      (typeof profileRow?.username === 'string' && profileRow.username) ||
      (typeof userMeta.username === 'string' && userMeta.username) ||
      (typeof userMeta.full_name === 'string' && userMeta.full_name) ||
      (authData.user.email ? authData.user.email.split('@')[0] : '') ||
      'Membre';

    const createdAt =
      (typeof profileRow?.created_at === 'string' && profileRow.created_at) ||
      authData.user.created_at ||
      new Date().toISOString();

    const user: UserProfile = {
      id: uid,
      email: authData.user.email ?? '',
      username,
      avatar: avatarUrl,
      role: isAdmin ? 'admin' : 'member',
      createdAt,
    };

      if (sbUserCache.size > 500) sbUserCache.clear();
      sbUserCache.set(cacheKey, {
        expiresAt: Date.now() + SB_USER_CACHE_TTL_MS,
        user,
      });

      return { client, user };
    } catch {
      return null;
    }
  });
}

const SB_SETTINGS_TTL_MS = 60_000;
const sbSettingsCache = new Map<string, { expiresAt: number; value: unknown }>();

export function invalidateSbSettingsCache(): void {
  sbSettingsCache.clear();
}

function getSbCached<T>(key: string): T | null {
  const hit = sbSettingsCache.get(key);
  if (!hit || hit.expiresAt < Date.now()) {
    sbSettingsCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setSbCached<T>(key: string, value: T): T {
  sbSettingsCache.set(key, { expiresAt: Date.now() + SB_SETTINGS_TTL_MS, value });
  return value;
}

export async function sbGetApiOrigin(fallbackOrigin: string): Promise<string> {
  const cached = getSbCached<string>('api_origin');
  if (cached) return cached;
  return sbCoalescer.run('setting:api_origin', async () => {
    const recheck = getSbCached<string>('api_origin');
    if (recheck) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'api_origin')
        .maybeSingle();
      if (data?.value && /^https?:\/\/[^/]+/.test(data.value)) {
        return setSbCached('api_origin', data.value.replace(/\/+$/, ''));
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('api_origin', fallbackOrigin);
  });
}

function isValidCoreEndpointPathOrUrl(val: string): boolean {
  if (!val) return false;
  if (val.startsWith('/')) {
    return !val.startsWith('//') && /^\/[^\s"'<>]+$/.test(val);
  }
  return /^https?:\/\/[^/\s]+/.test(val);
}

export async function sbGetCatalogueApiUrl(fallbackUrl: string): Promise<string> {
  const cached = getSbCached<string>('catalogue_api_url');
  if (cached) return cached;
  return sbCoalescer.run('setting:catalogue_api_url', async () => {
    const recheck = getSbCached<string>('catalogue_api_url');
    if (recheck) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'catalogue_api_url')
        .maybeSingle();
      const val = typeof data?.value === 'string' ? data.value.trim() : '';
      if (isValidCoreEndpointPathOrUrl(val)) {
        return setSbCached('catalogue_api_url', val);
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('catalogue_api_url', fallbackUrl);
  });
}

export async function sbGetSliderApiUrl(fallbackUrl: string): Promise<string> {
  const cached = getSbCached<string>('slider_api_url');
  if (cached) return cached;
  return sbCoalescer.run('setting:slider_api_url', async () => {
    const recheck = getSbCached<string>('slider_api_url');
    if (recheck) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'slider_api_url')
        .maybeSingle();
      const val = typeof data?.value === 'string' ? data.value.trim() : '';
      if (isValidCoreEndpointPathOrUrl(val)) {
        return setSbCached('slider_api_url', val);
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('slider_api_url', fallbackUrl);
  });
}

export async function sbGetDetailApiUrl(fallbackUrl: string): Promise<string> {
  const cached = getSbCached<string>('detail_api_url');
  if (cached) return cached;
  return sbCoalescer.run('setting:detail_api_url', async () => {
    const recheck = getSbCached<string>('detail_api_url');
    if (recheck) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'detail_api_url')
        .maybeSingle();
      const val = typeof data?.value === 'string' ? data.value.trim() : '';
      if (isValidCoreEndpointPathOrUrl(val)) {
        return setSbCached('detail_api_url', val);
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('detail_api_url', fallbackUrl);
  });
}

export async function sbGetEmbedProvider(fallbackProvider: string): Promise<string> {
  const cached = getSbCached<string>('embed_provider');
  if (cached) return cached;
  return sbCoalescer.run('setting:embed_provider', async () => {
    const recheck = getSbCached<string>('embed_provider');
    if (recheck) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'embed_provider')
        .maybeSingle();
      if (data?.value && /^https?:\/\/[^/]+/.test(data.value)) {
        return setSbCached('embed_provider', data.value.replace(/\/+$/, ''));
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('embed_provider', fallbackProvider);
  });
}

export async function sbGetTmdbApiKey(fallbackKey: string): Promise<string> {
  const cached = getSbCached<string>('tmdb_api_key');
  if (cached) return cached;
  return sbCoalescer.run('setting:tmdb_api_key', async () => {
    const recheck = getSbCached<string>('tmdb_api_key');
    if (recheck) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'tmdb_api_key')
        .maybeSingle();
      if (data?.value && String(data.value).trim()) {
        return setSbCached('tmdb_api_key', String(data.value).trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('tmdb_api_key', fallbackKey);
  });
}

export async function sbGetPinoyApiUrl(fallbackUrl: string): Promise<string> {
  const cached = getSbCached<string>('pinoy_api_url');
  if (cached !== null) return cached;
  return sbCoalescer.run('setting:pinoy_api_url', async () => {
    const recheck = getSbCached<string>('pinoy_api_url');
    if (recheck !== null) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'pinoy_api_url')
        .maybeSingle();
      if (typeof data?.value === 'string') {
        return setSbCached('pinoy_api_url', data.value.trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('pinoy_api_url', fallbackUrl);
  });
}

export async function sbGetPinoyMediaBaseUrl(fallbackUrl: string): Promise<string> {
  const cached = getSbCached<string>('pinoy_media_base_url');
  if (cached !== null) return cached;
  return sbCoalescer.run('setting:pinoy_media_base_url', async () => {
    const recheck = getSbCached<string>('pinoy_media_base_url');
    if (recheck !== null) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'pinoy_media_base_url')
        .maybeSingle();
      if (typeof data?.value === 'string') {
        return setSbCached('pinoy_media_base_url', data.value.trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('pinoy_media_base_url', fallbackUrl);
  });
}

export async function sbGetPinoyPlayerTemplate(fallbackTemplate: string): Promise<string> {
  const cached = getSbCached<string>('pinoy_player_template');
  if (cached !== null) return cached;
  return sbCoalescer.run('setting:pinoy_player_template', async () => {
    const recheck = getSbCached<string>('pinoy_player_template');
    if (recheck !== null) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'pinoy_player_template')
        .maybeSingle();
      if (typeof data?.value === 'string') {
        return setSbCached('pinoy_player_template', data.value.trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('pinoy_player_template', fallbackTemplate);
  });
}

export async function sbGetPinoyDownloadMessage(fallbackMessage: string): Promise<string> {
  const cached = getSbCached<string>('pinoy_download_message');
  if (cached !== null) return cached;
  return sbCoalescer.run('setting:pinoy_download_message', async () => {
    const recheck = getSbCached<string>('pinoy_download_message');
    if (recheck !== null) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'pinoy_download_message')
        .maybeSingle();
      if (typeof data?.value === 'string' && data.value.trim()) {
        return setSbCached('pinoy_download_message', data.value.trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('pinoy_download_message', fallbackMessage);
  });
}

export async function sbGetFilmDownloadApiUrl(fallbackUrl: string): Promise<string> {
  const cached = getSbCached<string>('film_download_api_url');
  if (cached !== null) return cached;
  return sbCoalescer.run('setting:film_download_api_url', async () => {
    const recheck = getSbCached<string>('film_download_api_url');
    if (recheck !== null) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'film_download_api_url')
        .maybeSingle();
      if (typeof data?.value === 'string' && data.value.trim()) {
        return setSbCached('film_download_api_url', data.value.trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('film_download_api_url', fallbackUrl);
  });
}

export async function sbGetFilmDownloadMessage(fallbackMessage: string): Promise<string> {
  const cached = getSbCached<string>('film_download_message');
  if (cached !== null) return cached;
  return sbCoalescer.run('setting:film_download_message', async () => {
    const recheck = getSbCached<string>('film_download_message');
    if (recheck !== null) return recheck;
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('value')
        .eq('key', 'film_download_message')
        .maybeSingle();
      if (typeof data?.value === 'string' && data.value.trim()) {
        return setSbCached('film_download_message', data.value.trim());
      }
    } catch {
      // Fall back gracefully
    }
    return setSbCached('film_download_message', fallbackMessage);
  });
}

export async function sbGetSiteConfig(fallback: SiteConfig): Promise<SiteConfig> {
  const cached = getSbCached<SiteConfig>('site_config');
  if (cached) return cached;
  return sbCoalescer.run('setting:site_config', async () => {
    const recheck = getSbCached<SiteConfig>('site_config');
    if (recheck) return recheck;
    try {
      const sb = createAdminClient() ?? createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('key,value')
        .in('key', ['site_name', 'favicon_url', 'logo_mode', 'logo_text', 'logo_url', 'logo_height']);
      const out: SiteConfig = { ...fallback };
      for (const row of (data ?? []) as { key: string; value: string }[]) {
        if (row.key === 'site_name' && typeof row.value === 'string' && row.value.trim()) {
          out.siteName = row.value.trim();
        }
        if (row.key === 'favicon_url' && typeof row.value === 'string' && row.value.trim()) {
          out.faviconUrl = row.value.trim();
        }
        if (row.key === 'logo_mode' && (row.value === 'image' || row.value === 'text')) {
          out.logoMode = row.value;
        }
        if (row.key === 'logo_text' && typeof row.value === 'string' && row.value.trim()) {
          out.logoText = row.value.trim();
        }
        if (row.key === 'logo_url' && typeof row.value === 'string') {
          out.logoUrl = row.value.trim();
        }
        if (row.key === 'logo_height') {
          const parsedHeight = Number(row.value);
          if (Number.isFinite(parsedHeight) && parsedHeight >= 20 && parsedHeight <= 72) {
            out.logoHeight = Math.round(parsedHeight);
          }
        }
      }
      return setSbCached('site_config', out);
    } catch {
      return setSbCached('site_config', fallback);
    }
  });
}

export async function sbGetPlayerTemplates(): Promise<PlayerTemplates> {
  const cached = getSbCached<PlayerTemplates>('player_templates');
  if (cached) return cached;
  return sbCoalescer.run('setting:player_templates', async () => {
    const recheck = getSbCached<PlayerTemplates>('player_templates');
    if (recheck) return recheck;
    const out = { ...DEFAULT_PLAYERS };
    try {
      const sb = createAnonClient();
      const { data } = await sb
        .from('app_settings')
        .select('key,value')
        .in('key', PLAYER_KEYS as unknown as string[]);
      for (const row of (data ?? []) as { key: PlayerKey; value: string }[]) {
        if (TEMPLATE_RE.test(row.value)) {
          out[row.key] = row.value;
        }
      }
    } catch {
      // Use defaults
    }
    return setSbCached('player_templates', out);
  });
}

export async function sbGetRankings(
  client: SupabaseClient | null,
  days: number
): Promise<RankingEntry[]> {
  const cacheKey = `days:${days}`;
  const cached = sbRankingsCache.get(cacheKey);
  if (cached) return cached;
  if (!isSupabaseHealthyNow()) {
    return sbRankingsCache.getStale(cacheKey) ?? [];
  }

  return sbCoalescer.run(`rankings:${cacheKey}`, async () => {
    const recheck = sbRankingsCache.get(cacheKey);
    if (recheck) return recheck;
    if (!isSupabaseHealthyNow()) {
      return sbRankingsCache.getStale(cacheKey) ?? [];
    }

    const sb = createAdminClient() ?? client ?? createAnonClient();
    if (!sb) return sbRankingsCache.getStale(cacheKey) ?? [];
    try {
      const { data, error } = await sb.rpc('film_rankings', { days });
      if (error || !Array.isArray(data)) {
        return sbRankingsCache.getStale(cacheKey) ?? [];
      }
      const mapped: RankingEntry[] = data.map((r: { item: Item; views: number }) => ({
        item: r.item,
        viewers: Number(r.views) || 0,
        plays: Number(r.views) || 0,
      }));
      return sbRankingsCache.set(cacheKey, mapped, 120_000, 600_000);
    } catch {
      return sbRankingsCache.getStale(cacheKey) ?? [];
    }
  });
}

export async function sbGetMemberData(
  client: SupabaseClient,
  profile: UserProfile
): Promise<{
  profile: UserProfile;
  favorites: Item[];
  history: WatchEventRecord[];
  friends: FriendRecord[];
}> {
  const cached = sbMemberCache.get(profile.id);
  if (cached) {
    return { ...cached, profile };
  }
  if (!isSupabaseHealthyNow()) {
    const stale = sbMemberCache.getStale(profile.id);
    if (stale) return { ...stale, profile };
    return { profile, favorites: [], history: [], friends: [] };
  }

  return sbCoalescer.run(`member:${profile.id}`, async () => {
    const recheck = sbMemberCache.get(profile.id);
    if (recheck) return { ...recheck, profile };
    if (!isSupabaseHealthyNow()) {
      const stale = sbMemberCache.getStale(profile.id);
      if (stale) return { ...stale, profile };
      return { profile, favorites: [], history: [], friends: [] };
    }

    try {
      const [favRes, histRes, friendsRes] = await Promise.all([
        client
          .from('favorites')
          .select('item,created_at')
          .eq('user_id', profile.id)
          .order('created_at', { ascending: false })
          .limit(500),
        client
          .from('watch_events')
          .select('id,user_id,item,viewed_at')
          .eq('user_id', profile.id)
          .order('viewed_at', { ascending: false })
          .limit(50),
        client.rpc('my_friends'),
      ]);

      const favorites: Item[] = ((favRes.data ?? []) as { item: Item }[]).map((r) => r.item);
      const history: WatchEventRecord[] = (
        (histRes.data ?? []) as { id: string; user_id: string; item: Item; viewed_at: string }[]
      ).map((r) => ({
        id: r.id,
        userId: r.user_id,
        item: r.item,
        season: 1,
        episode: 1,
        viewedAt: r.viewed_at,
      }));

      const friends: FriendRecord[] = ((friendsRes.data ?? []) as { id: string; username: string }[]).map(
        (f) => ({
          id: f.id,
          username: f.username,
          avatar: null,
          online: false,
          currentItem: null,
          recentWatch: null,
        })
      );

      const payload = { profile, favorites, history, friends };
      return sbMemberCache.set(profile.id, payload, 120_000, 300_000);
    } catch {
      const stale = sbMemberCache.getStale(profile.id);
      if (stale) return { ...stale, profile };
      return { profile, favorites: [], history: [], friends: [] };
    }
  });
}

export async function sbGetComments(
  client: SupabaseClient | null,
  itemType: string,
  itemId: string
): Promise<CommentRecord[]> {
  const cacheKey = `${itemType}:${itemId}`;
  const cached = sbCommentsCache.get(cacheKey);
  if (cached) return cached;
  if (!isSupabaseHealthyNow()) {
    return sbCommentsCache.getStale(cacheKey) ?? [];
  }

  const sb = client ?? createAdminClient();
  if (!sb) return sbCommentsCache.getStale(cacheKey) ?? [];

  return sbCoalescer.run(`comments:${cacheKey}`, async () => {
    const recheck = sbCommentsCache.get(cacheKey);
    if (recheck) return recheck;

    try {
      const { data, error } = await sb.rpc('item_comments', {
        _type: itemType,
        _id: itemId,
      });
      if (error || !Array.isArray(data)) {
        return sbCommentsCache.getStale(cacheKey) ?? [];
      }
      const mapped: CommentRecord[] = data.map(
        (c: {
          id: string;
          parent_id: string | null;
          user_id: string;
          username: string;
          body: string;
          created_at: string;
        }) => ({
          id: c.id,
          itemType: itemType as ItemType,
          itemId,
          userId: c.user_id,
          username: c.username,
          avatar: null,
          parentId: c.parent_id,
          body: c.body,
          createdAt: c.created_at,
        })
      );
      return sbCommentsCache.set(cacheKey, mapped, 30_000, 120_000);
    } catch {
      return sbCommentsCache.getStale(cacheKey) ?? [];
    }
  });
}

function aggregateTopFromWatchEvents(
  events: Array<{ user_id: string; item: Item | null; viewed_at: string }>,
  days: number
): RankingEntry[] {
  const since = Date.now() - days * 86_400_000;
  const map = new Map<string, { item: Item; viewers: Set<string>; plays: number }>();
  for (const ev of events) {
    if (!ev.item || !ev.item.id) continue;
    const ts = new Date(ev.viewed_at).getTime();
    if (ts < since) continue;
    const key = `${ev.item.item_type}:${ev.item.id}`;
    const existing = map.get(key);
    if (existing) {
      existing.viewers.add(ev.user_id);
      existing.plays += 1;
    } else {
      map.set(key, {
        item: ev.item,
        viewers: new Set([ev.user_id]),
        plays: 1,
      });
    }
  }
  return [...map.values()]
    .sort((a, b) => b.viewers.size - a.viewers.size || b.plays - a.plays)
    .slice(0, 12)
    .map((r) => ({ item: r.item, viewers: r.viewers.size, plays: r.plays }));
}

export async function sbGetAdminOverview(client: SupabaseClient): Promise<{
  users: AdminUserSummary[];
  top7: RankingEntry[];
  top30: RankingEntry[];
  source: 'supabase_auth' | 'supabase_rpc' | 'supabase_profiles';
  warning: string | null;
}> {
  const cached = sbAdminOverviewCache.get('overview');
  if (cached) return cached;

  return sbCoalescer.run('admin:overview', async () => {
    const recheck = sbAdminOverviewCache.get('overview');
    if (recheck) return recheck;

    const adminSb = createAdminClient();
    const dbReader = adminSb ?? client;

  let users: AdminUserSummary[] = [];
  let source: 'supabase_auth' | 'supabase_rpc' | 'supabase_profiles' = 'supabase_rpc';
  let warning: string | null = null;

  // Fetch auxiliary tables safely (roles, profiles, watch events — live presence removed)
  const [profilesRes, rolesRes, watchRes] = await Promise.all([
    dbReader.from('profiles').select('*'),
    dbReader.from('user_roles').select('user_id,role'),
    dbReader
      .from('watch_events')
      .select('user_id,item,viewed_at')
      .order('viewed_at', { ascending: false })
      .limit(1000),
  ]);

  const profileRows = ((profilesRes.data ?? []) as Array<Record<string, unknown>>);
  const profileById = new Map<string, Record<string, unknown>>(
    profileRows.map((p) => [String(p.id), p])
  );

  const adminSet = new Set<string>(
    ((rolesRes.data ?? []) as Array<{ user_id: string; role: string }>)
      .filter((r) => r.role === 'admin')
      .map((r) => String(r.user_id))
  );

  const watchRows = (watchRes.data ?? []) as Array<{
    user_id: string;
    item: Item | null;
    viewed_at: string;
  }>;
  const playsById = new Map<string, number>();
  for (const w of watchRows) {
    playsById.set(String(w.user_id), (playsById.get(String(w.user_id)) ?? 0) + 1);
  }

  // Strategy 1: Service-role Supabase Auth admin.listUsers() — lists ALL real auth.users
  if (adminSb) {
    try {
      const authListRes = await adminSb.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (!authListRes.error && Array.isArray(authListRes.data?.users)) {
        source = 'supabase_auth';
        users = authListRes.data.users.map((au) => {
          const prof = profileById.get(au.id);
          const userMeta = (au.user_metadata ?? {}) as Record<string, unknown>;
          const appMeta = (au.app_metadata ?? {}) as Record<string, unknown>;
          const username =
            (typeof prof?.username === 'string' && prof.username) ||
            (typeof userMeta.username === 'string' && userMeta.username) ||
            (typeof userMeta.full_name === 'string' && userMeta.full_name) ||
            (au.email ? au.email.split('@')[0] : 'Membre');
          const isAdmin =
            adminSet.has(au.id) ||
            prof?.role === 'admin' ||
            prof?.is_admin === true ||
            appMeta.role === 'admin' ||
            userMeta.role === 'admin';
          return {
            id: au.id,
            email: au.email ?? '',
            username,
            avatar: typeof prof?.avatar_url === 'string' ? prof.avatar_url : null,
            isAdmin: Boolean(isAdmin),
            createdAt: au.created_at || new Date().toISOString(),
            lastSeen: null,
            online: false,
            currentItem: null,
            currentPage: null,
            plays: playsById.get(au.id) ?? 0,
          };
        });
      }
    } catch {
      // Fall through to RPC / profiles strategies
    }
  }

  // Strategy 2: Existing admin_users() RPC
  if (users.length === 0) {
    const rpcRes = await dbReader.rpc('admin_users');
    if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
      source = 'supabase_rpc';
      users = (
        rpcRes.data as Array<{
          id: string;
          username: string;
          email: string;
          created_at: string;
          last_seen: string | null;
          current_item: Item | null;
          is_admin: boolean;
          plays: number;
        }>
      ).map((u) => ({
        id: u.id,
        email: u.email || '—',
        username: u.username || 'Membre',
        avatar: null,
        isAdmin: Boolean(u.is_admin || adminSet.has(u.id)),
        createdAt: u.created_at,
        lastSeen: null,
        online: false,
        currentItem: null,
        currentPage: null,
        plays: Number(u.plays) || playsById.get(u.id) || 0,
      }));
    } else if (profileRows.length > 0) {
      // Strategy 3: Direct profiles table read
      source = 'supabase_profiles';
      users = profileRows.map((p) => {
        const id = String(p.id);
        return {
          id,
          email: typeof p.email === 'string' && p.email ? p.email : 'Compte Supabase',
          username: typeof p.username === 'string' && p.username ? p.username : 'Membre',
          avatar: typeof p.avatar_url === 'string' ? p.avatar_url : null,
          isAdmin: Boolean(adminSet.has(id) || p.role === 'admin' || p.is_admin === true),
          createdAt:
            typeof p.created_at === 'string' ? p.created_at : new Date().toISOString(),
          lastSeen: null,
          online: false,
          currentItem: null,
          currentPage: null,
          plays: playsById.get(id) ?? 0,
        };
      });

      if (!adminSb) {
        warning =
          'Ajoutez la clé secrète SUPABASE_SERVICE_ROLE_KEY dans les Secrets pour lister tous les comptes Auth Supabase (emails et comptes protégés par RLS).';
      }
    } else if (!adminSb) {
      warning =
        'La fonction RPC admin_users et la table profiles ne sont pas accessibles en lecture sans SUPABASE_SERVICE_ROLE_KEY dans les Secrets.';
    }
  }

  // Sort newest accounts first
  users.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Top 7 / Top 30 rankings (never fail overview if RPC isn't present)
  const mapTop = (rows: Array<{ item: Item; viewers: number; plays: number }>): RankingEntry[] =>
    (rows ?? []).map((r) => ({
      item: r.item,
      viewers: Number(r.viewers) || 0,
      plays: Number(r.plays) || 0,
    }));

  const [top7Res, top30Res] = await Promise.all([
    dbReader.rpc('admin_top_titles', { days: 7 }),
    dbReader.rpc('admin_top_titles', { days: 30 }),
  ]);

  const top7 =
    !top7Res.error && Array.isArray(top7Res.data)
      ? mapTop(top7Res.data)
      : aggregateTopFromWatchEvents(watchRows, 7);

  const top30 =
    !top30Res.error && Array.isArray(top30Res.data)
      ? mapTop(top30Res.data)
      : aggregateTopFromWatchEvents(watchRows, 30);

    return sbAdminOverviewCache.set(
      'overview',
      {
        users,
        top7,
        top30,
        source,
        warning,
      },
      15_000,
      60_000
    );
  });
}
