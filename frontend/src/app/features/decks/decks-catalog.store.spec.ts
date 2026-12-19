import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthSession } from '../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { GuestDeckService } from '../shared/domain/guest-deck.service';
import { DecksCatalogStore } from './decks-catalog.store';

class TestAuthSession extends AuthSession {
  readonly loggedIn = signal(true);
  readonly isLoggedIn = this.loggedIn.asReadonly();
  readonly username = signal<string | null>('alice').asReadonly();
  login(): void {
    void 0;
  }
}

async function settle(): Promise<void> {
  await TestBed.inject(ApplicationRef).whenStable();
  TestBed.tick();
}

describe('DecksCatalogStore', () => {
  let store: DecksCatalogStore;
  let http: HttpTestingController;
  let auth: TestAuthSession;

  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks' } });
    auth = new TestAuthSession();
    TestBed.configureTestingModule({
      providers: [DecksCatalogStore, provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useValue: auth }],
    });
    store = TestBed.inject(DecksCatalogStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('loads account decks and performs optimistic like toggle with rollback on error', async () => {
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.includes('/api/decks')).flush([
      {
        id: 'd1',
        name: 'Moyo Rush',
        format: 'standard',
        isPublic: true,
        isDraft: false,
        upvoteCount: 3,
        hasUpvoted: false,
        cards: [{ cardReference: 'ALT_CORE_B_YZ_01_C', quantity: 1, name: 'Moyo', factionCode: 'YZ', cardTypeReference: 'HERO' }],
      },
    ]);
    await settle();
    expect(store.list().map((d) => [d.id, d.likes, d.liked])).toEqual([['d1', 3, false]]);

    // Optimistic increment, then server failure rolls back.
    const unauthorizedCalls: number[] = [];
    store.toggleLike(store.list()[0], () => unauthorizedCalls.push(1));
    expect(store.list()[0]).toMatchObject({ likes: 4, liked: true });
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks/d1/upvote')).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(store.list()[0]).toMatchObject({ likes: 3, liked: false });
    expect(unauthorizedCalls).toEqual([1]);

    // Successful toggle applies API response.
    store.toggleLike(store.list()[0]);
    expect(store.list()[0]).toMatchObject({ likes: 4, liked: true });
    http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks/d1/upvote')).flush({ upvoteCount: 5, hasUpvoted: true });
    expect(store.list()[0]).toMatchObject({ likes: 5, liked: true });
  });

  it('migrates local guest decks to the account and removes them from localStorage', async () => {
    const guests = TestBed.inject(GuestDeckService);
    guests.create({
      name: 'Local Moyo',
      format: 'standard',
      isPublic: false,
      hero: { reference: 'ALT_CORE_B_YZ_01_C', name: 'Moyo', faction: 'YZ' },
      deckCards: [{ cardReference: 'ALT_CORE_B_YZ_01_C', quantity: 1 }],
    });
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.includes('/api/decks')).flush([]);
    await settle();
    expect(store.localDecks().length).toBe(1);

    const createdIds: string[] = [];
    store.saveLocalDecks((id) => createdIds.push(id));
    const post = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks'));
    expect(post.request.body).toMatchObject({ name: 'Local Moyo', isPublic: false, isDraft: false });
    post.flush({ id: 'srv-1', name: 'Local Moyo', format: 'standard' });
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.includes('/api/decks')).flush([{ id: 'srv-1', name: 'Local Moyo', format: 'standard' }]);
    await settle();

    expect(createdIds).toEqual(['srv-1']);
    expect(store.localDecks()).toEqual([]);
  });

  it('recovers community decks and public heroes when auth.isLoggedIn() changes after a 401 failure', async () => {
    store.tab.set('community');
    TestBed.tick();
    // Initial account list + community feed + public heroes while logged in.
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks')).flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public')).flush({}, { status: 401, statusText: 'Unauthorized' });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public/heroes')).flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(store.communityError()).not.toBeNull();
    expect(store.heroes().length).toBe(1); // Only "Tous les héros"

    // Session expires → auth flips to guest: community feed & public heroes recover cleanly.
    auth.loggedIn.set(false);
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public')).flush({
      member: [
        {
          id: 'pub-1',
          name: 'Public Akesha',
          format: 'standard',
          isPublic: true,
          legal: true,
          upvoteCount: 7,
          hasUpvoted: false,
          hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha', faction: 'AX' },
        },
      ],
      totalItems: 1,
      currentPage: 1,
      lastPage: 1,
    });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public/heroes')).flush([
      { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha' },
    ]);
    await settle();

    expect(store.communityError()).toBeNull();
    expect(store.list().map((d) => d.id)).toEqual(['pub-1']);
    expect(store.heroes().map((h) => h.value)).toEqual(['', 'ALT_CORE_B_AX_01_C']);
  });

  it('keeps loaded public heroes intact and refreshes community likes when auth.isLoggedIn() changes', async () => {
    store.tab.set('community');
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks')).flush([]);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public')).flush({
      member: [
        {
          id: 'pub-1',
          name: 'Public Akesha',
          format: 'standard',
          isPublic: true,
          legal: true,
          upvoteCount: 7,
          hasUpvoted: true,
          hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha', faction: 'AX' },
        },
      ],
      totalItems: 1,
      currentPage: 1,
      lastPage: 1,
    });
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public/heroes')).flush([
      { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha' },
    ]);
    await settle();
    expect(store.list()[0].liked).toBe(true);
    expect(store.heroes().map((h) => h.value)).toEqual(['', 'ALT_CORE_B_AX_01_C']);

    // Logging out refreshes public decks (dropping stale hasUpvoted) without discarding already-loaded heroes.
    auth.loggedIn.set(false);
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public')).flush({
      member: [
        {
          id: 'pub-1',
          name: 'Public Akesha',
          format: 'standard',
          isPublic: true,
          legal: true,
          upvoteCount: 7,
          hasUpvoted: false,
          hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha', faction: 'AX' },
        },
      ],
      totalItems: 1,
      currentPage: 1,
      lastPage: 1,
    });
    await settle();

    expect(store.list()[0].liked).toBe(false);
    expect(store.heroes().map((h) => h.value)).toEqual(['', 'ALT_CORE_B_AX_01_C']);
  });

  it('drops optimistic like state on session expiry and ignores in-flight upvote from prior session (WND-023)', async () => {
    store.tab.set('community');
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks')).flush([]);
    const pubPayload = {
      member: [
        {
          id: 'pub-1',
          name: 'Public Akesha',
          format: 'standard',
          isPublic: true,
          legal: true,
          upvoteCount: 7,
          hasUpvoted: false,
          hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha', faction: 'AX' },
        },
      ],
      totalItems: 1,
      currentPage: 1,
      lastPage: 1,
    };
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public')).flush(pubPayload);
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public/heroes')).flush([
      { reference: 'ALT_CORE_B_AX_01_C', name: 'Akesha' },
    ]);
    await settle();

    store.toggleLike(store.list()[0]);
    expect(store.list()[0].liked).toBe(true);
    const upvoteReq = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks/pub-1/upvote'));

    // Session expires while upvote is in flight (username stays 'alice' as in TestAuthSession!)
    auth.loggedIn.set(false);
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks/public')).flush(pubPayload);
    await settle();
    expect(store.list()[0].liked).toBe(false);

    // Late response from old session must NOT pollute guest session's likes map
    upvoteReq.flush({ upvoteCount: 8, hasUpvoted: true });
    expect(store.list()[0].liked).toBe(false);
    expect(store.list()[0].likes).toBe(7);
  });

  it('matches alt-art (_A_) hero URL references on the mine tab (WND-048)', async () => {
    store.patchFilters({ hero: 'ALT_CORE_A_YZ_01_C' });
    TestBed.tick();
    http.expectOne((r) => r.method === 'GET' && r.url.endsWith('/api/decks')).flush([
      {
        id: 'd1',
        name: 'Moyo Alt',
        format: 'standard',
        isPublic: false,
        isDraft: false,
        cards: [{ cardReference: 'ALT_CORE_B_YZ_01_C', quantity: 1, name: 'Moyo', factionCode: 'YZ', cardTypeReference: 'HERO' }],
      },
    ]);
    await settle();
    expect(store.filters().hero).toBe('Moyo');
  });

  it('caps consecutive auto-chained community pages under multi-faction client filtering (NDK-006)', async () => {
    auth.loggedIn.set(false);
    store.tab.set('community');
    store.patchFilters({ factions: ['AX', 'BR'] });
    store.wantMore.set(true);
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/public/heroes')).flush([]);

    // Initial page 1 + 5 auto-chained pages = 6 pages max while sentinel stays visible.
    // Avoid `ApplicationRef.whenStable()` inside the loop because the effect immediately queues page+1 via HttpClient.
    for (let page = 1; page <= 6; page++) {
      const req = http.expectOne((r) => r.url.endsWith('/api/decks/public') && r.params.get('page') === String(page));
      req.flush({ member: [], totalItems: 200, currentPage: page, lastPage: 20 });
      await Promise.resolve();
      TestBed.tick();
      await Promise.resolve();
      TestBed.tick();
    }
    await settle();
    http.expectNone((r) => r.url.endsWith('/api/decks/public'));
  });
});
