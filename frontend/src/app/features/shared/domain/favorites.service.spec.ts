import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthSession } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { FavoritesService } from './favorites.service';
import type { Card } from './models';

const CARD_A: Card = { reference: 'ALT_CORE_B_AX_01_C', name: 'Card A', faction: { code: 'AX', name: 'Axiom' }, rarity: { reference: 'COMMON' } };
const CARD_B: Card = { reference: 'ALT_CORE_B_AX_02_C', name: 'Card B', faction: { code: 'AX', name: 'Axiom' }, rarity: { reference: 'COMMON' } };

describe('FavoritesService', () => {
  let http: HttpTestingController;
  let service: FavoritesService;
  const loggedIn = signal(true);
  const username = signal<string | null>('alice');

  beforeEach(() => {
    loggedIn.set(true);
    username.set('alice');
    setRuntimeConfigForTests({});
    const stubSession: AuthSession = {
      isLoggedIn: loggedIn.asReadonly(),
      username: username.asReadonly(),
      login: () => undefined,
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useValue: stubSession }],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(FavoritesService);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('ignores toggle() when user is not signed in', () => {
    loggedIn.set(false);
    username.set(null);
    TestBed.flushEffects();

    service.toggle(CARD_A);
    http.expectNone('/api/cards/favorites-toggle');
    expect(service.has(CARD_A.reference)).toBe(false);
  });

  it('cancels in-flight paginated loadAll() on sign-out or user switch', () => {
    TestBed.flushEffects();
    const page1 = http.expectOne((r) => r.url === '/api/cards/favorites-search' && r.params.get('page') === '1');
    page1.flush({ member: [{ reference: CARD_A.reference }], lastPage: 2 });

    const page2 = http.expectOne((r) => r.url === '/api/cards/favorites-search' && r.params.get('page') === '2');
    expect(page2.cancelled).toBe(false);

    username.set('bob');
    TestBed.flushEffects();
    expect(page2.cancelled).toBe(true);

    const bobPage1 = http.expectOne((r) => r.url === '/api/cards/favorites-search' && r.params.get('page') === '1');
    bobPage1.flush({ member: [{ reference: CARD_B.reference }], lastPage: 1 });

    expect(service.has(CARD_A.reference)).toBe(false);
    expect(service.has(CARD_B.reference)).toBe(true);
  });

  it('merges in-session toggles completed while loadAll() is in flight', () => {
    TestBed.flushEffects();
    const page1 = http.expectOne((r) => r.url === '/api/cards/favorites-search' && r.params.get('page') === '1');

    // User adds CARD_B and removes CARD_A before initial load finishes.
    service.toggle(CARD_B);
    http.expectOne('/api/cards/favorites-toggle').flush({ ok: true, favorited: true });
    service.toggle(CARD_A);
    http.expectOne('/api/cards/favorites-toggle').flush({ ok: true, favorited: false });

    page1.flush({ member: [{ reference: CARD_A.reference }], lastPage: 1 });

    expect(service.has(CARD_A.reference)).toBe(false);
    expect(service.has(CARD_B.reference)).toBe(true);
  });

  it('ignores stale toggle() response after account switch and clears pending lock', () => {
    TestBed.flushEffects();
    http.expectOne((r) => r.url === '/api/cards/favorites-search').flush({ member: [], lastPage: 1 });

    service.toggle(CARD_A);
    const aliceToggle = http.expectOne('/api/cards/favorites-toggle');

    username.set('bob');
    TestBed.flushEffects();
    http.expectOne((r) => r.url === '/api/cards/favorites-search').flush({ member: [], lastPage: 1 });

    // Stale response for alice must not flip bob's state.
    aliceToggle.flush({ ok: true, favorited: true });
    expect(service.has(CARD_A.reference)).toBe(false);

    // Bob is not blocked by alice's cleared pending entry.
    service.toggle(CARD_A);
    http.expectOne('/api/cards/favorites-toggle').flush({ ok: true, favorited: true });
    expect(service.has(CARD_A.reference)).toBe(true);
  });
});
