import type {
  AdsAudienceRule,
  AdsConfig,
  PublicAdsConfig,
  SmartlinkConfig,
  SmartlinkTriggerMode,
} from '../shared/types.ts';
import { readModuleSnapshot, writeModuleSnapshot } from './persistentDb.ts';

const ADS_MODULE_KEY = 'ads_config';
const MAX_CODE_CHARS = 50_000;
const MAX_TEXT_CHARS = 500;
const MAX_URL_CHARS = 1_500;

const VALID_AUDIENCES = new Set<AdsAudienceRule>([
  'guests',
  'free',
  'guests_and_free',
  'all_except_pro',
  'all',
]);

const VALID_TRIGGER_MODES = new Set<SmartlinkTriggerMode>([
  'per_item',
  'cooldown_minutes',
  'per_session',
]);

export const DEFAULT_SMARTLINK_CONFIG: SmartlinkConfig = {
  enabled: false,
  url: '',
  audience: 'guests_and_free',
  triggerMode: 'per_item',
  cooldownMinutes: 15,
  noticeTitle: 'Soutenez le site gratuitement',
  noticeMessage:
    'Pour garder le site gratuit, nous allons ouvrir un onglet publicitaire au premier clic. Cliquez une deuxième fois pour lancer votre vidéo.',
  firstClickLabel: 'Continuer vers la lecture',
  secondClickLabel: 'Lancer la vidéo',
  openInNewTab: true,
};

export function createDefaultAdsConfig(): AdsConfig {
  return {
    enabled: false,
    excludeAdminRoutes: true,
    audience: 'guests_and_free',
    headEnabled: false,
    headCode: '',
    bodyEnabled: false,
    bodyCode: '',
    smartlink: { ...DEFAULT_SMARTLINK_CONFIG },
    updatedAt: new Date().toISOString(),
  };
}

let cachedAdsConfig: AdsConfig | null = null;

function isPrivateOrLoopbackHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }

  return false;
}

export function validateSmartlinkUrl(
  raw: unknown
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) {
    return { ok: true, url: '' };
  }
  if (trimmed.length > MAX_URL_CHARS) {
    return { ok: false, error: 'URL Smartlink trop longue (max 1500 caractères).' };
  }
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return { ok: false, error: 'Protocole Smartlink interdit.' };
  }

  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, error: 'URL Smartlink invalide (utilisez https://...).' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Le Smartlink doit utiliser http:// ou https://.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL Smartlink ne doit pas contenir d’identifiants intégrés.' };
  }
  if (isPrivateOrLoopbackHostname(parsed.hostname)) {
    return { ok: false, error: 'Le Smartlink ne peut pas pointer vers une adresse locale ou privée.' };
  }

  return { ok: true, url: parsed.toString() };
}

function cleanSnippet(raw: unknown): string {
  const str = String(raw ?? '')
    .replace(/\u0000/g, '')
    .trim();
  if (str.length > MAX_CODE_CHARS) {
    return str.slice(0, MAX_CODE_CHARS);
  }
  return str;
}

function cleanShortText(raw: unknown, fallback: string, maxLen = MAX_TEXT_CHARS): string {
  const str = String(raw ?? '')
    .replace(/\u0000/g, '')
    .trim();
  if (!str) return fallback;
  return str.slice(0, maxLen);
}

function normalizeAudience(raw: unknown, fallback: AdsAudienceRule = 'guests_and_free'): AdsAudienceRule {
  if (typeof raw === 'string' && VALID_AUDIENCES.has(raw as AdsAudienceRule)) {
    return raw as AdsAudienceRule;
  }
  return fallback;
}

function normalizeTriggerMode(
  raw: unknown,
  fallback: SmartlinkTriggerMode = 'per_item'
): SmartlinkTriggerMode {
  if (typeof raw === 'string' && VALID_TRIGGER_MODES.has(raw as SmartlinkTriggerMode)) {
    return raw as SmartlinkTriggerMode;
  }
  return fallback;
}

export function sanitizeAdsConfig(raw: unknown): AdsConfig {
  const def = createDefaultAdsConfig();
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Record<string, unknown>;
  const rawSmart =
    obj.smartlink && typeof obj.smartlink === 'object'
      ? (obj.smartlink as Record<string, unknown>)
      : {};

  const urlCheck = validateSmartlinkUrl(rawSmart.url);
  const cooldownRaw = Number(rawSmart.cooldownMinutes);
  const cooldownMinutes = Number.isFinite(cooldownRaw)
    ? Math.min(1440, Math.max(1, Math.round(cooldownRaw)))
    : DEFAULT_SMARTLINK_CONFIG.cooldownMinutes;

  return {
    enabled: Boolean(obj.enabled),
    excludeAdminRoutes: obj.excludeAdminRoutes !== false,
    audience: normalizeAudience(obj.audience, def.audience),
    headEnabled: Boolean(obj.headEnabled),
    headCode: cleanSnippet(obj.headCode),
    bodyEnabled: Boolean(obj.bodyEnabled),
    bodyCode: cleanSnippet(obj.bodyCode),
    smartlink: {
      enabled: Boolean(rawSmart.enabled),
      url: urlCheck.ok ? urlCheck.url : '',
      audience: normalizeAudience(rawSmart.audience, DEFAULT_SMARTLINK_CONFIG.audience),
      triggerMode: normalizeTriggerMode(rawSmart.triggerMode, DEFAULT_SMARTLINK_CONFIG.triggerMode),
      cooldownMinutes,
      noticeTitle: cleanShortText(rawSmart.noticeTitle, DEFAULT_SMARTLINK_CONFIG.noticeTitle, 140),
      noticeMessage: cleanShortText(
        rawSmart.noticeMessage,
        DEFAULT_SMARTLINK_CONFIG.noticeMessage,
        450
      ),
      firstClickLabel: cleanShortText(
        rawSmart.firstClickLabel,
        DEFAULT_SMARTLINK_CONFIG.firstClickLabel,
        80
      ),
      secondClickLabel: cleanShortText(
        rawSmart.secondClickLabel,
        DEFAULT_SMARTLINK_CONFIG.secondClickLabel,
        80
      ),
      openInNewTab: rawSmart.openInNewTab !== false,
    },
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : def.updatedAt,
  };
}

export function getAdsConfig(): AdsConfig {
  if (cachedAdsConfig) return cachedAdsConfig;
  const stored = readModuleSnapshot<AdsConfig>(ADS_MODULE_KEY);
  cachedAdsConfig = sanitizeAdsConfig(stored);
  if (!stored) {
    writeModuleSnapshot(ADS_MODULE_KEY, cachedAdsConfig);
  }
  return cachedAdsConfig;
}

export function updateAdsConfig(
  input: Partial<AdsConfig>
): { ok: true; config: AdsConfig } | { ok: false; error: string } {
  const current = getAdsConfig();
  const body = (input ?? {}) as Record<string, unknown>;
  const rawSmart =
    body.smartlink && typeof body.smartlink === 'object'
      ? (body.smartlink as Record<string, unknown>)
      : current.smartlink;

  if (typeof (rawSmart as Record<string, unknown>).url !== 'undefined') {
    const urlCheck = validateSmartlinkUrl((rawSmart as Record<string, unknown>).url);
    if (!urlCheck.ok) {
      return { ok: false, error: urlCheck.error };
    }
    if ((rawSmart as Record<string, unknown>).enabled === true && !urlCheck.url) {
      return {
        ok: false,
        error: 'Veuillez saisir une URL Smartlink valide (https://...) avant de l’activer.',
      };
    }
  } else if ((rawSmart as Record<string, unknown>).enabled === true && !current.smartlink.url) {
    return {
      ok: false,
      error: 'Veuillez saisir une URL Smartlink valide (https://...) avant de l’activer.',
    };
  }

  const next = sanitizeAdsConfig({
    ...current,
    ...body,
    smartlink: {
      ...current.smartlink,
      ...(typeof body.smartlink === 'object' && body.smartlink ? body.smartlink : {}),
    },
    updatedAt: new Date().toISOString(),
  });

  cachedAdsConfig = next;
  writeModuleSnapshot(ADS_MODULE_KEY, next);
  return { ok: true, config: next };
}

export function resetAdsConfigCacheForTest(): void {
  cachedAdsConfig = null;
}

export function matchesAdsAudience(
  rule: AdsAudienceRule,
  viewer: { isMember: boolean; isPro: boolean; isAdmin: boolean }
): boolean {
  switch (rule) {
    case 'guests':
      return !viewer.isMember;
    case 'free':
      return viewer.isMember && !viewer.isPro && !viewer.isAdmin;
    case 'guests_and_free':
      return !viewer.isPro && !viewer.isAdmin;
    case 'all_except_pro':
      return !viewer.isPro;
    case 'all':
      return true;
    default:
      return !viewer.isPro && !viewer.isAdmin;
  }
}

export function getPublicAdsConfig(viewer: {
  isMember: boolean;
  isPro: boolean;
  isAdmin: boolean;
}): PublicAdsConfig {
  const cfg = getAdsConfig();
  const tagsAllowed = cfg.enabled && matchesAdsAudience(cfg.audience, viewer);
  const smartlinkAllowed =
    cfg.smartlink.enabled &&
    Boolean(cfg.smartlink.url) &&
    matchesAdsAudience(cfg.smartlink.audience, viewer);

  return {
    enabled: tagsAllowed,
    excludeAdminRoutes: cfg.excludeAdminRoutes,
    headEnabled: tagsAllowed && cfg.headEnabled && Boolean(cfg.headCode),
    headCode: tagsAllowed && cfg.headEnabled ? cfg.headCode : '',
    bodyEnabled: tagsAllowed && cfg.bodyEnabled && Boolean(cfg.bodyCode),
    bodyCode: tagsAllowed && cfg.bodyEnabled ? cfg.bodyCode : '',
    smartlink: smartlinkAllowed ? cfg.smartlink : null,
    updatedAt: cfg.updatedAt,
  };
}
