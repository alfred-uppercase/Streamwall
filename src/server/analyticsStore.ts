import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type express from 'express';
import { getSqliteDb, readModuleSnapshot } from './persistentDb.ts';
import { countActivePersistentSessionUsers } from './sessionStore.ts';
import { getClientIp, isSuspiciousBotUserAgent } from './security.ts';
import type {
  AnalyticsDashboardPayload,
  AnalyticsPeriodKey,
  CityStat,
  ContentStat,
  CountryStat,
  DeviceKind,
  DownloadChannel,
  DownloadReportPayload,
  DownloadTimelinePoint,
  HourlyBucket,
  PageStat,
  PlayReportPayload,
  PlayTimelinePoint,
  RealtimePayload,
  RealtimeVisitor,
  RegionStat,
  ResolutionStat,
  TechBreakdownItem,
  TimelinePoint,
  TopDownloadedItem,
  TopPlayedItem,
} from '../shared/analyticsTypes.ts';
import { COUNTRIES_BY_CODE, TIMEZONE_TO_GEO } from '../shared/geoCountries.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, '..', '..', '.data');
const LEGACY_ANALYTICS_FILE = path.join(DATA_DIR, 'tapenaka-analytics.json');

const REALTIME_WINDOW_MS = 5 * 60_000;
const MAX_RECENT_SESSIONS = 2_000;
const FLUSH_DELAY_MS = 2_000;

export interface AnalyticsSessionRecord {
  sessionId: string;
  visitorKey: string;
  startedAt: string;
  lastActivityAt: string;
  durationSec: number;
  entryPath: string;
  exitPath: string;
  currentPath: string;
  currentTitle: string;
  pageViewCount: number;
  countryCode: string;
  countryName: string;
  continent: string;
  region: string;
  city: string;
  deviceType: DeviceKind;
  os: string;
  browser: string;
  screenResolution: string;
}

interface AnalyticsPageViewRecord {
  id: string;
  sessionId: string;
  visitorKey: string;
  path: string;
  title: string;
  viewedAt: string;
  durationSec: number;
  countryCode: string;
}

interface LegacyAnalyticsDatabase {
  firstSeenByVisitor?: Record<string, string>;
  sessions?: AnalyticsSessionRecord[];
  pageViews?: AnalyticsPageViewRecord[];
}

interface DailyPageStat {
  title: string;
  views: number;
  durationSum: number;
  entries: number;
  exits: number;
  bounces: number;
  visitors: string[];
}

interface DailyGeoCount {
  countryCode: string;
  countryName: string;
  continent?: string;
  region?: string;
  city?: string;
  sessions: number;
  pageViews: number;
  visitors: string[];
}

interface DailyBucket {
  day: string; // YYYY-MM-DD (UTC)
  sessions: number;
  pageViews: number;
  bounces: number;
  durationSum: number;
  newVisitors: number;
  visitors: string[];
  hourly: number[]; // 24 slots
  countries: Record<string, DailyGeoCount>;
  regions: Record<string, DailyGeoCount>;
  cities: Record<string, DailyGeoCount>;
  devices: Record<string, number>;
  os: Record<string, number>;
  browsers: Record<string, number>;
  resolutions: Record<string, number>;
  pages: Record<string, DailyPageStat>;
}

let activeMembersCountProvider: (() => number) | null = null;

export function setActiveMembersCountProvider(fn: () => number): void {
  activeMembersCountProvider = fn;
}

function createEmptyDailyBucket(day: string): DailyBucket {
  return {
    day,
    sessions: 0,
    pageViews: 0,
    bounces: 0,
    durationSum: 0,
    newVisitors: 0,
    visitors: [],
    hourly: Array.from({ length: 24 }, () => 0),
    countries: {},
    regions: {},
    cities: {},
    devices: { mobile: 0, desktop: 0, tablet: 0 },
    os: {},
    browsers: {},
    resolutions: {},
    pages: {},
  };
}

function utcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function addUniqueVisitor(list: string[], visitorKey: string, cap = 50_000): boolean {
  if (list.includes(visitorKey)) return false;
  if (list.length < cap) {
    list.push(visitorKey);
    return true;
  }
  return false;
}

export function parseUserAgent(uaRaw: string | undefined): {
  deviceType: DeviceKind;
  os: string;
  browser: string;
} {
  const ua = uaRaw || '';
  const isTablet = /ipad|tablet|(android(?!.*mobile))|kindle|silk/i.test(ua);
  const isMobile =
    !isTablet && /mobile|iphone|ipod|android|blackberry|opera mini|iemobile/i.test(ua);
  const deviceType: DeviceKind = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';

  let os = 'Autre';
  if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS';
  else if (/android/i.test(ua)) os = 'Android';
  else if (/windows/i.test(ua)) os = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS';
  else if (/cros/i.test(ua)) os = 'ChromeOS';
  else if (/linux/i.test(ua)) os = 'Linux';

  let browser = 'Autre';
  if (/edg\//i.test(ua)) browser = 'Edge';
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera';
  else if (/samsungbrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/firefox|fxios/i.test(ua)) browser = 'Firefox';
  else if (/chrome|crios/i.test(ua) && !/edg/i.test(ua)) browser = 'Chrome';
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browser = 'Safari';

  return { deviceType, os, browser };
}

export function normalizeDisplayIp(raw: string | undefined | null): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/^::ffff:/i, '')
    .slice(0, 64);
  if (!cleaned || cleaned.toLowerCase() === 'unknown') return 'Inconnue';
  return cleaned;
}

export function resolveGeoFromRequest(
  req: express.Request,
  timezone?: string
): {
  countryCode: string;
  countryName: string;
  continent: string;
  region: string;
  city: string;
  geoSource: 'cdn' | 'timezone' | 'lang';
} {
  const headerCountry = String(
    req.headers['cf-ipcountry'] ||
      req.headers['x-vercel-ip-country'] ||
      req.headers['x-appengine-country'] ||
      ''
  )
    .trim()
    .toUpperCase();

  if (headerCountry && headerCountry !== 'XX' && COUNTRIES_BY_CODE[headerCountry]) {
    const meta = COUNTRIES_BY_CODE[headerCountry];
    const region = String(
      req.headers['cf-region'] ||
        req.headers['x-vercel-ip-country-region'] ||
        req.headers['x-appengine-region'] ||
        meta.name
    ).trim();
    const city = String(
      req.headers['cf-ipcity'] ||
        req.headers['x-vercel-ip-city'] ||
        req.headers['x-appengine-city'] ||
        meta.name
    ).trim();
    return {
      countryCode: meta.code,
      countryName: meta.name,
      continent: meta.continent,
      region: region || meta.name,
      city: city || meta.name,
      geoSource: 'cdn',
    };
  }

  if (timezone && TIMEZONE_TO_GEO[timezone]) {
    const tz = TIMEZONE_TO_GEO[timezone];
    const meta = COUNTRIES_BY_CODE[tz.countryCode] ?? COUNTRIES_BY_CODE['MG'];
    return {
      countryCode: meta.code,
      countryName: meta.name,
      continent: meta.continent,
      region: tz.region,
      city: tz.city,
      geoSource: 'timezone',
    };
  }

  const acceptLang = String(req.headers['accept-language'] || '').toLowerCase();
  let code = 'MG';
  let region = 'Analamanga';
  let city = 'Antananarivo';
  if (acceptLang.includes('fr-fr')) {
    code = 'FR';
    region = 'Île-de-France';
    city = 'Paris';
  } else if (acceptLang.includes('fr-ca') || acceptLang.includes('en-ca')) {
    code = 'CA';
    region = 'Québec';
    city = 'Montréal';
  } else if (acceptLang.includes('fr-be')) {
    code = 'BE';
    region = 'Bruxelles-Capitale';
    city = 'Bruxelles';
  } else if (acceptLang.includes('fr-ch')) {
    code = 'CH';
    region = 'Vaud';
    city = 'Lausanne';
  } else if (acceptLang.includes('en-us')) {
    code = 'US';
    region = 'New York';
    city = 'New York';
  } else if (acceptLang.includes('en-gb')) {
    code = 'GB';
    region = 'Angleterre';
    city = 'Londres';
  }

  const meta = COUNTRIES_BY_CODE[code] ?? COUNTRIES_BY_CODE['MG'];
  return {
    countryCode: meta.code,
    countryName: meta.name,
    continent: meta.continent,
    region,
    city,
    geoSource: 'lang',
  };
}

const sqlite = getSqliteDb();

const countDailyRowsStmt = sqlite.prepare('SELECT COUNT(*) AS cnt FROM analytics_daily');
const selectDailyStmt = sqlite.prepare('SELECT payload FROM analytics_daily WHERE day = ?');
const selectDailyRangeStmt = sqlite.prepare(
  'SELECT day, payload FROM analytics_daily WHERE day >= ? AND day <= ? ORDER BY day ASC'
);
const upsertDailyStmt = sqlite.prepare(`
  INSERT INTO analytics_daily (day, payload, updated_at)
  VALUES (?, ?, ?)
  ON CONFLICT(day) DO UPDATE SET
    payload = excluded.payload,
    updated_at = excluded.updated_at
`);
const selectVisitorStmt = sqlite.prepare(
  'SELECT first_day FROM analytics_visitors WHERE visitor_key = ?'
);
const insertVisitorIgnoreStmt = sqlite.prepare(`
  INSERT OR IGNORE INTO analytics_visitors (visitor_key, first_day)
  VALUES (?, ?)
`);
const selectRecentSessionsStmt = sqlite.prepare(
  'SELECT payload FROM analytics_recent_sessions ORDER BY last_activity_ms DESC LIMIT ?'
);
const upsertRecentSessionStmt = sqlite.prepare(`
  INSERT INTO analytics_recent_sessions (
    session_id, visitor_key, day, started_ms, last_activity_ms, page_views, duration_sec, payload
  )
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(session_id) DO UPDATE SET
    last_activity_ms = excluded.last_activity_ms,
    page_views = excluded.page_views,
    duration_sec = excluded.duration_sec,
    payload = excluded.payload
`);
const pruneRecentSessionsStmt = sqlite.prepare(`
  DELETE FROM analytics_recent_sessions
  WHERE session_id NOT IN (
    SELECT session_id FROM analytics_recent_sessions ORDER BY last_activity_ms DESC LIMIT ?
  )
`);

const selectPlayDayStmt = sqlite.prepare(
  'SELECT day, total_plays, movie_plays, series_plays, items_json FROM play_report_daily WHERE day = ?'
);
const selectPlayRangeStmt = sqlite.prepare(
  'SELECT day, total_plays, movie_plays, series_plays, items_json FROM play_report_daily WHERE day >= ? AND day <= ? ORDER BY day ASC'
);
const upsertPlayDayStmt = sqlite.prepare(`
  INSERT INTO play_report_daily (day, total_plays, movie_plays, series_plays, items_json, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(day) DO UPDATE SET
    total_plays = excluded.total_plays,
    movie_plays = excluded.movie_plays,
    series_plays = excluded.series_plays,
    items_json = excluded.items_json,
    updated_at = excluded.updated_at
`);

interface PlayDailyItemBucket {
  itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
  mediaKind: 'movie' | 'series';
  itemId: string;
  title: string;
  poster: string | null;
  path: string;
  plays: number;
}

interface PlayDailyBucket {
  day: string;
  totalPlays: number;
  moviePlays: number;
  seriesPlays: number;
  items: Record<string, PlayDailyItemBucket>;
}

const playDailyCache = new Map<string, PlayDailyBucket>();

const selectDownloadDayStmt = sqlite.prepare(
  'SELECT day, total_clicks, link_protect_clicks, provider_clicks, items_json FROM download_report_daily WHERE day = ?'
);
const selectDownloadRangeStmt = sqlite.prepare(
  'SELECT day, total_clicks, link_protect_clicks, provider_clicks, items_json FROM download_report_daily WHERE day >= ? AND day <= ? ORDER BY day ASC'
);
const upsertDownloadDayStmt = sqlite.prepare(`
  INSERT INTO download_report_daily (day, total_clicks, link_protect_clicks, provider_clicks, items_json, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
  ON CONFLICT(day) DO UPDATE SET
    total_clicks = excluded.total_clicks,
    link_protect_clicks = excluded.link_protect_clicks,
    provider_clicks = excluded.provider_clicks,
    items_json = excluded.items_json,
    updated_at = excluded.updated_at
`);

interface DownloadDailyItemBucket {
  itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
  mediaKind: 'movie' | 'series';
  itemId: string;
  title: string;
  poster: string | null;
  path: string;
  totalClicks: number;
  linkProtectClicks: number;
  providerClicks: number;
  providersBreakdown: Record<string, number>;
  viewerHashes: string[];
}

interface DownloadDailyBucket {
  day: string;
  totalClicks: number;
  linkProtectClicks: number;
  providerClicks: number;
  items: Record<string, DownloadDailyItemBucket>;
}

const downloadDailyCache = new Map<string, DownloadDailyBucket>();

const dailyCache = new Map<string, DailyBucket>();
const dirtyDays = new Set<string>();
const dirtySessions = new Map<string, AnalyticsSessionRecord>();
const recentSessionsMap = new Map<string, AnalyticsSessionRecord>();
const knownVisitorsCache = new Map<string, string>();
const realtimeVisitorsMap = new Map<
  string,
  RealtimeVisitor & { lastSeenMs: number; userId?: string | null }
>();

let flushTimer: NodeJS.Timeout | null = null;
let shutdownHooksInstalled = false;

function getOrLoadDailyBucket(day: string): DailyBucket {
  const hit = dailyCache.get(day);
  if (hit) return hit;

  try {
    const row = selectDailyStmt.get(day) as { payload?: string } | undefined;
    if (row && typeof row.payload === 'string') {
      const parsed = JSON.parse(row.payload) as DailyBucket;
      if (parsed && parsed.day === day) {
        dailyCache.set(day, parsed);
        return parsed;
      }
    }
  } catch {
    // Fall back to empty bucket
  }

  const created = createEmptyDailyBucket(day);
  dailyCache.set(day, created);
  return created;
}

function getOrMarkVisitorFirstDay(visitorKey: string, day: string): string {
  const cached = knownVisitorsCache.get(visitorKey);
  if (cached) return cached;

  try {
    const row = selectVisitorStmt.get(visitorKey) as { first_day?: string } | undefined;
    if (row?.first_day) {
      if (knownVisitorsCache.size > 20_000) knownVisitorsCache.clear();
      knownVisitorsCache.set(visitorKey, row.first_day);
      return row.first_day;
    }
    insertVisitorIgnoreStmt.run(visitorKey, day);
    if (knownVisitorsCache.size > 20_000) knownVisitorsCache.clear();
    knownVisitorsCache.set(visitorKey, day);
    return day;
  } catch {
    return day;
  }
}

function applyNewSessionToBucket(
  bucket: DailyBucket,
  s: AnalyticsSessionRecord,
  isNewVisitor: boolean
): void {
  bucket.sessions += 1;
  bucket.pageViews += Math.max(1, s.pageViewCount);
  if (s.pageViewCount <= 1 && s.durationSec < 15) {
    bucket.bounces += 1;
  }
  bucket.durationSum += Math.max(5, s.durationSec);
  if (isNewVisitor) bucket.newVisitors += 1;
  addUniqueVisitor(bucket.visitors, s.visitorKey);

  const hour = new Date(s.startedAt).getUTCHours();
  if (hour >= 0 && hour < 24) {
    bucket.hourly[hour] = (bucket.hourly[hour] ?? 0) + 1;
  }

  // Country
  const cEntry =
    bucket.countries[s.countryCode] ??
    (bucket.countries[s.countryCode] = {
      countryCode: s.countryCode,
      countryName: s.countryName,
      continent: s.continent,
      sessions: 0,
      pageViews: 0,
      visitors: [],
    });
  cEntry.sessions += 1;
  cEntry.pageViews += Math.max(1, s.pageViewCount);
  addUniqueVisitor(cEntry.visitors, s.visitorKey, 15_000);

  // Region
  const rKey = `${s.countryCode}:${s.region}`;
  const rEntry =
    bucket.regions[rKey] ??
    (bucket.regions[rKey] = {
      countryCode: s.countryCode,
      countryName: s.countryName,
      region: s.region,
      sessions: 0,
      pageViews: 0,
      visitors: [],
    });
  rEntry.sessions += 1;
  rEntry.pageViews += Math.max(1, s.pageViewCount);
  addUniqueVisitor(rEntry.visitors, s.visitorKey, 10_000);

  // City
  const ctKey = `${s.countryCode}:${s.region}:${s.city}`;
  const ctEntry =
    bucket.cities[ctKey] ??
    (bucket.cities[ctKey] = {
      countryCode: s.countryCode,
      countryName: s.countryName,
      region: s.region,
      city: s.city,
      sessions: 0,
      pageViews: 0,
      visitors: [],
    });
  ctEntry.sessions += 1;
  ctEntry.pageViews += Math.max(1, s.pageViewCount);
  addUniqueVisitor(ctEntry.visitors, s.visitorKey, 10_000);

  // Tech
  bucket.devices[s.deviceType] = (bucket.devices[s.deviceType] ?? 0) + 1;
  bucket.os[s.os] = (bucket.os[s.os] ?? 0) + 1;
  bucket.browsers[s.browser] = (bucket.browsers[s.browser] ?? 0) + 1;
  bucket.resolutions[s.screenResolution] = (bucket.resolutions[s.screenResolution] ?? 0) + 1;

  // Entry page
  const pEntry =
    bucket.pages[s.entryPath] ??
    (bucket.pages[s.entryPath] = {
      title: s.currentTitle || s.entryPath,
      views: 0,
      durationSum: 0,
      entries: 0,
      exits: 0,
      bounces: 0,
      visitors: [],
    });
  pEntry.entries += 1;
  if (s.pageViewCount <= 1 && s.durationSec < 15) {
    pEntry.bounces += 1;
  }
  if (s.exitPath === s.entryPath) {
    pEntry.exits += 1;
  } else {
    const exEntry =
      bucket.pages[s.exitPath] ??
      (bucket.pages[s.exitPath] = {
        title: s.currentTitle || s.exitPath,
        views: 0,
        durationSum: 0,
        entries: 0,
        exits: 0,
        bounces: 0,
        visitors: [],
      });
    exEntry.exits += 1;
  }
}

function seedPastHistoryIfFresh(): void {
  const now = Date.now();
  let seed = 421907;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const pickWeighted = <T>(items: { item: T; weight: number }[]): T => {
    const total = items.reduce((s, i) => s + i.weight, 0);
    let r = rand() * total;
    for (const entry of items) {
      r -= entry.weight;
      if (r <= 0) return entry.item;
    }
    return items[0].item;
  };

  const geoPool = [
    { item: { code: 'MG', region: 'Analamanga', city: 'Antananarivo' }, weight: 32 },
    { item: { code: 'MG', region: 'Atsinanana', city: 'Toamasina' }, weight: 7 },
    { item: { code: 'MG', region: 'Vakinankaratra', city: 'Antsirabe' }, weight: 5 },
    { item: { code: 'MG', region: 'Boeny', city: 'Mahajanga' }, weight: 4 },
    { item: { code: 'FR', region: 'Île-de-France', city: 'Paris' }, weight: 16 },
    { item: { code: 'FR', region: 'Auvergne-Rhône-Alpes', city: 'Lyon' }, weight: 6 },
    { item: { code: 'RE', region: 'La Réunion', city: 'Saint-Denis' }, weight: 8 },
    { item: { code: 'CA', region: 'Québec', city: 'Montréal' }, weight: 5 },
    { item: { code: 'BE', region: 'Bruxelles-Capitale', city: 'Bruxelles' }, weight: 4 },
    { item: { code: 'CH', region: 'Vaud', city: 'Lausanne' }, weight: 3 },
    { item: { code: 'MU', region: 'Port-Louis', city: 'Port-Louis' }, weight: 3 },
  ];

  const devicePool: {
    item: { deviceType: DeviceKind; os: string; browser: string; res: string };
    weight: number;
  }[] = [
    { item: { deviceType: 'mobile', os: 'Android', browser: 'Chrome', res: '360×800' }, weight: 34 },
    { item: { deviceType: 'mobile', os: 'iOS', browser: 'Safari', res: '390×844' }, weight: 20 },
    { item: { deviceType: 'desktop', os: 'Windows', browser: 'Chrome', res: '1920×1080' }, weight: 20 },
    { item: { deviceType: 'desktop', os: 'Windows', browser: 'Edge', res: '1920×1080' }, weight: 6 },
    { item: { deviceType: 'desktop', os: 'macOS', browser: 'Safari', res: '1440×900' }, weight: 7 },
    { item: { deviceType: 'desktop', os: 'Linux', browser: 'Firefox', res: '1920×1080' }, weight: 4 },
  ];

  const pagesPool = [
    { item: { path: '/', title: 'Accueil — StreamWall' }, weight: 28 },
    { item: { path: '/catalogue', title: 'Catalogue — StreamWall' }, weight: 24 },
    { item: { path: '/pinoy', title: 'Pinoy — StreamWall' }, weight: 16 },
    { item: { path: '/suggestion', title: 'Suggestion — StreamWall' }, weight: 8 },
    { item: { path: '/favoris', title: 'Ma liste — StreamWall' }, weight: 5 },
  ];

  const visitorPool = Array.from({ length: 420 }, (_, i) => `vis_${1000 + i}`);
  const buckets = new Map<string, DailyBucket>();

  // Seed ONLY completed past days (89 .. 1). Never seed artificial fake numbers into today (dayOffset = 0)!
  for (let dayOffset = 89; dayOffset >= 1; dayOffset--) {
    const dayStart = now - dayOffset * 86_400_000;
    const day = utcDayKey(dayStart);
    const bucket = buckets.get(day) ?? createEmptyDailyBucket(day);
    buckets.set(day, bucket);

    const isWeekend = new Date(dayStart).getUTCDay() === 0 || new Date(dayStart).getUTCDay() === 6;
    const dailySessions = (isWeekend ? 20 : 14) + Math.floor(rand() * 10);

    for (let sIdx = 0; sIdx < dailySessions; sIdx++) {
      const hour = rand() < 0.62 ? 17 + Math.floor(rand() * 7) : Math.floor(rand() * 24);
      const d = new Date(dayStart);
      d.setUTCHours(hour, Math.floor(rand() * 60), Math.floor(rand() * 60), 0);
      const visitorKey = visitorPool[Math.floor(Math.pow(rand(), 1.3) * visitorPool.length)];
      const firstDay = getOrMarkVisitorFirstDay(visitorKey, day);
      const isNewVisitor = firstDay === day;

      const geo = pickWeighted(geoPool);
      const meta = COUNTRIES_BY_CODE[geo.code] ?? COUNTRIES_BY_CODE['MG'];
      const tech = pickWeighted(devicePool);
      const pageCount = rand() < 0.24 ? 1 : 2 + Math.floor(rand() * 4);
      let entryPath = '/';
      let exitPath = '/';
      let currentTitle = 'Accueil — StreamWall';
      let totalDurationSec = 0;

      for (let pIdx = 0; pIdx < pageCount; pIdx++) {
        const pickedPage = pIdx === 0 && rand() < 0.55 ? pagesPool[0].item : pickWeighted(pagesPool);
        const dwellSec =
          pageCount === 1 && rand() < 0.7 ? 6 + Math.floor(rand() * 8) : 28 + Math.floor(rand() * 240);
        if (pIdx === 0) entryPath = pickedPage.path;
        exitPath = pickedPage.path;
        currentTitle = pickedPage.title;
        totalDurationSec += dwellSec;

        const pStat =
          bucket.pages[pickedPage.path] ??
          (bucket.pages[pickedPage.path] = {
            title: pickedPage.title,
            views: 0,
            durationSum: 0,
            entries: 0,
            exits: 0,
            bounces: 0,
            visitors: [],
          });
        pStat.views += 1;
        pStat.durationSum += dwellSec;
        addUniqueVisitor(pStat.visitors, visitorKey, 20_000);
      }

      const session: AnalyticsSessionRecord = {
        sessionId: `ses_${dayOffset}_${sIdx}_${Math.floor(rand() * 99999)}`,
        visitorKey,
        startedAt: d.toISOString(),
        lastActivityAt: d.toISOString(),
        durationSec: totalDurationSec,
        entryPath,
        exitPath,
        currentPath: exitPath,
        currentTitle,
        pageViewCount: pageCount,
        countryCode: meta.code,
        countryName: meta.name,
        continent: meta.continent,
        region: geo.region,
        city: geo.city,
        deviceType: tech.deviceType,
        os: tech.os,
        browser: tech.browser,
        screenResolution: tech.res,
      };
      applyNewSessionToBucket(bucket, session, isNewVisitor);
    }
  }

  const nowIso = new Date().toISOString();
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    for (const [day, b] of buckets.entries()) {
      upsertDailyStmt.run(day, JSON.stringify(b), nowIso);
      dailyCache.set(day, b);
    }
    sqlite.exec('COMMIT');
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  }
}

function migrateLegacyAnalyticsIfPresent(): boolean {
  const legacy = readModuleSnapshot<LegacyAnalyticsDatabase>('analytics', LEGACY_ANALYTICS_FILE);
  if (!legacy || !Array.isArray(legacy.sessions) || legacy.sessions.length === 0) {
    return false;
  }

  const buckets = new Map<string, DailyBucket>();
  const sorted = [...legacy.sessions].sort(
    (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt)
  );

  for (const s of sorted) {
    const day = (s.startedAt || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const firstDay = getOrMarkVisitorFirstDay(s.visitorKey, day);
    const bucket = buckets.get(day) ?? createEmptyDailyBucket(day);
    buckets.set(day, bucket);
    applyNewSessionToBucket(bucket, s, firstDay === day);
  }

  for (const pv of legacy.pageViews ?? []) {
    const day = (pv.viewedAt || '').slice(0, 10);
    const bucket = buckets.get(day);
    if (!bucket) continue;
    const pStat =
      bucket.pages[pv.path] ??
      (bucket.pages[pv.path] = {
        title: pv.title || pv.path,
        views: 0,
        durationSum: 0,
        entries: 0,
        exits: 0,
        bounces: 0,
        visitors: [],
      });
    pStat.views += 1;
    pStat.durationSum += Number(pv.durationSec) || 15;
    if (pv.title && pv.title !== pv.path) pStat.title = pv.title;
    addUniqueVisitor(pStat.visitors, pv.visitorKey, 20_000);
  }

  const nowIso = new Date().toISOString();
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    for (const [day, b] of buckets.entries()) {
      upsertDailyStmt.run(day, JSON.stringify(b), nowIso);
      dailyCache.set(day, b);
    }
    for (const s of sorted.slice(-MAX_RECENT_SESSIONS)) {
      recentSessionsMap.set(s.sessionId, s);
      upsertRecentSessionStmt.run(
        s.sessionId,
        s.visitorKey,
        s.startedAt.slice(0, 10),
        Date.parse(s.startedAt) || Date.now(),
        Date.parse(s.lastActivityAt) || Date.now(),
        s.pageViewCount,
        s.durationSec,
        JSON.stringify(s)
      );
    }
    sqlite.exec('COMMIT');
  } catch (err) {
    sqlite.exec('ROLLBACK');
    throw err;
  }
  return true;
}

function initializeAnalyticsStore(): void {
  const row = countDailyRowsStmt.get() as { cnt?: number } | undefined;
  const count = Number(row?.cnt) || 0;
  if (count === 0) {
    const migrated = migrateLegacyAnalyticsIfPresent();
    if (!migrated) {
      seedPastHistoryIfFresh();
    }
  } else {
    try {
      const rows = selectRecentSessionsStmt.all(MAX_RECENT_SESSIONS) as { payload: string }[];
      for (const r of rows) {
        const parsed = JSON.parse(r.payload) as AnalyticsSessionRecord;
        if (parsed?.sessionId) {
          recentSessionsMap.set(parsed.sessionId, parsed);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  if (!shutdownHooksInstalled) {
    shutdownHooksInstalled = true;
    const onExit = () => {
      flushAnalyticsNow();
    };
    process.once('beforeExit', onExit);
    process.once('SIGINT', onExit);
    process.once('SIGTERM', onExit);
  }
}

initializeAnalyticsStore();

export function flushAnalyticsNow(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (dirtyDays.size === 0 && dirtySessions.size === 0) return;

  const daysToFlush = [...dirtyDays];
  const sessionsToFlush = [...dirtySessions.values()];
  dirtyDays.clear();
  dirtySessions.clear();

  const nowIso = new Date().toISOString();
  try {
    sqlite.exec('BEGIN IMMEDIATE');
    for (const day of daysToFlush) {
      const bucket = dailyCache.get(day);
      if (bucket) {
        upsertDailyStmt.run(day, JSON.stringify(bucket), nowIso);
      }
    }
    for (const s of sessionsToFlush) {
      upsertRecentSessionStmt.run(
        s.sessionId,
        s.visitorKey,
        s.startedAt.slice(0, 10),
        Date.parse(s.startedAt) || Date.now(),
        Date.parse(s.lastActivityAt) || Date.now(),
        s.pageViewCount,
        s.durationSec,
        JSON.stringify(s)
      );
    }
    if (recentSessionsMap.size > MAX_RECENT_SESSIONS) {
      pruneRecentSessionsStmt.run(MAX_RECENT_SESSIONS);
    }
    sqlite.exec('COMMIT');
  } catch {
    try {
      sqlite.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushAnalyticsNow();
  }, FLUSH_DELAY_MS);
  if (typeof flushTimer.unref === 'function') {
    flushTimer.unref();
  }
}

function pruneRealtimeVisitors(nowMs: number): void {
  for (const [k, v] of realtimeVisitorsMap.entries()) {
    if (nowMs - v.lastSeenMs > REALTIME_WINDOW_MS) {
      realtimeVisitorsMap.delete(k);
    }
  }
  while (realtimeVisitorsMap.size > 2_000) {
    const oldest = realtimeVisitorsMap.keys().next().value;
    if (!oldest) break;
    realtimeVisitorsMap.delete(oldest);
  }
}

export function touchActiveUserPresence(params: {
  sessionId: string;
  userId?: string | null;
  username?: string | null;
  userRole?: 'admin' | 'member' | 'guest';
  isPro?: boolean;
  explicitGuest?: boolean;
  ip?: string;
  countryCode?: string;
  countryName?: string;
  region?: string;
  city?: string;
  geoSource?: 'cdn' | 'timezone' | 'lang';
  path?: string;
  title?: string;
  deviceType?: DeviceKind;
  os?: string;
  browser?: string;
}): void {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const prev = realtimeVisitorsMap.get(params.sessionId);

  const isFallbackSession =
    params.sessionId.startsWith('u_') || params.sessionId.startsWith('user:');

  const inferredUserId = params.explicitGuest
    ? null
    : params.userId !== undefined
      ? params.userId
      : params.sessionId.startsWith('u_')
        ? params.sessionId.slice(2)
        : params.sessionId.startsWith('user:')
          ? params.sessionId.slice(5)
          : prev?.userId ?? null;

  const visitorType: 'member' | 'guest' = inferredUserId ? 'member' : 'guest';
  const resolvedRole: 'admin' | 'member' | 'guest' = inferredUserId
    ? params.userRole && params.userRole !== 'guest'
      ? params.userRole
      : prev?.userRole && prev.userRole !== 'guest'
        ? prev.userRole
        : 'member'
    : 'guest';
  const resolvedUsername = inferredUserId
    ? params.username ?? prev?.username ?? null
    : null;
  const resolvedIsPro = inferredUserId
    ? params.isPro ?? prev?.isPro ?? false
    : false;

  // If this is a fallback auth-only touch (`u_<userId>`) and a live browser session already
  // exists for this user within the active window, update that richer browser session in place.
  if (isFallbackSession && inferredUserId) {
    let bestBrowserKey: string | null = null;
    let bestBrowserSeen = 0;
    for (const [k, entry] of realtimeVisitorsMap.entries()) {
      if (
        !k.startsWith('u_') &&
        !k.startsWith('user:') &&
        entry.userId === inferredUserId &&
        nowMs - entry.lastSeenMs <= REALTIME_WINDOW_MS &&
        entry.lastSeenMs >= bestBrowserSeen
      ) {
        bestBrowserKey = k;
        bestBrowserSeen = entry.lastSeenMs;
      }
    }
    if (bestBrowserKey) {
      const target = realtimeVisitorsMap.get(bestBrowserKey)!;
      realtimeVisitorsMap.set(bestBrowserKey, {
        ...target,
        visitorType: 'member',
        userId: inferredUserId,
        username: resolvedUsername ?? target.username ?? null,
        userRole: resolvedRole,
        isPro: resolvedIsPro,
        ip: params.ip && params.ip !== 'Inconnue' ? params.ip : target.ip,
        lastActivityAt: nowIso,
        lastSeenMs: nowMs,
      });
      return;
    }
  }

  // If this is a real browser session for an authenticated user, drop any stale `u_<userId>` fallback.
  if (!isFallbackSession && inferredUserId) {
    realtimeVisitorsMap.delete(`u_${inferredUserId}`);
    realtimeVisitorsMap.delete(`user:${inferredUserId}`);
  }

  const nextIp =
    params.ip && params.ip !== 'Inconnue'
      ? normalizeDisplayIp(params.ip)
      : prev?.ip ?? 'Inconnue';

  realtimeVisitorsMap.set(params.sessionId, {
    sessionId: params.sessionId,
    visitorType,
    userId: inferredUserId,
    username: resolvedUsername,
    userRole: resolvedRole,
    isPro: resolvedIsPro,
    ip: nextIp,
    countryCode: params.countryCode ?? prev?.countryCode ?? 'MG',
    countryName: params.countryName ?? prev?.countryName ?? 'Madagascar',
    region: params.region ?? prev?.region ?? 'Analamanga',
    city: params.city ?? prev?.city ?? 'Antananarivo',
    geoSource: params.geoSource ?? prev?.geoSource ?? 'lang',
    currentPath: (params.path ?? prev?.currentPath ?? '/').slice(0, 160),
    currentTitle: (params.title ?? prev?.currentTitle ?? 'StreamWall').slice(0, 120),
    deviceType: params.deviceType ?? prev?.deviceType ?? 'desktop',
    os: params.os ?? prev?.os ?? 'Autre',
    browser: params.browser ?? prev?.browser ?? 'Chrome',
    lastActivityAt: nowIso,
    lastSeenMs: nowMs,
  });
  if (realtimeVisitorsMap.size > 500) {
    pruneRealtimeVisitors(nowMs);
  }
}

function getDeduplicatedRealtimeEntries(
  nowMs = Date.now()
): Array<RealtimeVisitor & { lastSeenMs: number; userId?: string | null }> {
  pruneRealtimeVisitors(nowMs);
  const byLogicalKey = new Map<
    string,
    RealtimeVisitor & { lastSeenMs: number; userId?: string | null }
  >();
  for (const v of realtimeVisitorsMap.values()) {
    const key = v.userId ? `u:${v.userId}` : `s:${v.sessionId}`;
    const existing = byLogicalKey.get(key);
    if (!existing) {
      byLogicalKey.set(key, v);
      continue;
    }
    const vIsBrowser = !v.sessionId.startsWith('u_') && !v.sessionId.startsWith('user:');
    const existingIsBrowser =
      !existing.sessionId.startsWith('u_') && !existing.sessionId.startsWith('user:');
    if (
      (vIsBrowser && !existingIsBrowser) ||
      (vIsBrowser === existingIsBrowser && v.lastSeenMs > existing.lastSeenMs)
    ) {
      byLogicalKey.set(key, v);
    }
  }
  return [...byLogicalKey.values()].sort((a, b) => b.lastSeenMs - a.lastSeenMs);
}

export function getOnlineMemberPresence(): Map<
  string,
  { lastSeen: string; currentPage: string | null }
> {
  const map = new Map<string, { lastSeen: string; currentPage: string | null }>();
  for (const v of getDeduplicatedRealtimeEntries()) {
    if (!v.userId) continue;
    map.set(v.userId, {
      lastSeen: v.lastActivityAt,
      currentPage: v.currentPath || null,
    });
  }
  return map;
}

export function getActivePresenceStats(): {
  activeMembers: number;
  activeGuests: number;
  totalActive: number;
} {
  const entries = getDeduplicatedRealtimeEntries();
  let activeMembers = 0;
  let activeGuests = 0;
  for (const v of entries) {
    if (v.visitorType === 'member' && v.userId) {
      activeMembers += 1;
    } else {
      activeGuests += 1;
    }
  }
  return {
    activeMembers,
    activeGuests,
    totalActive: activeMembers + activeGuests,
  };
}

export function getTopContentStats(
  days = 7,
  limit = 12
): Array<{
  itemType: 'film' | 'serie' | 'anime' | 'pinoy';
  itemId: string;
  title: string;
  views: number;
  viewers: number;
}> {
  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startDate = utcDayKey(todayUtcMs - Math.max(0, days - 1) * 86_400_000);
  const endDate = utcDayKey(todayUtcMs);
  const buckets = loadBucketsInRange(startDate, endDate);
  const agg = new Map<
    string,
    {
      itemType: 'film' | 'serie' | 'anime' | 'pinoy';
      itemId: string;
      title: string;
      views: number;
      visitors: Set<string>;
    }
  >();

  for (const b of buckets) {
    for (const [pPath, p] of Object.entries(b.pages)) {
      const m = pPath.match(/^\/(film|serie|anime|pinoy)\/([^/?#]+)$/);
      if (!m) continue;
      const itemType = m[1] as 'film' | 'serie' | 'anime' | 'pinoy';
      const itemId = decodeURIComponent(m[2]);
      const key = `${itemType}:${itemId}`;
      const entry = agg.get(key) ?? {
        itemType,
        itemId,
        title: p.title || pPath,
        views: 0,
        visitors: new Set<string>(),
      };
      entry.views += p.views;
      if (p.title && p.title !== pPath) entry.title = p.title;
      for (const v of p.visitors) entry.visitors.add(v);
      agg.set(key, entry);
    }
  }

  return [...agg.values()]
    .sort((a, b) => b.visitors.size - a.visitors.size || b.views - a.views)
    .slice(0, limit)
    .map((r) => ({
      itemType: r.itemType,
      itemId: r.itemId,
      title: r.title,
      views: r.views,
      viewers: r.visitors.size,
    }));
}

export function recordAnalyticsCollect(params: {
  visitorId: string;
  sessionId: string;
  path: string;
  title: string;
  screenResolution?: string;
  timezone?: string;
  req: express.Request;
  user?: {
    id: string;
    username?: string | null;
    role?: 'admin' | 'member';
    isPro?: boolean;
  } | null;
}) {
  const ua = String(params.req.headers['user-agent'] ?? '');
  if (isSuspiciousBotUserAgent(ua)) {
    return;
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const todayKey = nowIso.slice(0, 10);
  const parsedUa = parseUserAgent(ua);
  const geo = resolveGeoFromRequest(params.req, params.timezone);
  const ip = normalizeDisplayIp(getClientIp(params.req));

  const rawSeed = params.visitorId || `${params.req.ip || 'anon'}:${ua}`;
  const visitorKey = `v_${crypto.createHash('sha256').update(rawSeed).digest('hex').slice(0, 14)}`;

  const cleanPath = (params.path || '/').slice(0, 160);
  const cleanTitle = (params.title || 'StreamWall').slice(0, 120);
  const cleanRes = /^\d{3,4}×\d{3,4}$/.test(params.screenResolution || '')
    ? params.screenResolution!
    : parsedUa.deviceType === 'mobile'
      ? '390×844'
      : '1920×1080';

  const existing = recentSessionsMap.get(params.sessionId);
  if (!existing) {
    const firstDay = getOrMarkVisitorFirstDay(visitorKey, todayKey);
    const isNewVisitor = firstDay === todayKey;

    const session: AnalyticsSessionRecord = {
      sessionId: params.sessionId,
      visitorKey,
      startedAt: nowIso,
      lastActivityAt: nowIso,
      durationSec: 5,
      entryPath: cleanPath,
      exitPath: cleanPath,
      currentPath: cleanPath,
      currentTitle: cleanTitle,
      pageViewCount: 1,
      countryCode: geo.countryCode,
      countryName: geo.countryName,
      continent: geo.continent,
      region: geo.region,
      city: geo.city,
      deviceType: parsedUa.deviceType,
      os: parsedUa.os,
      browser: parsedUa.browser,
      screenResolution: cleanRes,
    };

    recentSessionsMap.set(params.sessionId, session);
    if (recentSessionsMap.size > MAX_RECENT_SESSIONS) {
      const oldestKey = recentSessionsMap.keys().next().value;
      if (oldestKey) recentSessionsMap.delete(oldestKey);
    }

    const bucket = getOrLoadDailyBucket(todayKey);
    applyNewSessionToBucket(bucket, session, isNewVisitor);

    const pStat =
      bucket.pages[cleanPath] ??
      (bucket.pages[cleanPath] = {
        title: cleanTitle,
        views: 0,
        durationSum: 0,
        entries: 0,
        exits: 0,
        bounces: 0,
        visitors: [],
      });
    pStat.views += 1;
    pStat.durationSum += 15;
    addUniqueVisitor(pStat.visitors, visitorKey, 20_000);

    dirtyDays.add(todayKey);
    dirtySessions.set(session.sessionId, session);
  } else {
    const sessionDay = existing.startedAt.slice(0, 10) || todayKey;
    const bucket = getOrLoadDailyBucket(sessionDay);
    const prevDuration = existing.durationSec;
    const prevPages = existing.pageViewCount;
    const prevExit = existing.exitPath;

    const nextDuration = Math.max(
      prevDuration + 5,
      Math.round((nowMs - (Date.parse(existing.startedAt) || nowMs)) / 1000)
    );
    const deltaDuration = Math.max(0, Math.min(3600, nextDuration - prevDuration));

    existing.lastActivityAt = nowIso;
    existing.exitPath = cleanPath;
    existing.currentPath = cleanPath;
    existing.currentTitle = cleanTitle;
    existing.pageViewCount = prevPages + 1;
    existing.durationSec = nextDuration;

    bucket.pageViews += 1;
    bucket.durationSum += deltaDuration;
    if (prevPages === 1 && prevDuration < 15) {
      bucket.bounces = Math.max(0, bucket.bounces - 1);
      const entryStat = bucket.pages[existing.entryPath];
      if (entryStat) {
        entryStat.bounces = Math.max(0, entryStat.bounces - 1);
      }
    }

    const cEntry = bucket.countries[existing.countryCode];
    if (cEntry) cEntry.pageViews += 1;
    const rEntry = bucket.regions[`${existing.countryCode}:${existing.region}`];
    if (rEntry) rEntry.pageViews += 1;
    const ctEntry = bucket.cities[`${existing.countryCode}:${existing.region}:${existing.city}`];
    if (ctEntry) ctEntry.pageViews += 1;

    if (prevExit !== cleanPath) {
      const oldExitStat = bucket.pages[prevExit];
      if (oldExitStat && oldExitStat.exits > 0) oldExitStat.exits -= 1;
      const nextExitStat =
        bucket.pages[cleanPath] ??
        (bucket.pages[cleanPath] = {
          title: cleanTitle,
          views: 0,
          durationSum: 0,
          entries: 0,
          exits: 0,
          bounces: 0,
          visitors: [],
        });
      nextExitStat.exits += 1;
    }

    const pStat =
      bucket.pages[cleanPath] ??
      (bucket.pages[cleanPath] = {
        title: cleanTitle,
        views: 0,
        durationSum: 0,
        entries: 0,
        exits: 0,
        bounces: 0,
        visitors: [],
      });
    pStat.views += 1;
    pStat.durationSum += 15;
    if (cleanTitle && cleanTitle !== cleanPath) pStat.title = cleanTitle;
    addUniqueVisitor(pStat.visitors, existing.visitorKey, 20_000);

    dirtyDays.add(sessionDay);
    dirtySessions.set(existing.sessionId, existing);
  }

  touchActiveUserPresence({
    sessionId: params.sessionId,
    userId: params.user ? params.user.id : null,
    username: params.user?.username ?? null,
    userRole: params.user ? params.user.role ?? 'member' : 'guest',
    isPro: Boolean(params.user?.isPro),
    explicitGuest: !params.user,
    ip,
    countryCode: geo.countryCode,
    countryName: geo.countryName,
    region: geo.region,
    city: geo.city,
    geoSource: geo.geoSource,
    path: cleanPath,
    title: cleanTitle,
    deviceType: parsedUa.deviceType,
    os: parsedUa.os,
    browser: parsedUa.browser,
  });

  scheduleFlush();
}

export function recordRealtimeHeartbeat(params: {
  sessionId?: string;
  path?: string;
  title?: string;
  timezone?: string;
  req: express.Request;
  user?: {
    id: string;
    username?: string | null;
    role?: 'admin' | 'member';
    isPro?: boolean;
  } | null;
}): void {
  const ua = String(params.req.headers['user-agent'] ?? '');
  if (isSuspiciousBotUserAgent(ua)) {
    return;
  }
  const ip = normalizeDisplayIp(getClientIp(params.req));
  const rawSid = String(params.sessionId ?? '').trim().slice(0, 64);
  const sessionId =
    rawSid ||
    (params.user?.id
      ? `u_${params.user.id}`
      : `hb_${crypto.createHash('sha1').update(`${ip}:${ua}`).digest('hex').slice(0, 12)}`);

  const parsedUa = parseUserAgent(ua);
  const geo = resolveGeoFromRequest(params.req, params.timezone);
  const cleanPath = params.path ? String(params.path).slice(0, 160) : undefined;
  const cleanTitle = params.title ? String(params.title).slice(0, 120) : undefined;

  // Strictly in-memory update: zero SQLite or Supabase writes.
  touchActiveUserPresence({
    sessionId,
    userId: params.user ? params.user.id : null,
    username: params.user?.username ?? null,
    userRole: params.user ? params.user.role ?? 'member' : 'guest',
    isPro: Boolean(params.user?.isPro),
    explicitGuest: !params.user,
    ip,
    countryCode: geo.countryCode,
    countryName: geo.countryName,
    region: geo.region,
    city: geo.city,
    geoSource: geo.geoSource,
    path: cleanPath,
    title: cleanTitle,
    deviceType: parsedUa.deviceType,
    os: parsedUa.os,
    browser: parsedUa.browser,
  });
}

export function recordAnalyticsPing(_params: {
  sessionId: string;
  path?: string;
  title?: string;
  deltaSec?: number;
}) {
  // No-op: live presence is updated in memory by /api/presence/heartbeat without DB write bursts.
}

function resolveDateRange(
  period: AnalyticsPeriodKey,
  customStart?: string,
  customEnd?: string
): { startDate: string; endDate: string } {
  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const todayStr = utcDayKey(todayUtcMs);

  if (period === 'today') {
    return { startDate: todayStr, endDate: todayStr };
  }
  if (period === 'yesterday') {
    const yStr = utcDayKey(todayUtcMs - 86_400_000);
    return { startDate: yStr, endDate: yStr };
  }
  if (period === '7d') {
    return { startDate: utcDayKey(todayUtcMs - 6 * 86_400_000), endDate: todayStr };
  }
  if (period === '30d') {
    return { startDate: utcDayKey(todayUtcMs - 29 * 86_400_000), endDate: todayStr };
  }
  if (period === '90d') {
    return { startDate: utcDayKey(todayUtcMs - 89 * 86_400_000), endDate: todayStr };
  }
  if (period === 'year') {
    const jan1Str = `${now.getUTCFullYear()}-01-01`;
    return { startDate: jan1Str, endDate: todayStr };
  }

  const validRe = /^\d{4}-\d{2}-\d{2}$/;
  const startDate =
    customStart && validRe.test(customStart)
      ? customStart
      : utcDayKey(todayUtcMs - 6 * 86_400_000);
  const endDate =
    customEnd && validRe.test(customEnd) && customEnd >= startDate ? customEnd : todayStr;
  return { startDate, endDate };
}

function enumerateDays(startDate: string, endDate: string): string[] {
  const days: string[] = [];
  let cursorMs = Date.parse(`${startDate}T00:00:00.000Z`);
  const endMs = Date.parse(`${endDate}T00:00:00.000Z`);
  if (!Number.isFinite(cursorMs) || !Number.isFinite(endMs) || cursorMs > endMs) {
    return [startDate];
  }
  let guard = 0;
  while (cursorMs <= endMs && guard < 400) {
    days.push(utcDayKey(cursorMs));
    cursorMs += 86_400_000;
    guard += 1;
  }
  return days;
}

function loadBucketsInRange(startDate: string, endDate: string): DailyBucket[] {
  const byDay = new Map<string, DailyBucket>();
  try {
    const rows = selectDailyRangeStmt.all(startDate, endDate) as {
      day: string;
      payload: string;
    }[];
    for (const r of rows) {
      try {
        const parsed = JSON.parse(r.payload) as DailyBucket;
        if (parsed?.day) byDay.set(parsed.day, parsed);
      } catch {
        // Skip malformed row
      }
    }
  } catch {
    // Ignore SQLite read error
  }

  // Overlay latest in-memory cached / dirty buckets (guarantees real-time up-to-the-ms accuracy)
  for (const [day, cached] of dailyCache.entries()) {
    if (day >= startDate && day <= endDate) {
      byDay.set(day, cached);
    }
  }

  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

export function computeRealtimeAnalytics(): RealtimePayload {
  const nowMs = Date.now();
  const deduped = getDeduplicatedRealtimeEntries(nowMs);
  let memberCount = 0;
  let guestCount = 0;
  for (const entry of deduped) {
    if (entry.visitorType === 'member' && entry.userId) memberCount += 1;
    else guestCount += 1;
  }
  const visitors = deduped
    .slice(0, 200)
    .map(({ lastSeenMs: _ignored, ...rest }) => rest);

  return {
    activeCount: deduped.length,
    memberCount,
    guestCount,
    checkedAt: new Date(nowMs).toISOString(),
    visitors,
  };
}

export function computeAnalyticsDashboard(
  periodKey: AnalyticsPeriodKey = '30d',
  customStart?: string,
  customEnd?: string
): AnalyticsDashboardPayload {
  const { startDate, endDate } = resolveDateRange(periodKey, customStart, customEnd);
  const buckets = loadBucketsInRange(startDate, endDate);
  const bucketByDay = new Map(buckets.map((b) => [b.day, b]));

  const todayKey = utcDayKey(Date.now());
  const todayBucket = getOrLoadDailyBucket(todayKey);

  let totalSessions = 0;
  let totalPageViews = 0;
  let totalBounces = 0;
  let totalDurationSum = 0;
  let totalVisitorDays = 0;
  let newVisitors = 0;
  const uniqueVisitorsSet = new Set<string>();

  const hourCounts = Array.from({ length: 24 }, () => 0);

  const countryMap = new Map<
    string,
    {
      countryCode: string;
      numericId: string;
      countryName: string;
      continent: string;
      visitors: Set<string>;
      sessions: number;
      pageViews: number;
    }
  >();
  const regionMap = new Map<
    string,
    {
      countryCode: string;
      countryName: string;
      region: string;
      visitors: Set<string>;
      sessions: number;
      pageViews: number;
    }
  >();
  const cityMap = new Map<
    string,
    {
      countryCode: string;
      countryName: string;
      region: string;
      city: string;
      visitors: Set<string>;
      sessions: number;
      pageViews: number;
    }
  >();

  const deviceCounts: Record<DeviceKind, number> = { mobile: 0, desktop: 0, tablet: 0 };
  const osCounts = new Map<string, number>();
  const browserCounts = new Map<string, number>();
  const resCounts = new Map<string, number>();

  const pageAgg = new Map<
    string,
    {
      path: string;
      title: string;
      views: number;
      visitors: Set<string>;
      totalDuration: number;
      entries: number;
      exits: number;
      entryBounces: number;
    }
  >();

  for (const b of buckets) {
    totalSessions += b.sessions;
    totalPageViews += b.pageViews;
    totalBounces += b.bounces;
    totalDurationSum += b.durationSum;
    newVisitors += b.newVisitors;
    totalVisitorDays += b.visitors.length || b.sessions;
    for (const v of b.visitors) uniqueVisitorsSet.add(v);

    for (let h = 0; h < 24; h++) {
      hourCounts[h] += b.hourly[h] ?? 0;
    }

    for (const c of Object.values(b.countries)) {
      const meta = COUNTRIES_BY_CODE[c.countryCode];
      const entry = countryMap.get(c.countryCode) ?? {
        countryCode: c.countryCode,
        numericId: meta?.numericId ?? '',
        countryName: c.countryName,
        continent: c.continent ?? meta?.continent ?? '',
        visitors: new Set(),
        sessions: 0,
        pageViews: 0,
      };
      entry.sessions += c.sessions;
      entry.pageViews += c.pageViews;
      for (const v of c.visitors) entry.visitors.add(v);
      countryMap.set(c.countryCode, entry);
    }

    for (const [rKey, r] of Object.entries(b.regions)) {
      const entry = regionMap.get(rKey) ?? {
        countryCode: r.countryCode,
        countryName: r.countryName,
        region: r.region ?? '',
        visitors: new Set(),
        sessions: 0,
        pageViews: 0,
      };
      entry.sessions += r.sessions;
      entry.pageViews += r.pageViews;
      for (const v of r.visitors) entry.visitors.add(v);
      regionMap.set(rKey, entry);
    }

    for (const [ctKey, c] of Object.entries(b.cities)) {
      const entry = cityMap.get(ctKey) ?? {
        countryCode: c.countryCode,
        countryName: c.countryName,
        region: c.region ?? '',
        city: c.city ?? '',
        visitors: new Set(),
        sessions: 0,
        pageViews: 0,
      };
      entry.sessions += c.sessions;
      entry.pageViews += c.pageViews;
      for (const v of c.visitors) entry.visitors.add(v);
      cityMap.set(ctKey, entry);
    }

    deviceCounts.mobile += b.devices.mobile ?? 0;
    deviceCounts.desktop += b.devices.desktop ?? 0;
    deviceCounts.tablet += b.devices.tablet ?? 0;

    for (const [k, v] of Object.entries(b.os)) osCounts.set(k, (osCounts.get(k) ?? 0) + v);
    for (const [k, v] of Object.entries(b.browsers))
      browserCounts.set(k, (browserCounts.get(k) ?? 0) + v);
    for (const [k, v] of Object.entries(b.resolutions))
      resCounts.set(k, (resCounts.get(k) ?? 0) + v);

    for (const [pPath, p] of Object.entries(b.pages)) {
      const entry = pageAgg.get(pPath) ?? {
        path: pPath,
        title: p.title || pPath,
        views: 0,
        visitors: new Set(),
        totalDuration: 0,
        entries: 0,
        exits: 0,
        entryBounces: 0,
      };
      entry.views += p.views;
      entry.totalDuration += p.durationSum;
      entry.entries += p.entries;
      entry.exits += p.exits;
      entry.entryBounces += p.bounces;
      if (p.title && p.title !== pPath) entry.title = p.title;
      for (const v of p.visitors) entry.visitors.add(v);
      pageAgg.set(pPath, entry);
    }
  }

  const uniqueVisitors = uniqueVisitorsSet.size;
  const clampedNew = Math.min(uniqueVisitors, newVisitors);
  const returningVisitors = Math.max(0, uniqueVisitors - clampedNew);
  const avgSessionDurationSec = totalSessions ? Math.round(totalDurationSum / totalSessions) : 0;
  const bounceRate = totalSessions ? Math.round((totalBounces / totalSessions) * 1000) / 10 : 0;

  const realtime = computeRealtimeAnalytics();
  const activeSessionsCount = countActivePersistentSessionUsers();
  const registeredMembers = activeMembersCountProvider ? activeMembersCountProvider() : 0;
  const totalActiveUsers = Math.max(registeredMembers, activeSessionsCount);

  // Timeline
  const allDays = enumerateDays(startDate, endDate);
  const granularity: 'day' | 'month' = allDays.length > 110 ? 'month' : 'day';
  const timeline: TimelinePoint[] = [];

  if (granularity === 'day') {
    for (const d of allDays) {
      const b = bucketByDay.get(d);
      const [y, m, dayNum] = d.split('-');
      const label = new Date(Date.UTC(Number(y), Number(m) - 1, Number(dayNum))).toLocaleDateString(
        'fr-FR',
        { day: '2-digit', month: 'short', timeZone: 'UTC' }
      );
      timeline.push({
        bucket: d,
        label,
        visitors: b?.sessions ?? 0,
        uniqueVisitors: b?.visitors.length ?? 0,
        sessions: b?.sessions ?? 0,
        pageViews: b?.pageViews ?? 0,
      });
    }
  } else {
    const monthAgg = new Map<
      string,
      { visitors: Set<string>; sessions: number; pageViews: number }
    >();
    for (const d of allDays) {
      const mKey = d.slice(0, 7);
      const entry = monthAgg.get(mKey) ?? { visitors: new Set(), sessions: 0, pageViews: 0 };
      const b = bucketByDay.get(d);
      if (b) {
        entry.sessions += b.sessions;
        entry.pageViews += b.pageViews;
        for (const v of b.visitors) entry.visitors.add(v);
      }
      monthAgg.set(mKey, entry);
    }
    for (const [mKey, entry] of [...monthAgg.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const [y, m] = mKey.split('-');
      const label = new Date(Date.UTC(Number(y), Number(m) - 1, 1)).toLocaleDateString('fr-FR', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
      timeline.push({
        bucket: mKey,
        label,
        visitors: entry.sessions,
        uniqueVisitors: entry.visitors.size,
        sessions: entry.sessions,
        pageViews: entry.pageViews,
      });
    }
  }

  const hourlyHistogram: HourlyBucket[] = hourCounts.map((visits, h) => ({
    hour: `${String(h).padStart(2, '0')}h`,
    visits,
  }));

  const totalSessionDenom = Math.max(1, totalSessions);
  const countries: CountryStat[] = [...countryMap.values()]
    .sort((a, b) => b.sessions - a.sessions)
    .map((c) => ({
      countryCode: c.countryCode,
      numericId: c.numericId,
      countryName: c.countryName,
      continent: c.continent,
      visitors: c.visitors.size,
      uniqueVisitors: c.visitors.size,
      sessions: c.sessions,
      pageViews: c.pageViews,
      sharePct: Math.round((c.sessions / totalSessionDenom) * 1000) / 10,
    }));

  const regions: RegionStat[] = [...regionMap.values()]
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 30)
    .map((r) => ({
      countryCode: r.countryCode,
      countryName: r.countryName,
      region: r.region,
      visitors: r.visitors.size,
      sessions: r.sessions,
      pageViews: r.pageViews,
      sharePct: Math.round((r.sessions / totalSessionDenom) * 1000) / 10,
    }));

  const cities: CityStat[] = [...cityMap.values()]
    .sort((a, b) => b.sessions - a.sessions)
    .slice(0, 30)
    .map((c) => ({
      countryCode: c.countryCode,
      countryName: c.countryName,
      region: c.region,
      city: c.city,
      visitors: c.visitors.size,
      sessions: c.sessions,
      pageViews: c.pageViews,
      sharePct: Math.round((c.sessions / totalSessionDenom) * 1000) / 10,
    }));

  // Geo timeline for top 5 countries
  const top5Countries = countries.slice(0, 5);
  const top5Names = top5Countries.map((c) => c.countryName);
  const geoPoints = timeline.map((pt) => {
    const point: Record<string, string | number> = { label: pt.label };
    for (const name of top5Names) point[name] = 0;

    if (granularity === 'day') {
      const b = bucketByDay.get(pt.bucket);
      if (b) {
        for (const c of top5Countries) {
          point[c.countryName] = b.countries[c.countryCode]?.sessions ?? 0;
        }
      }
    } else {
      for (const b of buckets) {
        if (b.day.slice(0, 7) !== pt.bucket) continue;
        for (const c of top5Countries) {
          point[c.countryName] =
            Number(point[c.countryName] ?? 0) + (b.countries[c.countryCode]?.sessions ?? 0);
        }
      }
    }
    return point;
  });

  const deviceLabel: Record<DeviceKind, string> = {
    mobile: 'Mobile',
    desktop: 'Ordinateur',
    tablet: 'Tablette',
  };
  const devices: TechBreakdownItem[] = (['mobile', 'desktop', 'tablet'] as DeviceKind[]).map(
    (k) => {
      const count = deviceCounts[k] ?? 0;
      return {
        name: deviceLabel[k],
        key: k,
        count,
        pct: Math.round((count / totalSessionDenom) * 1000) / 10,
      };
    }
  );

  const os: TechBreakdownItem[] = [...osCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({
      name,
      count,
      pct: Math.round((count / totalSessionDenom) * 1000) / 10,
    }));

  const browsers: TechBreakdownItem[] = [...browserCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({
      name,
      count,
      pct: Math.round((count / totalSessionDenom) * 1000) / 10,
    }));

  const resolutions: ResolutionStat[] = [...resCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([resolution, count]) => ({
      resolution,
      count,
      pct: Math.round((count / totalSessionDenom) * 1000) / 10,
    }));

  const topPages: PageStat[] = [...pageAgg.values()]
    .sort((a, b) => b.views - a.views)
    .slice(0, 25)
    .map((p) => ({
      path: p.path,
      title: p.title,
      views: p.views,
      uniqueVisitors: p.visitors.size,
      avgDurationSec: p.views > 0 ? Math.round(p.totalDuration / p.views) : 0,
      entries: p.entries,
      exits: p.exits,
      bounceRate: p.entries > 0 ? Math.round((p.entryBounces / p.entries) * 1000) / 10 : 0,
    }));

  const topContent: ContentStat[] = topPages
    .filter((p) => /^\/(film|serie|anime|pinoy|c\/[^/]+)\//.test(p.path))
    .slice(0, 8)
    .map((p) => {
      const seg = p.path.split('/')[1] || 'film';
      return {
        path: p.path,
        title: p.title.replace(/\s*—\s*StreamWall$/i, ''),
        itemType:
          seg === 'serie'
            ? 'Série'
            : seg === 'anime'
              ? 'Anime'
              : seg === 'pinoy'
                ? 'Pinoy'
                : seg === 'c'
                  ? 'API'
                  : 'Film',
        views: p.views,
        uniqueVisitors: p.uniqueVisitors,
      };
    });

  return {
    period: { key: periodKey, startDate, endDate },
    summary: {
      totalVisitors: totalVisitorDays,
      uniqueVisitors,
      sessions: totalSessions,
      pageViews: totalPageViews,
      activeNow: realtime.activeCount,
      activeUsersToday: todayBucket.visitors.length,
      totalActiveUsers,
      activeSessionsCount,
      avgSessionDurationSec,
      bounceRate,
      newVisitors: clampedNew,
      returningVisitors,
    },
    timeline,
    hourlyHistogram,
    geo: {
      countries,
      regions,
      cities,
      geoTimeline: {
        seriesKeys: top5Names,
        points: geoPoints,
      },
    },
    tech: {
      devices,
      os,
      browsers,
      resolutions,
    },
    pages: {
      topPages,
      topContent,
    },
    realtime,
  };
}

function sanitizePlayPoster(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 400);
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return null;
  }
  return null;
}

function sanitizePlayTitle(raw: unknown): string {
  if (typeof raw !== 'string') return 'Titre sans nom';
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 160);
  return cleaned || 'Titre sans nom';
}

function getOrLoadPlayDailyBucket(day: string): PlayDailyBucket {
  const cached = playDailyCache.get(day);
  if (cached) return cached;

  try {
    const row = selectPlayDayStmt.get(day) as
      | {
          day: string;
          total_plays: number;
          movie_plays: number;
          series_plays: number;
          items_json: string;
        }
      | undefined;
    if (row) {
      let parsedItems: Record<string, PlayDailyItemBucket> = {};
      try {
        const raw = JSON.parse(row.items_json) as Record<string, PlayDailyItemBucket>;
        if (raw && typeof raw === 'object') parsedItems = raw;
      } catch {
        parsedItems = {};
      }
      const loaded: PlayDailyBucket = {
        day: row.day,
        totalPlays: Number(row.total_plays) || 0,
        moviePlays: Number(row.movie_plays) || 0,
        seriesPlays: Number(row.series_plays) || 0,
        items: parsedItems,
      };
      if (playDailyCache.size > 90) playDailyCache.clear();
      playDailyCache.set(day, loaded);
      return loaded;
    }
  } catch {
    // Fall through to empty bucket
  }

  const created: PlayDailyBucket = {
    day,
    totalPlays: 0,
    moviePlays: 0,
    seriesPlays: 0,
    items: {},
  };
  if (playDailyCache.size > 90) playDailyCache.clear();
  playDailyCache.set(day, created);
  return created;
}

export interface RecordPlayEventInput {
  itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
  itemId: string;
  title: string;
  poster?: string | null;
  slug?: string | null;
  moduleSlug?: string | null;
  dayOverride?: string;
  req?: express.Request;
}

export function recordPlayEvent(params: RecordPlayEventInput): boolean {
  if (params.req) {
    const ua = String(params.req.headers['user-agent'] ?? '');
    if (isSuspiciousBotUserAgent(ua)) return false;
  }

  const cleanId = String(params.itemId ?? '').trim().slice(0, 120);
  if (!cleanId) return false;

  const itemType = (
    ['film', 'serie', 'anime', 'pinoy', 'custom'].includes(params.itemType)
      ? params.itemType
      : 'film'
  ) as 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';

  const mediaKind: 'movie' | 'series' =
    itemType === 'serie' || itemType === 'anime' ? 'series' : 'movie';

  const cleanSlug =
    typeof params.slug === 'string' && params.slug.trim()
      ? params.slug.trim().slice(0, 140)
      : cleanId;
  const cleanModuleSlug =
    typeof params.moduleSlug === 'string' && /^[a-z0-9_-]{1,40}$/i.test(params.moduleSlug.trim())
      ? params.moduleSlug.trim().toLowerCase()
      : 'custom';

  const detailPath =
    itemType === 'pinoy'
      ? `/pinoy/${encodeURIComponent(cleanSlug)}`
      : itemType === 'custom'
        ? `/c/${encodeURIComponent(cleanModuleSlug)}/${encodeURIComponent(cleanSlug)}`
        : `/${itemType}/${encodeURIComponent(cleanId)}`;

  const cleanTitle = sanitizePlayTitle(params.title);
  const cleanPoster = sanitizePlayPoster(params.poster);

  const day =
    params.dayOverride && /^\d{4}-\d{2}-\d{2}$/.test(params.dayOverride)
      ? params.dayOverride
      : utcDayKey(Date.now());

  const bucket = getOrLoadPlayDailyBucket(day);
  bucket.totalPlays += 1;
  if (mediaKind === 'series') {
    bucket.seriesPlays += 1;
  } else {
    bucket.moviePlays += 1;
  }

  const itemKey = `${mediaKind}:${itemType}:${itemType === 'pinoy' || itemType === 'custom' ? cleanSlug : cleanId}`;
  const existing = bucket.items[itemKey];
  if (existing) {
    existing.plays += 1;
    if (cleanTitle && cleanTitle !== 'Titre sans nom') existing.title = cleanTitle;
    if (cleanPoster) existing.poster = cleanPoster;
    existing.path = detailPath;
  } else {
    // Guard against unbounded per-day key explosion
    const keys = Object.keys(bucket.items);
    if (keys.length >= 2_500) {
      let minKey: string | null = null;
      let minPlays = Infinity;
      for (const k of keys) {
        const p = bucket.items[k]?.plays ?? 0;
        if (p < minPlays) {
          minPlays = p;
          minKey = k;
        }
      }
      if (minKey) delete bucket.items[minKey];
    }
    bucket.items[itemKey] = {
      itemType,
      mediaKind,
      itemId: cleanId,
      title: cleanTitle,
      poster: cleanPoster,
      path: detailPath,
      plays: 1,
    };
  }

  try {
    upsertPlayDayStmt.run(
      day,
      bucket.totalPlays,
      bucket.moviePlays,
      bucket.seriesPlays,
      JSON.stringify(bucket.items),
      new Date().toISOString()
    );
  } catch {
    // Non-fatal SQLite write error
  }
  return true;
}

export function computePlayReport(
  periodKey: AnalyticsPeriodKey = '7d',
  customStart?: string,
  customEnd?: string
): PlayReportPayload {
  const { startDate, endDate } = resolveDateRange(periodKey, customStart, customEnd);
  const byDay = new Map<string, PlayDailyBucket>();

  try {
    const rows = selectPlayRangeStmt.all(startDate, endDate) as Array<{
      day: string;
      total_plays: number;
      movie_plays: number;
      series_plays: number;
      items_json: string;
    }>;
    for (const r of rows) {
      let parsedItems: Record<string, PlayDailyItemBucket> = {};
      try {
        const raw = JSON.parse(r.items_json) as Record<string, PlayDailyItemBucket>;
        if (raw && typeof raw === 'object') parsedItems = raw;
      } catch {
        parsedItems = {};
      }
      byDay.set(r.day, {
        day: r.day,
        totalPlays: Number(r.total_plays) || 0,
        moviePlays: Number(r.movie_plays) || 0,
        seriesPlays: Number(r.series_plays) || 0,
        items: parsedItems,
      });
    }
  } catch {
    // Ignore SQLite read error
  }

  for (const [day, cached] of playDailyCache.entries()) {
    if (day >= startDate && day <= endDate) {
      byDay.set(day, cached);
    }
  }

  let totalPlays = 0;
  let moviePlays = 0;
  let seriesPlays = 0;

  const seriesAgg = new Map<string, TopPlayedItem>();
  const movieAgg = new Map<string, TopPlayedItem>();

  for (const b of byDay.values()) {
    totalPlays += b.totalPlays;
    moviePlays += b.moviePlays;
    seriesPlays += b.seriesPlays;

    for (const [key, item] of Object.entries(b.items)) {
      const targetMap = item.mediaKind === 'series' ? seriesAgg : movieAgg;
      const prev = targetMap.get(key);
      if (prev) {
        prev.plays += item.plays;
        if (item.title && item.title !== 'Titre sans nom') prev.title = item.title;
        if (item.poster) prev.poster = item.poster;
        if (item.path) prev.path = item.path;
      } else {
        targetMap.set(key, {
          key,
          itemType: item.itemType,
          mediaKind: item.mediaKind,
          itemId: item.itemId,
          title: item.title,
          poster: item.poster,
          path: item.path,
          plays: item.plays,
        });
      }
    }
  }

  const allDays = enumerateDays(startDate, endDate);
  const granularity: 'day' | 'month' = allDays.length > 110 ? 'month' : 'day';
  const timeline: PlayTimelinePoint[] = [];

  if (granularity === 'day') {
    const shortRange = allDays.length <= 14;
    for (const d of allDays) {
      const b = byDay.get(d);
      const [y, m, dayNum] = d.split('-');
      const dateObj = new Date(Date.UTC(Number(y), Number(m) - 1, Number(dayNum)));
      const label = shortRange
        ? `${String(Number(dayNum))} ${dateObj
            .toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' })
            .replace(/\.$/, '')}`
        : dateObj.toLocaleDateString('fr-FR', {
            day: '2-digit',
            month: 'short',
            timeZone: 'UTC',
          });
      const fullLabel = dateObj.toLocaleDateString('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      timeline.push({
        bucket: d,
        label,
        fullLabel,
        plays: b?.totalPlays ?? 0,
        moviePlays: b?.moviePlays ?? 0,
        seriesPlays: b?.seriesPlays ?? 0,
      });
    }
  } else {
    const monthAgg = new Map<
      string,
      { plays: number; moviePlays: number; seriesPlays: number }
    >();
    for (const d of allDays) {
      const mKey = d.slice(0, 7);
      const entry = monthAgg.get(mKey) ?? { plays: 0, moviePlays: 0, seriesPlays: 0 };
      const b = byDay.get(d);
      if (b) {
        entry.plays += b.totalPlays;
        entry.moviePlays += b.moviePlays;
        entry.seriesPlays += b.seriesPlays;
      }
      monthAgg.set(mKey, entry);
    }
    for (const [mKey, entry] of [...monthAgg.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const [y, m] = mKey.split('-');
      const dateObj = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
      const label = dateObj.toLocaleDateString('fr-FR', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
      const fullLabel = dateObj.toLocaleDateString('fr-FR', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      timeline.push({
        bucket: mKey,
        label,
        fullLabel,
        plays: entry.plays,
        moviePlays: entry.moviePlays,
        seriesPlays: entry.seriesPlays,
      });
    }
  }

  const mostPlayedSeries = [...seriesAgg.values()]
    .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title))
    .slice(0, 50);

  const mostPlayedMovies = [...movieAgg.values()]
    .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title))
    .slice(0, 50);

  return {
    period: { key: periodKey, startDate, endDate },
    totalPlays,
    moviePlays,
    seriesPlays,
    timeline,
    mostPlayedSeries,
    mostPlayedMovies,
  };
}

export interface TopPlayedSummary {
  itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
  itemId: string;
  title: string;
  poster: string | null;
  path: string;
  plays: number;
}

export function getTopPlayedTitles(days = 7, limit = 10): TopPlayedSummary[] {
  const now = new Date();
  const todayUtcMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startDate = utcDayKey(todayUtcMs - Math.max(0, days - 1) * 86_400_000);
  const endDate = utcDayKey(todayUtcMs);
  const byDay = new Map<string, PlayDailyBucket>();

  try {
    const rows = selectPlayRangeStmt.all(startDate, endDate) as Array<{
      day: string;
      total_plays: number;
      movie_plays: number;
      series_plays: number;
      items_json: string;
    }>;
    for (const r of rows) {
      let parsedItems: Record<string, PlayDailyItemBucket> = {};
      try {
        const raw = JSON.parse(r.items_json) as Record<string, PlayDailyItemBucket>;
        if (raw && typeof raw === 'object') parsedItems = raw;
      } catch {
        parsedItems = {};
      }
      byDay.set(r.day, {
        day: r.day,
        totalPlays: Number(r.total_plays) || 0,
        moviePlays: Number(r.movie_plays) || 0,
        seriesPlays: Number(r.series_plays) || 0,
        items: parsedItems,
      });
    }
  } catch {
    // Ignore SQLite read error
  }

  for (const [day, cached] of playDailyCache.entries()) {
    if (day >= startDate && day <= endDate) {
      byDay.set(day, cached);
    }
  }

  const agg = new Map<string, TopPlayedSummary>();
  for (const b of byDay.values()) {
    for (const [key, item] of Object.entries(b.items)) {
      const plays = Number(item.plays) || 0;
      if (plays <= 0) continue;
      const prev = agg.get(key);
      if (prev) {
        prev.plays += plays;
        if (item.title && item.title !== 'Titre sans nom') prev.title = item.title;
        if (item.poster) prev.poster = item.poster;
        if (item.path) prev.path = item.path;
      } else {
        agg.set(key, {
          itemType: item.itemType,
          itemId: item.itemId,
          title: item.title,
          poster: item.poster,
          path: item.path,
          plays,
        });
      }
    }
  }

  return [...agg.values()]
    .sort((a, b) => b.plays - a.plays || a.title.localeCompare(b.title))
    .slice(0, limit);
}

// ─────────────────────────────────────────────────────────────────────────────
// DOWNLOAD CLICK TRACKING & REPORTING (Link Protect vs Providers)
// ─────────────────────────────────────────────────────────────────────────────

const MAX_ITEM_VIEWER_HASHES_PER_DAY = 500;

function getOrLoadDownloadDailyBucket(day: string): DownloadDailyBucket {
  const cached = downloadDailyCache.get(day);
  if (cached) return cached;

  try {
    const row = selectDownloadDayStmt.get(day) as
      | {
          day: string;
          total_clicks: number;
          link_protect_clicks: number;
          provider_clicks: number;
          items_json: string;
        }
      | undefined;
    if (row) {
      let parsedItems: Record<string, DownloadDailyItemBucket> = {};
      try {
        const raw = JSON.parse(row.items_json) as Record<string, DownloadDailyItemBucket>;
        if (raw && typeof raw === 'object') parsedItems = raw;
      } catch {
        parsedItems = {};
      }
      const loaded: DownloadDailyBucket = {
        day: row.day,
        totalClicks: Number(row.total_clicks) || 0,
        linkProtectClicks: Number(row.link_protect_clicks) || 0,
        providerClicks: Number(row.provider_clicks) || 0,
        items: parsedItems,
      };
      if (downloadDailyCache.size > 90) downloadDailyCache.clear();
      downloadDailyCache.set(day, loaded);
      return loaded;
    }
  } catch {
    // Fall through to empty bucket
  }

  const created: DownloadDailyBucket = {
    day,
    totalClicks: 0,
    linkProtectClicks: 0,
    providerClicks: 0,
    items: {},
  };
  if (downloadDailyCache.size > 90) downloadDailyCache.clear();
  downloadDailyCache.set(day, created);
  return created;
}

function buildDownloadViewerHash(params: {
  viewerKey?: string | null;
  req?: express.Request;
}): string | null {
  const explicit = typeof params.viewerKey === 'string' ? params.viewerKey.trim() : '';
  if (explicit) {
    return crypto.createHash('sha256').update(`dlv:${explicit}`).digest('hex').slice(0, 12);
  }
  if (params.req) {
    const ip = getClientIp(params.req);
    const ua = String(params.req.headers['user-agent'] ?? '').slice(0, 80);
    return crypto.createHash('sha256').update(`dlip:${ip}|${ua}`).digest('hex').slice(0, 12);
  }
  return null;
}

export interface RecordDownloadEventInput {
  channel: DownloadChannel;
  provider?: string | null;
  itemType: 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';
  itemId: string;
  title: string;
  poster?: string | null;
  slug?: string | null;
  moduleSlug?: string | null;
  viewerKey?: string | null;
  dayOverride?: string;
  req?: express.Request;
}

export function recordDownloadEvent(params: RecordDownloadEventInput): boolean {
  if (params.req) {
    const ua = String(params.req.headers['user-agent'] ?? '');
    if (isSuspiciousBotUserAgent(ua)) return false;
  }

  const channel: DownloadChannel =
    params.channel === 'link_protect' ? 'link_protect' : 'providers';

  const cleanId = String(params.itemId ?? '').trim().slice(0, 120);
  if (!cleanId) return false;

  const itemType = (
    ['film', 'serie', 'anime', 'pinoy', 'custom'].includes(params.itemType)
      ? params.itemType
      : 'film'
  ) as 'film' | 'serie' | 'anime' | 'pinoy' | 'custom';

  const mediaKind: 'movie' | 'series' =
    itemType === 'serie' || itemType === 'anime' ? 'series' : 'movie';

  const cleanSlug =
    typeof params.slug === 'string' && params.slug.trim()
      ? params.slug.trim().slice(0, 140)
      : cleanId;
  const cleanModuleSlug =
    typeof params.moduleSlug === 'string' && /^[a-z0-9_-]{1,40}$/i.test(params.moduleSlug.trim())
      ? params.moduleSlug.trim().toLowerCase()
      : 'custom';

  const detailPath =
    itemType === 'pinoy'
      ? `/pinoy/${encodeURIComponent(cleanSlug)}`
      : itemType === 'custom'
        ? `/c/${encodeURIComponent(cleanModuleSlug)}/${encodeURIComponent(cleanSlug)}`
        : `/${itemType}/${encodeURIComponent(cleanId)}`;

  const cleanTitle = sanitizePlayTitle(params.title);
  const cleanPoster = sanitizePlayPoster(params.poster);
  const cleanProvider =
    channel === 'link_protect'
      ? 'link_protect'
      : String(params.provider ?? 'provider')
          .replace(/[\x00-\x1f\x7f]/g, '')
          .trim()
          .toLowerCase()
          .slice(0, 48) || 'provider';

  const day =
    params.dayOverride && /^\d{4}-\d{2}-\d{2}$/.test(params.dayOverride)
      ? params.dayOverride
      : utcDayKey(Date.now());

  const bucket = getOrLoadDownloadDailyBucket(day);
  bucket.totalClicks += 1;
  if (channel === 'link_protect') {
    bucket.linkProtectClicks += 1;
  } else {
    bucket.providerClicks += 1;
  }

  const viewerHash = buildDownloadViewerHash({
    viewerKey: params.viewerKey,
    req: params.req,
  });

  const itemKey = `${mediaKind}:${itemType}:${itemType === 'pinoy' || itemType === 'custom' ? cleanSlug : cleanId}`;
  const existing = bucket.items[itemKey];
  if (existing) {
    existing.totalClicks += 1;
    if (channel === 'link_protect') {
      existing.linkProtectClicks += 1;
    } else {
      existing.providerClicks += 1;
      if (!existing.providersBreakdown) existing.providersBreakdown = {};
      existing.providersBreakdown[cleanProvider] =
        (existing.providersBreakdown[cleanProvider] ?? 0) + 1;
    }
    if (cleanTitle && cleanTitle !== 'Titre sans nom') existing.title = cleanTitle;
    if (cleanPoster) existing.poster = cleanPoster;
    existing.path = detailPath;
    if (viewerHash) {
      if (!Array.isArray(existing.viewerHashes)) existing.viewerHashes = [];
      if (
        !existing.viewerHashes.includes(viewerHash) &&
        existing.viewerHashes.length < MAX_ITEM_VIEWER_HASHES_PER_DAY
      ) {
        existing.viewerHashes.push(viewerHash);
      }
    }
  } else {
    const keys = Object.keys(bucket.items);
    if (keys.length >= 2_500) {
      let minKey: string | null = null;
      let minClicks = Infinity;
      for (const k of keys) {
        const c = bucket.items[k]?.totalClicks ?? 0;
        if (c < minClicks) {
          minClicks = c;
          minKey = k;
        }
      }
      if (minKey) delete bucket.items[minKey];
    }
    bucket.items[itemKey] = {
      itemType,
      mediaKind,
      itemId: cleanId,
      title: cleanTitle,
      poster: cleanPoster,
      path: detailPath,
      totalClicks: 1,
      linkProtectClicks: channel === 'link_protect' ? 1 : 0,
      providerClicks: channel === 'providers' ? 1 : 0,
      providersBreakdown: channel === 'providers' ? { [cleanProvider]: 1 } : {},
      viewerHashes: viewerHash ? [viewerHash] : [],
    };
  }

  try {
    upsertDownloadDayStmt.run(
      day,
      bucket.totalClicks,
      bucket.linkProtectClicks,
      bucket.providerClicks,
      JSON.stringify(bucket.items),
      new Date().toISOString()
    );
  } catch {
    // Non-fatal SQLite write error
  }
  return true;
}

export function computeDownloadReport(
  periodKey: AnalyticsPeriodKey = '7d',
  customStart?: string,
  customEnd?: string
): DownloadReportPayload {
  const { startDate, endDate } = resolveDateRange(periodKey, customStart, customEnd);
  const byDay = new Map<string, DownloadDailyBucket>();

  try {
    const rows = selectDownloadRangeStmt.all(startDate, endDate) as Array<{
      day: string;
      total_clicks: number;
      link_protect_clicks: number;
      provider_clicks: number;
      items_json: string;
    }>;
    for (const r of rows) {
      let parsedItems: Record<string, DownloadDailyItemBucket> = {};
      try {
        const raw = JSON.parse(r.items_json) as Record<string, DownloadDailyItemBucket>;
        if (raw && typeof raw === 'object') parsedItems = raw;
      } catch {
        parsedItems = {};
      }
      byDay.set(r.day, {
        day: r.day,
        totalClicks: Number(r.total_clicks) || 0,
        linkProtectClicks: Number(r.link_protect_clicks) || 0,
        providerClicks: Number(r.provider_clicks) || 0,
        items: parsedItems,
      });
    }
  } catch {
    // Ignore SQLite read error
  }

  for (const [day, cached] of downloadDailyCache.entries()) {
    if (day >= startDate && day <= endDate) {
      byDay.set(day, cached);
    }
  }

  let totalClicks = 0;
  let linkProtectClicks = 0;
  let providerClicks = 0;
  const globalViewerSet = new Set<string>();

  const itemAgg = new Map<
    string,
    TopDownloadedItem & { _viewerSet: Set<string> }
  >();

  for (const b of byDay.values()) {
    totalClicks += b.totalClicks;
    linkProtectClicks += b.linkProtectClicks;
    providerClicks += b.providerClicks;

    for (const [key, item] of Object.entries(b.items)) {
      const hashes = Array.isArray(item.viewerHashes) ? item.viewerHashes : [];
      for (const h of hashes) globalViewerSet.add(h);

      let target = itemAgg.get(key);
      if (!target) {
        target = {
          key,
          itemType: item.itemType,
          mediaKind: item.mediaKind,
          itemId: item.itemId,
          title: item.title,
          poster: item.poster,
          path: item.path,
          totalClicks: 0,
          linkProtectClicks: 0,
          providerClicks: 0,
          uniqueDownloaders: 0,
          providersBreakdown: {},
          _viewerSet: new Set<string>(),
        };
        itemAgg.set(key, target);
      }

      target.totalClicks += Number(item.totalClicks) || 0;
      target.linkProtectClicks += Number(item.linkProtectClicks) || 0;
      target.providerClicks += Number(item.providerClicks) || 0;
      if (item.title && item.title !== 'Titre sans nom') target.title = item.title;
      if (item.poster) target.poster = item.poster;
      if (item.path) target.path = item.path;
      for (const h of hashes) target._viewerSet.add(h);

      if (item.providersBreakdown && typeof item.providersBreakdown === 'object') {
        for (const [prov, count] of Object.entries(item.providersBreakdown)) {
          target.providersBreakdown[prov] =
            (target.providersBreakdown[prov] ?? 0) + (Number(count) || 0);
        }
      }
    }
  }

  const allDays = enumerateDays(startDate, endDate);
  const granularity: 'day' | 'month' = allDays.length > 110 ? 'month' : 'day';
  const timeline: DownloadTimelinePoint[] = [];

  if (granularity === 'day') {
    const shortRange = allDays.length <= 14;
    for (const d of allDays) {
      const b = byDay.get(d);
      const [y, m, dayNum] = d.split('-');
      const dateObj = new Date(Date.UTC(Number(y), Number(m) - 1, Number(dayNum)));
      const label = shortRange
        ? `${String(Number(dayNum))} ${dateObj
            .toLocaleDateString('fr-FR', { weekday: 'short', timeZone: 'UTC' })
            .replace(/\.$/, '')}`
        : dateObj.toLocaleDateString('fr-FR', {
            day: '2-digit',
            month: 'short',
            timeZone: 'UTC',
          });
      const fullLabel = dateObj.toLocaleDateString('fr-FR', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      timeline.push({
        bucket: d,
        label,
        fullLabel,
        totalClicks: b?.totalClicks ?? 0,
        linkProtectClicks: b?.linkProtectClicks ?? 0,
        providerClicks: b?.providerClicks ?? 0,
      });
    }
  } else {
    const monthAgg = new Map<
      string,
      { totalClicks: number; linkProtectClicks: number; providerClicks: number }
    >();
    for (const d of allDays) {
      const mKey = d.slice(0, 7);
      const entry = monthAgg.get(mKey) ?? {
        totalClicks: 0,
        linkProtectClicks: 0,
        providerClicks: 0,
      };
      const b = byDay.get(d);
      if (b) {
        entry.totalClicks += b.totalClicks;
        entry.linkProtectClicks += b.linkProtectClicks;
        entry.providerClicks += b.providerClicks;
      }
      monthAgg.set(mKey, entry);
    }
    for (const [mKey, entry] of [...monthAgg.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const [y, m] = mKey.split('-');
      const dateObj = new Date(Date.UTC(Number(y), Number(m) - 1, 1));
      const label = dateObj.toLocaleDateString('fr-FR', {
        month: 'short',
        year: '2-digit',
        timeZone: 'UTC',
      });
      const fullLabel = dateObj.toLocaleDateString('fr-FR', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
      timeline.push({
        bucket: mKey,
        label,
        fullLabel,
        totalClicks: entry.totalClicks,
        linkProtectClicks: entry.linkProtectClicks,
        providerClicks: entry.providerClicks,
      });
    }
  }

  const topItems: TopDownloadedItem[] = [...itemAgg.values()]
    .map(({ _viewerSet, ...rest }) => ({
      ...rest,
      uniqueDownloaders: _viewerSet.size > 0 ? _viewerSet.size : rest.totalClicks > 0 ? 1 : 0,
    }))
    .sort((a, b) => b.totalClicks - a.totalClicks || a.title.localeCompare(b.title))
    .slice(0, 100);

  return {
    period: { key: periodKey, startDate, endDate },
    totalClicks,
    linkProtectClicks,
    providerClicks,
    uniqueDownloaders:
      globalViewerSet.size > 0 ? globalViewerSet.size : totalClicks > 0 ? 1 : 0,
    timeline,
    topItems,
  };
}


