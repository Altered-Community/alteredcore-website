import type { AdminSectionSlug, HistoryRevertStateFilter, HistorySourceFilter, HistoryStatusFilter } from './models';

export interface HistoryNavFilters {
  domain: string;
  level: 1 | 2 | 3 | null;
  familyId: number | null;
  printRef: string | null;
  entityType: string;
  entityKey: string;
  status: HistoryStatusFilter;
  revertState: HistoryRevertStateFilter;
  releaseVersion: number | null;
  category: string;
  mine: boolean;
  source: HistorySourceFilter;
  q: string;
  page: number;
  changeId: number | null;
  batchId: string | null;
}

export interface LoreNavState {
  q: string;
  unresolved: boolean;
  page: number;
  id: string | null;
  creating: boolean;
  familyId: number | null;
}

export interface RulingsNavState {
  q: string;
  familyId: number | null;
  page: number;
  id: string | null;
  creating: boolean;
}

export interface ReleasesNavState {
  tab: 'pending' | 'releases';
  page: number;
  entityType: string;
  mine: boolean;
}

export interface IndexNavState {
  buildId: number | null;
}

export interface BanlistsNavState {
  listKey: string;
}

export type CatalogTab = 'sets' | 'orgs' | 'artists';

export interface CatalogNavState {
  tab: CatalogTab;
  ref: string | null;
  creating: boolean;
  q: string;
}

export interface EffectsNavState {
  q: string;
  type: string;
  slot: string;
  page: number;
  id: number | null;
}

export interface AdminNavState {
  section: AdminSectionSlug;
  familyId: number | null;
  printRef: string | null;
  creating: boolean;
  q: string;
  type: string;
  page: number;
  history: HistoryNavFilters;
  lore: LoreNavState;
  rulings: RulingsNavState;
  releases: ReleasesNavState;
  index: IndexNavState;
  banlists: BanlistsNavState;
  catalog: CatalogNavState;
  effects: EffectsNavState;
}

const SECTION_TO_SEGMENT: Record<AdminSectionSlug, string> = {
  'cardref-cards': 'cards',
  'cardref-effects': 'effects',
  'cardref-catalog': 'catalog',
  'cardref-lore': 'lore',
  'cardref-rulings': 'rulings',
  'cardref-history': 'history',
  'cardref-releases': 'releases',
  'cardref-index': 'index',
  'cardref-formats': 'formats',
  'cardref-banlists': 'banlists',
};

const SEGMENT_TO_SECTION: Record<string, AdminSectionSlug> = {
  cards: 'cardref-cards',
  effects: 'cardref-effects',
  catalog: 'cardref-catalog',
  lore: 'cardref-lore',
  rulings: 'cardref-rulings',
  history: 'cardref-history',
  releases: 'cardref-releases',
  index: 'cardref-index',
  formats: 'cardref-formats',
  banlists: 'cardref-banlists',
};

const ALL_SECTIONS: readonly AdminSectionSlug[] = [
  'cardref-cards',
  'cardref-effects',
  'cardref-catalog',
  'cardref-lore',
  'cardref-rulings',
  'cardref-history',
  'cardref-releases',
  'cardref-index',
  'cardref-formats',
  'cardref-banlists',
];

export function parseSection(slug: string): AdminSectionSlug {
  if (ALL_SECTIONS.includes(slug as AdminSectionSlug)) return slug as AdminSectionSlug;
  return SEGMENT_TO_SECTION[slug] ?? 'cardref-cards';
}

export function sectionToSegment(section: string): string {
  return SECTION_TO_SEGMENT[parseSection(section)] ?? 'cards';
}

function parsePositiveInt(raw: string | null): number | null {
  if (!raw || !/^[1-9]\d*$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

function parseUuid(raw: string | null): string | null {
  return raw && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw) ? raw.toLowerCase() : null;
}

function parseLevel(raw: string | null): 1 | 2 | 3 | null {
  if (raw === '1') return 1;
  if (raw === '2') return 2;
  if (raw === '3') return 3;
  return null;
}

function parseStatus(raw: string | null): HistoryStatusFilter {
  if (raw === 'draft' || raw === 'published' || raw === 'reverted') return raw;
  return '';
}

function parseRevertState(raw: string | null): HistoryRevertStateFilter {
  if (raw === 'active' || raw === 'reverted' || raw === 'revert_action') return raw;
  return '';
}

function parseSource(raw: string | null): HistorySourceFilter {
  if (raw === 'admin' || raw === 'import') return raw;
  return '';
}

function parseCatalogTab(raw: string | null): CatalogTab {
  if (raw === 'orgs' || raw === 'artists') return raw;
  return 'sets';
}

export function defaultHistoryFilters(): HistoryNavFilters {
  return {
    domain: '',
    level: null,
    familyId: null,
    printRef: null,
    entityType: '',
    entityKey: '',
    status: '',
    revertState: '',
    releaseVersion: null,
    category: '',
    mine: false,
    source: '',
    q: '',
    page: 1,
    changeId: null,
    batchId: null,
  };
}

export function defaultLoreState(): LoreNavState {
  return { q: '', unresolved: false, page: 1, id: null, creating: false, familyId: null };
}

export function defaultRulingsState(): RulingsNavState {
  return { q: '', familyId: null, page: 1, id: null, creating: false };
}

export function defaultReleasesState(): ReleasesNavState {
  return { tab: 'pending', page: 1, entityType: '', mine: false };
}

export function defaultCatalogState(): CatalogNavState {
  return { tab: 'sets', ref: null, creating: false, q: '' };
}

export function defaultEffectsState(): EffectsNavState {
  return { q: '', type: '', slot: '', page: 1, id: null };
}

export function isPlainLeftClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

export function extractSectionFromPath(pathname: string): AdminSectionSlug | null {
  const match = /\/cardref\/([a-z-]+)(?:\/|$)/i.exec(pathname);
  if (!match) return null;
  return SEGMENT_TO_SECTION[match[1].toLowerCase()] ?? null;
}

/**
 * Reads URL path + query parameters scoped strictly to the active section so parameters from one
 * section (e.g. `?q=` or `?page=`) never leak into another section's initial state.
 */
export function readUrlStateFromUrl(rawUrl: string, defaultSection: AdminSectionSlug): AdminNavState {
  let pathname = '';
  let sp = new URLSearchParams();
  try {
    const parsed = new URL(rawUrl || '/', 'http://ac.local');
    pathname = parsed.pathname;
    sp = parsed.searchParams;
  } catch {
    // Keep empty defaults for malformed URLs.
  }

  const fromPath = extractSectionFromPath(pathname);
  const fromQuery = sp.get('section');
  const section = fromPath ?? (fromQuery ? parseSection(fromQuery) : defaultSection);
  const pageRaw = parsePositiveInt(sp.get('page'));
  const page = pageRaw ? Math.max(1, pageRaw) : 1;

  const base: AdminNavState = {
    section,
    familyId: null,
    printRef: null,
    creating: false,
    q: '',
    type: '',
    page: 1,
    history: defaultHistoryFilters(),
    lore: defaultLoreState(),
    rulings: defaultRulingsState(),
    releases: defaultReleasesState(),
    index: { buildId: null },
    banlists: { listKey: '' },
    catalog: defaultCatalogState(),
    effects: defaultEffectsState(),
  };

  switch (section) {
    case 'cardref-cards':
      base.familyId = parsePositiveInt(sp.get('family'));
      base.printRef = sp.get('print')?.trim() || null;
      base.creating = sp.get('new') === '1';
      base.q = sp.get('q') ?? '';
      base.type = sp.get('type') ?? '';
      base.page = page;
      break;
    case 'cardref-history': {
      const rawStatus = parseStatus(sp.get('status'));
      const rawRevertState = parseRevertState(sp.get('revertState'));
      const status: HistoryStatusFilter = rawStatus === 'reverted' ? '' : rawStatus;
      const revertState: HistoryRevertStateFilter = rawRevertState || (rawStatus === 'reverted' ? 'reverted' : '');
      base.history = {
        domain: sp.get('domain')?.trim() ?? '',
        level: parseLevel(sp.get('level')),
        familyId: parsePositiveInt(sp.get('family')),
        printRef: sp.get('print')?.trim() || null,
        entityType: sp.get('entityType')?.trim() ?? '',
        entityKey: sp.get('entityKey')?.trim() ?? '',
        status,
        revertState,
        releaseVersion: parsePositiveInt(sp.get('release')),
        category: sp.get('category')?.trim() ?? '',
        mine: sp.get('mine') === '1',
        source: parseSource(sp.get('source')),
        q: sp.get('q') ?? '',
        page,
        changeId: parsePositiveInt(sp.get('change')),
        batchId: parseUuid(sp.get('batch')?.trim() || null),
      };
      break;
    }
    case 'cardref-lore':
      base.lore = {
        q: sp.get('q') ?? '',
        unresolved: sp.get('unresolved') === '1',
        page,
        id: parseUuid(sp.get('id')),
        creating: sp.get('new') === '1',
        familyId: parsePositiveInt(sp.get('family')),
      };
      break;
    case 'cardref-rulings':
      base.rulings = {
        q: sp.get('q') ?? '',
        familyId: parsePositiveInt(sp.get('family')),
        page,
        id: parseUuid(sp.get('id')),
        creating: sp.get('new') === '1',
      };
      break;
    case 'cardref-releases':
      base.releases = {
        tab: sp.get('tab') === 'releases' ? 'releases' : 'pending',
        page,
        entityType: sp.get('type')?.trim() ?? '',
        mine: sp.get('mine') === '1',
      };
      break;
    case 'cardref-index':
      base.index = {
        buildId: parsePositiveInt(sp.get('build')),
      };
      break;
    case 'cardref-banlists': {
      const listKeyRaw = sp.get('list')?.trim() ?? '';
      base.banlists = {
        listKey: listKeyRaw === 'shared' ? 'group:constructed' : listKeyRaw,
      };
      break;
    }
    case 'cardref-catalog':
      base.catalog = {
        tab: parseCatalogTab(sp.get('tab')),
        ref: sp.get('ref')?.trim() || null,
        creating: sp.get('new') === '1',
        q: sp.get('q') ?? '',
      };
      break;
    case 'cardref-effects':
      base.effects = {
        q: sp.get('q') ?? '',
        type: sp.get('type')?.trim() ?? '',
        slot: sp.get('slot')?.trim() ?? '',
        page,
        id: parsePositiveInt(sp.get('id')),
      };
      break;
    default:
      break;
  }

  return base;
}

export function buildSectionQueryParams(next: AdminNavState): Record<string, string> {
  const params: Record<string, string> = {};

  switch (next.section) {
    case 'cardref-history': {
      const h = next.history;
      if (h.changeId) {
        params['change'] = String(h.changeId);
      } else if (h.batchId) {
        params['batch'] = h.batchId;
      } else {
        if (h.domain) params['domain'] = h.domain;
        if (h.level) params['level'] = String(h.level);
        if (h.familyId) params['family'] = String(h.familyId);
        if (h.printRef) params['print'] = h.printRef;
        if (h.entityType) params['entityType'] = h.entityType;
        if (h.entityKey) params['entityKey'] = h.entityKey;
        if (h.status) params['status'] = h.status;
        if (h.revertState) params['revertState'] = h.revertState;
        if (h.releaseVersion) params['release'] = String(h.releaseVersion);
        if (h.category) params['category'] = h.category;
        if (h.mine) params['mine'] = '1';
        if (h.source) params['source'] = h.source;
        if (h.q) params['q'] = h.q;
        if (h.page > 1) params['page'] = String(h.page);
      }
      break;
    }
    case 'cardref-lore': {
      const l = next.lore;
      if (l.id) params['id'] = l.id;
      else if (l.creating) {
        params['new'] = '1';
        if (l.familyId) params['family'] = String(l.familyId);
      } else {
        if (l.q) params['q'] = l.q;
        if (l.unresolved) params['unresolved'] = '1';
        if (l.page > 1) params['page'] = String(l.page);
      }
      break;
    }
    case 'cardref-rulings': {
      const r = next.rulings;
      if (r.id) params['id'] = r.id;
      else if (r.creating) {
        params['new'] = '1';
        if (r.familyId) params['family'] = String(r.familyId);
      } else {
        if (r.q) params['q'] = r.q;
        if (r.familyId) params['family'] = String(r.familyId);
        if (r.page > 1) params['page'] = String(r.page);
      }
      break;
    }
    case 'cardref-releases': {
      const rel = next.releases;
      if (rel.tab === 'releases') {
        params['tab'] = 'releases';
      } else {
        if (rel.entityType) params['type'] = rel.entityType;
        if (rel.mine) params['mine'] = '1';
        if (rel.page > 1) params['page'] = String(rel.page);
      }
      break;
    }
    case 'cardref-index': {
      if (next.index.buildId) params['build'] = String(next.index.buildId);
      break;
    }
    case 'cardref-banlists': {
      if (next.banlists.listKey) params['list'] = next.banlists.listKey;
      break;
    }
    case 'cardref-catalog': {
      const c = next.catalog;
      if (c.tab !== 'sets') params['tab'] = c.tab;
      if (c.creating) params['new'] = '1';
      else if (c.ref) params['ref'] = c.ref;
      if (c.q) params['q'] = c.q;
      break;
    }
    case 'cardref-effects': {
      const e = next.effects;
      if (e.q) params['q'] = e.q;
      if (e.type) params['type'] = e.type;
      if (e.slot) params['slot'] = e.slot;
      if (e.page > 1) params['page'] = String(e.page);
      if (e.id) params['id'] = String(e.id);
      break;
    }
    case 'cardref-cards': {
      if (next.creating) params['new'] = '1';
      if (next.familyId) params['family'] = String(next.familyId);
      if (next.printRef) params['print'] = next.printRef;
      if (!next.familyId && !next.printRef && !next.creating) {
        if (next.q) params['q'] = next.q;
        if (next.type) params['type'] = next.type;
        if (next.page > 1) params['page'] = String(next.page);
      }
      break;
    }
    default:
      break;
  }

  return params;
}
