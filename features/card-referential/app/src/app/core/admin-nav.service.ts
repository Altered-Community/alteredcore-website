import { DestroyRef, Service, inject, signal } from '@angular/core';
import { ALTERED_CORE } from '../embed/host';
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

export type UnsavedGuard = (next: AdminNavState, current: AdminNavState) => boolean | Promise<boolean>;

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

function parseSection(slug: string): AdminSectionSlug {
  return ALL_SECTIONS.includes(slug as AdminSectionSlug) ? (slug as AdminSectionSlug) : 'cardref-cards';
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

function defaultHistoryFilters(): HistoryNavFilters {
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

function defaultLoreState(): LoreNavState {
  return { q: '', unresolved: false, page: 1, id: null, creating: false, familyId: null };
}

function defaultRulingsState(): RulingsNavState {
  return { q: '', familyId: null, page: 1, id: null, creating: false };
}

function defaultReleasesState(): ReleasesNavState {
  return { tab: 'pending', page: 1, entityType: '', mine: false };
}

function defaultCatalogState(): CatalogNavState {
  return { tab: 'sets', ref: null, creating: false, q: '' };
}

function defaultEffectsState(): EffectsNavState {
  return { q: '', type: '', slot: '', page: 1, id: null };
}

function isPlainLeftClick(event: MouseEvent): boolean {
  return !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0);
}

/**
 * Reads URL query parameters scoped strictly to the active section so parameters from one
 * section (e.g. `?q=` or `?page=`) never leak into another section's initial state.
 */
function readUrlState(defaultSection: AdminSectionSlug): AdminNavState {
  const sp = new URLSearchParams(window.location.search);
  const sec = sp.get('section');
  const section = sec ? parseSection(sec) : defaultSection;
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

@Service()
export class AdminNavService {
  private readonly host = inject(ALTERED_CORE);
  private readonly destroyRef = inject(DestroyRef);
  private readonly defaultSection = parseSection(this.host.page.slug);
  readonly state = signal<AdminNavState>(readUrlState(this.defaultSection));

  private readonly unsavedGuards = new Set<UnsavedGuard>();
  private bypassGuardDepth = 0;
  private lastUrl = `${window.location.pathname}${window.location.search}`;

  constructor() {
    const onPopState = () => {
      const next = readUrlState(this.defaultSection);
      const nextUrl = `${window.location.pathname}${window.location.search}`;
      if (this.unsavedGuards.size === 0 || this.bypassGuardDepth > 0) {
        this.lastUrl = nextUrl;
        this.state.set(next);
        return;
      }
      const prevUrl = this.lastUrl;
      const current = this.state();
      void this.checkGuards(next, current).then((allowed) => {
        if (allowed) {
          this.lastUrl = nextUrl;
          this.state.set(next);
        } else {
          window.history.pushState(null, '', prevUrl);
        }
      });
    };
    window.addEventListener('popstate', onPopState);
    this.destroyRef.onDestroy(() => window.removeEventListener('popstate', onPopState));
  }

  /**
   * Registers a guard evaluated before navigations (including browser back/forward).
   * Return `false` (or resolve `false`) to cancel navigation. Call the returned callback on cleanup.
   */
  registerUnsavedGuard(guard: UnsavedGuard): () => void {
    this.unsavedGuards.add(guard);
    return () => {
      this.unsavedGuards.delete(guard);
    };
  }

  /** Runs a post-save programmatic redirect without triggering unsaved-changes prompts. */
  runWithoutGuard<T>(fn: () => T): T {
    this.bypassGuardDepth++;
    try {
      return fn();
    } finally {
      this.bypassGuardDepth--;
    }
  }

  openFamily(familyId: number, printRef: string | null = null): void {
    this.navigate({
      ...this.state(),
      section: 'cardref-cards',
      familyId,
      printRef,
      creating: false,
    });
  }

  openPrint(printRef: string, familyId: number | null = null): void {
    this.navigate({
      ...this.state(),
      section: 'cardref-cards',
      familyId,
      printRef,
      creating: false,
    });
  }

  openCreateFamily(): void {
    this.navigate({
      ...this.state(),
      section: 'cardref-cards',
      familyId: null,
      printRef: null,
      creating: true,
    });
  }

  openSearch(q?: string, type?: string, page = 1, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-cards',
        familyId: null,
        printRef: null,
        creating: false,
        q: q ?? cur.q,
        type: type ?? cur.type,
        page,
      },
      replace,
    );
  }

  openHistory(patch: Partial<HistoryNavFilters> = {}, replace = false): void {
    const cur = this.state();
    const hasDetailKey = 'changeId' in patch || 'batchId' in patch;
    this.navigate(
      {
        ...cur,
        section: 'cardref-history',
        history: {
          ...cur.history,
          ...(hasDetailKey ? {} : { changeId: null, batchId: null }),
          ...patch,
        },
      },
      replace,
    );
  }

  openLore(patch: Partial<LoreNavState> = {}, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-lore',
        lore: { ...cur.lore, ...patch },
      },
      replace,
    );
  }

  openRulings(patch: Partial<RulingsNavState> = {}, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-rulings',
        rulings: { ...cur.rulings, ...patch },
      },
      replace,
    );
  }

  openReleases(patch: Partial<ReleasesNavState> = {}, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-releases',
        releases: { ...cur.releases, ...patch },
      },
      replace,
    );
  }

  openIndex(buildId: number | null = null, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-index',
        index: { buildId },
      },
      replace,
    );
  }

  openFormats(replace = false): void {
    this.navigate({ ...this.state(), section: 'cardref-formats' }, replace);
  }

  openBanlists(listKey = '', replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-banlists',
        banlists: { listKey },
      },
      replace,
    );
  }

  openCatalog(patch: Partial<CatalogNavState> = {}, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-catalog',
        catalog: { ...cur.catalog, ...patch },
      },
      replace,
    );
  }

  openEffects(patch: Partial<EffectsNavState> = {}, replace = false): void {
    const cur = this.state();
    this.navigate(
      {
        ...cur,
        section: 'cardref-effects',
        effects: { ...cur.effects, ...patch },
      },
      replace,
    );
  }

  openHistoryFromLink(event: MouseEvent, patch: Partial<HistoryNavFilters>): void {
    this.openFromLink(event, () => this.openHistory({ ...defaultHistoryFilters(), ...patch }));
  }

  openFamilyFromLink(event: MouseEvent, familyId: number, printRef: string | null = null): void {
    this.openFromLink(event, () => this.openFamily(familyId, printRef));
  }

  openLoreFromLink(event: MouseEvent, patch: Partial<LoreNavState> = {}): void {
    this.openFromLink(event, () => this.openLore({ ...defaultLoreState(), ...patch }));
  }

  openRulingsFromLink(event: MouseEvent, patch: Partial<RulingsNavState> = {}): void {
    this.openFromLink(event, () => this.openRulings({ ...defaultRulingsState(), ...patch }));
  }

  openReleasesFromLink(event: MouseEvent, patch: Partial<ReleasesNavState> = {}): void {
    this.openFromLink(event, () => this.openReleases({ ...defaultReleasesState(), ...patch }));
  }

  openIndexFromLink(event: MouseEvent, buildId: number | null = null): void {
    this.openFromLink(event, () => this.openIndex(buildId));
  }

  openFormatsFromLink(event: MouseEvent): void {
    this.openFromLink(event, () => this.openFormats());
  }

  openBanlistsFromLink(event: MouseEvent, listKey = ''): void {
    this.openFromLink(event, () => this.openBanlists(listKey));
  }

  openCatalogFromLink(event: MouseEvent, patch: Partial<CatalogNavState> = {}): void {
    this.openFromLink(event, () => this.openCatalog({ ...defaultCatalogState(), ...patch }));
  }

  openEffectsFromLink(event: MouseEvent, patch: Partial<EffectsNavState> = {}): void {
    this.openFromLink(event, () => this.openEffects({ ...defaultEffectsState(), ...patch }));
  }

  resetHistoryFilters(): void {
    const cur = this.state();
    this.navigate({
      ...cur,
      section: 'cardref-history',
      history: defaultHistoryFilters(),
    });
  }

  openHistoryChange(changeId: number): void {
    this.openHistory({ changeId, batchId: null });
  }

  openHistoryBatch(batchId: string): void {
    this.openHistory({ batchId, changeId: null });
  }

  closeHistoryDetail(): void {
    this.openHistory({ changeId: null, batchId: null });
  }

  syncPrintUrl(familyId: number, printRef: string): void {
    const usp = new URLSearchParams();
    usp.set('section', 'cardref-cards');
    usp.set('family', String(familyId));
    usp.set('print', printRef);
    const url = `${window.location.pathname}?${usp.toString()}`;
    this.lastUrl = url;
    window.history.replaceState(null, '', url);
  }

  phpSectionUrl(section: string, params: Record<string, string | number | null | undefined> = {}): string {
    const usp = new URLSearchParams();
    usp.set('section', section);
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') usp.set(k, String(v));
    }
    return `${this.host.baseUrl}/admin/feature?${usp.toString()}`;
  }

  private openFromLink(event: MouseEvent, action: () => void): void {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    action();
  }

  private async checkGuards(next: AdminNavState, current: AdminNavState): Promise<boolean> {
    for (const guard of this.unsavedGuards) {
      const ok = await guard(next, current);
      if (!ok) return false;
    }
    return true;
  }

  private navigate(next: AdminNavState, replace = false): void {
    const cur = this.state();
    const shouldGuard =
      this.unsavedGuards.size > 0 && this.bypassGuardDepth === 0 && (!replace || next.section !== cur.section);
    if (!shouldGuard) {
      this.commitNavigate(next, replace);
      return;
    }
    void this.checkGuards(next, cur).then((allowed) => {
      if (allowed) this.commitNavigate(next, replace);
    });
  }

  private commitNavigate(next: AdminNavState, replace: boolean): void {
    this.state.set(next);
    const usp = new URLSearchParams();
    usp.set('section', next.section);

    switch (next.section) {
      case 'cardref-history': {
        const h = next.history;
        if (h.changeId) {
          usp.set('change', String(h.changeId));
        } else if (h.batchId) {
          usp.set('batch', h.batchId);
        } else {
          if (h.domain) usp.set('domain', h.domain);
          if (h.level) usp.set('level', String(h.level));
          if (h.familyId) usp.set('family', String(h.familyId));
          if (h.printRef) usp.set('print', h.printRef);
          if (h.entityType) usp.set('entityType', h.entityType);
          if (h.entityKey) usp.set('entityKey', h.entityKey);
          if (h.status) usp.set('status', h.status);
          if (h.revertState) usp.set('revertState', h.revertState);
          if (h.releaseVersion) usp.set('release', String(h.releaseVersion));
          if (h.category) usp.set('category', h.category);
          if (h.mine) usp.set('mine', '1');
          if (h.source) usp.set('source', h.source);
          if (h.q) usp.set('q', h.q);
          if (h.page > 1) usp.set('page', String(h.page));
        }
        break;
      }
      case 'cardref-lore': {
        const l = next.lore;
        if (l.id) usp.set('id', l.id);
        else if (l.creating) {
          usp.set('new', '1');
          if (l.familyId) usp.set('family', String(l.familyId));
        } else {
          if (l.q) usp.set('q', l.q);
          if (l.unresolved) usp.set('unresolved', '1');
          if (l.page > 1) usp.set('page', String(l.page));
        }
        break;
      }
      case 'cardref-rulings': {
        const r = next.rulings;
        if (r.id) usp.set('id', r.id);
        else if (r.creating) {
          usp.set('new', '1');
          if (r.familyId) usp.set('family', String(r.familyId));
        } else {
          if (r.q) usp.set('q', r.q);
          if (r.familyId) usp.set('family', String(r.familyId));
          if (r.page > 1) usp.set('page', String(r.page));
        }
        break;
      }
      case 'cardref-releases': {
        const rel = next.releases;
        if (rel.tab === 'releases') {
          usp.set('tab', 'releases');
        } else {
          if (rel.entityType) usp.set('type', rel.entityType);
          if (rel.mine) usp.set('mine', '1');
          if (rel.page > 1) usp.set('page', String(rel.page));
        }
        break;
      }
      case 'cardref-index': {
        if (next.index.buildId) usp.set('build', String(next.index.buildId));
        break;
      }
      case 'cardref-banlists': {
        if (next.banlists.listKey) usp.set('list', next.banlists.listKey);
        break;
      }
      case 'cardref-catalog': {
        const c = next.catalog;
        if (c.tab !== 'sets') usp.set('tab', c.tab);
        if (c.creating) usp.set('new', '1');
        else if (c.ref) usp.set('ref', c.ref);
        if (c.q) usp.set('q', c.q);
        break;
      }
      case 'cardref-effects': {
        const e = next.effects;
        if (e.q) usp.set('q', e.q);
        if (e.type) usp.set('type', e.type);
        if (e.slot) usp.set('slot', e.slot);
        if (e.page > 1) usp.set('page', String(e.page));
        if (e.id) usp.set('id', String(e.id));
        break;
      }
      case 'cardref-cards': {
        if (next.creating) usp.set('new', '1');
        if (next.familyId) usp.set('family', String(next.familyId));
        if (next.printRef) usp.set('print', next.printRef);
        if (!next.familyId && !next.printRef && !next.creating) {
          if (next.q) usp.set('q', next.q);
          if (next.type) usp.set('type', next.type);
          if (next.page > 1) usp.set('page', String(next.page));
        }
        break;
      }
      default:
        break;
    }

    const url = `${window.location.pathname}?${usp.toString()}`;
    this.lastUrl = url;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }
}
