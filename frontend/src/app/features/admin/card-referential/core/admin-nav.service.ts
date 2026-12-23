import { DestroyRef, Service, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type CanDeactivateFn, NavigationEnd, Router } from '@angular/router';
import {
  buildSectionQueryParams,
  defaultCatalogState,
  defaultEffectsState,
  defaultHistoryFilters,
  defaultLoreState,
  defaultReleasesState,
  defaultRulingsState,
  extractSectionFromPath,
  isPlainLeftClick,
  parseSection,
  readUrlStateFromUrl,
  sectionToSegment,
  type AdminNavState,
  type CatalogNavState,
  type EffectsNavState,
  type HistoryNavFilters,
  type LoreNavState,
  type ReleasesNavState,
  type RulingsNavState,
} from './admin-nav-url';
import { ALTERED_CORE } from './cardref-host.token';

export {
  sectionToSegment,
  type AdminNavState,
  type BanlistsNavState,
  type CatalogNavState,
  type CatalogTab,
  type EffectsNavState,
  type HistoryNavFilters,
  type IndexNavState,
  type LoreNavState,
  type ReleasesNavState,
  type RulingsNavState,
} from './admin-nav-url';

export type UnsavedGuard = (next: AdminNavState, current: AdminNavState) => boolean | Promise<boolean>;

@Service()
export class AdminNavService {
  private readonly host = inject(ALTERED_CORE);
  private readonly router = inject(Router, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly defaultSection = parseSection(this.host.page.slug);
  readonly state = signal<AdminNavState>(readUrlStateFromUrl(this.initialUrl(), this.defaultSection));

  private readonly unsavedGuards = new Set<UnsavedGuard>();
  private bypassGuardDepth = 0;
  private committingRouteNavCount = 0;

  constructor() {
    if (this.hasRouterNavigation()) {
      this.router!.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
        if (!(event instanceof NavigationEnd)) return;
        const url = event.urlAfterRedirects;
        if (this.committingRouteNavCount > 0) return;
        if (!extractSectionFromPath(url.split('?', 1)[0] ?? '')) return;
        this.state.set(readUrlStateFromUrl(url, this.defaultSection));
      });
    }
  }

  /**
   * Registers a guard evaluated before navigations (including sidebar route switches and browser back/forward).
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

  /** Evaluated by Angular Router `canDeactivate` when navigating away via sidebar links or browser history. */
  async confirmRouteDeactivate(nextUrl?: string): Promise<boolean> {
    if (this.committingRouteNavCount > 0 || this.bypassGuardDepth > 0 || this.unsavedGuards.size === 0) {
      return true;
    }
    const next = readUrlStateFromUrl(nextUrl ?? '', this.defaultSection);
    return this.checkGuards(next, this.state());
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
    if (!this.hasRouterNavigation()) return;
    const queryParams = { family: String(familyId), print: printRef };
    this.trackRouteCommit(this.router!.navigate(['/admin/cardref', 'cards'], { queryParams, replaceUrl: true }));
  }

  /** Builds a canonical Angular SPA URL for a CardRef section (`/admin/cardref/<slug>?...`). */
  sectionUrl(section: string, params: Record<string, string | number | null | undefined> = {}): string {
    const seg = sectionToSegment(section);
    const usp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== null && v !== undefined && v !== '') usp.set(k, String(v));
    }
    const qs = usp.toString();
    const base = this.host.baseUrl.replace(/\/+$/, '');
    return `${base}/admin/cardref/${seg}${qs ? `?${qs}` : ''}`;
  }

  private initialUrl(): string {
    if (this.hasRouterNavigation() && this.router!.url && this.router!.url !== '/') {
      return this.router!.url;
    }
    if (typeof window !== 'undefined') {
      return `${window.location.pathname}${window.location.search}`;
    }
    return `/admin/cardref/${sectionToSegment(this.defaultSection)}`;
  }

  private hasRouterNavigation(): boolean {
    return !!this.router && this.router.config.length > 0;
  }

  private trackRouteCommit(nav$: Promise<boolean>, onDone?: (navigated: boolean) => void): void {
    this.committingRouteNavCount++;
    void nav$
      .then((navigated) => onDone?.(navigated))
      .catch(() => undefined)
      .finally(() => {
        this.committingRouteNavCount = Math.max(0, this.committingRouteNavCount - 1);
      });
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
    const segment = sectionToSegment(next.section);
    const queryParams = buildSectionQueryParams(next);

    if (this.hasRouterNavigation()) {
      this.trackRouteCommit(
        this.router!.navigate(['/admin/cardref', segment], { queryParams, replaceUrl: replace }),
        (navigated) => {
          if (navigated) {
            this.state.set(next);
          }
        },
      );
      return;
    }

    this.state.set(next);
  }
}

export const cardRefUnsavedGuard: CanDeactivateFn<unknown> = (_component, _currentRoute, _currentState, nextState) => {
  const nav = inject(AdminNavService);
  return nav.confirmRouteDeactivate(nextState?.url);
};
