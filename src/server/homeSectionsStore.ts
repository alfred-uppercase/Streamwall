import crypto from 'node:crypto';
import type {
  ContentItemType,
  HomeCustomSection,
  HomeSectionApiConfig,
  HomeSectionItem,
  HomeSectionSourceMode,
  TopWeekExcludedItem,
} from '../shared/types.ts';
import { readModuleSnapshot, writeModuleSnapshot } from './persistentDb.ts';
import { validatePinoyApiUrl } from './pinoyService.ts';

export const BUILTIN_LAST_SERIES_ID = 'builtin_last_series';
export const BUILTIN_TOP_WEEK_ID = 'builtin_top_week';
export const MAX_HOME_SECTIONS = 20;
export const MAX_ITEMS_PER_HOME_SECTION = 18;
export const MAX_TOP_WEEK_EXCLUDED = 200;

const SNAPSHOT_KEY = 'home_sections';

interface HomeSectionsSnapshotEnvelope {
  sections: HomeCustomSection[];
  builtinLastSeriesSeeded?: boolean;
  builtinLastSeriesDeleted?: boolean;
  builtinTopWeekSeeded?: boolean;
  builtinTopWeekDeleted?: boolean;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, '').trim().slice(0, maxLen);
}

function cleanFieldSpec(raw: unknown, fallback: string, maxLen = 160): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[^a-zA-Z0-9_.,-]/g, '')
    .trim()
    .slice(0, maxLen);
  return cleaned;
}

function sanitizePoster(raw: unknown): string | null {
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
  if (/^\/(?!\/)[a-zA-Z0-9/._-]+$/.test(trimmed)) {
    return trimmed;
  }
  return null;
}

function sanitizeViewAllPath(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 200);
  if (!trimmed) return '';
  if (/^\/(?!\/)/.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      return '';
    }
  }
  return '';
}

function isValidItemType(raw: unknown): raw is ContentItemType {
  if (typeof raw !== 'string') return false;
  if (raw === 'film' || raw === 'serie' || raw === 'anime' || raw === 'pinoy') return true;
  return /^custom:[a-z0-9-]+$/i.test(raw);
}

export function validateHomeSectionEndpointUrl(
  rawUrl: unknown,
  required = false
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
    if (/^\/api\/[a-zA-Z0-9/._?&=%+-]+$/.test(trimmed) && !trimmed.startsWith('//')) {
      return { ok: true, url: trimmed };
    }
    return {
      ok: false,
      error: 'Un chemin relatif doit commencer par /api/ (ex : /api/last_serie.php?short=asc).',
    };
  }
  return validatePinoyApiUrl(trimmed);
}

export function makeDefaultHomeSectionApiConfig(
  overrides?: Partial<HomeSectionApiConfig>
): HomeSectionApiConfig {
  return {
    endpointUrl: '/api/last_serie.php?short=asc',
    itemsPath: 'items',
    idField: 'id,serie_id',
    titleField: 'titre_full,titre',
    posterField: 'poster',
    itemTypeField: 'item_type,url',
    defaultItemType: 'serie',
    qualityField: 'qualite',
    langField: 'langue',
    genreField: 'genre',
    yearField: 'annee',
    seasonField: 'saison',
    tmdbIdField: 'tmdbId',
    episodeField: 'dernier_episode',
    totalEpisodesField: 'total_episodes',
    maxItems: MAX_ITEMS_PER_HOME_SECTION,
    ...overrides,
  };
}

export function sanitizeHomeSectionApiConfig(
  raw: unknown,
  requiredUrl = false
): { ok: true; apiConfig: HomeSectionApiConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    if (requiredUrl) {
      return { ok: false, error: 'Configuration API invalide.' };
    }
    return { ok: true, apiConfig: makeDefaultHomeSectionApiConfig() };
  }
  const r = raw as Record<string, unknown>;
  const defaults = makeDefaultHomeSectionApiConfig();

  const urlCheck = validateHomeSectionEndpointUrl(r.endpointUrl, requiredUrl);
  if (!urlCheck.ok) return urlCheck;

  const idField = cleanFieldSpec(r.idField, defaults.idField);
  const titleField = cleanFieldSpec(r.titleField, defaults.titleField);
  if (!idField || !titleField) {
    return { ok: false, error: 'Les champs ID et Titre sont obligatoires.' };
  }

  const maxItemsNum = Number(r.maxItems);
  const maxItems = Number.isFinite(maxItemsNum)
    ? Math.max(1, Math.min(MAX_ITEMS_PER_HOME_SECTION, Math.trunc(maxItemsNum)))
    : MAX_ITEMS_PER_HOME_SECTION;

  const defaultItemType = isValidItemType(r.defaultItemType) ? r.defaultItemType : 'serie';

  return {
    ok: true,
    apiConfig: {
      endpointUrl: urlCheck.url || defaults.endpointUrl,
      itemsPath: cleanFieldSpec(r.itemsPath, defaults.itemsPath),
      idField,
      titleField,
      posterField: cleanFieldSpec(r.posterField, defaults.posterField),
      itemTypeField: cleanFieldSpec(r.itemTypeField, defaults.itemTypeField),
      defaultItemType,
      qualityField: cleanFieldSpec(r.qualityField, defaults.qualityField),
      langField: cleanFieldSpec(r.langField, defaults.langField),
      genreField: cleanFieldSpec(r.genreField, defaults.genreField),
      yearField: cleanFieldSpec(r.yearField, defaults.yearField),
      seasonField: cleanFieldSpec(r.seasonField, defaults.seasonField),
      tmdbIdField: cleanFieldSpec(r.tmdbIdField, defaults.tmdbIdField),
      episodeField: cleanFieldSpec(r.episodeField, defaults.episodeField),
      totalEpisodesField: cleanFieldSpec(r.totalEpisodesField, defaults.totalEpisodesField),
      maxItems,
    },
  };
}

function sanitizeSectionItem(raw: unknown): HomeSectionItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = cleanText(
    typeof r.id === 'number' && Number.isFinite(r.id) ? String(r.id) : r.id,
    160
  );
  const titre = cleanText(r.titre, 200);
  if (!id || !titre || !isValidItemType(r.item_type)) return null;

  const anneeNum = r.annee !== undefined && r.annee !== null ? Number(r.annee) : NaN;
  const saisonVal =
    typeof r.saison === 'number' && Number.isFinite(r.saison)
      ? Math.trunc(r.saison)
      : typeof r.saison === 'string' && cleanText(r.saison, 24)
        ? cleanText(r.saison, 24)
        : null;
  const epNum =
    r.dernier_episode !== undefined && r.dernier_episode !== null ? Number(r.dernier_episode) : NaN;
  const totalEpNum =
    r.total_episodes !== undefined && r.total_episodes !== null ? Number(r.total_episodes) : NaN;

  return {
    id,
    titre,
    poster: sanitizePoster(r.poster),
    qualite: cleanText(r.qualite, 32) || null,
    langue: cleanText(r.langue, 32) || null,
    item_type: r.item_type,
    saison: saisonVal,
    genre: cleanText(r.genre, 120) || null,
    annee: Number.isFinite(anneeNum) && anneeNum > 1800 && anneeNum < 2200 ? Math.trunc(anneeNum) : null,
    tmdbId: cleanText(r.tmdbId, 40) || null,
    ...(Number.isFinite(epNum) && epNum >= 0 ? { dernier_episode: Math.trunc(epNum) } : {}),
    ...(Number.isFinite(totalEpNum) && totalEpNum >= 0
      ? { total_episodes: Math.trunc(totalEpNum) }
      : {}),
  };
}

export function createBuiltinLastSeriesSection(): HomeCustomSection {
  const now = new Date().toISOString();
  return {
    id: BUILTIN_LAST_SERIES_ID,
    title: 'Dernières séries',
    description: 'Derniers épisodes',
    viewAllLabel: 'Toutes les séries →',
    viewAllPath: '/catalogue?type=serie',
    enabled: true,
    order: 50,
    sourceMode: 'api',
    apiConfig: makeDefaultHomeSectionApiConfig(),
    items: [],
    isBuiltin: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function createBuiltinTopWeekSection(): HomeCustomSection {
  const now = new Date().toISOString();
  return {
    id: BUILTIN_TOP_WEEK_ID,
    title: 'Top de la semaine',
    description: 'Les 10 titres les plus lancés cette semaine',
    viewAllLabel: '',
    viewAllPath: '',
    enabled: true,
    order: 90,
    sourceMode: 'top_week',
    items: [],
    excludedItems: [],
    isBuiltin: true,
    createdAt: now,
    updatedAt: now,
  };
}

function sanitizeExcludedItems(rawList: unknown): TopWeekExcludedItem[] {
  if (!Array.isArray(rawList)) return [];
  const out: TopWeekExcludedItem[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    if (out.length >= MAX_TOP_WEEK_EXCLUDED) break;
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const id = cleanText(
      typeof r.id === 'number' && Number.isFinite(r.id) ? String(r.id) : r.id,
      160
    );
    const itemType = r.item_type;
    if (!id || !isValidItemType(itemType)) continue;
    const key = `${itemType}:${id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      item_type: itemType,
      id,
      titre: cleanText(r.titre, 200) || `Titre #${id}`,
      poster: sanitizePoster(r.poster),
    });
  }
  return out;
}

function sortSections(list: HomeCustomSection[]): HomeCustomSection[] {
  return [...list].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

function normalizeSectionList(rawList: unknown): HomeCustomSection[] {
  if (!Array.isArray(rawList)) return [];
  const out: HomeCustomSection[] = [];
  const seenIds = new Set<string>();
  const now = new Date().toISOString();

  for (let i = 0; i < rawList.length && out.length < MAX_HOME_SECTIONS; i++) {
    const raw = rawList[i];
    if (!raw || typeof raw !== 'object') continue;
    const r = raw as Record<string, unknown>;
    const rawId = cleanText(r.id, 64).replace(/[^a-zA-Z0-9_-]/g, '');
    const id = rawId && !seenIds.has(rawId) ? rawId : `hs_${crypto.randomUUID().slice(0, 8)}`;
    seenIds.add(id);

    const title = cleanText(r.title, 120);
    if (!title) continue;

    const description = cleanText(r.description, 300);
    const viewAllLabel = cleanText(r.viewAllLabel, 60);
    const viewAllPath = sanitizeViewAllPath(r.viewAllPath);
    const enabled = r.enabled !== false;
    const orderNum = Number(r.order);
    const order = Number.isFinite(orderNum) ? Math.max(0, Math.min(9999, Math.trunc(orderNum))) : (i + 1) * 10;
    const sourceMode: HomeSectionSourceMode =
      id === BUILTIN_TOP_WEEK_ID || r.sourceMode === 'top_week'
        ? 'top_week'
        : r.sourceMode === 'api'
          ? 'api'
          : 'manual';

    const apiSanitized = sanitizeHomeSectionApiConfig(r.apiConfig, false);
    const apiConfig = apiSanitized.ok ? apiSanitized.apiConfig : makeDefaultHomeSectionApiConfig();

    const rawItems = Array.isArray(r.items) ? r.items : [];
    const items: HomeSectionItem[] = [];
    const seenKeys = new Set<string>();
    for (const candidate of rawItems) {
      if (items.length >= MAX_ITEMS_PER_HOME_SECTION) break;
      const item = sanitizeSectionItem(candidate);
      if (!item) continue;
      const key = `${item.item_type}:${item.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      items.push(item);
    }

    const excludedItems =
      sourceMode === 'top_week' ? sanitizeExcludedItems(r.excludedItems) : undefined;

    out.push({
      id,
      title,
      description,
      viewAllLabel,
      viewAllPath,
      enabled,
      order,
      sourceMode,
      ...(sourceMode !== 'top_week' ? { apiConfig } : {}),
      items,
      ...(excludedItems ? { excludedItems } : {}),
      isBuiltin:
        r.isBuiltin === true ||
        id === BUILTIN_LAST_SERIES_ID ||
        id === BUILTIN_TOP_WEEK_ID,
      createdAt: cleanText(r.createdAt, 40) || now,
      updatedAt: cleanText(r.updatedAt, 40) || now,
    });
  }

  return sortSections(out);
}

function loadInitialSnapshot(): HomeSectionsSnapshotEnvelope {
  const raw = readModuleSnapshot<unknown>(SNAPSHOT_KEY);
  let sections: HomeCustomSection[] = [];
  let builtinLastSeriesSeeded = false;
  let builtinLastSeriesDeleted = false;
  let builtinTopWeekSeeded = false;
  let builtinTopWeekDeleted = false;

  if (Array.isArray(raw)) {
    sections = normalizeSectionList(raw);
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    sections = normalizeSectionList(obj.sections);
    builtinLastSeriesSeeded = obj.builtinLastSeriesSeeded === true;
    builtinLastSeriesDeleted = obj.builtinLastSeriesDeleted === true;
    builtinTopWeekSeeded = obj.builtinTopWeekSeeded === true;
    builtinTopWeekDeleted = obj.builtinTopWeekDeleted === true;
  }

  let changed = false;
  const hasLastSeries = sections.some((s) => s.id === BUILTIN_LAST_SERIES_ID);
  if (!hasLastSeries && !builtinLastSeriesDeleted && !builtinLastSeriesSeeded) {
    sections = sortSections([createBuiltinLastSeriesSection(), ...sections]);
    builtinLastSeriesSeeded = true;
    changed = true;
  } else if (hasLastSeries && !builtinLastSeriesSeeded) {
    builtinLastSeriesSeeded = true;
  }

  const hasTopWeek = sections.some((s) => s.id === BUILTIN_TOP_WEEK_ID);
  if (!hasTopWeek && !builtinTopWeekDeleted && !builtinTopWeekSeeded) {
    sections = sortSections([...sections, createBuiltinTopWeekSection()]);
    builtinTopWeekSeeded = true;
    changed = true;
  } else if (hasTopWeek && !builtinTopWeekSeeded) {
    builtinTopWeekSeeded = true;
  }

  if (changed) {
    writeModuleSnapshot(SNAPSHOT_KEY, {
      sections,
      builtinLastSeriesSeeded,
      builtinLastSeriesDeleted,
      builtinTopWeekSeeded,
      builtinTopWeekDeleted,
    });
  }

  return {
    sections,
    builtinLastSeriesSeeded,
    builtinLastSeriesDeleted,
    builtinTopWeekSeeded,
    builtinTopWeekDeleted,
  };
}

let snapshotState: HomeSectionsSnapshotEnvelope = loadInitialSnapshot();

function persistSnapshot(): void {
  writeModuleSnapshot(SNAPSHOT_KEY, snapshotState);
}

export function isBuiltinLastSeriesDeleted(): boolean {
  return snapshotState.builtinLastSeriesDeleted === true;
}

export function isBuiltinTopWeekDeleted(): boolean {
  return snapshotState.builtinTopWeekDeleted === true;
}

export function listHomeSections(includeDisabled = true): HomeCustomSection[] {
  const sorted = sortSections(snapshotState.sections);
  if (includeDisabled) return sorted;
  return sorted.filter((s) => s.enabled);
}

export function getHomeSection(id: string): HomeCustomSection | null {
  const cleanId = cleanText(id, 64);
  return snapshotState.sections.find((s) => s.id === cleanId) ?? null;
}

export function restoreBuiltinLastSeriesSection(): { section: HomeCustomSection } {
  const builtin = createBuiltinLastSeriesSection();
  const idx = snapshotState.sections.findIndex((s) => s.id === BUILTIN_LAST_SERIES_ID);
  if (idx >= 0) {
    snapshotState.sections[idx] = {
      ...builtin,
      createdAt: snapshotState.sections[idx].createdAt,
    };
  } else {
    snapshotState.sections = sortSections([builtin, ...snapshotState.sections.slice(0, MAX_HOME_SECTIONS - 1)]);
  }
  snapshotState.builtinLastSeriesSeeded = true;
  snapshotState.builtinLastSeriesDeleted = false;
  persistSnapshot();
  return { section: snapshotState.sections.find((s) => s.id === BUILTIN_LAST_SERIES_ID) ?? builtin };
}

export function restoreBuiltinTopWeekSection(): { section: HomeCustomSection } {
  const builtin = createBuiltinTopWeekSection();
  const idx = snapshotState.sections.findIndex((s) => s.id === BUILTIN_TOP_WEEK_ID);
  if (idx >= 0) {
    snapshotState.sections[idx] = {
      ...builtin,
      createdAt: snapshotState.sections[idx].createdAt,
    };
  } else {
    snapshotState.sections = sortSections([...snapshotState.sections.slice(0, MAX_HOME_SECTIONS - 1), builtin]);
  }
  snapshotState.builtinTopWeekSeeded = true;
  snapshotState.builtinTopWeekDeleted = false;
  persistSnapshot();
  return { section: snapshotState.sections.find((s) => s.id === BUILTIN_TOP_WEEK_ID) ?? builtin };
}

export function upsertHomeSection(
  payload: unknown
): { ok: true; section: HomeCustomSection } | { ok: false; error: string } {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Données de section invalides.' };
  }
  const r = payload as Record<string, unknown>;
  const title = cleanText(r.title, 120);
  if (title.length < 2) {
    return { ok: false, error: 'Le titre de la section doit contenir au moins 2 caractères.' };
  }

  const rawId = cleanText(r.id, 64).replace(/[^a-zA-Z0-9_-]/g, '');
  const existingIdx = rawId ? snapshotState.sections.findIndex((s) => s.id === rawId) : -1;
  const existing = existingIdx >= 0 ? snapshotState.sections[existingIdx] : null;

  const nextId = existing ? existing.id : rawId || `hs_${crypto.randomUUID().slice(0, 8)}`;
  const sourceMode: HomeSectionSourceMode =
    nextId === BUILTIN_TOP_WEEK_ID
      ? 'top_week'
      : r.sourceMode === 'api' || r.sourceMode === 'manual'
        ? r.sourceMode
        : existing?.sourceMode === 'api' || existing?.sourceMode === 'manual'
          ? existing.sourceMode
          : 'manual';

  const apiCheck = sanitizeHomeSectionApiConfig(
    r.apiConfig ?? existing?.apiConfig,
    sourceMode === 'api'
  );
  if (!apiCheck.ok) {
    return apiCheck;
  }

  const rawItems = Array.isArray(r.items) ? r.items : existing?.items ?? [];
  if (rawItems.length > MAX_ITEMS_PER_HOME_SECTION) {
    return {
      ok: false,
      error: `Maximum ${MAX_ITEMS_PER_HOME_SECTION} titres autorisés par section.`,
    };
  }

  const items: HomeSectionItem[] = [];
  if (sourceMode === 'manual' || Array.isArray(r.items)) {
    const seenKeys = new Set<string>();
    for (const candidate of rawItems) {
      const item = sanitizeSectionItem(candidate);
      if (!item) {
        return { ok: false, error: 'Un des éléments sélectionnés est invalide.' };
      }
      const key = `${item.item_type}:${item.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      items.push(item);
    }
  }

  if (items.length > MAX_ITEMS_PER_HOME_SECTION) {
    return {
      ok: false,
      error: `Maximum ${MAX_ITEMS_PER_HOME_SECTION} titres autorisés par section.`,
    };
  }

  if (!existing && snapshotState.sections.length >= MAX_HOME_SECTIONS) {
    return {
      ok: false,
      error: `Maximum ${MAX_HOME_SECTIONS} sections personnalisées atteints.`,
    };
  }

  const now = new Date().toISOString();
  const nextOrderRaw = Number(r.order);
  const maxOrder = snapshotState.sections.reduce((m, s) => Math.max(m, s.order), 0);
  const order = Number.isFinite(nextOrderRaw)
    ? Math.max(0, Math.min(9999, Math.trunc(nextOrderRaw)))
    : existing
      ? existing.order
      : maxOrder + 10;

  const isBuiltin =
    existing?.isBuiltin === true ||
    nextId === BUILTIN_LAST_SERIES_ID ||
    nextId === BUILTIN_TOP_WEEK_ID;

  const excludedItems =
    sourceMode === 'top_week'
      ? r.excludedItems !== undefined
        ? sanitizeExcludedItems(r.excludedItems)
        : existing?.excludedItems ?? []
      : undefined;

  const section: HomeCustomSection = {
    id: nextId,
    title,
    description: cleanText(r.description, 300),
    viewAllLabel:
      r.viewAllLabel !== undefined ? cleanText(r.viewAllLabel, 60) : existing?.viewAllLabel ?? '',
    viewAllPath:
      r.viewAllPath !== undefined
        ? sanitizeViewAllPath(r.viewAllPath)
        : existing?.viewAllPath ?? '',
    enabled: r.enabled !== false,
    order,
    sourceMode,
    ...(sourceMode !== 'top_week' ? { apiConfig: apiCheck.apiConfig } : {}),
    items: sourceMode === 'manual' ? items : existing?.items ?? items,
    ...(excludedItems ? { excludedItems } : {}),
    ...(isBuiltin ? { isBuiltin: true } : {}),
    createdAt: existing ? existing.createdAt : now,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    snapshotState.sections[existingIdx] = section;
  } else {
    snapshotState.sections.push(section);
  }
  if (nextId === BUILTIN_LAST_SERIES_ID) {
    snapshotState.builtinLastSeriesSeeded = true;
    snapshotState.builtinLastSeriesDeleted = false;
  }
  if (nextId === BUILTIN_TOP_WEEK_ID) {
    snapshotState.builtinTopWeekSeeded = true;
    snapshotState.builtinTopWeekDeleted = false;
  }
  snapshotState.sections = sortSections(snapshotState.sections);
  persistSnapshot();
  return { ok: true, section };
}

export function deleteHomeSection(id: string): boolean {
  const cleanId = cleanText(id, 64);
  if (!cleanId) return false;
  const prevLen = snapshotState.sections.length;
  snapshotState.sections = snapshotState.sections.filter((s) => s.id !== cleanId);
  if (snapshotState.sections.length === prevLen) return false;
  if (cleanId === BUILTIN_LAST_SERIES_ID) {
    snapshotState.builtinLastSeriesSeeded = true;
    snapshotState.builtinLastSeriesDeleted = true;
  }
  if (cleanId === BUILTIN_TOP_WEEK_ID) {
    snapshotState.builtinTopWeekSeeded = true;
    snapshotState.builtinTopWeekDeleted = true;
  }
  persistSnapshot();
  return true;
}
