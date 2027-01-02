import { Service, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map, type Observable } from 'rxjs';
import { CardCatalogService } from '../shared/domain/card-catalog.service';
import {
  defaultEnvironment,
  defaultFilters,
  filterChips,
  isAccountSource,
  legalFormat,
  removeChip,
  toSearchParams,
  type CardSource,
  type SearchFilters,
} from '../shared/domain/card-filters';
import type { Card, DeckFormat } from '../shared/domain/models';
import { allowedInFormat } from '../shared/domain/format-rules';
import { FormatsService } from '../shared/domain/formats.service';
import { OwnedCardsService } from '../shared/domain/owned-cards.service';
import { AuthSession } from '../../core/host/auth-session';
import { hostConfig, resolvedUniquesFrontierFormat } from '../../core/host/host-config';

export const PAGE_SIZE: Record<CardSource, number> = { all: 36, collection: 36, owned: 36, favorites: 36 };

/** A page still loading after this long gets a « still searching » notice. */
export const SLOW_MS = 3000;
/** Maximum consecutive empty pages auto-chained while the sentinel stays visible before pausing for manual continuation. */
export const MAX_EMPTY_AUTO_PAGES = 5;

/** Sources of the user's own cards (the site's endpoints): nothing to fetch for a guest. */
interface SearchQuery {
  source: CardSource;
  faction: string | null;
  /** The deck's format in the editor (Favoris: « légales »), `null` on the card browser. */
  format: DeckFormat | null;
  /** True on card browsers (`/pages/cards`, `/pages/ownership-collection`); false in Re:Builder editor (deckable types only). */
  browse: boolean;
  /** The formats' rules are loaded (decks API): « légales » filters with them from then on. */
  rulesLoaded: boolean;
  /** Resolved SearchApi Frontier season id when filtering by Frontier; reactive to async hostConfig updates. */
  frontierFormat: string | undefined;
  filters: SearchFilters;
  /** Bumped by `restart()` so that applying the same filters still refetches from page 1. */
  run: number;
}

/**
 * Where a page starts: a page number on the cards API, a cursor on the Uniques search API
 * (`null`: the first page). `page` counts the pages of the query.
 */
interface PageRequest {
  page: number;
  from: number | null;
}

/** A page of either API; `next` is where the following page starts, `null` at the end. */
interface ResultPage {
  member: Card[];
  totalItems: number;
  next: number | null;
  /** Number of items excluded client-side on this page (e.g. account « légales » post-filter). */
  filteredOut?: number;
}

interface LoadedPage {
  query: SearchQuery;
  page: number;
  res: ResultPage;
  ms: number;
}

interface SearchState {
  cards: Card[];
  seen: Set<string>;
  total: number | null;
  dropped: number;
  page: number;
  next: number | null;
  emptyPages: number;
  timings: number[];
}

const FIRST_PAGE: PageRequest = { page: 1, from: null };

function emptyState(source: CardSource, guest: boolean): SearchState {
  return guest && isAccountSource(source)
    ? { cards: [], seen: new Set(), total: 0, dropped: 0, page: 0, next: null, emptyPages: 0, timings: [] }
    : { cards: [], seen: new Set(), total: null, dropped: 0, page: 0, next: null, emptyPages: 0, timings: [] };
}

/**
 * Infinite card search: the Uniques tab on the Uniques search API, the others on the cards API.
 * `wantMore` is driven by an IntersectionObserver sentinel placed ~3 viewports
 * ahead; while it stays true, pages are chained back-to-back so a fast flick never shows an empty tail.
 */
@Service({ autoProvided: false })
export class CardSearchStore {
  private readonly catalog = inject(CardCatalogService);
  private readonly owned = inject(OwnedCardsService);
  private readonly formats = inject(FormatsService);
  private readonly auth = inject(AuthSession);

  readonly source = signal<CardSource>('all');
  readonly faction = signal<string | null>(null);
  readonly format = signal<DeckFormat | null>(null);
  readonly browse = signal(false);
  readonly filters = signal<SearchFilters>(defaultFilters('all'));
  private readonly run = signal(0);
  /**
   * `configure()` has run: no request before, since the query depends on the context (the editor's deck: its hero's
   * faction and its format, known once the deck is open). Meanwhile the search reads as loading.
   */
  readonly configured = signal(false);
  /** Last `memoryKey` configured on this store (persists across `CardSearch` unmount/remount in Re:Builder). */
  readonly configuredKey = signal<string | null>(null);
  /** Grid/list layout preference persisted across Re:Builder view switches. */
  readonly resultsLayout = signal<'grid' | 'list'>('grid');
  /** Saved vertical scroll position before leaving the search view; cleared when a new search runs. */
  readonly savedScrollY = signal<number | null>(null);
  private readonly wantMore = signal(false);

  private readonly query = computed<SearchQuery>(() => {
    const source = this.source();
    const format = this.format();
    const filters = this.filters();
    return {
      source,
      faction: this.faction(),
      format,
      browse: this.browse(),
      rulesLoaded: legalFormat(source, filters, format) !== null && this.formats.loaded(),
      frontierFormat:
        source === 'all' && filters.environment === 'frontier'
          ? resolvedUniquesFrontierFormat(hostConfig().uniquesFrontierFormat)
          : undefined,
      filters,
      run: this.run(),
    };
  });
  /** Back to the first page whenever the query changes. */
  private readonly requestedPage = linkedSignal<SearchQuery, PageRequest>({ source: this.query, computation: () => FIRST_PAGE });
  /** A new query or page cancels the pending request, so a stale page never lands in the list. */
  private readonly pageRes = rxResource({
    params: () => {
      const query = this.query();
      if (!this.configured()) return undefined;
      return isAccountSource(query.source) && !this.auth.isLoggedIn() ? undefined : { query, request: this.requestedPage() };
    },
    stream: ({ params: { query, request } }) => {
      const started = performance.now();
      return this.fetchPage(query, request).pipe(
        map((res): LoadedPage => ({ query, page: request.page, res, ms: Math.round(performance.now() - started) })),
      );
    },
  });
  /** Pages accumulated for the current query; a failed page keeps the ones already shown. Drops account results on sign-out. */
  private readonly state = linkedSignal<{ query: SearchQuery; loggedIn: boolean; loaded: LoadedPage | undefined }, SearchState>({
    source: () => ({
      query: this.query(),
      loggedIn: this.auth.isLoggedIn(),
      loaded: this.pageRes.hasValue() ? this.pageRes.value() : undefined,
    }),
    computation: ({ query, loggedIn, loaded }, prev) => {
      if (isAccountSource(query.source) && !loggedIn) return emptyState(query.source, true);
      const authChanged = prev && isAccountSource(query.source) && prev.source.loggedIn !== loggedIn;
      const current = prev && prev.source.query === query && !authChanged ? prev.value : emptyState(query.source, !loggedIn);
      if (!loaded || loaded.query !== query || loaded.page <= current.page) return current;
      const seen = current.seen;
      const added: Card[] = [];
      for (const c of loaded.res.member) {
        if (!seen.has(c.reference)) {
          seen.add(c.reference);
          added.push(c);
        }
      }
      const cards = added.length ? [...current.cards, ...added] : current.cards;
      const dropped = current.dropped + (loaded.res.filteredOut ?? 0);
      const next = loaded.res.next;
      const emptyPages = added.length === 0 ? current.emptyPages + 1 : 0;
      return {
        cards,
        seen,
        total: next === null && cards.length === 0 ? 0 : Math.max(cards.length, loaded.res.totalItems - dropped),
        dropped,
        page: loaded.page,
        next,
        emptyPages,
        timings: [...current.timings, loaded.ms],
      };
    },
  });

  readonly cards = computed(() => this.state().cards);
  readonly total = computed(() => this.state().total);
  readonly page = computed(() => this.state().page);
  readonly loading = computed(() => !this.configured() || this.pageRes.isLoading());
  readonly error = computed(() => {
    const err = this.pageRes.error();
    if (!err) return null;
    const status = (err as { status?: number }).status;
    return status === 504 || status === 0
      ? $localize`:@@search.store.timeout:La recherche a pris trop de temps. Affinez les filtres (extension, coût, effet) et réessayez.`
      : $localize`:@@search.store.error:Impossible de charger les cartes.`;
  });
  readonly hasMore = computed(() => this.state().next !== null);
  /** True when auto-loading paused after `MAX_EMPTY_AUTO_PAGES` consecutive empty (e.g. client-filtered) pages. */
  readonly autoLoadPaused = computed(() => this.state().next !== null && this.state().emptyPages >= MAX_EMPTY_AUTO_PAGES);
  readonly chips = computed(() => filterChips(this.filters(), this.source(), this.format()));
  /** Timings of the last pages, for diagnostics / perf numbers. */
  readonly timings = computed(() => this.state().timings);

  /** The current page has been loading for more than `SLOW_MS`. */
  readonly slow = signal(false);

  constructor() {
    // Keeps loading pages while the sentinel stays visible.
    // Reading `state()` tracks query transitions even when page 1 resolves synchronously from the
    // session cache (`loading()` stays false and `page()` stays 1, e.g. clearing an artist filter).
    effect(() => {
      const s = this.state();
      if (!this.wantMore() || this.loading() || s.page === 0 || s.next === null || this.autoLoadPaused()) return;
      this.loadMore();
    });

    effect((onCleanup) => {
      this.slow.set(false);
      if (!this.pageRes.isLoading()) return;
      const timer = setTimeout(() => this.slow.set(true), SLOW_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /** `initial`: the filters to start from (the card browser's URL) in place of the tab's defaults. */
  configure(source: CardSource, faction: string | null, format: DeckFormat | null = null, initial?: SearchFilters, browse?: boolean): void {
    const changedSource = source !== this.source();
    const changedFormat = format !== this.format();
    const nextBrowse = browse ?? this.browse();
    const changedBrowse = nextBrowse !== this.browse();
    this.source.set(source);
    this.faction.set(faction);
    this.format.set(format);
    this.browse.set(nextBrowse);
    if (initial) this.filters.set(this.sanitizeFilters(initial, source, nextBrowse));
    else if (changedSource || changedBrowse) this.filters.set(defaultFilters(source, format, nextBrowse));
    // The deck's format changed on the unified search tab: Frontier on or off, other filters kept.
    else if (changedFormat && source === 'all') this.filters.update((f) => ({ ...f, environment: defaultEnvironment(source, format) }));
    this.configured.set(true);
    this.restart();
  }

  setConfiguredKey(key: string | null): void {
    this.configuredKey.set(key);
  }

  setResultsLayout(layout: 'grid' | 'list'): void {
    this.resultsLayout.set(layout);
  }

  saveScrollY(y: number | null): void {
    this.savedScrollY.set(y !== null && Number.isFinite(y) && y >= 0 ? Math.round(y) : null);
  }

  apply(filters: SearchFilters): void {
    this.filters.set(this.sanitizeFilters(filters, this.source(), this.browse()));
    this.restart();
  }

  /** In the editor's « Toutes les cartes » tab, alt-art filtering is hidden so stale session state cannot keep it active. */
  private sanitizeFilters(filters: SearchFilters, source: CardSource, browse: boolean): SearchFilters {
    if (!browse && source === 'all' && (filters.altArts !== 'off' || filters.promoSets.length > 0)) {
      return { ...filters, altArts: 'off', promoSets: [] };
    }
    return filters;
  }

  patch(partial: Partial<SearchFilters>): void {
    this.apply({ ...this.filters(), ...partial });
  }

  removeChip(id: string): void {
    this.apply(removeChip(this.filters(), id, this.source()));
  }

  clearAll(): void {
    const empty = {
      ...defaultFilters(this.source(), this.format(), this.browse()),
      sets: [],
      rarities: [],
      types: [],
      altArts: this.source() === 'owned' ? ('with' as const) : ('off' as const),
      environment: 'all' as const,
      legalOnly: false,
      q: '',
      order: this.filters().order,
    };
    this.apply(empty);
  }

  reset(): void {
    this.apply(defaultFilters(this.source(), this.format(), this.browse()));
  }

  /** Sentinel visibility from the view. */
  setWantMore(visible: boolean): void {
    this.wantMore.set(visible);
  }

  loadMore(): void {
    untracked(() => {
      const { page, next } = this.state();
      if (this.loading() || next === null || this.error() || page === 0) return;
      this.requestedPage.set({ page: page + 1, from: next });
    });
  }

  /** Refetches the page that failed. */
  retry(): void {
    this.pageRes.reload();
  }

  /** Drops loaded pages and fetches the first page again. */
  restart(): void {
    this.savedScrollY.set(null);
    this.run.update((n) => n + 1);
  }

  private fetchPage(query: SearchQuery, request: PageRequest): Observable<ResultPage> {
    const size = PAGE_SIZE[query.source];
    const page = request.from ?? 1;
    if (isAccountSource(query.source)) {
      const factions = query.faction ? (query.filters.otherFactions.length ? query.filters.otherFactions : [query.faction]) : query.filters.factions;
      // Account tabs « légales »: the cards the format forbids are dropped page by page (the total counts them until then).
      const format = legalFormat(query.source, query.filters, query.format);
      // The format's rules from the decks API (none until loaded: nothing is left out then).
      const rules = format ? this.formats.rulesFor(format) : null;
      return this.owned.search(query.source, query.filters, factions, page, size, rules, query.browse).pipe(
        map((res): ResultPage => {
          const member = rules ? res.member.filter((c) => allowedInFormat(c, rules)) : res.member;
          return {
            member,
            totalItems: res.totalItems,
            filteredOut: res.member.length - member.length,
            next: res.member.length > 0 && page < res.lastPage ? page + 1 : null,
          };
        }),
      );
    }
    const params = {
      ...toSearchParams(query.filters, query.faction, page, size, query.browse),
      format: query.frontierFormat,
    };
    return this.catalog.search(params).pipe(
      map((res): ResultPage => ({
        member: res.member,
        totalItems: res.totalItems,
        next: res.member.length > 0 && page < res.lastPage ? page + 1 : null,
      })),
    );
  }
}
