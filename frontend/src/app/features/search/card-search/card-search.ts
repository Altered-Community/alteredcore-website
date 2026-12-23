import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { uiLocale } from '../../../core/i18n/locale.service';
import { AuthSession } from '../../../core/auth/auth.service';
import { ORDER_OPTIONS, activeFilterCount, defaultFilters, effectAt, hasEffectCriteria, hasInvalidNumericFilters, isAccountSource, removeChip as removeFilterChip, toSearchParams, withEditedEffect, type CardSource, type SearchFilters } from '../../shared/domain/card-filters';
import { CardCatalogService, type EffectSlot } from '../../shared/domain/card-catalog.service';
import { filtersFromParams, filtersToParams, sourceFromParams } from '../../shared/domain/search-url';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import type { CardOrder, DeckFormat } from '../../shared/domain/models';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcCount, AcFilterBar } from '../../../ui/chips';
import { AcDrawerHandle, AcDrawerState, AcDrawerTab } from '../../../ui/containers';
import { storedFlag } from '../../../core/stored-flag';
import { AcInput, AcSegmented, AcSelect, AcSlider } from '../../../ui/fields';
import { AcBreakpointService } from '../../../ui/layout.services';
import { AcTabs, type AcTab } from '../../../ui/nav';
import { AcOverlayService } from '../../../ui/overlay';
import { CardSearchMemory } from '../card-search-memory';
import { CardSearchStore } from '../card-search.store';
import { openEffectEditor } from '../effect-editor/effect-editor.overlay';
import { FiltersPanel } from '../filters-panel/filters-panel';
import { openFiltersSheet } from '../filters-sheet/filters-sheet.overlay';
import { SearchResults } from '../search-results/search-results';

export interface CardSourceTab extends AcTab {
  id: CardSource;
}

/** The icons (wide screens) say each source at a glance, in the same canonical order as the site's tabs. */
export const CARD_SOURCES: CardSourceTab[] = [
  { id: 'all', icon: 'layers', label: $localize`:@@search.source.all:Toutes les cartes`, short: $localize`:@@search.source.allShort:Toutes` },
  { id: 'collection', icon: 'archive', label: $localize`:@@search.source.collection:Collection physique`, short: $localize`:@@search.source.collectionShort:Collection` },
  { id: 'owned', icon: 'monitor-cloud', label: $localize`:@@search.source.owned:Propriété numérique`, short: $localize`:@@search.source.ownedShort:Numérique` },
  { id: 'favorites', icon: 'star', label: $localize`:@@search.source.favorites:Favoris` },
];

/** Compact screens: tabs in the row, the others under « Plus ». */
const COMPACT_SOURCE_TABS = 4;
/** Scroll thresholds (px) for the compact sticky search head and back-to-top button;
 *  hysteresis prevents threshold oscillation when `.summary-line` (+~33 px) mounts/unmounts. */
const CONDENSED_ENTER_Y = 190;
const CONDENSED_EXIT_Y = 120;

/** Cards narrower than this are no longer readable: the most columns the width allows. */
const MIN_CARD_WIDTH = 140;
/** Fewest columns: beyond it a card is huge (the zoom shows one card large). */
const MIN_COLUMNS = 2;
/** Most columns, whatever the width. */
const MAX_COLUMNS = 8;
/** Uniques are read: at most 7 columns. */
const MAX_READABLE_COLUMNS = 7;
/** Usual card width where the grid is left alone (expanded, then medium windows). */
const USUAL_CARD_WIDTH = { expanded: 200, medium: 168 };
const COLUMNS_KEY = 'rebuilder.search.columns';

function storedColumns(): number | null {
  try {
    const n = Number(localStorage.getItem(COLUMNS_KEY));
    return Number.isInteger(n) && n >= MIN_COLUMNS && n <= MAX_COLUMNS ? n : null;
  } catch {
    return null;
  }
}

/** Filters typed into a text field: a change is applied once the typing pauses. */
const TEXT_FILTERS = ['q', 'text', 'mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower'] as const satisfies readonly (keyof SearchFilters)[];

/** Effective filter signature ignoring empty placeholder effect blocks and synthetic block IDs. */
function effectiveFiltersKey(f: SearchFilters): string {
  const normBlock = (b: SearchFilters['support']) => ({
    t: b.triggers.map((x) => x.id),
    c: b.conditions.map((x) => x.id),
    e: b.effects.map((x) => x.id),
  });
  return JSON.stringify({
    ...f,
    effects: f.effects.filter(hasEffectCriteria).map(normBlock),
    support: hasEffectCriteria(f.support) ? normBlock(f.support) : null,
  });
}

/**
 * Card search shared by the deck editor and the card browser: source tabs (`?source=`), filters
 * (aside ≥ 1200 px, sheet below), active-filter chips, sort, grid / list results.
 * The host provides `CardSearchStore`; `faction` locks the search to one faction (the deck's hero).
 */
@Component({
  selector: 'app-card-search',
  imports: [AcTabs, AcSegmented, AcSlider, AcSelect, AcInput, AcIconButton, AcButton, AcCount, AcFilterBar, AcDrawerHandle, AcDrawerTab, FiltersPanel, SearchResults],
  host: { '[class.compact]': 'bp.compact()', '[class.browse]': 'browse()' },
  templateUrl: './card-search.html',
  styleUrl: './card-search.scss',
})
export class CardSearch {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly overlay = inject(AcOverlayService);
  private readonly catalog = inject(CardCatalogService);
  private readonly auth = inject(AuthSession);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  protected readonly bp = inject(AcBreakpointService);
  protected readonly search = inject(CardSearchStore);
  private readonly memory = inject(CardSearchMemory);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly sources = input<CardSourceTab[]>(CARD_SOURCES);
  /**
   * Tabs rendered in the bar, matching the standard site's card search:
   * - Signed out: account tabs (« Collection physique », « Propriété numérique », « Favoris ») stay visible but disabled (greyed out).
   * - Signed in: all tabs are active (collection/ownership also honour the host's configured services when embedded).
   */
  protected readonly displayedSources = computed<CardSourceTab[]>(() => {
    const loggedIn = this.auth.isLoggedIn();
    const cardsActive = this.features.isActive('cards');
    const ownershipActive = this.features.isActive('ownership');
    const hasCollection =
      loggedIn && cardsActive && this.bootstrap.flags().collectionMode && this.features.isServiceReady('collection');
    const hasOwnership = loggedIn && this.features.canUse('ownership', 'ownership');
    return this.sources()
      .filter((tab) => {
        if (tab.id === 'owned') return ownershipActive;
        if (tab.id === 'favorites' || tab.id === 'collection') return cardsActive;
        return true;
      })
      .map((tab) => {
        if (tab.id === 'favorites') return { ...tab, disabled: tab.disabled || !loggedIn };
        if (tab.id === 'collection') return { ...tab, disabled: tab.disabled || !hasCollection };
        if (tab.id === 'owned') return { ...tab, disabled: tab.disabled || !hasOwnership };
        return tab;
      });
  });
  protected readonly compactSourceTabs = COMPACT_SOURCE_TABS;
  readonly faction = input<string | null>(null);
  /** Editor: the deck's format (Favoris show the cards it allows by default). */
  readonly format = input<DeckFormat | null>(null);
  /** False while the host is still loading what `faction` depends on. */
  readonly ready = input(true);
  /** Card browser: faction filter, no quantity controls on the cards. */
  readonly browse = input(false);
  /** Editor: the deck's id. Its last tab and each tab's filters are remembered, found again on coming back to the search. */
  readonly memoryKey = input<string | null>(null);
  /** Locks the active source tab immediately (e.g. `'owned'` on `/pages/ownership-collection`), avoiding any initial `'all'` fetch race. */
  readonly lockedSource = input<CardSource | null>(null);
  /** Hides the `<ac-tabs>` source switcher when embedded on a single-source page. */
  readonly hideTabs = input<boolean>(false);
  /** False while a kept-alive host (`CardsPage`) is detached via `RouteReuseStrategy`. */
  readonly active = input(true);
  /** The remembered tab has been put back in the URL (once per deck `memoryKey`). */
  private restoredSource = false;
  /** Remembered source currently being restored via async router navigation (prevents intermediate `'all'` configure). */
  private pendingRestoredSource: CardSource | null = null;
  /** Last `memoryKey` seen while checking source restoration. */
  private lastMemoryKey: string | null = null;
  /** Last serialized URL written by this component's own browse URL sync effect. */
  private lastWrittenUrl: string | null = null;
  /** Whether the next browse URL sync replaces the current history entry (true for initial normalization, false for user filter changes). */
  private replaceNextBrowseUrl = true;
  /** Last observed query-param signature in browse mode (detects Back/Forward changes with same `source`). */
  private lastQueryKey: string | null = null;
  private abilitiesPrefetched = false;
  private prefetchIdleId: number | null = null;
  private prefetchTimer?: ReturnType<typeof setTimeout>;

  private readonly requestedSource = toSignal(
    this.route.queryParamMap.pipe(map((q) => sourceFromParams((k) => q.get(k)))),
    { initialValue: 'all' as CardSource },
  );
  private readonly queryParamsKey = toSignal(
    this.route.queryParamMap.pipe(
      map((q) =>
        q.keys
          .slice()
          .sort()
          .map((k) => `${k}=${q.getAll(k).join('\0')}`)
          .join('&'),
      ),
    ),
    { initialValue: '' },
  );
  protected readonly source = computed<CardSource>(() => {
    const locked = this.lockedSource();
    if (locked) return locked;
    const wanted = this.requestedSource();
    return this.displayedSources().some((t) => t.id === wanted && !t.disabled) ? wanted : 'all';
  });
  protected readonly activeSource = computed<CardSource>(() => this.lockedSource() ?? this.search.source());

  private readonly allOrderOptions = ORDER_OPTIONS.map((o) => ({ value: o.value, label: o.label }));
  private readonly allCompactOrderOptions = ORDER_OPTIONS.map((o) => ({ value: o.value, label: $localize`:@@search.card.sortOption:Tri : ${o.label}:order:` }));
  private readonly hideRandomSort = computed(
    () => this.search.source() === 'all' && this.catalog.supportsUnified,
  );
  protected readonly orderOptions = computed(() =>
    this.hideRandomSort() ? this.allOrderOptions.filter((o) => o.value !== 'random') : this.allOrderOptions,
  );
  protected readonly compactOrderOptions = computed(() =>
    this.hideRandomSort() ? this.allCompactOrderOptions.filter((o) => o.value !== 'random') : this.allCompactOrderOptions,
  );
  protected readonly layoutOptions = [
    { value: 'grid' as const, icon: 'layout-grid' as const, ariaLabel: $localize`:@@search.card.grid:Grille` },
    { value: 'list' as const, icon: 'list' as const, ariaLabel: $localize`:@@search.card.list:Liste` },
  ];
  protected readonly labels = {
    showList: $localize`:@@search.card.showList:Afficher en liste`,
    showGrid: $localize`:@@search.card.showGrid:Afficher en grille`,
  };
  protected readonly resultsLayout = this.search.resultsLayout;
  protected readonly condensed = signal(false);

  /** Grid size (from 768 px): the columns chosen with the slider, remembered in this browser; null until the user moves it. */
  private readonly columnsPref = signal<number | null>(storedColumns());
  /** Width of the results and gap between cards, measured; 0 until the first measure. */
  private readonly gridWidth = signal(0);
  private readonly gridGap = signal(8);
  /** Width of the search host container (0 until measured); switches source tabs to short labels before they overflow. */
  private readonly hostWidth = signal(0);
  protected readonly useShortTabs = computed(() => this.bp.compact() || (this.hostWidth() > 0 && this.hostWidth() < 740));
  protected readonly minColumns = MIN_COLUMNS;
  /** Uniques are read: the grid keeps at most 7 columns on every tab that includes Uniques. */
  protected readonly readable = computed(
    () => !this.search.filters().rarities.length || this.search.filters().rarities.includes('UNIQUE'),
  );
  /** The most columns the width allows (cards stay at least `MIN_CARD_WIDTH` wide). */
  protected readonly maxColumns = computed(() => {
    const cap = this.readable() ? MAX_READABLE_COLUMNS : MAX_COLUMNS;
    const width = this.gridWidth();
    if (!width) return cap;
    const fit = Math.floor((width + this.gridGap()) / (MIN_CARD_WIDTH + this.gridGap()));
    return Math.max(MIN_COLUMNS, Math.min(cap, fit));
  });
  /** Columns shown: the user's choice within what the width allows, else what the usual card width gives; null until measured. */
  protected readonly columns = computed<number | null>(() => {
    const width = this.gridWidth();
    if (!width) return null;
    const usual = this.bp.expanded() ? USUAL_CARD_WIDTH.expanded : USUAL_CARD_WIDTH.medium;
    const usualColumns = Math.floor((width + this.gridGap()) / (usual + this.gridGap()));
    return Math.max(MIN_COLUMNS, Math.min(this.maxColumns(), this.columnsPref() ?? usualColumns));
  });
  /** Slider position: more to the right is larger cards, so fewer columns. */
  protected readonly sizeLevel = computed(() => MIN_COLUMNS + this.maxColumns() - (this.columns() ?? this.maxColumns()));

  /** Desktop filters apply live; the draft mirrors the store and debounces text inputs. */
  protected readonly draft = signal<SearchFilters>(this.search.filters());
  private applyTimer?: ReturnType<typeof setTimeout>;

  protected readonly activeCount = computed(() => activeFilterCount(this.search.filters(), this.search.source(), this.search.format()));
  protected readonly filtersLabel = computed(() => $localize`:@@search.card.filtersActive:Filtres, ${this.activeCount()}:count: actifs`);
  /** Wide screens: the filters panel can be hidden (a tab on the page edge brings it back), remembered in this browser. */
  protected readonly filtersOpen = storedFlag('rebuilder.search.filtersOpen', true);
  protected readonly showFiltersLabel = computed(() =>
    this.activeCount()
      ? $localize`:@@search.card.showFiltersActive:Afficher les filtres, ${this.activeCount()}:count: actifs`
      : $localize`:@@search.card.showFilters:Afficher les filtres`,
  );
  /** Hides or shows the filters, with their motion; the focus moves to the control that undoes it. */
  protected readonly filters = new AcDrawerState(
    this.filtersOpen,
    'start',
    (open) =>
      afterNextRender(() => this.el.querySelector<HTMLElement>(open ? '.filters-drawer .ac-drawer-handle' : '.filters-tab')?.focus(), {
        injector: this.injector,
      }),
    this.destroyRef,
  );
  protected readonly sourceLabel = computed(() => this.displayedSources().find((s) => s.id === this.search.source())?.label ?? '');
  protected readonly orderLabel = computed(() => ORDER_OPTIONS.find((o) => o.value === this.search.filters().order)?.label ?? '');
  // The account lists (favorites, collection, ownership) have their own order; the unified search tab supports sorting.
  protected readonly sortable = computed(() => this.search.source() === 'all');
  protected readonly totalLabel = computed(() => {
    const t = this.search.total();
    if (t === null) return '…';
    const n = t.toLocaleString(uiLocale());
    if (t === 0) return $localize`:@@search.card.totalZero:0 carte`;
    return t > 1 ? $localize`:@@search.card.total:${n}:count: cartes` : $localize`:@@search.card.totalOne:1 carte`;
  });

  constructor() {
    effect(() => {
      if (!this.active()) {
        untracked(() => this.clearApplyTimer());
      }
    });

    effect(() => {
      if (!this.active()) return;
      const source = this.source();
      const faction = this.faction();
      const format = this.format();
      const ready = this.ready();
      const key = this.memoryKey();
      const browse = this.browse();
      const qKey = browse ? this.queryParamsKey() : '';
      if (key !== this.lastMemoryKey) {
        this.lastMemoryKey = key;
        this.restoredSource = false;
        this.pendingRestoredSource = null;
      }
      if (this.pendingRestoredSource) {
        if (source !== this.pendingRestoredSource) return;
        this.pendingRestoredSource = null;
      }
      // Back on the search with no tab in the URL (« Recherche » after « Aperçu »…): the deck's last tab.
      if (key && !this.restoredSource && !this.lockedSource()) {
        this.restoredSource = true;
        const remembered = untracked(() => this.memory.source(key));
        if (
          remembered &&
          remembered !== source &&
          !this.route.snapshot.queryParamMap.has('source') &&
          untracked(() => this.displayedSources().some((t) => t.id === remembered && !t.disabled))
        ) {
          this.pendingRestoredSource = remembered;
          this.setSource(remembered, true);
          return;
        }
      }
      if (!ready) return;
      untracked(() => {
        const keyChanged = key !== this.search.configuredKey();
        let externalUrlChange = false;
        if (browse && qKey !== this.lastQueryKey) {
          this.lastQueryKey = qKey;
          if (this.lastWrittenUrl !== null && this.router.url === this.lastWrittenUrl) {
            this.lastWrittenUrl = null;
          } else if (this.search.configured()) {
            const incoming = this.urlFilters(source, format, browse);
            externalUrlChange = effectiveFiltersKey(incoming) !== effectiveFiltersKey(this.search.filters());
          }
        }
        const guestAccount = isAccountSource(source) && !this.auth.isLoggedIn();
        const needsInitialLoad = this.search.page() === 0 && !this.search.loading() && !this.search.error() && !guestAccount;
        if (
          !this.search.configured() ||
          keyChanged ||
          externalUrlChange ||
          source !== this.search.source() ||
          faction !== this.search.faction() ||
          format !== this.search.format() ||
          browse !== this.search.browse() ||
          needsInitialLoad
        ) {
          this.clearApplyTimer();
          const initial = browse
            ? this.urlFilters(source, format, browse)
            : key
              ? (this.memory.filters(key, source, format) ?? (keyChanged ? defaultFilters(source, format, browse) : undefined))
              : undefined;
          this.search.setConfiguredKey(key);
          this.replaceNextBrowseUrl = true;
          this.search.configure(source, faction, format, initial, browse);
          this.draft.set(this.search.filters());
        }
      });
    });

    effect(() => {
      const f = this.search.filters();
      untracked(() => this.draft.set(f));
    });

    // Editor: the tab and filters applied, remembered for this deck (never cross-write during deck transitions).
    effect(() => {
      const key = this.memoryKey();
      const source = this.search.source();
      const filters = this.search.filters();
      if (!key || !this.search.configured() || key !== this.search.configuredKey()) return;
      untracked(() => this.memory.save(key, source, filters, this.search.format()));
    });

    // Card browser: the filters applied go in the URL (reload, shared link); user changes push history for Back/Forward.
    effect(() => {
      if (!this.active()) return;
      const filters = this.search.filters();
      const source = this.search.source();
      if (!this.browse() || !this.search.configured()) return;
      untracked(() => {
        const replaceUrl = this.replaceNextBrowseUrl;
        this.replaceNextBrowseUrl = true;
        const params = filtersToParams(filters, defaultFilters(source, this.search.format(), true), source);
        if (this.lockedSource()) delete params['source'];
        const next = this.router.createUrlTree([], { relativeTo: this.route, queryParams: params, queryParamsHandling: 'merge' });
        const serialized = this.router.serializeUrl(next);
        if (serialized === this.router.url) return;
        this.lastWrittenUrl = serialized;
        void this.router.navigateByUrl(next, { replaceUrl });
      });
    });

    effect(() => {
      if (this.source() !== 'all' || !this.catalog.supportsUnified) return;
      untracked(() => this.prefetchAbilities());
    });

    // The width the grid can use, to bound the slider; read on resize of the results column only.
    afterNextRender(() => {
      const results = this.el.querySelector<HTMLElement>('.results');
      if (!results) return;
      const measure = () => {
        const style = getComputedStyle(results);
        this.gridWidth.set(Math.round(results.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
        this.hostWidth.set(Math.round(this.el.clientWidth));
        const grid = results.querySelector<HTMLElement>('ac-virtual-grid');
        const gap = grid ? parseFloat(getComputedStyle(grid).columnGap) : NaN;
        if (Number.isFinite(gap)) this.gridGap.set(gap);
      };
      measure();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(measure);
      observer.observe(results);
      observer.observe(this.el);
      this.destroyRef.onDestroy(() => observer.disconnect());
    }, { injector: this.injector });

    const host = this.el;
    let measuring = 0;
    let readyFrame = 0;
    const measureDrawer = () => {
      if (!this.active() || this.bp.compact()) return;
      // Card browser: the source tabs stick above the panel, which sits under them.
      const tabs = host.querySelector<HTMLElement>('ac-tabs');
      host.style.setProperty('--app-tabs-height', tabs ? `${tabs.offsetHeight}px` : '0px');
      const drawer = host.querySelector<HTMLElement>('.filters-drawer');
      if (!drawer) return;
      const below = drawer.getBoundingClientRect().top - (parseFloat(getComputedStyle(drawer).top) || 0);
      host.style.setProperty('--app-filters-offset', `${Math.max(0, Math.round(below))}px`);
    };
    const syncCondensed = () => {
      const y = window.scrollY;
      const cur = this.condensed();
      if (!cur && y > CONDENSED_ENTER_Y) this.condensed.set(true);
      else if (cur && y < CONDENSED_EXIT_Y) this.condensed.set(false);
    };
    const onScroll = () => {
      if (!this.active()) return;
      syncCondensed();
      // The desktop filters panel ends at the bottom of the window: its height leaves out how far it still sits below
      // its sticky position (whatever is above it on the page), set on the host, no change detection.
      // Read once a frame at most, and only where the panel exists (from 1200 px).
      if (measuring || this.bp.compact()) return;
      measuring = requestAnimationFrame(() => {
        measuring = 0;
        measureDrawer();
      });
    };
    syncCondensed();
    // Measure synchronously before the first paint (avoids shifting `.filters-foot` on frame 2 — XRP-013),
    // and enable height transitions only after the initial settled layout has painted.
    effect(() => {
      if (this.filtersOpen()) {
        afterNextRender(() => {
          measureDrawer();
          if (!readyFrame && !host.classList.contains('filters-ready') && typeof requestAnimationFrame === 'function') {
            readyFrame = requestAnimationFrame(() => {
              readyFrame = 0;
              host.classList.add('filters-ready');
            });
          }
        }, { injector: this.injector });
      }
    });
    // Editor: restore scroll position when returning to a preserved search view after Aperçu/Deck/Main.
    afterNextRender(
      () => {
        if (this.browse() || !this.search.configured()) return;
        const saved = this.search.savedScrollY();
        if (saved !== null && saved > 0 && typeof window !== 'undefined') {
          window.scrollTo({ top: saved, behavior: 'instant' });
          this.search.saveScrollY(null);
        }
      },
      { injector: this.injector },
    );

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    this.destroyRef.onDestroy(() => {
      if (!this.browse() && this.search.configured() && typeof window !== 'undefined') {
        this.search.saveScrollY(window.scrollY);
      }
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(measuring);
      cancelAnimationFrame(readyFrame);
      this.clearApplyTimer();
      clearTimeout(this.prefetchTimer);
      if (this.prefetchIdleId !== null && typeof cancelIdleCallback === 'function') {
        cancelIdleCallback(this.prefetchIdleId);
      }
    });
  }

  /** The effect editor needs the vocabularies (one `/api/v2/effects` call); fetch them while the user reads the uniques. */
  private prefetchAbilities(): void {
    if (this.abilitiesPrefetched) return;
    this.abilitiesPrefetched = true;
    const run = () => {
      this.prefetchIdleId = null;
      this.prefetchTimer = undefined;
      this.catalog.abilities('triggers').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ error: () => undefined });
    };
    if (typeof requestIdleCallback === 'function') this.prefetchIdleId = requestIdleCallback(run, { timeout: 2000 });
    else this.prefetchTimer = setTimeout(run, 300);
  }

  /** Another tab starts from its own default filters (editor: the ones last used there), the URL keeps the tab alone. Disabled/absent/active tabs are ignored. */
  protected setSource(id: string, replaceUrl = false): void {
    if (this.lockedSource()) return;
    if (id === this.source()) return;
    if (!this.displayedSources().some((t) => t.id === id && !t.disabled)) return;
    this.clearApplyTimer();
    if (!replaceUrl) this.scrollToResultsTop();
    void this.router.navigate([], { relativeTo: this.route, queryParams: { source: id === 'all' ? null : id }, replaceUrl });
  }

  /** The card browser's URL filters over the tab's defaults. */
  private urlFilters(source: CardSource, format: DeckFormat | null, browse = this.browse()): SearchFilters {
    const q = this.route.snapshot.queryParamMap;
    const parsed = filtersFromParams(defaultFilters(source, format, browse), (k) => q.getAll(k), (k) => q.get(k));
    if (source === 'all' && this.catalog.supportsUnified && parsed.order === 'random') {
      return { ...parsed, order: 'setDate-desc' };
    }
    return parsed;
  }

  private clearApplyTimer(): void {
    clearTimeout(this.applyTimer);
    this.applyTimer = undefined;
  }

  private draftBaseForAction(): SearchFilters {
    const draft = this.draft();
    return hasInvalidNumericFilters(draft, this.search.source())
      ? { ...this.search.filters(), q: draft.q, text: draft.text }
      : draft;
  }

  protected onDraft(next: SearchFilters): void {
    const prev = this.draft();
    this.draft.set(next);
    this.clearApplyTimer();
    if (hasInvalidNumericFilters(next, this.search.source())) return;
    // Free-text fields (name, card text, costs, powers) wait for the typing to pause.
    const textChanged = TEXT_FILTERS.some((key) => prev[key] !== next[key]);
    if (textChanged) {
      this.applyTimer = setTimeout(() => {
        this.applyTimer = undefined;
        const cur = this.draft();
        if (hasInvalidNumericFilters(cur, this.search.source())) return;
        this.replaceNextBrowseUrl = false;
        this.search.apply(cur);
        this.scrollToResultsTop();
      }, 350);
      return;
    }
    if (effectiveFiltersKey(next) === effectiveFiltersKey(this.search.filters())) return;
    this.replaceNextBrowseUrl = false;
    this.search.apply(next);
    this.scrollToResultsTop();
  }

  protected applyNow(): void {
    this.clearApplyTimer();
    const next = this.draft();
    if (hasInvalidNumericFilters(next, this.search.source())) return;
    this.replaceNextBrowseUrl = false;
    this.search.apply(next);
    this.scrollToResultsTop();
  }

  protected resetFilters(): void {
    this.clearApplyTimer();
    this.replaceNextBrowseUrl = false;
    this.search.reset();
    this.draft.set(this.search.filters());
    this.scrollToResultsTop();
  }

  protected onResultsReset(): void {
    this.clearApplyTimer();
    this.replaceNextBrowseUrl = false;
    this.draft.set(this.search.filters());
    this.scrollToResultsTop();
  }

  protected removeChip(id: string): void {
    this.clearApplyTimer();
    this.replaceNextBrowseUrl = false;
    this.search.apply(removeFilterChip(this.draftBaseForAction(), id));
    this.draft.set(this.search.filters());
    this.scrollToResultsTop();
  }

  protected clearAll(): void {
    this.clearApplyTimer();
    this.replaceNextBrowseUrl = false;
    this.search.clearAll();
    this.draft.set(this.search.filters());
    this.scrollToResultsTop();
  }

  protected setOrder(order: string): void {
    this.clearApplyTimer();
    this.replaceNextBrowseUrl = false;
    this.search.apply({ ...this.draftBaseForAction(), order: order as CardOrder });
    this.draft.set(this.search.filters());
    this.scrollToResultsTop();
  }

  protected setQuery(q: string): void {
    this.draft.update((d) => ({ ...d, q }));
    this.clearApplyTimer();
    if (hasInvalidNumericFilters(this.draft(), this.search.source())) return;
    this.applyTimer = setTimeout(() => {
      this.applyTimer = undefined;
      const cur = this.draft();
      if (hasInvalidNumericFilters(cur, this.search.source())) return;
      this.replaceNextBrowseUrl = false;
      this.search.apply(cur);
      this.scrollToResultsTop();
    }, 350);
  }

  protected setSizeLevel(level: number): void {
    const columns = MIN_COLUMNS + this.maxColumns() - level;
    this.columnsPref.set(columns);
    try {
      localStorage.setItem(COLUMNS_KEY, String(columns));
    } catch {
      // Not remembered: the size still applies for this visit.
    }
  }

  protected openFilters(): void {
    const hadPending = this.applyTimer !== undefined;
    this.clearApplyTimer();
    openFiltersSheet(this.overlay, {
      source: this.search.source(),
      faction: this.search.faction(),
      format: this.search.format(),
      filters: this.draft(),
      factionFilter: this.browse(),
      showNameSearch: !this.bp.compact(),
    })
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((f) => {
        if (!f) {
          if (hadPending) {
            const cur = this.draft();
            if (
              !hasInvalidNumericFilters(cur, this.search.source()) &&
              effectiveFiltersKey(cur) !== effectiveFiltersKey(this.search.filters())
            ) {
              this.search.apply(cur);
            }
          }
          return;
        }
        this.replaceNextBrowseUrl = false;
        this.search.apply(f);
        this.draft.set(f);
        this.scrollToResultsTop();
      });
  }

  protected editEffect(index: EffectSlot): void {
    const effect = effectAt(this.draft(), index);
    if (!effect) return;
    openEffectEditor(this.overlay, { effect, index, query: toSearchParams(this.draft(), this.search.faction(), 1, 1, this.browse()) })
      .afterClosed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((next) => {
        const updated = withEditedEffect(this.draft(), index, next);
        if (next === undefined) {
          this.draft.set(updated);
          return;
        }
        this.onDraft(updated);
      });
  }

  protected scrollTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /** Scrolls back to the top of the search results when scrolled deep down after a filter/sort/tab change. */
  private scrollToResultsTop(): void {
    if (typeof window === 'undefined' || window.scrollY <= 0) return;
    const rectTop = this.el.getBoundingClientRect().top;
    if (rectTop < 0) {
      window.scrollTo({ top: Math.max(0, Math.round(rectTop + window.scrollY)), behavior: 'instant' });
    } else if (rectTop === 0) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }
}
