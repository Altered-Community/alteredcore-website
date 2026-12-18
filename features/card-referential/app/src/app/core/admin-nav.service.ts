import { Service, inject, signal } from '@angular/core';
import { ALTERED_CORE } from '../embed/host';
import type { AdminSectionSlug } from './models';

export interface AdminNavState {
  section: AdminSectionSlug;
  familyId: number | null;
  printRef: string | null;
  creating: boolean;
  q: string;
  type: string;
  page: number;
}

function parseSection(slug: string): AdminSectionSlug {
  if (slug === 'cardref-effects' || slug === 'cardref-catalog') return slug;
  return 'cardref-cards';
}

function readUrlState(defaultSection: AdminSectionSlug): AdminNavState {
  const sp = new URLSearchParams(window.location.search);
  const sec = sp.get('section');
  const famRaw = sp.get('family');
  const familyId = famRaw && /^\d+$/.test(famRaw) ? Number(famRaw) : null;
  const printRef = sp.get('print')?.trim() || null;
  const creating = sp.get('new') === '1';
  const pageRaw = sp.get('page');
  return {
    section: sec ? parseSection(sec) : defaultSection,
    familyId,
    printRef,
    creating,
    q: sp.get('q') ?? '',
    type: sp.get('type') ?? '',
    page: pageRaw && /^\d+$/.test(pageRaw) ? Math.max(1, Number(pageRaw)) : 1,
  };
}

@Service()
export class AdminNavService {
  private readonly host = inject(ALTERED_CORE);
  private readonly defaultSection = parseSection(this.host.page.slug);
  readonly state = signal<AdminNavState>(readUrlState(this.defaultSection));

  constructor() {
    window.addEventListener('popstate', () => {
      this.state.set(readUrlState(this.defaultSection));
    });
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

  openSearch(q?: string, type?: string, page = 1): void {
    const cur = this.state();
    this.navigate({
      section: 'cardref-cards',
      familyId: null,
      printRef: null,
      creating: false,
      q: q ?? cur.q,
      type: type ?? cur.type,
      page,
    });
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

  private navigate(next: AdminNavState): void {
    this.state.set(next);
    const usp = new URLSearchParams();
    usp.set('section', next.section);
    if (next.creating) usp.set('new', '1');
    if (next.familyId) usp.set('family', String(next.familyId));
    if (next.printRef) usp.set('print', next.printRef);
    if (!next.familyId && !next.printRef && !next.creating) {
      if (next.q) usp.set('q', next.q);
      if (next.type) usp.set('type', next.type);
      if (next.page > 1) usp.set('page', String(next.page));
    }
    const url = `${window.location.pathname}?${usp.toString()}`;
    window.history.pushState(null, '', url);
  }
}
