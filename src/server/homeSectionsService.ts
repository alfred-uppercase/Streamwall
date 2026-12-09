import crypto from 'node:crypto';
import type {
  ContentItemType,
  HomeSectionApiConfig,
  HomeSectionApiTestResult,
  HomeSectionItem,
} from '../shared/types.ts';
import { InFlightCoalescer, TimedLruCache } from './cacheUtils.ts';
import { validatePinoyApiUrl } from './pinoyService.ts';

const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_SECTION_API_ITEMS = 18;

const apiSectionCache = new TimedLruCache<{ items: HomeSectionItem[]; live: boolean }>(64);
const apiSectionInFlight = new InFlightCoalescer();

export function clearHomeSectionApiCache(): void {
  apiSectionCache.clear();
}

export function getHomeSectionApiCacheSize(): number {
  return apiSectionCache.size;
}

export function getByPath(obj: unknown, dotPath: string): unknown {
  if (obj === null || obj === undefined) return undefined;
  const trimmed = dotPath.trim();
  if (!trimmed) return obj;
  const parts = trimmed.split('.').filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (FORBIDDEN_PATH_KEYS.has(part)) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
      continue;
    }
    if (typeof cur === 'object' && cur !== null) {
      if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
      cur = (cur as Record<string, unknown>)[part];
      continue;
    }
    return undefined;
  }
  return cur;
}

export function resolveFieldValue(row: Record<string, unknown>, fieldSpec: string): unknown {
  const candidates = fieldSpec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const key of candidates) {
    const val = getByPath(row, key);
    if (val === undefined || val === null) continue;
    if (typeof val === 'string' && val.trim() === '') continue;
    return val;
  }
  return undefined;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return String(raw).slice(0, maxLen);
  }
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '').trim().slice(0, maxLen);
}

export function sanitizeSectionApiPoster(raw: unknown, baseOrigin: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) {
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
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
  const cleanRel = trimmed.replace(/^\/+/, '');
  if (!cleanRel) return null;
  const cleanBase = baseOrigin.replace(/\/+$/, '');
  return cleanBase ? `${cleanBase}/${cleanRel}` : `/${cleanRel}`;
}

export function resolveHomeSectionEndpointUrl(
  endpointUrl: string,
  siteOrigin: string
): { ok: true; url: string; baseOrigin: string } | { ok: false; error: string } {
  const trimmed = endpointUrl.trim();
  if (!trimmed) {
    return { ok: false, error: "URL d'endpoint API requise." };
  }

  if (/^\/api\/[a-zA-Z0-9/._?&=%+-]+$/.test(trimmed) && !trimmed.startsWith('//')) {
    const cleanOrigin = siteOrigin.trim().replace(/\/+$/, '');
    if (!cleanOrigin) {
      return { ok: false, error: 'Origine du site non configurée.' };
    }
    const check = validatePinoyApiUrl(`${cleanOrigin}${trimmed}`);
    if (!check.ok || !check.url) return { ok: false, error: check.ok ? "URL d'endpoint API requise." : check.error };
    const parsedOrigin = new URL(check.url).origin;
    return { ok: true, url: check.url, baseOrigin: parsedOrigin };
  }

  const check = validatePinoyApiUrl(trimmed);
  if (!check.ok || !check.url) return { ok: false, error: check.ok ? "URL d'endpoint API requise." : check.error };
  const parsedOrigin = new URL(check.url).origin;
  return { ok: true, url: check.url, baseOrigin: parsedOrigin };
}

function inferItemType(
  rawValue: unknown,
  defaultType: ContentItemType
): ContentItemType {
  if (typeof rawValue !== 'string') return defaultType;
  const trimmed = rawValue.trim().toLowerCase();
  if (!trimmed) return defaultType;

  if (trimmed === 'film' || trimmed === 'movie' || trimmed === 'films') return 'film';
  if (trimmed === 'serie' || trimmed === 'series' || trimmed === 'tv' || trimmed === 'tvs') {
    return 'serie';
  }
  if (trimmed === 'anime' || trimmed === 'manga' || trimmed === 'animes') return 'anime';
  if (trimmed === 'pinoy') return 'pinoy';
  if (/^custom:[a-z0-9-]+$/i.test(trimmed)) return trimmed as ContentItemType;

  // Handle URL paths such as "/anime/9517", "/serie/7499", "/film/123", "/pinoy/slug"
  const pathMatch = trimmed.match(/(?:^|\/)(anime|serie|tvs|film|pinoy)(?:\/|$)/);
  if (pathMatch) {
    const seg = pathMatch[1];
    if (seg === 'anime') return 'anime';
    if (seg === 'serie' || seg === 'tvs') return 'serie';
    if (seg === 'film') return 'film';
    if (seg === 'pinoy') return 'pinoy';
  }

  return defaultType;
}

function extractItemsArray(json: unknown, itemsPath: string): unknown[] {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== 'object') return [];
  const specs = itemsPath
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const spec of specs) {
    const candidate = getByPath(json, spec);
    if (Array.isArray(candidate)) return candidate;
  }

  // Fallback checks on standard envelope keys
  for (const fallbackKey of ['items', 'data', 'results']) {
    const candidate = getByPath(json, fallbackKey);
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

function mapRawRowToHomeSectionItem(
  row: unknown,
  cfg: HomeSectionApiConfig,
  baseOrigin: string
): HomeSectionItem | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;

  const rawId = resolveFieldValue(r, cfg.idField);
  const id = cleanText(rawId, 160);
  if (!id) return null;

  const rawTitle = resolveFieldValue(r, cfg.titleField);
  const titre = cleanText(rawTitle, 200);
  if (!titre) return null;

  const rawPoster = resolveFieldValue(r, cfg.posterField);
  const poster = sanitizeSectionApiPoster(rawPoster, baseOrigin);

  const rawType = resolveFieldValue(r, cfg.itemTypeField);
  const item_type = inferItemType(rawType, cfg.defaultItemType);

  const rawQuality = resolveFieldValue(r, cfg.qualityField);
  const qualite = cleanText(rawQuality, 32) || null;

  const rawLang = resolveFieldValue(r, cfg.langField);
  const langue = cleanText(rawLang, 32) || null;

  const rawGenre = resolveFieldValue(r, cfg.genreField);
  const genre = Array.isArray(rawGenre)
    ? rawGenre
        .map((g) => cleanText(g, 40))
        .filter(Boolean)
        .slice(0, 4)
        .join(', ') || null
    : cleanText(rawGenre, 120) || null;

  const rawYear = resolveFieldValue(r, cfg.yearField);
  const anneeNum = rawYear !== undefined && rawYear !== null ? Number(rawYear) : NaN;
  const annee =
    Number.isFinite(anneeNum) && anneeNum > 1900 && anneeNum < 2200
      ? Math.trunc(anneeNum)
      : null;

  const rawSeason = resolveFieldValue(r, cfg.seasonField);
  const saisonNum =
    rawSeason !== undefined && rawSeason !== null && rawSeason !== '' ? Number(rawSeason) : NaN;
  const saison = Number.isFinite(saisonNum) ? Math.trunc(saisonNum) : cleanText(rawSeason, 24) || null;

  const rawTmdb = resolveFieldValue(r, cfg.tmdbIdField);
  const tmdbId = cleanText(rawTmdb, 40) || null;

  const rawEp = resolveFieldValue(r, cfg.episodeField);
  const epNum = rawEp !== undefined && rawEp !== null && rawEp !== '' ? Number(rawEp) : NaN;
  const dernier_episode = Number.isFinite(epNum) && epNum >= 0 ? Math.trunc(epNum) : null;

  const rawTotalEp = resolveFieldValue(r, cfg.totalEpisodesField);
  const totalEpNum =
    rawTotalEp !== undefined && rawTotalEp !== null && rawTotalEp !== ''
      ? Number(rawTotalEp)
      : NaN;
  const total_episodes =
    Number.isFinite(totalEpNum) && totalEpNum >= 0 ? Math.trunc(totalEpNum) : null;

  return {
    id,
    titre,
    poster,
    qualite,
    langue,
    item_type,
    saison,
    genre,
    annee,
    tmdbId,
    dernier_episode,
    total_episodes,
  };
}

function buildConfigDigest(cfg: HomeSectionApiConfig, resolvedUrl: string): string {
  const hash = crypto
    .createHash('sha1')
    .update(JSON.stringify({ ...cfg, resolvedUrl }))
    .digest('hex')
    .slice(0, 16);
  return `hs_api:${hash}`;
}

export async function fetchHomeSectionApiItems(
  apiConfig: HomeSectionApiConfig,
  siteOrigin: string
): Promise<{ items: HomeSectionItem[]; live: boolean }> {
  const resolved = resolveHomeSectionEndpointUrl(apiConfig.endpointUrl, siteOrigin);
  if (!resolved.ok) {
    return { items: [], live: false };
  }

  const maxItems = Math.max(1, Math.min(MAX_SECTION_API_ITEMS, Math.trunc(apiConfig.maxItems || MAX_SECTION_API_ITEMS)));
  const cacheKey = buildConfigDigest(apiConfig, resolved.url);
  const cached = apiSectionCache.get(cacheKey);
  if (cached) return cached;

  return apiSectionInFlight.run(cacheKey, async () => {
    const recheck = apiSectionCache.get(cacheKey);
    if (recheck) return recheck;

    try {
      const res = await fetch(resolved.url, {
        signal: AbortSignal.timeout(9_000),
        headers: {
          Accept: 'application/json',
          'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall)',
        },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as unknown;
      const rawArray = extractItemsArray(json, apiConfig.itemsPath);
      const items: HomeSectionItem[] = [];
      const seenKeys = new Set<string>();

      for (const row of rawArray) {
        if (items.length >= maxItems) break;
        const mapped = mapRawRowToHomeSectionItem(row, apiConfig, resolved.baseOrigin);
        if (!mapped) continue;
        const dedupKey = `${mapped.item_type}:${mapped.id}:${mapped.saison ?? ''}`;
        if (seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        items.push(mapped);
      }

      if (items.length > 0) {
        return apiSectionCache.set(cacheKey, { items, live: true }, 90_000, 450_000);
      }
      return { items: [], live: true };
    } catch {
      const stale = apiSectionCache.getStale(cacheKey);
      return stale ?? { items: [], live: false };
    }
  });
}

export async function testHomeSectionApiConfig(
  apiConfig: HomeSectionApiConfig,
  siteOrigin: string
): Promise<HomeSectionApiTestResult> {
  const resolved = resolveHomeSectionEndpointUrl(apiConfig.endpointUrl, siteOrigin);
  if (!resolved.ok) {
    return {
      ok: false,
      statusCode: 0,
      count: 0,
      totalRaw: 0,
      items: [],
      message: resolved.error,
    };
  }

  const maxItems = Math.max(1, Math.min(MAX_SECTION_API_ITEMS, Math.trunc(apiConfig.maxItems || MAX_SECTION_API_ITEMS)));

  try {
    const res = await fetch(resolved.url, {
      signal: AbortSignal.timeout(9_000),
      headers: {
        Accept: 'application/json',
        'user-agent': 'Mozilla/5.0 (Tapenaka StreamWall)',
      },
    });

    if (!res.ok) {
      return {
        ok: false,
        statusCode: res.status,
        count: 0,
        totalRaw: 0,
        items: [],
        endpointResolved: resolved.url,
        message: `L'endpoint a répondu HTTP ${res.status}.`,
      };
    }

    const json = (await res.json()) as unknown;
    const rawArray = extractItemsArray(json, apiConfig.itemsPath);
    const items: HomeSectionItem[] = [];
    const seenKeys = new Set<string>();

    for (const row of rawArray) {
      if (items.length >= maxItems) break;
      const mapped = mapRawRowToHomeSectionItem(row, apiConfig, resolved.baseOrigin);
      if (!mapped) continue;
      const dedupKey = `${mapped.item_type}:${mapped.id}:${mapped.saison ?? ''}`;
      if (seenKeys.has(dedupKey)) continue;
      seenKeys.add(dedupKey);
      items.push(mapped);
    }

    if (rawArray.length === 0) {
      return {
        ok: false,
        statusCode: res.status,
        count: 0,
        totalRaw: 0,
        items: [],
        endpointResolved: resolved.url,
        message: `Aucun tableau trouvé sous « ${apiConfig.itemsPath || 'racine'} ».`,
      };
    }

    if (items.length === 0) {
      return {
        ok: false,
        statusCode: res.status,
        count: 0,
        totalRaw: rawArray.length,
        items: [],
        endpointResolved: resolved.url,
        message: `${rawArray.length} entrées reçues, mais aucun élément mappé (vérifiez ID et Titre).`,
      };
    }

    return {
      ok: true,
      statusCode: res.status,
      count: items.length,
      totalRaw: rawArray.length,
      items,
      endpointResolved: resolved.url,
      message: `${items.length} titre(s) mappés sur ${rawArray.length} reçus.`,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: 0,
      count: 0,
      totalRaw: 0,
      items: [],
      endpointResolved: resolved.url,
      message: err instanceof Error ? `Erreur réseau : ${err.message}` : "Impossible de joindre l'API.",
    };
  }
}
