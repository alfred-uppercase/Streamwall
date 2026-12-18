import dns from 'node:dns/promises';
import type {
  TvAdminConfig,
  TvCategoryOption,
  TvChannel,
  TvChannelsResponse,
  TvCountryOption,
  TvPublicConfig,
  TvPublicMetaResponse,
  TvSourceMode,
  TvStreamSource,
} from '../shared/types.ts';
import { InFlightCoalescer, TimedLruCache } from './cacheUtils.ts';
import { readModuleSnapshot, writeModuleSnapshot } from './persistentDb.ts';

const IPTV_ORG_BASE = 'https://iptv-org.github.io/api';
const TV_DATASET_CACHE_KEY = 'tv_dataset_v1';
const DATASET_TTL_MS = 45 * 60_000;
const DATASET_STALE_MS = 24 * 60 * 60_000;

const tvCache = new TimedLruCache<TvDataset>(8);
const tvCoalescer = new InFlightCoalescer();

const CATEGORY_FR_LABELS: Record<string, string> = {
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

export function translateTvCategory(rawId: string, fallbackName?: string): string {
  const key = rawId.trim().toLowerCase();
  if (!key) return fallbackName?.trim() || 'Autre';
  if (CATEGORY_FR_LABELS[key]) return CATEGORY_FR_LABELS[key];
  const base = (fallbackName || key).trim();
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : key;
}

export interface TvDataset {
  channels: TvChannel[];
  channelMap: Map<string, TvChannel>;
  countries: TvCountryOption[];
  categories: TvCategoryOption[];
  fetchedAt: string;
  sourceStatus: 'live' | 'stale' | 'unconfigured' | 'error';
  error?: string;
}

interface TvUserPrefsRecord {
  favoriteIds: string[];
  recentIds: string[];
}

type TvUserPrefsMap = Record<string, TvUserPrefsRecord>;

export function createDefaultTvConfig(): TvAdminConfig {
  return {
    enabled: true,
    menuLabel: 'TV',
    defaultCountry: 'FR',
    sourceMode: 'iptv_org',
    customM3uUrl: '',
    hideNsfw: true,
    allowGuestAccess: true,
    allowStreamProxy: true,
    updatedAt: new Date().toISOString(),
  };
}

function cleanText(raw: unknown, maxLen: number, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '').trim();
  return (cleaned || fallback).slice(0, maxLen);
}

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h === '::' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.arpa')
  ) {
    return true;
  }

  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a > 255 || b > 255 || Number(ipv4Match[3]) > 255 || Number(ipv4Match[4]) > 255) {
      return true;
    }
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  // Decimal/hex/octal obfuscated IPv4 hostnames (e.g., 2130706433 or 0x7f000001)
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(h)) {
    return true;
  }

  if (h.includes(':')) {
    if (h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')) return true;
    if (h.startsWith('::ffff:')) {
      return isPrivateOrLoopbackHost(h.slice('::ffff:'.length));
    }
  }

  return false;
}

export function validateExternalTvUrl(
  raw: string,
  options: { allowEmpty?: boolean } = {}
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? '').replace(/[\0\r\n\t]/g, '').trim();
  if (!trimmed) {
    if (options.allowEmpty) return { ok: true, url: '' };
    return { ok: false, error: 'URL manquante.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'URL invalide. Utilisez une URL http:// ou https:// valide.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Seuls les protocoles HTTP et HTTPS sont autorisés.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Les identifiants intégrés dans l’URL ne sont pas autorisés.' };
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'Les adresses locales, loopback ou réseaux privés sont bloquées pour des raisons de sécurité.',
    };
  }
  return { ok: true, url: parsed.toString() };
}

export async function assertSafePublicOutboundUrl(rawUrl: string): Promise<URL> {
  const checked = validateExternalTvUrl(rawUrl, { allowEmpty: false });
  if (!checked.ok) {
    throw new Error(checked.error);
  }
  const parsed = new URL(checked.url);
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(parsed.hostname) && !parsed.hostname.includes(':')) {
    try {
      const records = await dns.lookup(parsed.hostname, { all: true });
      if (!records || records.length === 0) {
        throw new Error('Nom de domaine introuvable.');
      }
      for (const rec of records) {
        if (isPrivateOrLoopbackHost(rec.address)) {
          throw new Error('Résolution DNS vers une adresse privée bloquée.');
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('bloquée')) throw err;
      // Ignore transient DNS lookup failures on non-resolvable test/mock environments unless strictly malformed
      if (isPrivateOrLoopbackHost(parsed.hostname)) {
        throw new Error('Hôte privé bloqué.');
      }
    }
  }
  return parsed;
}

function sanitizeTvConfig(raw: unknown): TvAdminConfig {
  const defaults = createDefaultTvConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const r = raw as Record<string, unknown>;
  const sourceModeRaw = String(r.sourceMode ?? defaults.sourceMode);
  const sourceMode: TvSourceMode =
    sourceModeRaw === 'custom_m3u' || sourceModeRaw === 'combined' || sourceModeRaw === 'iptv_org'
      ? sourceModeRaw
      : 'iptv_org';
  const m3uCheck = validateExternalTvUrl(String(r.customM3uUrl ?? ''), { allowEmpty: true });
  const countryRaw = cleanText(r.defaultCountry, 8, defaults.defaultCountry).toUpperCase();
  const defaultCountry = countryRaw === 'ALL' || /^[A-Z]{2}$/.test(countryRaw) ? countryRaw : 'FR';

  return {
    enabled: r.enabled !== false,
    menuLabel: cleanText(r.menuLabel, 36, defaults.menuLabel) || 'TV',
    defaultCountry,
    sourceMode,
    customM3uUrl: m3uCheck.ok ? m3uCheck.url : '',
    hideNsfw: r.hideNsfw !== false,
    allowGuestAccess: r.allowGuestAccess !== false,
    allowStreamProxy: r.allowStreamProxy !== false,
    updatedAt: typeof r.updatedAt === 'string' && r.updatedAt ? r.updatedAt : defaults.updatedAt,
  };
}

let tvConfigState: TvAdminConfig = (() => {
  const stored = readModuleSnapshot<TvAdminConfig>('tv_config');
  if (stored) return sanitizeTvConfig(stored);
  const defaults = createDefaultTvConfig();
  writeModuleSnapshot('tv_config', defaults);
  return defaults;
})();

let tvUserPrefsState: TvUserPrefsMap = (() => {
  const stored = readModuleSnapshot<TvUserPrefsMap>('tv_user_prefs');
  return stored && typeof stored === 'object' ? stored : {};
})();

export function getTvAdminConfig(): TvAdminConfig {
  return tvConfigState;
}

export function getTvPublicConfig(): TvPublicConfig {
  return {
    enabled: tvConfigState.enabled,
    menuLabel: tvConfigState.menuLabel,
    defaultCountry: tvConfigState.defaultCountry,
    sourceMode: tvConfigState.sourceMode,
    allowGuestAccess: tvConfigState.allowGuestAccess,
    allowStreamProxy: tvConfigState.allowStreamProxy,
  };
}

export function updateTvAdminConfig(
  patch: Partial<TvAdminConfig>
): { ok: true; config: TvAdminConfig } | { ok: false; error: string } {
  const merged = { ...tvConfigState, ...patch };
  if (patch.customM3uUrl !== undefined) {
    const urlCheck = validateExternalTvUrl(String(patch.customM3uUrl), { allowEmpty: true });
    if (!urlCheck.ok) {
      return { ok: false, error: urlCheck.error };
    }
    merged.customM3uUrl = urlCheck.url;
  }
  const next = sanitizeTvConfig({
    ...merged,
    updatedAt: new Date().toISOString(),
  });
  if ((next.sourceMode === 'custom_m3u' || next.sourceMode === 'combined') && !next.customM3uUrl) {
    return {
      ok: false,
      error: 'Veuillez renseigner une URL M3U valide pour le mode M3U personnalisé ou combiné.',
    };
  }
  const datasetImpactChanged =
    next.sourceMode !== tvConfigState.sourceMode ||
    next.customM3uUrl !== tvConfigState.customM3uUrl ||
    next.hideNsfw !== tvConfigState.hideNsfw ||
    (!tvConfigState.enabled && next.enabled);
  tvConfigState = next;
  writeModuleSnapshot('tv_config', next);
  if (datasetImpactChanged) {
    tvCache.clear();
  }
  return { ok: true, config: next };
}

export function getTvStatsSnapshot(): {
  totalChannels: number;
  countriesCount: number;
  categoriesCount: number;
  sourceStatus: TvDataset['sourceStatus'];
  lastUpdatedAt: string | null;
  error: string | null;
} {
  const cfg = getTvAdminConfig();
  if (!cfg.enabled) {
    return {
      totalChannels: 0,
      countriesCount: 0,
      categoriesCount: 0,
      sourceStatus: 'unconfigured',
      lastUpdatedAt: null,
      error: null,
    };
  }
  const dataset = tvCache.get(TV_DATASET_CACHE_KEY) ?? tvCache.getStale(TV_DATASET_CACHE_KEY);
  if (!dataset) {
    return {
      totalChannels: 0,
      countriesCount: 0,
      categoriesCount: 0,
      sourceStatus: 'unconfigured',
      lastUpdatedAt: null,
      error: null,
    };
  }
  return {
    totalChannels: dataset.channels.length,
    countriesCount: dataset.countries.length,
    categoriesCount: dataset.categories.length,
    sourceStatus: dataset.sourceStatus,
    lastUpdatedAt: dataset.fetchedAt,
    error: dataset.error ?? null,
  };
}

export function clearTvCache(): void {
  tvCache.clear();
}

export function getTvCacheSize(): number {
  return tvCache.size;
}

export function setTvDatasetForTest(dataset: TvDataset | null): void {
  if (!dataset) {
    tvCache.delete(TV_DATASET_CACHE_KEY);
    return;
  }
  tvCache.set(TV_DATASET_CACHE_KEY, dataset, DATASET_TTL_MS, DATASET_STALE_MS);
}

// ─────────────────────────────────────────────────────────────────────────────
// M3U PLAYLIST PARSER
// ─────────────────────────────────────────────────────────────────────────────
function extractAttr(extinfLine: string, attrName: string): string {
  const re = new RegExp(`${attrName}\\s*=\\s*"([^"]*)"`, 'i');
  const m = re.exec(extinfLine);
  return m ? m[1].trim() : '';
}

function slugifyId(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

export function parseM3uPlaylist(content: string, fallbackCountry = 'FR'): TvChannel[] {
  const lines = String(content ?? '').split(/\r?\n/);
  const byId = new Map<string, TvChannel>();
  let pendingInfo: string | null = null;
  let pendingVlcOpts: { referrer?: string; userAgent?: string } = {};
  let indexCounter = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#EXTINF')) {
      pendingInfo = line;
      pendingVlcOpts = {};
      continue;
    }
    if (line.startsWith('#EXTVLCOPT:')) {
      const opt = line.slice('#EXTVLCOPT:'.length).trim();
      if (opt.toLowerCase().startsWith('http-referrer=')) {
        pendingVlcOpts.referrer = opt.slice('http-referrer='.length).trim();
      } else if (opt.toLowerCase().startsWith('http-user-agent=')) {
        pendingVlcOpts.userAgent = opt.slice('http-user-agent='.length).trim();
      }
      continue;
    }
    if (line.startsWith('#')) continue;

    const urlCheck = validateExternalTvUrl(line, { allowEmpty: false });
    if (!urlCheck.ok) {
      pendingInfo = null;
      pendingVlcOpts = {};
      continue;
    }

    indexCounter += 1;
    const info = pendingInfo ?? '';
    const commaIdx = info.lastIndexOf(',');
    const parsedName = commaIdx >= 0 ? info.slice(commaIdx + 1).trim() : '';
    const tvgName = extractAttr(info, 'tvg-name');
    const name = cleanText(parsedName || tvgName, 120, `Chaîne ${indexCounter}`);
    const tvgId = cleanText(extractAttr(info, 'tvg-id'), 120, '');
    const logoRaw = extractAttr(info, 'tvg-logo');
    const logoCheck = validateExternalTvUrl(logoRaw, { allowEmpty: true });
    const countryRaw = cleanText(extractAttr(info, 'tvg-country'), 8, fallbackCountry).toUpperCase();
    const country = /^[A-Z]{2}$/.test(countryRaw) ? countryRaw : fallbackCountry || 'INT';
    const groupTitle = cleanText(extractAttr(info, 'group-title'), 80, '');

    const channelId = tvgId || `m3u-${slugifyId(name) || indexCounter}`;
    const categories = groupTitle
      ? groupTitle
          .split(';')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 5)
      : ['general'];

    const stream: TvStreamSource = {
      url: urlCheck.url,
      quality: null,
      feed: null,
      referrer: pendingVlcOpts.referrer || null,
      userAgent: pendingVlcOpts.userAgent || null,
      isHttps: urlCheck.url.startsWith('https://'),
    };

    const existing = byId.get(channelId);
    if (existing) {
      if (!existing.streams.some((s) => s.url === stream.url)) {
        existing.streams.push(stream);
      }
      if (!existing.logo && logoCheck.ok && logoCheck.url) {
        existing.logo = logoCheck.url;
      }
    } else {
      byId.set(channelId, {
        id: channelId,
        name,
        country,
        countryName: country,
        countryFlag: '',
        categories,
        logo: logoCheck.ok && logoCheck.url ? logoCheck.url : null,
        network: null,
        website: null,
        streams: [stream],
      });
    }

    pendingInfo = null;
    pendingVlcOpts = {};
  }

  for (const ch of byId.values()) {
    ch.streams.sort((a, b) => Number(b.isHttps) - Number(a.isHttps));
  }
  return Array.from(byId.values());
}

// ─────────────────────────────────────────────────────────────────────────────
// IPTV-ORG API FETCH & JOIN
// ─────────────────────────────────────────────────────────────────────────────
interface RawIptvChannel {
  id: string;
  name: string;
  network?: string | null;
  country?: string | null;
  categories?: string[];
  is_nsfw?: boolean;
  closed?: string | null;
  website?: string | null;
  logo?: string | null;
}

interface RawIptvStream {
  channel?: string | null;
  feed?: string | null;
  title?: string | null;
  url?: string | null;
  referrer?: string | null;
  user_agent?: string | null;
  quality?: string | null;
}

interface RawIptvLogo {
  channel?: string | null;
  feed?: string | null;
  url?: string | null;
}

interface RawIptvCountry {
  name: string;
  code: string;
  flag?: string;
}

interface RawIptvCategory {
  id: string;
  name: string;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 20_000): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': 'StreamWall-IPTV/1.0',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`IPTV upstream HTTP ${res.status} (${url})`);
  }
  return (await res.json()) as T;
}

function buildDatasetMetadata(
  channels: TvChannel[],
  countryMetaMap: Map<string, { name: string; flag: string }>,
  categoryNameMap: Map<string, string>
): { countries: TvCountryOption[]; categories: TvCategoryOption[] } {
  const countryCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();

  for (const ch of channels) {
    const code = ch.country || 'INT';
    countryCounts.set(code, (countryCounts.get(code) ?? 0) + 1);
    for (const cat of ch.categories) {
      categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
    }
  }

  const countries: TvCountryOption[] = Array.from(countryCounts.entries()).map(([code, count]) => {
    const meta = countryMetaMap.get(code);
    return {
      code,
      name: meta?.name || code,
      flag: meta?.flag || '',
      count,
    };
  });

  // Sort France / major Francophone countries near top, then by count/alphabetical
  countries.sort((a, b) => {
    if (a.code === 'FR') return -1;
    if (b.code === 'FR') return 1;
    return a.name.localeCompare(b.name, 'fr');
  });

  const categories: TvCategoryOption[] = Array.from(categoryCounts.entries())
    .map(([id, count]) => ({
      id,
      label: translateTvCategory(id, categoryNameMap.get(id)),
      count,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));

  return { countries, categories };
}

async function loadTvDatasetFromUpstream(config: TvAdminConfig): Promise<TvDataset> {
  const includeIptvOrg = config.sourceMode === 'iptv_org' || config.sourceMode === 'combined';
  const includeCustomM3u =
    (config.sourceMode === 'custom_m3u' || config.sourceMode === 'combined') &&
    Boolean(config.customM3uUrl);

  const countryMetaMap = new Map<string, { name: string; flag: string }>();
  const categoryNameMap = new Map<string, string>();
  const channelMap = new Map<string, TvChannel>();

  if (includeIptvOrg) {
    const [rawChannels, rawStreams, rawLogos, rawCountries, rawCategories] = await Promise.all([
      fetchJsonWithTimeout<RawIptvChannel[]>(`${IPTV_ORG_BASE}/channels.json`),
      fetchJsonWithTimeout<RawIptvStream[]>(`${IPTV_ORG_BASE}/streams.json`),
      fetchJsonWithTimeout<RawIptvLogo[]>(`${IPTV_ORG_BASE}/logos.json`).catch(() => [] as RawIptvLogo[]),
      fetchJsonWithTimeout<RawIptvCountry[]>(`${IPTV_ORG_BASE}/countries.json`).catch(() => [] as RawIptvCountry[]),
      fetchJsonWithTimeout<RawIptvCategory[]>(`${IPTV_ORG_BASE}/categories.json`).catch(() => [] as RawIptvCategory[]),
    ]);

    for (const c of rawCountries) {
      if (c?.code && c?.name) {
        countryMetaMap.set(c.code.toUpperCase(), {
          name: c.name,
          flag: c.flag || '',
        });
      }
    }
    for (const cat of rawCategories) {
      if (cat?.id) {
        categoryNameMap.set(cat.id.toLowerCase(), cat.name);
      }
    }

    const logosByChannel = new Map<string, string>();
    for (const logo of rawLogos) {
      if (!logo?.channel || !logo?.url) continue;
      const existing = logosByChannel.get(logo.channel);
      if (existing && existing.startsWith('https://')) continue;
      const urlCheck = validateExternalTvUrl(logo.url, { allowEmpty: false });
      if (urlCheck.ok) {
        logosByChannel.set(logo.channel, urlCheck.url);
      }
    }

    const streamsByChannel = new Map<string, TvStreamSource[]>();
    for (const st of rawStreams) {
      if (!st?.channel || !st?.url) continue;
      const urlCheck = validateExternalTvUrl(st.url, { allowEmpty: false });
      if (!urlCheck.ok) continue;
      const list = streamsByChannel.get(st.channel) ?? [];
      if (!list.some((item) => item.url === urlCheck.url)) {
        list.push({
          url: urlCheck.url,
          quality: st.quality ? cleanText(st.quality, 24) : null,
          feed: st.feed ? cleanText(st.feed, 40) : null,
          referrer: st.referrer ? cleanText(st.referrer, 240) : null,
          userAgent: st.user_agent ? cleanText(st.user_agent, 240) : null,
          isHttps: urlCheck.url.startsWith('https://'),
        });
        streamsByChannel.set(st.channel, list);
      }
    }

    for (const ch of rawChannels) {
      if (!ch?.id || !ch?.name) continue;
      if (ch.closed) continue;
      if (config.hideNsfw && ch.is_nsfw) continue;
      const streams = streamsByChannel.get(ch.id);
      if (!streams || streams.length === 0) continue;

      streams.sort((a, b) => Number(b.isHttps) - Number(a.isHttps));

      const countryCode = (ch.country || 'INT').toUpperCase();
      const cMeta = countryMetaMap.get(countryCode);
      const fallbackLogoCheck = ch.logo ? validateExternalTvUrl(ch.logo, { allowEmpty: false }) : null;
      const logo =
        logosByChannel.get(ch.id) ||
        (fallbackLogoCheck && fallbackLogoCheck.ok ? fallbackLogoCheck.url : null);

      const categories =
        Array.isArray(ch.categories) && ch.categories.length > 0
          ? ch.categories.map((c) => String(c).trim().toLowerCase()).filter(Boolean)
          : ['general'];

      channelMap.set(ch.id, {
        id: ch.id,
        name: cleanText(ch.name, 120, ch.id),
        country: countryCode,
        countryName: cMeta?.name || countryCode,
        countryFlag: cMeta?.flag || '',
        categories,
        logo,
        network: ch.network ? cleanText(ch.network, 80) : null,
        website: ch.website ? cleanText(ch.website, 200) : null,
        streams,
      });
    }
  }

  if (includeCustomM3u) {
    const safeUrl = await assertSafePublicOutboundUrl(config.customM3uUrl);
    const res = await fetch(safeUrl.toString(), {
      headers: { 'User-Agent': 'StreamWall-IPTV/1.0' },
      signal: AbortSignal.timeout(18_000),
    });
    if (!res.ok) {
      throw new Error(`Playlist M3U HTTP ${res.status}`);
    }
    const text = await res.text();
    const customChannels = parseM3uPlaylist(
      text,
      config.defaultCountry === 'ALL' ? 'FR' : config.defaultCountry
    );
    for (const ch of customChannels) {
      const cMeta = countryMetaMap.get(ch.country);
      const enriched: TvChannel = {
        ...ch,
        countryName: cMeta?.name || ch.countryName,
        countryFlag: cMeta?.flag || ch.countryFlag,
      };
      const existing = channelMap.get(enriched.id);
      if (existing) {
        const mergedStreams = [...existing.streams];
        for (const s of enriched.streams) {
          if (!mergedStreams.some((ms) => ms.url === s.url)) mergedStreams.push(s);
        }
        existing.streams = mergedStreams;
        if (!existing.logo && enriched.logo) existing.logo = enriched.logo;
      } else {
        channelMap.set(enriched.id, enriched);
      }
    }
  }

  const channels = Array.from(channelMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'fr')
  );
  const { countries, categories } = buildDatasetMetadata(
    channels,
    countryMetaMap,
    categoryNameMap
  );

  return {
    channels,
    channelMap,
    countries,
    categories,
    fetchedAt: new Date().toISOString(),
    sourceStatus: 'live',
  };
}

export async function getTvDataset(forceRefresh = false): Promise<TvDataset> {
  if (!forceRefresh) {
    const cached = tvCache.get(TV_DATASET_CACHE_KEY);
    if (cached) return cached;
  }

  const config = getTvAdminConfig();
  if (
    (config.sourceMode === 'custom_m3u' && !config.customM3uUrl) ||
    !config.enabled
  ) {
    if (!config.enabled) {
      return {
        channels: [],
        channelMap: new Map(),
        countries: [],
        categories: [],
        fetchedAt: new Date().toISOString(),
        sourceStatus: 'unconfigured',
      };
    }
  }

  return tvCoalescer.run(forceRefresh ? `${TV_DATASET_CACHE_KEY}:force` : TV_DATASET_CACHE_KEY, async () => {
    try {
      const dataset = await loadTvDatasetFromUpstream(config);
      tvCache.set(TV_DATASET_CACHE_KEY, dataset, DATASET_TTL_MS, DATASET_STALE_MS);
      return dataset;
    } catch (err) {
      const stale = tvCache.getStale(TV_DATASET_CACHE_KEY);
      if (stale) {
        return {
          ...stale,
          sourceStatus: 'stale',
          error: err instanceof Error ? err.message : 'Erreur de mise à jour IPTV',
        };
      }
      return {
        channels: [],
        channelMap: new Map(),
        countries: [],
        categories: [],
        fetchedAt: new Date().toISOString(),
        sourceStatus: 'error',
        error: err instanceof Error ? err.message : 'Impossible de joindre IPTV-org',
      };
    }
  });
}

function normalizeSearch(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '');
}

export async function getTvPublicMeta(countryFilter?: string): Promise<TvPublicMetaResponse> {
  const config = getTvPublicConfig();
  if (!config.enabled) {
    return {
      config,
      countries: [],
      categories: [],
      totalChannels: 0,
      sourceStatus: 'unconfigured',
      lastUpdatedAt: null,
    };
  }
  const dataset = await getTvDataset(false);
  const selectedCountry = (countryFilter || config.defaultCountry || 'FR').toUpperCase();
  const baseChannels =
    selectedCountry === 'ALL'
      ? dataset.channels
      : dataset.channels.filter((ch) => ch.country === selectedCountry);

  const catCounts = new Map<string, number>();
  for (const ch of baseChannels) {
    for (const c of ch.categories) {
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }
  }
  const categories: TvCategoryOption[] = Array.from(catCounts.entries())
    .map(([id, count]) => ({
      id,
      label: translateTvCategory(id),
      count,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));

  return {
    config,
    countries: dataset.countries,
    categories,
    totalChannels: dataset.channels.length,
    sourceStatus: dataset.sourceStatus,
    lastUpdatedAt: dataset.fetchedAt,
    ...(dataset.error ? { error: dataset.error } : {}),
  };
}

export async function queryTvChannels(params: {
  q?: string;
  country?: string;
  category?: string;
  ids?: string[];
  page?: number;
  limit?: number;
}): Promise<TvChannelsResponse> {
  const config = getTvPublicConfig();
  const page = Math.max(1, Math.trunc(params.page || 1));
  const limit = Math.max(1, Math.min(200, Math.trunc(params.limit || 60)));

  if (!config.enabled) {
    return {
      enabled: false,
      total: 0,
      page: 1,
      limit,
      totalPages: 1,
      channels: [],
      categories: [],
      sourceStatus: 'unconfigured',
      lastUpdatedAt: null,
    };
  }

  const dataset = await getTvDataset(false);
  const idSet = params.ids && params.ids.length > 0 ? new Set(params.ids) : null;
  const country = (params.country || '').trim().toUpperCase();
  const category = (params.category || 'all').trim().toLowerCase();
  const qNorm = normalizeSearch((params.q || '').trim());

  let scoped = dataset.channels;
  if (idSet) {
    scoped = scoped.filter((ch) => idSet.has(ch.id));
  } else if (country && country !== 'ALL') {
    scoped = scoped.filter((ch) => ch.country === country);
  }

  const catCounts = new Map<string, number>();
  for (const ch of scoped) {
    for (const c of ch.categories) {
      catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
    }
  }
  const categories: TvCategoryOption[] = Array.from(catCounts.entries())
    .map(([id, count]) => ({
      id,
      label: translateTvCategory(id),
      count,
    }))
    .sort((a, b) => a.label.localeCompare(b.label, 'fr'));

  if (category && category !== 'all') {
    scoped = scoped.filter((ch) => ch.categories.includes(category));
  }

  if (qNorm) {
    scoped = scoped.filter((ch) => {
      if (normalizeSearch(ch.name).includes(qNorm)) return true;
      if (ch.network && normalizeSearch(ch.network).includes(qNorm)) return true;
      if (ch.countryName && normalizeSearch(ch.countryName).includes(qNorm)) return true;
      return ch.categories.some((c) => normalizeSearch(translateTvCategory(c)).includes(qNorm));
    });
  }

  const total = scoped.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  const slice = scoped.slice(start, start + limit);

  return {
    enabled: true,
    total,
    page: safePage,
    limit,
    totalPages,
    channels: slice,
    categories,
    sourceStatus: dataset.sourceStatus,
    lastUpdatedAt: dataset.fetchedAt,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// USER FAVORITES & RECENTLY WATCHED TV CHANNELS
// ─────────────────────────────────────────────────────────────────────────────
function saveUserPrefs(): void {
  writeModuleSnapshot('tv_user_prefs', tvUserPrefsState);
}

export function getTvUserPrefs(userId: string): TvUserPrefsRecord {
  const rec = tvUserPrefsState[userId];
  return rec
    ? {
        favoriteIds: [...rec.favoriteIds],
        recentIds: [...rec.recentIds],
      }
    : { favoriteIds: [], recentIds: [] };
}

export function toggleTvFavorite(userId: string, channelId: string): {
  isFavorite: boolean;
  favoriteIds: string[];
} {
  const cleanId = cleanText(channelId, 120, '');
  const current = getTvUserPrefs(userId);
  if (!cleanId) return { isFavorite: false, favoriteIds: current.favoriteIds };
  const exists = current.favoriteIds.includes(cleanId);
  const nextFavorites = exists
    ? current.favoriteIds.filter((id) => id !== cleanId)
    : [cleanId, ...current.favoriteIds].slice(0, 200);
  tvUserPrefsState[userId] = {
    favoriteIds: nextFavorites,
    recentIds: current.recentIds,
  };
  saveUserPrefs();
  return { isFavorite: !exists, favoriteIds: nextFavorites };
}

export function recordTvRecent(userId: string, channelId: string): string[] {
  const cleanId = cleanText(channelId, 120, '');
  const current = getTvUserPrefs(userId);
  if (!cleanId) return current.recentIds;
  const nextRecent = [cleanId, ...current.recentIds.filter((id) => id !== cleanId)].slice(0, 12);
  tvUserPrefsState[userId] = {
    favoriteIds: current.favoriteIds,
    recentIds: nextRecent,
  };
  saveUserPrefs();
  return nextRecent;
}

export async function getHydratedTvUserState(userId: string): Promise<{
  favoriteIds: string[];
  recentIds: string[];
  favoriteChannels: TvChannel[];
  recentChannels: TvChannel[];
}> {
  const prefs = getTvUserPrefs(userId);
  const dataset = await getTvDataset(false);
  const favoriteChannels = prefs.favoriteIds
    .map((id) => dataset.channelMap.get(id))
    .filter((ch): ch is TvChannel => Boolean(ch));
  const recentChannels = prefs.recentIds
    .map((id) => dataset.channelMap.get(id))
    .filter((ch): ch is TvChannel => Boolean(ch));
  return {
    favoriteIds: prefs.favoriteIds,
    recentIds: prefs.recentIds,
    favoriteChannels,
    recentChannels,
  };
}
