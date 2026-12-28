import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import type { RawHeroGroup } from './heroes';
import { moveHero, setTitle } from './ranking';
import { TierListStore } from './tier-list.store';

const STORAGE_KEY = 'ac-hero-tier-list';

const RAW_HEROES: RawHeroGroup[] = [
  {
    slug: 'AX-001',
    name: { fr: 'Sierra & Oddball', en: 'Sierra & Oddball' },
    faction: { code: 'AX' },
    cards: [{ reference: 'ALT_CORE_B_AX_01_C', variation: 'standard' }],
  },
  {
    slug: 'BR-001',
    name: { fr: 'Kojo & Booda', en: 'Kojo & Booda' },
    faction: { code: 'BR' },
    cards: [{ reference: 'ALT_CORE_B_BR_01_C', variation: 'standard' }],
  },
];

function mockFetchOk(groups: RawHeroGroup[] = RAW_HEROES) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ member: groups }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  );
}

describe('TierListStore', () => {
  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({
      lang: 'fr',
      uiLang: 'fr',
      services: { cardApi: 'https://cards.example', cdn: 'https://cdn.example' },
    });
  });

  afterEach(() => {
    localStorage.clear();
    resetRuntimeConfigForTests();
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('hydrates saved state from localStorage and updates heroes, rows, pool, and skeletons after load', async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ranking: {
          title: 'Saison 1',
          tiers: [
            { id: 's', name: 'S', color: 'red', heroes: ['AX-001', 'GHOST-999'] },
            { id: 'a', name: 'A', color: 'orange', heroes: [] },
          ],
        },
        size: 'lg',
        heroCount: 10,
      }),
    );
    mockFetchOk();

    TestBed.configureTestingModule({});
    const store = TestBed.inject(TierListStore);

    expect(store.size()).toBe('lg');
    expect(store.ranking().title).toBe('Saison 1');
    // 10 saved heroes minus 2 saved ranked IDs (before API resolves)
    expect(store.poolSkeletons()).toBe(8);

    await vi.waitFor(() => expect(store.status()).toBe('ready'));
    expect(store.heroes().map((h) => h.id)).toEqual(['AX-001', 'BR-001']);
    // Unknown saved hero id is skipped in resolved rows
    expect(store.rows()[0].heroes.map((h) => h.id)).toEqual(['AX-001']);
    expect(store.pool().map((h) => h.id)).toEqual(['BR-001']);
    expect(store.rankedCount()).toBe(1);

    const persisted = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as { heroCount?: number };
    expect(persisted.heroCount).toBe(2);
  });

  it('recovers from corrupt localStorage JSON and transitions to error status on fetch failure', async () => {
    localStorage.setItem(STORAGE_KEY, '{not-json');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('fail', { status: 503 }));

    TestBed.configureTestingModule({});
    const store = TestBed.inject(TierListStore);

    await vi.waitFor(() => expect(store.status()).toBe('error'));
    expect(store.size()).toBe('md');
    expect(store.heroes()).toEqual([]);
  });

  it('tracks undo/redo history, skips identity changes, clears redo on new edit, and caps history at 100', async () => {
    mockFetchOk();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(TierListStore);
    await vi.waitFor(() => expect(store.status()).toBe('ready'));

    const tierId = store.ranking().tiers[0].id;
    store.apply((r) => r);
    expect(store.canUndo()).toBe(false);

    store.apply((r) => moveHero(r, 'AX-001', tierId));
    expect(store.canUndo()).toBe(true);
    expect(store.rankedCount()).toBe(1);

    store.undo();
    expect(store.rankedCount()).toBe(0);
    expect(store.canUndo()).toBe(false);
    expect(store.canRedo()).toBe(true);

    store.redo();
    expect(store.rankedCount()).toBe(1);
    expect(store.canRedo()).toBe(false);

    store.undo();
    store.apply((r) => setTitle(r, 'Nouveau titre'));
    expect(store.canRedo()).toBe(false);
    expect(store.ranking().title).toBe('Nouveau titre');

    for (let i = 0; i < 110; i++) {
      store.apply((r) => setTitle(r, `T${i}`));
    }
    let steps = 0;
    while (store.canUndo()) {
      store.undo();
      steps++;
    }
    expect(steps).toBe(100);
  });

  it('persists tile size, toggles selection, and suppresses tap immediately after dragEnded', async () => {
    mockFetchOk();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(TierListStore);
    await vi.waitFor(() => expect(store.status()).toBe('ready'));

    store.setSize('sm');
    expect(store.size()).toBe('sm');
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}').size).toBe('sm');

    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    store.dragEnded();
    now = 1100;
    store.tap('AX-001');
    expect(store.selectedId()).toBeNull();

    now = 1300;
    store.tap('AX-001');
    expect(store.selected()?.id).toBe('AX-001');
    store.tap('AX-001');
    expect(store.selectedId()).toBeNull();
  });
});
