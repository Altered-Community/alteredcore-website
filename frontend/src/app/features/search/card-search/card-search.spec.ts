import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthSession } from '../../../core/host/auth-session';
import { AcBreakpointService } from '../../../ui/layout.services';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import type { SiteBootstrapPayload } from '../../../core/bootstrap/site-bootstrap.models';
import { flushFormats } from '../../shared/domain/formats.testing';
import { CardSearchStore } from '../card-search.store';
import { CardSearch } from './card-search';

function makeAuth(loggedIn: boolean): AuthSession {
  const isLoggedIn = signal(loggedIn).asReadonly();
  const username = signal(loggedIn ? 'alice' : null).asReadonly();
  return {
    isLoggedIn,
    username,
    login: () => undefined,
  };
}

describe('CardSearch tabs parity (browse & builder modes)', () => {
  const origResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class {
        observe(): void {
          /* noop */
        }
        unobserve(): void {
          /* noop */
        }
        disconnect(): void {
          /* noop */
        }
      };
    }
  });

  afterEach(() => {
    globalThis.ResizeObserver = origResizeObserver;
  });

  afterEach(() => resetRuntimeConfigForTests());

  async function setup(opts: {
    loggedIn: boolean;
    browse: boolean;
    url?: string;
    hostServices?: SiteBootstrapPayload['services'];
    collectionMode?: boolean;
    lockedSource?: 'all' | 'collection' | 'owned' | 'favorites' | null;
    hideTabs?: boolean;
  }) {
    const services = opts.hostServices ?? {
      cardApi: 'https://cardapi.altered.re',
      cdn: 'https://cdn.alteredcore.org',
      uniques: 'https://search.altered.re',
      collection: '/api/v1/services/collection',
      ownership: '/api/v1/services/ownership',
    };
    setRuntimeConfigForTests({
      services,
      flags: { collectionMode: opts.collectionMode ?? true, ownershipActive: true },
    });
    const providers: unknown[] = [
      CardSearchStore,
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([{ path: '**', component: CardSearch }]),
      { provide: AuthSession, useValue: makeAuth(opts.loggedIn) },
    ];
    TestBed.configureTestingModule({
      imports: [CardSearch],
      providers: providers as never[],
    });
    const router = TestBed.inject(Router);
    await router.navigateByUrl(opts.url ?? '/');
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CardSearch);
    fixture.componentRef.setInput('browse', opts.browse);
    if (opts.lockedSource !== undefined) fixture.componentRef.setInput('lockedSource', opts.lockedSource);
    if (opts.hideTabs !== undefined) fixture.componentRef.setInput('hideTabs', opts.hideTabs);
    if (!opts.browse) {
      fixture.componentRef.setInput('faction', 'AX');
      fixture.componentRef.setInput('format', 'frontier');
    }
    fixture.detectChanges();
    flushFormats(http);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const tabs = () =>
      [...el.querySelectorAll<HTMLButtonElement>('ac-tabs button[role=tab]')].map((b) => ({
        label: b.textContent?.trim() ?? '',
        disabled: b.disabled,
        selected: b.getAttribute('aria-selected') === 'true',
      }));
    const cleanup = () => {
      http.match(() => true).forEach((r) => {
        if (!r.cancelled) r.flush({ iter: { total: 0 }, cards: [], artists: [] });
      });
      fixture.destroy();
    };
    return { fixture, router, http, el, tabs, cleanup };
  }

  for (const mode of [
    { name: 'browse (/pages/cards)', browse: true },
    { name: 'builder (/pages/deckbuilder)', browse: false },
  ]) {
    it(`${mode.name}: when logged out, keeps all 3 account tabs (Collection, Ownership, Favorites) visible and disabled`, async () => {
      const { tabs, el, cleanup } = await setup({ loggedIn: false, browse: mode.browse });
      expect(tabs()).toEqual([
        { label: 'Toutes les cartes', disabled: false, selected: true },
        { label: 'Collection physique', disabled: true, selected: false },
        { label: 'Propriété numérique', disabled: true, selected: false },
        { label: 'Favoris', disabled: true, selected: false },
      ]);

      // Clicking any disabled account tab never switches away from Toutes les cartes
      const btns = el.querySelectorAll<HTMLButtonElement>('ac-tabs button[role=tab]');
      btns[1].click();
      btns[2].click();
      btns[3].click();
      expect(tabs()[0].selected).toBe(true);
      cleanup();
    });

    it(`${mode.name}: when logged out, direct ?source=favorites|collection|owned falls back to Toutes les cartes`, async () => {
      for (const qs of ['?source=favorites', '?source=collection', '?source=owned', '?tab=favoris']) {
        TestBed.resetTestingModule();
        const { tabs, cleanup } = await setup({ loggedIn: false, browse: mode.browse, url: `/${qs}` });
        expect(tabs()[0]).toEqual({ label: 'Toutes les cartes', disabled: false, selected: true });
        cleanup();
      }
    });

    it(`${mode.name}: when logged in, enables all 4 tabs in canonical standard order`, async () => {
      const { tabs, cleanup } = await setup({ loggedIn: true, browse: mode.browse });
      expect(tabs()).toEqual([
        { label: 'Toutes les cartes', disabled: false, selected: true },
        { label: 'Collection physique', disabled: false, selected: false },
        { label: 'Propriété numérique', disabled: false, selected: false },
        { label: 'Favoris', disabled: false, selected: false },
      ]);
      cleanup();
    });
  }

  it('respects host service availability when logged in (disabled when service absent)', async () => {
    const { tabs, cleanup } = await setup({
      loggedIn: true,
      browse: true,
      hostServices: {
        cardApi: 'https://cards.example',
        cdn: 'https://cdn.example',
        uniques: 'https://uniques.example',
        ownership: '/api/v1/services/ownership',
      },
    });
    expect(tabs()).toEqual([
      { label: 'Toutes les cartes', disabled: false, selected: true },
      { label: 'Collection physique', disabled: true, selected: false },
      { label: 'Propriété numérique', disabled: false, selected: false },
      { label: 'Favoris', disabled: false, selected: false },
    ]);
    cleanup();
  });

  it('disables the physical collection tab when bootstrap flags.collectionMode is false even if the service is configured', async () => {
    const { tabs, cleanup } = await setup({
      loggedIn: true,
      browse: true,
      collectionMode: false,
    });
    expect(tabs()).toEqual([
      { label: 'Toutes les cartes', disabled: false, selected: true },
      { label: 'Collection physique', disabled: true, selected: false },
      { label: 'Propriété numérique', disabled: false, selected: false },
      { label: 'Favoris', disabled: false, selected: false },
    ]);
    cleanup();
  });

  it('locks source immediately with zero initial all-cards fetch and hides tabs when lockedSource + hideTabs are set', async () => {
    const { fixture, http, el, cleanup } = await setup({
      loggedIn: true,
      browse: true,
      lockedSource: 'owned',
      hideTabs: true,
    });

    // Tabs bar is hidden.
    expect(el.querySelector('ac-tabs')).toBeNull();

    // No unified 'all' search request was fired before locking onto 'owned'.
    expect(http.match((r) => r.url.includes('/api/v2/search'))).toHaveLength(0);

    // Ownership search fired immediately on init.
    const ownedReqs = http.match((r) => r.url.includes('/api/cards/ownership-search'));
    expect(ownedReqs).toHaveLength(1);
    ownedReqs[0].flush({
      member: [
        {
          cardReference: 'ALT_CORE_B_AX_01_C',
          name: 'Akesha',
          quantity: 3,
          rarity: { reference: 'COMMON' },
          faction: 'AX',
        },
      ],
      totalItems: 1,
      lastPage: 1,
    });
    // Flush physical collection load if triggered so we verify owned cards still render read-only badge, not stepper.
    http.match((r) => r.url.includes('/api/collection')).forEach((r) => r.flush([{ id: 1, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 }]));
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();

    const tile = el.querySelector('ac-card-tile');
    expect(tile).not.toBeNull();
    expect(tile!.querySelector('.qty')?.textContent?.trim()).toBe('×3');
    expect(tile!.querySelector('ac-stepper')).toBeNull();
    expect(tile!.querySelector('ac-card-add')).toBeNull();

    cleanup();
  });

  it('does not overwrite Deck B remembered filters when memoryKey transitions across decks with same faction/format (WND-006)', async () => {
    sessionStorage.clear();
    const { fixture, http, cleanup } = await setup({ loggedIn: true, browse: false });
    const store = TestBed.inject(CardSearchStore);

    // Pre-populate Deck B remembered filters
    sessionStorage.setItem(
      'rebuilder.search.deck-b',
      JSON.stringify({ source: 'all', tabs: { all: { format: 'frontier', filters: { ...store.filters(), q: 'DeckB' } } } }),
    );

    fixture.componentRef.setInput('memoryKey', 'deck-a');
    fixture.detectChanges();
    store.patch({ q: 'DeckA' });
    fixture.detectChanges();

    // Switch to Deck B with identical faction ('AX') and format ('frontier')
    fixture.componentRef.setInput('memoryKey', 'deck-b');
    fixture.detectChanges();

    expect(store.filters().q).toBe('DeckB');
    const savedA = JSON.parse(sessionStorage.getItem('rebuilder.search.deck-a')!);
    const savedB = JSON.parse(sessionStorage.getItem('rebuilder.search.deck-b')!);
    expect(savedA.tabs.all.filters.q).toBe('DeckA');
    expect(savedB.tabs.all.filters.q).toBe('DeckB');

    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({ iter: { total: 0 }, cards: [], artists: [] });
    });
    cleanup();
    sessionStorage.clear();
  });

  it('normalizes ?sort=random on unified browse and re-reads URL query params on Back/Forward with same source (WND-020, WND-045)', async () => {
    const { fixture, router, cleanup } = await setup({
      loggedIn: false,
      browse: true,
      url: '/?faction[]=AX&sort=random',
    });
    const store = TestBed.inject(CardSearchStore);
    expect(store.filters().order).toBe('setDate-desc');
    expect(store.filters().factions).toEqual(['AX']);

    await router.navigateByUrl('/?faction[]=LY');
    fixture.detectChanges();
    expect(store.filters().factions).toEqual(['LY']);
    cleanup();
  });

  it('does not restart search when adding an empty effect block via onDraft (WND-018)', async () => {
    const { fixture, http, cleanup } = await setup({ loggedIn: false, browse: true });
    http.match((r) => r.url.includes('/api/v2/search')).forEach((r) => r.flush({ iter: { total: 1 }, cards: [] }));
    const comp = fixture.componentInstance as unknown as {
      draft: () => ReturnType<CardSearchStore['filters']>;
      onDraft: (f: ReturnType<CardSearchStore['filters']>) => void;
    };
    const next = { ...comp.draft(), effects: [{ id: 'tmp', triggers: [], conditions: [], effects: [] }] };
    comp.onDraft(next);
    fixture.detectChanges();
    expect(http.match((r) => r.url.includes('/api/v2/search'))).toHaveLength(0);
    cleanup();
  });

  it('preserves in-progress debounced draft().q when changing sort order or removing a chip (NCD-003)', async () => {
    const { fixture, http, cleanup } = await setup({ loggedIn: false, browse: true, url: '/?faction[]=AX' });
    const store = TestBed.inject(CardSearchStore);
    http.match((r) => r.url.includes('/api/v2/search')).forEach((r) => r.flush({ iter: { total: 0 }, cards: [] }));
    const comp = fixture.componentInstance as unknown as {
      draft: () => ReturnType<CardSearchStore['filters']>;
      setQuery: (q: string) => void;
      setOrder: (order: string) => void;
      removeChip: (id: string) => void;
    };

    comp.setQuery('kelon');
    expect(comp.draft().q).toBe('kelon');
    comp.setOrder('name-asc');
    expect(store.filters().q).toBe('kelon');
    expect(store.filters().order).toBe('name-asc');

    comp.setQuery('kelon elemental');
    const factionChip = store.chips().find((c) => c.id.includes('AX') || c.id.startsWith('faction'));
    if (factionChip) {
      comp.removeChip(factionChip.id);
      expect(store.filters().q).toBe('kelon elemental');
    }
    cleanup();
  });

  it('digital collection: starts from every owned card, and removing the « Sans alt arts » chip brings them back', async () => {
    const owned = await setup({ loggedIn: true, browse: true, url: '/?source=owned' });
    expect(owned.fixture.debugElement.injector.get(CardSearchStore).filters()).toMatchObject({ altArts: 'with', sets: [] });
    owned.cleanup();

    TestBed.resetTestingModule();
    const { fixture, cleanup } = await setup({ loggedIn: true, browse: true, url: '/?source=owned&prints=off' });
    const store = fixture.debugElement.injector.get(CardSearchStore);
    expect(store.chips().map((c) => c.id)).toContain('altArts');
    (fixture.componentInstance as unknown as { removeChip: (id: string) => void }).removeChip('altArts');
    expect(store.filters().altArts).toBe('with');
    expect(store.chips().map((c) => c.id)).not.toContain('altArts');
    cleanup();
  });

  it('guards active-tab re-click, keeps 7-column readable cap on account tabs, and scrolls to top on desktop filter changes (V-M9, V-M18)', async () => {
    const { fixture, router, http, cleanup } = await setup({ loggedIn: true, browse: true, url: '/?faction[]=AX' });
    const store = TestBed.inject(CardSearchStore);
    const navSpy = vi.spyOn(router, 'navigate');
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    Object.defineProperty(window, 'scrollY', { value: 600, configurable: true });

    const comp = fixture.componentInstance as unknown as {
      setSource: (id: string) => void;
      setOrder: (order: string) => void;
      readable: () => boolean;
    };

    // Re-clicking active tab ('all') must be a no-op (no navigation, no filter wipe).
    comp.setSource('all');
    expect(navSpy).not.toHaveBeenCalled();
    expect(store.filters().factions).toEqual(['AX']);

    // Desktop sort/filter change scrolls back to top.
    comp.setOrder('name-asc');
    expect(scrollSpy).toHaveBeenCalled();

    // Switching to an account tab pushes history (replaceUrl: false) and activates 7-column readable cap (since account defaults include UNIQUE).
    comp.setSource('favorites');
    expect(navSpy).toHaveBeenCalledWith(
      [],
      expect.objectContaining({ queryParams: { source: 'favorites' }, replaceUrl: false }),
    );
    store.configure('favorites', null);
    fixture.detectChanges();
    expect(comp.readable()).toBe(true);

    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({ member: [], totalItems: 0, lastPage: 1 });
    });
    cleanup();
  });

  it('preserves loaded pages, list layout, and scrollY across Re:Builder CardSearch unmount/remount on same deck (FV-3)', async () => {
    sessionStorage.clear();
    const { fixture, http } = await setup({ loggedIn: true, browse: false });
    const store = TestBed.inject(CardSearchStore);

    fixture.componentRef.setInput('memoryKey', 'deck-preserve');
    fixture.detectChanges();
    const p1 = http.match((r) => r.url.includes('/api/v2/search'));
    expect(p1.length).toBeGreaterThanOrEqual(1);
    p1.at(-1)!.flush({
      iter: { total: 72, page: 1 },
      cards: Array.from({ length: 36 }, (_, i) => ({ reference: `ALT_CORE_B_AX_${String(i + 1).padStart(2, '0')}_C` })),
    });
    await new Promise((r) => setTimeout(r));
    TestBed.tick();

    // Load page 2, switch to list layout, and scroll down before leaving Recherche view.
    store.loadMore();
    TestBed.tick();
    const p2 = http.match((r) => r.url.includes('/api/v2/search') && r.params.get('page') === '2');
    expect(p2).toHaveLength(1);
    p2[0].flush({
      iter: { total: 72, page: 2 },
      cards: Array.from({ length: 36 }, (_, i) => ({ reference: `ALT_CORE_B_AX_${String(i + 37).padStart(2, '0')}_C` })),
    });
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
    expect(store.cards()).toHaveLength(72);

    store.setResultsLayout('list');
    Object.defineProperty(window, 'scrollY', { value: 420, configurable: true });
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);

    // Unmount CardSearch (simulating switching from Recherche -> Aperçu while EditorPage keeps CardSearchStore alive).
    fixture.destroy();
    expect(store.savedScrollY()).toBe(420);

    // Remount CardSearch on returning to Recherche for the same deck.
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    const remount = TestBed.createComponent(CardSearch);
    remount.componentRef.setInput('browse', false);
    remount.componentRef.setInput('faction', 'AX');
    remount.componentRef.setInput('format', 'frontier');
    remount.componentRef.setInput('memoryKey', 'deck-preserve');
    remount.detectChanges();
    TestBed.tick();
    await new Promise((r) => setTimeout(r));

    // Must NOT refetch page 1, must keep all 72 loaded cards, keep 'list' layout, and restore scrollY.
    expect(http.match((r) => r.url.includes('/api/v2/search'))).toHaveLength(0);
    expect(store.cards()).toHaveLength(72);
    expect(store.resultsLayout()).toBe('list');
    expect(scrollSpy).toHaveBeenCalledWith({ top: 420, behavior: 'instant' });

    remount.destroy();
    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({ iter: { total: 0 }, cards: [], artists: [] });
    });
    sessionStorage.clear();
  });

  it('activates account tab on direct logged-in ?source=owned|collection&isErrated=true and omits isErrated from account requests', async () => {
    for (const [source, endpoint, tabLabel] of [
      ['owned', '/api/cards/ownership-search', 'Propriété numérique'],
      ['collection', '/api/cards/collection-search', 'Collection physique'],
    ] as const) {
      TestBed.resetTestingModule();
      const { tabs, http, el, cleanup } = await setup({
        loggedIn: true,
        browse: true,
        url: `/?source=${source}&isErrated=true`,
      });
      const selected = tabs().find((t) => t.selected);
      expect(selected?.label).toBe(tabLabel);
      expect(http.match((r) => r.url.includes('/api/v2/search'))).toHaveLength(0);
      const reqs = http.match((r) => r.url.includes(endpoint));
      expect(reqs).toHaveLength(1);
      expect(reqs[0].request.params.get('isErrated')).toBeNull();
      reqs[0].flush({ member: [], totalItems: 0, lastPage: 1 });
      const erratumBtn = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Erratum');
      expect(erratumBtn).toBeUndefined();
      cleanup();
    }
  });

  it('keeps the phone layout in landscape: the search head beside the tabs, never condensed', async () => {
    const { fixture, el, cleanup } = await setup({ loggedIn: true, browse: true });
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(844);
    bp.setHeight(390);
    fixture.detectChanges();
    expect(el.querySelector('.search-head ac-input')).not.toBeNull();
    expect(el.querySelector('.toolbar .q-inline')).toBeNull();

    const scroll = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(600);
    window.dispatchEvent(new Event('scroll'));
    fixture.detectChanges();
    expect(el.querySelector('.to-top')).not.toBeNull();
    expect(el.querySelector('.search-head.condensed, .summary-line')).toBeNull();
    scroll.mockRestore();
    cleanup();
  });

  it('keeps the card name search input accessible in the toolbar at medium breakpoints and when the desktop rail is collapsed', async () => {
    const { fixture, el, cleanup } = await setup({ loggedIn: true, browse: true });
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(1024);
    fixture.detectChanges();

    const inlineInput = el.querySelector<HTMLInputElement>('.toolbar .q-inline input');
    expect(inlineInput).not.toBeNull();
    expect(inlineInput?.getAttribute('aria-label')).toBe('Rechercher par nom');

    bp.setWidth(1440);
    fixture.detectChanges();
    expect(el.querySelector('.toolbar .q-inline input')).toBeNull();

    // Collapsing the desktop filters drawer exposes the inline search input in the toolbar.
    const drawer = el.querySelector<HTMLElement>('.filters-drawer');
    const handle = drawer?.querySelector<HTMLButtonElement>('.ac-drawer-handle');
    expect(handle).not.toBeNull();
    handle!.click();
    drawer!.dispatchEvent(new Event('animationend'));
    fixture.detectChanges();
    expect(el.querySelector('.toolbar .q-inline input')).not.toBeNull();
    localStorage.removeItem('rebuilder.search.filtersOpen');
    cleanup();
  });

  it('applies hysteresis to condensed scroll state so compact header height changes cannot oscillate', async () => {
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    const { fixture, cleanup } = await setup({ loggedIn: false, browse: true });
    const comp = fixture.componentInstance as unknown as { condensed: () => boolean };

    expect(comp.condensed()).toBe(false);

    // Still below enter threshold (190 px) -> stays uncondensed.
    Object.defineProperty(window, 'scrollY', { value: 180, configurable: true });
    window.dispatchEvent(new Event('scroll'));
    expect(comp.condensed()).toBe(false);

    // Past enter threshold -> condenses.
    Object.defineProperty(window, 'scrollY', { value: 200, configurable: true });
    window.dispatchEvent(new Event('scroll'));
    expect(comp.condensed()).toBe(true);

    // Drops into the deadband (120..190 px, e.g. after .summary-line layout delta) -> stays condensed.
    Object.defineProperty(window, 'scrollY', { value: 150, configurable: true });
    window.dispatchEvent(new Event('scroll'));
    expect(comp.condensed()).toBe(true);

    // Below exit threshold (120 px) -> uncondenses.
    Object.defineProperty(window, 'scrollY', { value: 110, configurable: true });
    window.dispatchEvent(new Event('scroll'));
    expect(comp.condensed()).toBe(false);

    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    cleanup();
  });
});
