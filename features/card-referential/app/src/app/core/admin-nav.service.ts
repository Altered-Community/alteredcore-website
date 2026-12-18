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

export interface AdminNavState {
  section: AdminSectionSlug;
  familyId: number | null;
  printRef: string | null;
  creating: boolean;
  q: string;
  type: string;
  page: number;
  history: HistoryNavFilters;
}

function parseSection(slug: string): AdminSectionSlug {
  if (slug === 'cardref-effects' || slug === 'cardref-catalog' || slug === 'cardref-history') return slug;
  return 'cardref-cards';
}

function parsePositiveInt(raw: string | null): number | null {
  return raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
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

function readUrlState(defaultSection: AdminSectionSlug): AdminNavState {
  const sp = new URLSearchParams(window.location.search);
  const sec = sp.get('section');
  const section = sec ? parseSection(sec) : defaultSection;
  const familyId = parsePositiveInt(sp.get('family'));
  const printRef = sp.get('print')?.trim() || null;
  const creating = sp.get('new') === '1';
  const pageRaw = parsePositiveInt(sp.get('page'));
  const page = pageRaw ? Math.max(1, pageRaw) : 1;
  const rawStatus = parseStatus(sp.get('status'));
  const rawRevertState = parseRevertState(sp.get('revertState'));
  const status: HistoryStatusFilter = rawStatus === 'reverted' ? '' : rawStatus;
  const revertState: HistoryRevertStateFilter = rawRevertState || (rawStatus === 'reverted' ? 'reverted' : '');

  return {
    section,
    familyId,
    printRef,
    creating,
    q: sp.get('q') ?? '',
    type: sp.get('type') ?? '',
    page,
    history: {
      domain: sp.get('domain')?.trim() ?? '',
      level: parseLevel(sp.get('level')),
      familyId,
      printRef,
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
      batchId: sp.get('batch')?.trim() || null,
    },
  };
}

@Service()
export class AdminNavService {
  private readonly host = inject(ALTERED_CORE);
  private readonly destroyRef = inject(DestroyRef);
  private readonly defaultSection = parseSection(this.host.page.slug);
  readonly state = signal<AdminNavState>(readUrlState(this.defaultSection));

  constructor() {
    const onPopState = () => {
      this.state.set(readUrlState(this.defaultSection));
    };
    window.addEventListener('popstate', onPopState);
    this.destroyRef.onDestroy(() => window.removeEventListener('popstate', onPopState));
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
    this.navigate({
      ...cur,
      section: 'cardref-cards',
      familyId: null,
      printRef: null,
      creating: false,
      q: q ?? cur.q,
      type: type ?? cur.type,
      page,
    }, replace);
  }

  openHistory(patch: Partial<HistoryNavFilters> = {}, replace = false): void {
    const cur = this.state();
    const nextHistory: HistoryNavFilters = {
      ...cur.history,
      ...patch,
    };
    this.navigate({
      ...cur,
      section: 'cardref-history',
      history: nextHistory,
    }, replace);
  }

  openHistoryFromLink(event: MouseEvent, patch: Partial<HistoryNavFilters>): void {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    this.openHistory({ ...defaultHistoryFilters(), ...patch });
  }

  openFamilyFromLink(event: MouseEvent, familyId: number, printRef: string | null = null): void {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    this.openFamily(familyId, printRef);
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
    window.history.replaceState(null, '', `${window.location.pathname}?${usp.toString()}`);
  }

  publicBaseUrl(): string {
    return this.host.baseUrl;
  }

  phpSectionUrl(section: string, params: Record<string, string | number | null | undefined> = {}): string {
    const usp = new URLSearchParams();
    usp.set('section', section);
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') usp.set(k, String(v));
    }
    return `${this.host.baseUrl}/admin/feature?${usp.toString()}`;
  }

  private navigate(next: AdminNavState, replace = false): void {
    this.state.set(next);
    const usp = new URLSearchParams();
    usp.set('section', next.section);

    if (next.section === 'cardref-history') {
      const h = next.history;
      if (h.changeId) {
        // Keep detail URLs clean & shareable while preserving list filters in memory for "Back to list".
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
    } else {
      if (next.creating) usp.set('new', '1');
      if (next.familyId) usp.set('family', String(next.familyId));
      if (next.printRef) usp.set('print', next.printRef);
      if (!next.familyId && !next.printRef && !next.creating) {
        if (next.q) usp.set('q', next.q);
        if (next.type) usp.set('type', next.type);
        if (next.page > 1) usp.set('page', String(next.page));
      }
    }

    const url = `${window.location.pathname}?${usp.toString()}`;
    if (replace) window.history.replaceState(null, '', url);
    else window.history.pushState(null, '', url);
  }
}
