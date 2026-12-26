import { hostConfig, setHostConfig } from '../../core/host/host-config';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { defaultFilters } from '../shared/domain/card-filters';
import { flushFormats } from '../shared/domain/formats.testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, type TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import type { Card } from '../shared/domain/models';
import { CardSearchStore, MAX_EMPTY_AUTO_PAGES, PAGE_SIZE, SLOW_MS } from './card-search.store';

const page = (n: number, size: number): Card[] =>
  Array.from({ length: size }, (_, i) => ({ reference: `ALT_CORE_B_YZ_${n}${String(i).padStart(2, '0')}_C` }));

describe('CardSearchStore (infinite scroll)', () => {
  let store: CardSearchStore;
  let http: HttpTestingController;
  /** Runs the resource so its request goes out (`all` tab via unified `/api/v2/search`). */
  const pending = () => {
    TestBed.tick();
    return http.match((r) => r.url.endsWith('/api/v2/search'));
  };
  /** Not `whenStable()`: with the sentinel visible the store chains the next page, so the app never goes idle. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();
  };
  /** Answers a unified search request and lets the response reach the store (it lands in a microtask). */
  const answer = async (req: TestRequest, n: number, last = 4) => {
    req.flush({ iter: { total: PAGE_SIZE.all * last, page: n }, cards: page(n, PAGE_SIZE.all) });
    await settle();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [CardSearchStore, provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(CardSearchStore);
    http = TestBed.inject(HttpTestingController);
    flushFormats(http);
  });

  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  it('loads page 1 scoped to the hero faction', async () => {
    store.configure('all', 'YZ');
    const [req] = pending();
    expect(req.request.params.get('page')).toBe('1');
    expect(req.request.params.getAll('faction[]')).toEqual(['YZ']);
    expect(req.request.params.get('limit')).toBe(String(PAGE_SIZE.all));
    await answer(req, 1);
    expect(store.cards().length).toBe(PAGE_SIZE.all);
    expect(store.total()).toBe(PAGE_SIZE.all * 4);
    expect(store.hasMore()).toBe(true);
    expect(store.timings()).toHaveLength(1);
  });

  it('chains pages while the lookahead sentinel stays visible, then stops at the last page', async () => {
    store.configure('all', 'YZ');
    await answer(pending()[0], 1);
    store.setWantMore(true);
    await answer(pending()[0], 2);
    await answer(pending()[0], 3);
    store.setWantMore(false);
    await answer(pending()[0], 4);
    expect(pending()).toHaveLength(0);
    expect(store.cards().length).toBe(PAGE_SIZE.all * 4);
    expect(store.hasMore()).toBe(false);
  });

  it('never runs two page requests at once', async () => {
    store.configure('all', null);
    store.loadMore();
    store.loadMore();
    const reqs = pending();
    expect(reqs).toHaveLength(1);
    await answer(reqs[0], 1);
    store.loadMore();
    store.loadMore();
    const next = pending();
    expect(next).toHaveLength(1);
    expect(next[0].request.params.get('page')).toBe('2');
    await answer(next[0], 2);
  });

  it('restarts from page 1 and drops stale responses when filters change', async () => {
    store.configure('all', 'YZ');
    const stale = pending()[0];
    store.patch({ q: 'zou' });
    const fresh = pending().find((r) => r.request.params.get('q') === 'zou')!;
    expect(stale.cancelled).toBe(true);
    await answer(fresh, 1, 1);
    expect(store.page()).toBe(1);
    expect(store.hasMore()).toBe(false);
  });

  it('applying the same filters again restarts from page 1, served from the session cache', async () => {
    store.configure('all', 'YZ');
    await answer(pending()[0], 1);
    store.setWantMore(true);
    await answer(pending()[0], 2);
    store.setWantMore(false);
    await answer(pending()[0], 3);
    store.apply(store.filters());
    expect(pending()).toHaveLength(0);
    await settle();
    expect(store.page()).toBe(1);
    expect(store.cards().length).toBe(PAGE_SIZE.all);
  });

  it('defaults to Frontier environment for Frontier decks, syncs on format switch, and forwards effects/format', async () => {
    setRuntimeConfigForTests({ uniquesFrontierFormat: 'frontier_s05' });
    try {
      store.configure('all', 'AX', 'frontier');
      expect(store.filters().environment).toBe('frontier');
      const firstReq = pending()[0];
      expect(firstReq.request.params.get('format')).toBe('frontier_s05');
      await answer(firstReq, 1, 1);

      // Switching the deck to Standard drops Frontier while keeping other filters
      store.patch({ q: 'kelon', rarities: ['COMMON', 'UNIQUE'] });
      const patchedReq = pending().at(-1)!;
      expect(patchedReq.request.params.get('format')).toBe('frontier_s05');
      expect(patchedReq.request.params.getAll('rarity[]')).toEqual(['COMMON', 'UNIQUE']);
      await answer(patchedReq, 1, 1);

      store.configure('all', 'AX', 'standard');
      expect(store.filters()).toMatchObject({ environment: 'all', q: 'kelon' });
      const stdReq = pending().at(-1)!;
      expect(stdReq.request.params.has('format')).toBe(false);
      await answer(stdReq, 1, 1);
      expect(store.total()).toBe(PAGE_SIZE.all);
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('restarts from page 1 with the active Frontier season once hostConfig.uniquesFrontierFormat resolves asynchronously', async () => {
    setRuntimeConfigForTests({ uniquesFrontierFormat: '' });
    try {
      store.configure('all', 'AX', 'frontier');
      expect(store.filters().environment).toBe('frontier');
      const initialReq = pending()[0];
      expect(initialReq.request.params.has('format')).toBe(false);
      await answer(initialReq, 1, 2);
      expect(store.page()).toBe(1);

      // FormatsService or host.update() resolves the active Frontier season asynchronously.
      setHostConfig({ ...hostConfig(), uniquesFrontierFormat: 'frontier_s05' });
      const refreshedReq = pending()[0];
      expect(refreshedReq.request.params.get('format')).toBe('frontier_s05');
      expect(refreshedReq.request.params.get('page')).toBe('1');
      await answer(refreshedReq, 1, 1);
      expect(store.page()).toBe(1);
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('flags a page that is still loading after SLOW_MS, and clears it on response', async () => {
    vi.useFakeTimers();
    try {
      store.configure('all', 'AX');
      const [req] = pending();
      vi.advanceTimersByTime(SLOW_MS - 100);
      expect(store.slow()).toBe(false);
      vi.advanceTimersByTime(200);
      expect(store.slow()).toBe(true);
      vi.useRealTimers();
      await answer(req, 1, 1);
      expect(store.loading()).toBe(false);
      expect(store.slow()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('exposes timeouts as a retryable error', async () => {
    store.configure('all', 'AX');
    const [req] = pending();
    req.flush('error code: 504', { status: 504, statusText: 'Gateway Timeout' });
    // SearchApi 5xx triggers fallback to legacy /api/cards; when both time out, expose retryable error.
    http
      .expectOne((r) => r.url.endsWith('/api/cards'))
      .flush('error code: 504', { status: 504, statusText: 'Gateway Timeout' });
    await settle();
    expect(store.error()).toContain('trop de temps');
    store.retry();
    await answer(pending()[0], 1, 1);
    expect(store.error()).toBeNull();
  });

  it('does not query the cards API for login-only sources', () => {
    store.configure('owned', 'AX');
    expect(pending()).toHaveLength(0);
    expect(store.total()).toBe(0);
    expect(store.hasMore()).toBe(false);
  });

  it('resets to the target source defaults when switching source tabs', async () => {
    store.configure('all', 'AX', 'frontier');
    await answer(pending()[0], 1, 1);
    store.patch({ q: 'kelon', mainCost: '3' });
    await answer(pending()[0], 1, 1);

    store.configure('collection', 'AX', 'frontier');
    expect(store.filters()).toMatchObject({ q: '', mainCost: '', environment: 'all' });
    expect(store.filters().rarities).toContain('UNIQUE');
  });

  it('resumes auto-loading page 2 when clearing a single-page filter restores a cached page 1 while sentinel stays visible', async () => {
    // 1. Initial unfiltered search loads page 1 (cached in CardCatalogService)
    store.configure('all', null);
    await answer(pending()[0], 1, 3);
    expect(store.page()).toBe(1);
    expect(store.hasMore()).toBe(true);

    // 2. Apply an artist filter returning a single page while the sentinel is visible
    store.patch({ artists: ['Aaron Ming'] });
    store.setWantMore(true);
    const artistReq = pending().find((r) => r.request.params.getAll('artist[]')?.includes('Aaron Ming'))!;
    artistReq.flush({ iter: { total: 9, page: 1 }, cards: page(1, 9) });
    await settle();
    expect(store.cards().length).toBe(9);
    expect(store.hasMore()).toBe(false);

    // 3. Clear the artist filter: page 1 resolves synchronously from cache (page stays 1, wantMore stays true)
    store.patch({ artists: [] });
    await settle();
    const page2Reqs = pending();
    expect(page2Reqs).toHaveLength(1);
    expect(page2Reqs[0].request.params.get('page')).toBe('2');
    store.setWantMore(false);
    await answer(page2Reqs[0], 2, 3);
    expect(store.cards().length).toBe(PAGE_SIZE.all * 2);
  });

  it('clearAll() resets environment to all in Frontier decks (WND-017)', async () => {
    store.configure('all', 'AX', 'frontier');
    expect(store.filters().environment).toBe('frontier');
    await answer(pending()[0], 1, 1);

    store.clearAll();
    expect(store.filters().environment).toBe('all');
    expect(store.chips().some((c) => c.label === 'Frontier')).toBe(false);
    const req = pending().at(-1)!;
    expect(req.request.params.has('format')).toBe(false);
    await answer(req, 1, 1);
  });

  it('exposes a removable legalOnly chip on account tabs in format-scoped decks and clears it in clearAll()', () => {
    store.configure('owned', 'MU', 'frontier');
    expect(store.filters().legalOnly).toBe(true);
    expect(store.chips().find((c) => c.id === 'legalOnly')?.label).toContain('Frontier');

    store.removeChip('legalOnly');
    expect(store.filters().legalOnly).toBe(false);
    expect(store.chips().some((c) => c.id === 'legalOnly')).toBe(false);

    store.reset();
    expect(store.filters().legalOnly).toBe(true);

    store.clearAll();
    expect(store.filters().legalOnly).toBe(false);
    expect(store.chips().some((c) => c.id === 'legalOnly')).toBe(false);
  });

  it('stops paginating when a response returns an empty member list even if total implies more pages (NCD-001)', async () => {
    store.configure('all', null);
    store.setWantMore(true);
    await answer(pending()[0], 1, 5);
    expect(store.hasMore()).toBe(true);

    const [page2] = pending();
    page2.flush({ iter: { total: PAGE_SIZE.all * 5, page: 2 }, cards: [] });
    await settle();

    expect(store.hasMore()).toBe(false);
    expect(pending()).toHaveLength(0);
    expect(store.cards().length).toBe(PAGE_SIZE.all);
  });

  it('forces total to 0 when the only page has empty cards and no next page (NCD-002)', async () => {
    store.configure('all', null);
    const [req] = pending();
    req.flush({ iter: { total: 42, page: 1 }, cards: [] });
    await settle();

    expect(store.hasMore()).toBe(false);
    expect(store.cards()).toEqual([]);
    expect(store.total()).toBe(0);
  });

  it('deduplicates intra-page and cross-page references incrementally without emitting duplicate cards (NCD-002)', async () => {
    store.configure('all', null);
    const [p1] = pending();
    p1.flush({
      iter: { total: 100, page: 1 },
      cards: [
        { reference: 'ALT_CORE_B_AX_01_C' },
        { reference: 'ALT_CORE_B_AX_01_C' },
        { reference: 'ALT_CORE_B_AX_02_C' },
      ],
    });
    await settle();
    expect(store.cards().map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_01_C', 'ALT_CORE_B_AX_02_C']);

    store.loadMore();
    const [p2] = pending();
    p2.flush({
      iter: { total: 100, page: 2 },
      cards: [{ reference: 'ALT_CORE_B_AX_02_C' }, { reference: 'ALT_CORE_B_AX_03_C' }],
    });
    await settle();
    expect(store.cards().map((c) => c.reference)).toEqual([
      'ALT_CORE_B_AX_01_C',
      'ALT_CORE_B_AX_02_C',
      'ALT_CORE_B_AX_03_C',
    ]);
  });

  it('pauses auto-loading after MAX_EMPTY_AUTO_PAGES consecutive duplicate/empty pages and allows manual loadMore (NCD-001)', async () => {
    store.configure('all', null);
    store.setWantMore(true);
    const dupCard = { reference: 'ALT_CORE_B_AX_01_C' };
    // Page 1 adds 1 card; pages 2..(1+MAX_EMPTY_AUTO_PAGES) only return duplicates -> added.length === 0
    pending()[0].flush({ iter: { total: 1000, page: 1 }, cards: [dupCard] });
    await settle();
    for (let i = 0; i < MAX_EMPTY_AUTO_PAGES; i++) {
      const [req] = pending();
      expect(req).toBeDefined();
      req.flush({ iter: { total: 1000, page: i + 2 }, cards: [dupCard] });
      await settle();
    }
    expect(store.autoLoadPaused()).toBe(true);
    expect(store.hasMore()).toBe(true);
    expect(pending()).toHaveLength(0);

    // Manual continuation still fetches the next page
    store.loadMore();
    const [manualReq] = pending();
    expect(manualReq).toBeDefined();
    store.setWantMore(false);
    manualReq.flush({ iter: { total: 1000, page: MAX_EMPTY_AUTO_PAGES + 2 }, cards: [{ reference: 'ALT_CORE_B_AX_99_C' }] });
    await settle();
    expect(store.autoLoadPaused()).toBe(false);
    expect(store.cards().map((c) => c.reference)).toEqual(['ALT_CORE_B_AX_01_C', 'ALT_CORE_B_AX_99_C']);
  });

  it('enforces deckable cardType[] after clearAll() in editor mode (browse=false) and allows all types in browse mode (browse=true)', async () => {
    store.configure('all', 'AX', 'standard', undefined, false);
    await answer(pending()[0], 1, 1);

    store.clearAll();
    const editorReq = pending().at(-1)!;
    expect(editorReq.request.params.getAll('cardType[]')).toEqual([
      'CHARACTER',
      'SPELL',
      'LANDMARK_PERMANENT',
      'EXPEDITION_PERMANENT',
    ]);
    await answer(editorReq, 1, 1);

    store.configure('all', null, null, undefined, true);
    const browseReq = pending().at(-1)!;
    expect(browseReq.request.params.getAll('cardType[]')).toBeNull();
    await answer(browseReq, 1, 1);
  });

  it('persists configuredKey, resultsLayout, and savedScrollY across view switches and clears savedScrollY on restart', async () => {
    store.configure('all', 'AX', 'standard', undefined, false);
    await answer(pending()[0], 1, 1);

    store.setConfiguredKey('deck-42');
    store.setResultsLayout('list');
    store.saveScrollY(480.6);
    expect(store.configuredKey()).toBe('deck-42');
    expect(store.resultsLayout()).toBe('list');
    expect(store.savedScrollY()).toBe(481);

    store.patch({ q: 'sierra' });
    expect(store.savedScrollY()).toBeNull();
    await answer(pending().at(-1)!, 1, 1);
  });
});

describe('CardSearchStore (account sign-out reset, WND-043)', () => {
  it('clears previous user cards and total when auth logs out on an account source', async () => {
    const { signal } = await import('@angular/core');
    const { AuthSession } = await import('../../core/host/auth-session');
    const loggedIn = signal(true);
    TestBed.configureTestingModule({
      providers: [
        CardSearchStore,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthSession,
          useValue: { isLoggedIn: loggedIn.asReadonly(), username: signal('alice').asReadonly(), login: () => undefined },
        },
      ],
    });
    const store = TestBed.inject(CardSearchStore);
    const http = TestBed.inject(HttpTestingController);
    flushFormats(http);

    store.configure('favorites', null);
    TestBed.tick();
    http.expectOne((r) => r.url.includes('/api/cards/favorites-search')).flush({
      member: [{ reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha' }],
      totalItems: 1,
      lastPage: 1,
    });
    await new Promise((r) => setTimeout(r));
    TestBed.tick();
    expect(store.total()).toBe(1);
    expect(store.cards()).toHaveLength(1);

    loggedIn.set(false);
    TestBed.tick();
    expect(store.total()).toBe(0);
    expect(store.cards()).toEqual([]);
    http.verify();
  });

  it('sanitizes stale altArts and promoSets filters on the editor all-cards tab while preserving them in browse and owned modes', () => {
    TestBed.configureTestingModule({
      providers: [CardSearchStore, provideHttpClient(), provideHttpClientTesting()],
    });
    const store = TestBed.inject(CardSearchStore);
    const http = TestBed.inject(HttpTestingController);
    flushFormats(http);

    const stale = { ...defaultFilters('all'), altArts: 'only' as const, promoSets: ['DUSTEROP'] };
    store.configure('all', 'LY', 'frontier', stale, false);
    expect(store.filters().altArts).toBe('off');
    expect(store.filters().promoSets).toEqual([]);

    store.apply(stale);
    expect(store.filters().altArts).toBe('off');
    expect(store.filters().promoSets).toEqual([]);

    store.configure('all', null, null, stale, true);
    expect(store.filters().altArts).toBe('only');
    expect(store.filters().promoSets).toEqual(['DUSTEROP']);

    store.configure('owned', 'LY', 'frontier', stale, false);
    expect(store.filters().altArts).toBe('only');
    expect(store.filters().promoSets).toEqual(['DUSTEROP']);

    http.match(() => true).forEach((r) => {
      if (!r.cancelled) r.flush({ iter: { total: 0 }, cards: [], member: [], totalItems: 0, lastPage: 1 });
    });
  });
});
