import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { AuthSession } from '../../../core/host/auth-session';
import { hostConfig, setHostConfig } from '../../../core/host/host-config';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { CardCatalogService } from './card-catalog.service';
import { DeckCreateFailurePrompt, type DeckCreateFailureChoice } from './deck-create-failure';
import { DeckStore } from './deck-store';
import { flushFormats } from './formats.testing';
import { GUEST_DECKS_KEY, GuestDeckService } from './guest-deck.service';
import type { AltArtChoice } from './ownership-api.service';
import type { Card, Deck } from './models';
import { localizedText } from './models';

const hero = { reference: 'ALT_CORE_B_YZ_01_C', name: 'Moyo & Silk', faction: 'YZ' };
const zou: Card = { reference: 'ALT_CORE_B_YZ_10_C', name: 'Zou !', cardType: { reference: 'SPELL' }, mainCost: 2, recallCost: 4 };
const unique: Card = { reference: 'ALT_EOLE_B_YZ_111_U_379', name: 'Diablotin', cardType: { reference: 'CHARACTER' }, rarity: { reference: 'UNIQUE' } };

/** Lets the resource settle (its response lands in a microtask) and runs the store's effect. */
async function settle(): Promise<void> {
  await TestBed.inject(ApplicationRef).whenStable();
  TestBed.tick();
}

function stored(): Deck[] {
  return JSON.parse(localStorage.getItem(GUEST_DECKS_KEY) ?? '[]') as Deck[];
}

describe('DeckStore (guest mode)', () => {
  let store: DeckStore;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks', cardApi: '', uniques: '' } });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(DeckStore);
    http = TestBed.inject(HttpTestingController);
    TestBed.tick();
    flushFormats(http);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('creates a guest deck with its hero in localStorage', () => {
    const deck = store.create({ name: 'Moyo Embrasement', hero, format: 'standard', isPublic: false });
    expect(deck.id.startsWith('guest-')).toBe(true);
    expect(store.hero()).toEqual(hero);
    const saved = stored()[0];
    expect(saved.name).toBe('Moyo Embrasement');
    expect(saved.hero).toEqual(hero);
    expect(saved.deckCards?.[0]).toMatchObject({ cardReference: hero.reference, cardTypeReference: 'HERO' });
  });

  it('lets a card exceed the copy limit: the guest deck is illegal until the copies are removed', () => {
    store.create({ name: 'D', hero, format: 'standard', isPublic: false });
    store.setQuantity(zou, 5);
    expect(store.quantityOf(zou.reference)).toBe(5);
    expect(store.legality()).toMatchObject({ state: 'illegal', rules: ['deckSize', 'copies'] });
    expect([...store.cardIssues().values()]).toEqual([[store.legality().errors[1]]]);
    store.setQuantity(zou, 3);
    expect(store.cardIssues().size).toBe(0);
    expect(store.legality().rules).toEqual(['deckSize']);
  });

  it('keeps a Unique at one copy and autosaves on flush', () => {
    store.create({ name: 'D', hero, format: 'standard', isPublic: false });
    store.setQuantity(zou, 3);
    store.addCard(unique);
    store.addCard(unique);
    expect(store.quantityOf(unique.reference)).toBe(1);
    store.removeCard(zou.reference);
    expect(store.total()).toBe(3);
    store.flush();
    const saved = stored()[0];
    expect(saved.deckCards?.map((l) => [l.cardReference, l.quantity])).toEqual([
      [hero.reference, 1],
      [zou.reference, 2],
      [unique.reference, 1],
    ]);
    // A guest deck has the editor's legality: too few cards.
    expect(store.legality()).toMatchObject({ state: 'illegal', rules: ['deckSize'] });
  });

  it('applies settings, renames, duplicates and deletes', () => {
    const deck = store.create({ name: 'D', hero, format: 'standard', isPublic: false });
    store.setQuantity(zou, 2);
    store.updateSettings({ format: 'singleton', isPublic: true });
    store.rename('Nouveau nom');
    expect(store.quantityOf(zou.reference)).toBe(2);
    // Singleton: one copy of a card at most, the copies already in the deck stay and are marked.
    expect(store.cardIssues().size).toBe(1);
    expect(store.legality().state).toBe('illegal');
    store.flush();
    expect(stored()[0]).toMatchObject({ name: 'Nouveau nom', format: 'singleton', isPublic: true });

    let copyId = '';
    store.duplicate(store.duplicateName()).subscribe((id) => (copyId = id));
    expect(stored().find((d) => d.id === copyId)).toMatchObject({ name: 'Nouveau nom (copie)', isPublic: false, guest: true });

    store.load(deck.id);
    let ok = false;
    store.delete().subscribe((r) => (ok = r));
    expect(ok).toBe(true);
    expect(stored().map((d) => d.id)).toEqual([copyId]);
  });

  it('keeps a unique effect added in the session and restores it without the cards API', () => {
    const unique: Card = {
      reference: 'ALT_DUSTER_B_YZ_87_U_3890',
      name: 'Chasseur de Hextag',
      cardType: { reference: 'CHARACTER', name: 'Personnage' },
      faction: { code: 'YZ', name: 'Yzmir' },
      mainCost: 2,
      recallCost: 1,
      mainEffect: { fr: '{H} [] Vous pouvez épuiser une carte ciblée en Réserve.' },
      echoEffect: [],
    };
    const deck = store.create({ name: 'test', hero, format: 'standard', isPublic: false });
    store.addCard(unique);
    expect(localizedText(store.lines()[0].card.mainEffect, 'fr')).toContain('épuiser');
    store.flush();
    expect(stored()[0].deckCards?.find((l) => l.cardReference === unique.reference)?.mainEffect).toEqual(unique.mainEffect);

    store.clear();
    store.load(deck.id);
    TestBed.tick();
    http.expectNone((r) => r.url.includes('/api/cards/batch'));
    expect(localizedText(store.lines()[0].card.mainEffect, 'fr')).toContain('épuiser');
  });

  it('fills the printed effect of a unique already in a loaded deck', async () => {
    const calls: { refs: string[]; locale: string }[] = [];
    const cardsApi = TestBed.inject(CardCatalogService);
    Object.defineProperty(cardsApi, 'cardApiBaseUrl', { get: () => '/api/v1/services/cards' });
    cardsApi.batch = (refs, locale = 'en') => {
      calls.push({ refs, locale });
      return of([
        {
          reference: refs[0],
          name: 'Chasseur de Hextag',
          cardType: { reference: 'CHARACTER', name: 'Personnage' },
          cardSubTypes: [{ name: 'Gredin' }],
          mainEffect: '{H} [] Vous pouvez épuiser une carte ciblée en Réserve.  {R} [] Piochez une carte.',
          echoEffect: [],
        },
      ]);
    };
    store.load('01a0d3a0-20df-73b9-92fe-fad9f7d04728');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/01a0d3a0-20df-73b9-92fe-fad9f7d04728')).flush({
      id: '01a0d3a0-20df-73b9-92fe-fad9f7d04728',
      name: 'test',
      format: 'standard',
      isPublic: true,
      cards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1, name: 'Fen & Crowbar', factionCode: 'LY', cardTypeReference: 'HERO' },
        {
          cardReference: 'ALT_DUSTER_B_YZ_87_U_3890',
          quantity: 1,
          name: 'Chasseur de Hextag',
          factionCode: 'YZ',
          cardTypeReference: 'CHARACTER',
          mainCost: 2,
          recallCost: 1,
          forestPower: 1,
          mountainPower: 2,
          oceanPower: 0,
        },
      ],
    });
    await settle();
    expect(calls).toEqual([{ refs: ['ALT_DUSTER_B_YZ_87_U_3890'], locale: 'fr' }]);
    expect(localizedText(store.lines()[0].card.mainEffect, 'fr')).toContain('Piochez une carte');
    expect(store.lines()[0].card.mainCost).toBe(2);
    expect(store.lines()[0].card.cardSubTypes?.[0]).toEqual({ name: 'Gredin' });
  });

  it('hydrates a reference-only non-unique card missing metadata and groups it under Personnages with Expert text', async () => {
    const calls: { refs: string[]; locale: string }[] = [];
    const cardsApi = TestBed.inject(CardCatalogService);
    Object.defineProperty(cardsApi, 'cardApiBaseUrl', { get: () => '/api/v1/services/cards' });
    cardsApi.batch = (refs, locale = 'en') => {
      calls.push({ refs, locale });
      return of([
        {
          reference: 'ALT_ALIZE_B_LY_39_E',
          name: 'Tour de Passe-Passe',
          faction: { code: 'LY', name: 'Lyra' },
          cardType: { reference: 'CHARACTER', name: 'Personnage' },
          cardSubTypes: [{ reference: 'CONJURATION', name: 'Conjuration' }],
          mainCost: 1,
          recallCost: 1,
          mainEffect: '{R} [] Effet expert.',
          hasCommunityImages: false,
        },
      ]);
    };
    store.load('01a23da0-93cb-73ee-aabc-182deaaeda2b');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/01a23da0-93cb-73ee-aabc-182deaaeda2b')).flush({
      id: '01a23da0-93cb-73ee-aabc-182deaaeda2b',
      name: 'test-nonunique',
      format: 'standard',
      isPublic: true,
      cards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1, name: 'Fen & Crowbar', factionCode: 'LY', cardTypeReference: 'HERO' },
        { cardReference: 'ALT_ALIZE_B_LY_39_E', quantity: 2, name: null, factionCode: null, cardTypeReference: null },
      ],
    });
    await settle();
    expect(calls).toEqual([{ refs: ['ALT_ALIZE_B_LY_39_E'], locale: 'fr' }]);
    const line = store.lines()[0].card;
    expect(line.name).toBe('Tour de Passe-Passe');
    expect(line.cardType?.reference).toBe('CHARACTER');
    expect(line.mainCost).toBe(1);
    expect(localizedText(line.mainEffect, 'fr')).toContain('Effet expert');
    expect(store.groups().map((g) => g.id)).toEqual(['characters']);
  });

  it('tells the page of a server deck copied to this browser, not of a copy of a guest deck', async () => {
    const guestCopy = vi.fn();
    setHostConfig({ ...hostConfig(), guestCopy });
    store.create({ name: 'D', hero, format: 'standard', isPublic: false });
    store.duplicateToGuest('Copie');
    expect(guestCopy).not.toHaveBeenCalled();

    store.load('srv-1');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/srv-1')).flush({ id: 'srv-1', name: 'Serveur', format: 'standard', isPublic: true, cards: [] });
    await settle();
    const id = store.duplicateToGuest('Copie');
    expect(guestCopy).toHaveBeenCalledExactlyOnceWith({ id, sourceId: 'srv-1' });
  });

  it('reports unknown guest decks', () => {
    store.load('guest-missing');
    expect(store.error()).toContain('introuvable');
  });

  it('loads public server decks anonymously and keeps them read-only without a token', async () => {
    store.load('01a0d3a0-20df-73b9-92fe-fad9f7d04728');
    TestBed.tick();
    const req = http.expectOne((r) => r.url.endsWith('/api/decks/01a0d3a0-20df-73b9-92fe-fad9f7d04728'));
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({
      id: '01a0d3a0-20df-73b9-92fe-fad9f7d04728',
      name: 'Public',
      format: 'standard',
      isPublic: true,
      cards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1, name: 'Fen & Crowbar', factionCode: 'LY', cardTypeReference: 'HERO' },
        { cardReference: 'ALT_CORE_B_LY_04_C', quantity: 2, name: 'Martengale', factionCode: 'LY', cardTypeReference: 'CHARACTER', mainCost: 1, recallCost: 1 },
      ],
    });
    await settle();
    expect(store.hero()?.name).toBe('Fen & Crowbar');
    expect(store.total()).toBe(2);
    expect(store.editable()).toBe(false);
    store.setQuantity({ reference: 'ALT_CORE_B_LY_04_C' }, 3);
    expect(store.total()).toBe(2);
  });

  it('is opening from the request to the answer, and not after an error', async () => {
    store.load('slow');
    TestBed.tick();
    expect(store.opening()).toBe(true);
    http.expectOne((r) => r.url.endsWith('/api/decks/slow')).flush({ id: 'slow', name: 'Lent', format: 'standard', cards: [] });
    await settle();
    expect(store.opening()).toBe(false);
    store.load('gone');
    TestBed.tick();
    expect(store.opening()).toBe(true);
    http.expectOne((r) => r.url.endsWith('/api/decks/gone')).flush({}, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(store.opening()).toBe(false);
  });

  it('distinguishes 401 (sign-in required) from 403 (private deck) messages', async () => {
    store.load('private-guest');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/private-guest')).flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(store.loadError()).toBe('private');
    expect(store.error()).toBe('Ce deck est privé : connexion requise.');
    expect(store.loading()).toBe(false);

    store.load('private-other');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/private-other')).flush({}, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(store.loadError()).toBe('private');
    expect(store.error()).toBe('Ce deck est privé.');
    expect(store.loading()).toBe(false);
  });

  it('drops the response of a deck the user already left', async () => {
    store.load('deck-a');
    TestBed.tick();
    const first = http.expectOne((r) => r.url.endsWith('/api/decks/deck-a'));
    store.load('deck-b');
    TestBed.tick();
    expect(first.cancelled).toBe(true);
    http.expectOne((r) => r.url.endsWith('/api/decks/deck-b')).flush({ id: 'deck-b', name: 'B', format: 'standard', cards: [] });
    await settle();
    expect(store.deckId()).toBe('deck-b');
    expect(store.name()).toBe('B');
  });

  it('tells an unknown deck (404) and an unreachable API apart', async () => {
    store.load('missing');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/missing')).flush({}, { status: 404, statusText: 'Not Found' });
    await settle();
    expect(store.loadError()).toBe('notFound');
    expect(store.error()).toBe('Deck introuvable.');
    store.load('down');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/down')).flush({}, { status: 502, statusText: 'Bad Gateway' });
    await settle();
    expect(store.loadError()).toBe('server');
    expect(store.error()).toContain('HTTP 502');
  });

  it('takes the legality of a server deck from the decks API', async () => {
    store.load('illegal');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/illegal')).flush({
      id: 'illegal',
      name: 'Illégal',
      format: 'standard',
      legal: false,
      formatErrors: ['Card ALT_X is banned'],
      legalityDetail: { global: false, hero: true, bannedCards: false },
      cards: [{ cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1, name: 'Fen & Crowbar', factionCode: 'LY', cardTypeReference: 'HERO' }],
    });
    await settle();
    expect(store.legality()).toMatchObject({ state: 'illegal', rules: ['bannedCards'], errors: ['Card ALT_X is banned'] });
  });

  it('refetches the same deck after an error, and does not refetch an already-loaded empty deck', async () => {
    store.load('flaky');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/flaky')).flush({}, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(store.error()).toContain('Impossible');
    store.load('flaky');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/flaky')).flush({ id: 'flaky', name: 'Retour', format: 'standard', cards: [] });
    await settle();
    expect(store.error()).toBeNull();
    expect(store.name()).toBe('Retour');

    // Already loaded empty hero-less deck should not refetch on repeat load().
    store.load('flaky');
    TestBed.tick();
    http.expectNone((r) => r.url.endsWith('/api/decks/flaky'));
  });

  it('normalizes legacy guest decks with isDraft: true to isDraft: false', () => {
    localStorage.setItem(GUEST_DECKS_KEY, JSON.stringify([{ id: 'guest-legacy', name: 'Legacy', format: 'standard', isDraft: true, guest: true }]));
    TestBed.inject(GuestDeckService).reload();
    store.load('guest-legacy');
    expect(store.isDraft()).toBe(false);
  });
});

/** Given with `useValue`: `useClass` would go through the factory `AuthSession` declares (a guest). */
class SignedIn extends AuthSession {
  /** Set to false to end the session (expired). */
  readonly loggedIn = signal(true);
  readonly isLoggedIn = this.loggedIn.asReadonly();
  readonly user = signal<string | null>('alice');
  readonly username = this.user.asReadonly();
  login(): void {
    void 0;
  }
}

describe('DeckStore (signed in)', () => {
  let store: DeckStore;
  let http: HttpTestingController;
  let session: SignedIn;

  beforeEach(async () => {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks', cardApi: '', uniques: '' } });
    session = new SignedIn();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useValue: session }] });
    store = TestBed.inject(DeckStore);
    http = TestBed.inject(HttpTestingController);
    TestBed.tick();
    flushFormats(http);
    store.load('source');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/source')).flush({
      id: 'source',
      name: 'Kojo Havre',
      description: 'Aggro',
      format: 'nuc',
      isPublic: true,
      isDraft: false,
      cards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1, name: 'Fen & Crowbar', factionCode: 'LY', cardTypeReference: 'HERO' },
        { cardReference: 'ALT_CORE_B_LY_04_C', quantity: 2, name: 'Martengale', factionCode: 'LY', cardTypeReference: 'CHARACTER' },
      ],
    });
    // The account deck ids (ownership) are fetched once the deck is applied; answer before settling.
    await Promise.resolve();
    TestBed.tick();
    http.expectOne('/api/rebuilder/my-deck-ids').flush({ ids: ['source', 'other'] });
    await settle();
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('duplicates the deck on the account, private, under the chosen name', () => {
    expect(store.duplicateName()).toBe('Kojo Havre (copie)');
    let copyId = '';
    store.duplicate('Ma copie').subscribe((id) => (copyId = id));
    const req = http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks'));
    expect(req.request.body).toEqual({
      name: 'Ma copie',
      format: 'nuc',
      isPublic: false,
      isDraft: false,
      description: 'Aggro',
      deckCards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1 },
        { cardReference: 'ALT_CORE_B_LY_04_C', quantity: 2 },
      ],
      altArtOverrides: { cards: {}, tokens: [] },
    });
    req.flush({ id: 'copy', name: 'Ma copie' });
    expect(copyId).toBe('copy');
    expect(stored()).toEqual([]);
  });

  it('reports a refused copy with the API violations', () => {
    let message = '';
    store.duplicate('').subscribe({ error: (e: Error) => (message = e.message) });
    http
      .expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks'))
      .flush({ violations: [{ propertyPath: 'name', message: 'Trop long' }] }, { status: 422, statusText: 'Unprocessable' });
    expect(message).toBe('Impossible de dupliquer ce deck (HTTP 422).\nname : Trop long');
  });

  const patchReq = () => http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/api/decks/source'));

  it('saves name, description, never touches isDraft (archived), and shows the legality the API answers', () => {
    store.updateSettings({ name: '  Kojo Contrôle ', description: ' Midrange ' });
    store.flush();
    const req = patchReq();
    expect(req.request.body).toEqual({
      name: 'Kojo Contrôle',
      description: 'Midrange',
      format: 'nuc',
      isPublic: true,
      // isDraft (archived: hidden in BGA) is not sent: editing an archived deck keeps it archived.
      deckCards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1 },
        { cardReference: 'ALT_CORE_B_LY_04_C', quantity: 2 },
      ],
      altArtOverrides: { cards: {}, tokens: [] },
    });
    expect(req.request.params.get('locale')).toBe('fr');
    expect(req.request.keepalive).toBe(false);
    expect(store.saveState()).toBe('saving');
    req.flush({
      id: 'source',
      name: 'Kojo Contrôle',
      legal: false,
      errors: [{ code: 'deck.size.min', reference: null, message: 'Le deck doit contenir au moins 39 cartes.' }],
    });
    expect(store.saveState()).toBe('saved');
    expect(store.isDraft()).toBe(false);
    expect(store.legality()).toMatchObject({ state: 'illegal', errors: ['Le deck doit contenir au moins 39 cartes.'] });
    expect(store.dirty()).toBe(false);
  });

  it('keeps the editor on a failed save, with the API violations, and retries', () => {
    store.rename('Trop long');
    expect(store.saveState()).toBe('pending');
    store.flush();
    patchReq().flush(
      { '@type': 'ConstraintViolationList', violations: [{ propertyPath: 'name', message: 'Ce nom est trop long.' }] },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    expect(store.error()).toBeNull();
    expect(store.loadError()).toBeNull();
    expect(store.saveState()).toBe('error');
    expect(store.saveError()).toBe('Échec de l’enregistrement (HTTP 422).\nname : Ce nom est trop long.');
    expect(store.dirty()).toBe(true);
    expect(store.name()).toBe('Trop long');

    store.retrySave();
    expect(store.saveError()).toBeNull();
    patchReq().flush({ id: 'source', name: 'Trop long' });
    expect(store.saveState()).toBe('saved');
  });

  it('shows the problem detail of a refused save, and a sign-in hint on 401', () => {
    store.rename('A');
    store.flush();
    patchReq().flush({ title: 'An error occurred', detail: 'Deck is locked' }, { status: 409, statusText: 'Conflict' });
    expect(store.saveError()).toBe('Échec de l’enregistrement (HTTP 409).\nDeck is locked');
    store.retrySave();
    patchReq().flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(store.saveError()).toBe('Enregistrement refusé : reconnectez-vous (HTTP 401).');
  });

  it('sends one save at a time and the latest state last', () => {
    store.rename('Un');
    store.flush();
    const first = patchReq();
    store.rename('Deux');
    store.flush();
    http.expectNone((r) => r.method === 'PATCH');
    first.flush({ id: 'source', name: 'Un' });
    // The answer to « Un » does not mark « Deux » as saved.
    expect(store.dirty()).toBe(true);
    const second = patchReq();
    expect(second.request.body).toMatchObject({ name: 'Deux' });
    second.flush({ id: 'source', name: 'Deux' });
    expect(store.dirty()).toBe(false);
    expect(store.saveState()).toBe('saved');
  });

  it('saveNow() writes a pending change at once and tells when every change is saved', () => {
    const results: boolean[] = [];
    store.saveNow().subscribe((ok) => results.push(ok));
    expect(results).toEqual([true]);

    store.rename('Un');
    store.saveNow().subscribe((ok) => results.push(ok));
    const first = patchReq();
    // A change made while it is sent is part of what « Partager » waits for.
    store.rename('Deux');
    store.saveNow().subscribe((ok) => results.push(ok));
    first.flush({ id: 'source', name: 'Un' });
    expect(results).toEqual([true]);
    const second = patchReq();
    expect(second.request.body).toMatchObject({ name: 'Deux' });
    second.flush({ id: 'source', name: 'Deux' });
    expect(results).toEqual([true, true, true]);
    expect(store.saveState()).toBe('saved');
  });

  it('saveNow() says why when the session is gone and the changes cannot be sent', () => {
    store.rename('Un');
    session.loggedIn.set(false);
    const results: boolean[] = [];
    store.saveNow().subscribe((ok) => results.push(ok));
    http.expectNone((r) => r.method === 'PATCH');
    expect(results).toEqual([false]);
    expect(store.saveError()).toBe('Enregistrement refusé : reconnectez-vous (HTTP 401).');
  });

  it('saveNow() emits false on a failed save, and sends it again the next time', () => {
    const results: boolean[] = [];
    store.rename('Un');
    store.saveNow().subscribe((ok) => results.push(ok));
    patchReq().flush({}, { status: 500, statusText: 'Server Error' });
    expect(results).toEqual([false]);
    expect(store.saveState()).toBe('error');

    store.saveNow().subscribe((ok) => results.push(ok));
    patchReq().flush({ id: 'source', name: 'Un' });
    expect(results).toEqual([false, true]);
    expect(store.saveError()).toBeNull();
  });

  it('sends the save of the next deck that waited for the previous deck’s request', async () => {
    store.rename('Un');
    store.flush();
    const first = patchReq();
    store.load('other');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/other')).flush({ id: 'other', name: 'Autre', format: 'standard', isPublic: false, cards: [] });
    // The account list is kept: it is not fetched again for each deck opened.
    await settle();
    http.expectNone((r) => r.method === 'GET' && r.url.endsWith('/api/decks'));
    store.rename('Autre deck');
    store.flush();
    http.expectNone((r) => r.method === 'PATCH');
    first.flush({ id: 'source', name: 'Un' });
    const second = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/api/decks/other'));
    expect(second.request.body).toMatchObject({ name: 'Autre deck' });
    second.flush({ id: 'other', name: 'Autre deck' });
    expect(store.dirty()).toBe(false);
  });

  it('still writes a change queued behind a running save when another deck is opened meanwhile', async () => {
    store.rename('Un');
    store.flush();
    const first = patchReq();
    store.rename('Deux');
    store.flush();
    store.load('other');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/other')).flush({ id: 'other', name: 'Autre', format: 'standard', isPublic: false, cards: [] });
    await settle();
    first.flush({ id: 'source', name: 'Un' });
    // « Deux » was queued for « source »: it goes to « source », not to the deck open now.
    const queued = patchReq();
    expect(queued.request.body).toMatchObject({ name: 'Deux' });
    queued.flush({ id: 'source', name: 'Deux' });
    expect(store.name()).toBe('Autre');
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('sends the current state again when an older save answers after a newer keepalive one', () => {
    store.rename('Un');
    store.flush();
    const plain = patchReq();
    store.rename('Deux');
    store.flush({ keepalive: true });
    const kept = patchReq();
    expect(kept.request.body).toMatchObject({ name: 'Deux' });
    kept.flush({ id: 'source', name: 'Deux' });
    plain.flush({ id: 'source', name: 'Un' });
    // « Un » may have been written after « Deux »: « Deux » is sent again.
    const again = patchReq();
    expect(again.request.body).toMatchObject({ name: 'Deux' });
    again.flush({ id: 'source', name: 'Deux' });
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('does not save a blank name while it is typed', () => {
    store.rename('  ');
    expect(store.dirty()).toBe(false);
    store.flush();
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('keeps the deck open when a delete fails, with the reason in actionError', () => {
    let ok: boolean | undefined;
    store.delete().subscribe((r) => (ok = r));
    http.expectOne((r) => r.method === 'DELETE').flush({}, { status: 500, statusText: 'Server Error' });
    expect(ok).toBe(false);
    expect(store.error()).toBeNull();
    expect(store.actionError()).toBe('Impossible de supprimer ce deck (HTTP 500).');
    expect(store.deckId()).toBe('source');
  });

  it('flushes with keepalive when the page is left, and warns only when changes may be lost', () => {
    store.rename('Avant de partir');
    expect(store.leavePage()).toBe(false);
    const req = patchReq();
    expect(req.request.keepalive).toBe(true);
    expect(req.request.body).toMatchObject({ name: 'Avant de partir' });
    req.flush({}, { status: 500, statusText: 'Server Error' });

    // The last save failed: resent with keepalive, but the browser asks before leaving.
    expect(store.leavePage()).toBe(true);
    const retry = patchReq();
    expect(retry.request.keepalive).toBe(true);
    retry.flush({ id: 'source', name: 'Avant de partir' });
    expect(store.leavePage()).toBe(false);
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('resends a plain running save with keepalive when the page is left', () => {
    store.rename('En cours');
    store.flush();
    const plain = patchReq();
    expect(store.leavePage()).toBe(false);
    const kept = patchReq();
    expect(kept.request.keepalive).toBe(true);
    plain.flush({ id: 'source', name: 'En cours' });
    kept.flush({ id: 'source', name: 'En cours' });
    expect(store.saveState()).toBe('saved');
  });

  it('ignores stale makePublic/setArchived/delete responses after switching decks', async () => {
    let pubOk = false;
    store.makePublic().subscribe((r) => (pubOk = r));
    const pubReq = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/api/decks/source'));

    store.load('other');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/other')).flush({ id: 'other', name: 'Autre', format: 'standard', isPublic: false, isDraft: false, cards: [] });
    await settle();

    pubReq.flush({ id: 'source', isPublic: true });
    expect(pubOk).toBe(true);
    expect(store.deckId()).toBe('other');
    expect(store.isPublic()).toBe(false);
  });

  it('does not mark dirty or schedule PATCH on no-op setQuantity()', () => {
    const martengale: Card = { reference: 'ALT_CORE_B_LY_04_C', name: 'Martengale', cardType: { reference: 'CHARACTER' } };
    store.setQuantity(martengale, 2);
    expect(store.dirty()).toBe(false);
    store.flush();
    http.expectNone((r) => r.method === 'PATCH');
  });

  it('cancels pending autosave timer on delete() and blocks makePublic/setArchived when not editable', () => {
    store.rename('Pending edit');
    expect(store.dirty()).toBe(true);
    store.delete().subscribe();
    expect(store.dirty()).toBe(false);
    http.expectOne((r) => r.method === 'DELETE' && r.url.endsWith('/api/decks/source')).flush({});
    store.flush();
    http.expectNone((r) => r.method === 'PATCH');

    session.loggedIn.set(false);
    let pub = true;
    let arch = true;
    store.makePublic().subscribe((r) => (pub = r));
    store.setArchived(true).subscribe((r) => (arch = r));
    expect(pub).toBe(false);
    expect(arch).toBe(false);
    http.expectNone((r) => r.method === 'PATCH');
  });
});

describe('DeckStore.createDeck (signed in)', () => {
  let store: DeckStore;
  let http: HttpTestingController;
  let choices: DeckCreateFailureChoice[];
  let asked: string[];
  const input = { name: 'Moyo', hero, format: 'standard' as const, isPublic: false, description: ' Rush ' };
  const postReq = () => http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks'));

  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks', cardApi: '', uniques: '' } });
    asked = [];
    choices = [];
    const prompt: DeckCreateFailurePrompt = {
      ask: (message: string) => {
        asked.push(message);
        return of(choices.shift() ?? 'cancel');
      },
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthSession, useValue: new SignedIn() },
        { provide: DeckCreateFailurePrompt, useValue: prompt },
      ],
    });
    store = TestBed.inject(DeckStore);
    http = TestBed.inject(HttpTestingController);
    flushFormats(http);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('creates the deck, not a draft, with its description on the account', () => {
    let id = '';
    store.createDeck(input).subscribe((d) => (id = d.id));
    const req = postReq();
    expect(req.request.body).toEqual({
      name: 'Moyo',
      format: 'standard',
      isPublic: false,
      isDraft: false,
      description: 'Rush',
      deckCards: [{ cardReference: hero.reference, quantity: 1 }],
      altArtOverrides: { cards: {}, tokens: [] },
    });
    req.flush({ id: 'new-id', name: 'Moyo' });
    expect(id).toBe('new-id');
    expect(asked).toEqual([]);
  });

  it('asks before keeping a refused deck in this browser', () => {
    choices = ['local'];
    let deck: Deck | undefined;
    store.createDeck(input).subscribe((d) => (deck = d));
    postReq().flush({ violations: [{ propertyPath: 'format', message: 'Format inconnu' }] }, { status: 422, statusText: 'Unprocessable' });
    expect(asked).toEqual(['Impossible de créer le deck sur votre compte (HTTP 422).\nformat : Format inconnu']);
    expect(deck?.guest).toBe(true);
    expect(stored()[0]).toMatchObject({ name: 'Moyo', description: 'Rush' });
  });

  it('retries, or creates nothing when the user cancels', () => {
    choices = ['retry'];
    let deck: Deck | undefined;
    store.createDeck(input).subscribe((d) => (deck = d));
    postReq().flush({}, { status: 503, statusText: 'Unavailable' });
    postReq().flush({ id: 'second-try', name: 'Moyo' });
    expect(deck?.id).toBe('second-try');

    let completed = false;
    let emitted = false;
    store.createDeck(input).subscribe({ next: () => (emitted = true), complete: () => (completed = true) });
    postReq().error(new ProgressEvent('error'));
    expect(asked.at(-1)).toBe('Erreur de connexion.');
    expect(emitted).toBe(false);
    expect(completed).toBe(true);
    expect(stored()).toEqual([]);
  });
});

describe('DeckStore.moveToAccount (signed in)', () => {
  let store: DeckStore;
  let http: HttpTestingController;
  let session: SignedIn;
  const postReq = () => http.expectOne((r) => r.method === 'POST' && r.url.endsWith('/api/decks'));

  beforeEach(() => {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks', cardApi: '', uniques: '' } });
    session = new SignedIn();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useValue: session }] });
    store = TestBed.inject(DeckStore);
    http = TestBed.inject(HttpTestingController);
    TestBed.tick();
    flushFormats(http);
    store.create({ name: 'Moyo', hero, format: 'standard', isPublic: false, description: 'Rush' });
    store.setQuantity(zou, 2);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('creates the guest deck on the account, removes it from this device and opens the account deck', () => {
    const guestId = store.deckId();
    let id: string | null = null;
    store.moveToAccount().subscribe((r) => (id = r));
    // The guest copy is written before the request: it stays if the account refuses the deck.
    expect(stored()[0].deckCards?.map((l) => l.cardReference)).toEqual([hero.reference, zou.reference]);
    const req = postReq();
    expect(req.request.body).toEqual({
      name: 'Moyo',
      format: 'standard',
      isPublic: false,
      isDraft: false,
      description: 'Rush',
      deckCards: [
        { cardReference: hero.reference, quantity: 1 },
        { cardReference: zou.reference, quantity: 2 },
      ],
      altArtOverrides: { cards: {}, tokens: [] },
    });
    req.flush({ id: 'account-deck', name: 'Moyo' });
    expect(id).toBe('account-deck');
    expect(stored().find((d) => d.id === guestId)).toBeUndefined();
    expect(store.deckId()).toBe('account-deck');
    expect(store.isGuest()).toBe(false);
    expect(store.owned()).toBe(true);
    expect(store.quantityOf(zou.reference)).toBe(2);
  });

  it('keeps the guest deck on this device when the account refuses it', () => {
    const guestId = store.deckId();
    let id: string | null = 'unset';
    store.moveToAccount().subscribe((r) => (id = r));
    postReq().flush({}, { status: 500, statusText: 'Server Error' });
    expect(id).toBeNull();
    expect(store.saveError()).toBe('Impossible d’enregistrer le deck sur votre compte (HTTP 500).');
    expect(store.deckId()).toBe(guestId);
    expect(stored().map((d) => d.id)).toEqual([guestId]);
    expect(store.migrating()).toBe(false);
  });

  it('preserves guest deck edits made while moveToAccount() POST is in flight and keeps local copy until catch-up PATCH succeeds', () => {
    const guestId = store.deckId()!;
    let migratedId: string | null = null;
    store.moveToAccount().subscribe((r) => (migratedId = r));
    expect(store.migrating()).toBe(true);
    const req = postReq();

    // User edits the guest deck while POST /api/decks is still running.
    store.setQuantity(zou, 3);
    store.rename('Moyo Edited');

    req.flush({ id: 'account-deck-2', name: 'Moyo' });
    expect(store.migrating()).toBe(false);
    expect(store.deckId()).toBe('account-deck-2');
    expect(store.isGuest()).toBe(false);
    expect(store.name()).toBe('Moyo Edited');
    expect(store.quantityOf(zou.reference)).toBe(3);

    // Immediate catch-up PATCH is dispatched; local guest copy stays until the PATCH succeeds.
    expect(stored().find((d) => d.id === guestId)?.name).toBe('Moyo Edited');
    const patch = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/api/decks/account-deck-2'));
    expect(patch.request.body).toMatchObject({
      name: 'Moyo Edited',
      deckCards: [
        { cardReference: hero.reference, quantity: 1 },
        { cardReference: zou.reference, quantity: 3 },
      ],
    });
    patch.flush({ id: 'account-deck-2', name: 'Moyo Edited' });
    expect(migratedId).toBe('account-deck-2');
    expect(store.dirty()).toBe(false);
    expect(stored().find((d) => d.id === guestId)).toBeUndefined();
  });

  it('retains the local guest deck when the catch-up PATCH fails and cleans it up once retry succeeds', () => {
    const guestId = store.deckId()!;
    store.moveToAccount().subscribe();
    const req = postReq();
    store.rename('Edited');
    req.flush({ id: 'account-deck-3', name: 'Moyo' });

    const failedPatch = http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/api/decks/account-deck-3'));
    failedPatch.flush({}, { status: 500, statusText: 'Server Error' });
    expect(stored().find((d) => d.id === guestId)?.name).toBe('Edited');

    store.retrySave();
    http.expectOne((r) => r.method === 'PATCH' && r.url.endsWith('/api/decks/account-deck-3')).flush({ id: 'account-deck-3', name: 'Edited' });
    expect(stored().find((d) => d.id === guestId)).toBeUndefined();
  });

  it('does not delete the guest deck or switch deckId when the signed-in account changes mid-flight', () => {
    const guestId = store.deckId()!;
    let migratedId: string | null = 'unset';
    store.moveToAccount().subscribe((r) => (migratedId = r));
    const req = postReq();
    session.user.set('bob');
    req.flush({ id: 'alice-deck', name: 'Moyo' });
    expect(migratedId).toBeNull();
    expect(store.deckId()).toBe(guestId);
    expect(stored().map((d) => d.id)).toEqual([guestId]);
    expect(store.saveError()).toContain('HTTP 401');
  });

  it('clears saving and migrating when moveToAccount() subscriber unsubscribes mid-flight', () => {
    const sub = store.moveToAccount().subscribe();
    expect(store.saving()).toBe(true);
    expect(store.migrating()).toBe(true);
    const req = postReq();
    sub.unsubscribe();
    expect(req.cancelled).toBe(true);
    expect(store.saving()).toBe(false);
    expect(store.migrating()).toBe(false);
  });
});

describe('GuestDeckService', () => {
  beforeEach(() => localStorage.clear());

  it('survives corrupted storage and re-reads on reload', () => {
    localStorage.setItem(GUEST_DECKS_KEY, '{broken');
    const svc = TestBed.inject(GuestDeckService);
    expect(svc.decks()).toEqual([]);
    localStorage.setItem(GUEST_DECKS_KEY, JSON.stringify([{ id: 'guest-a', name: 'A' }, { nope: true }]));
    svc.reload();
    expect(svc.decks().map((d) => d.id)).toEqual(['guest-a']);
    expect(GuestDeckService.isGuestId('guest-a')).toBe(true);
    expect(GuestDeckService.isGuestId('01a0')).toBe(false);
  });
});

describe('DeckStore (signed in, deck prints)', () => {
  const B = 'ALT_CORE_B_LY_04_C';
  const A = 'ALT_CORE_A_LY_04_C';
  const P = 'ALT_DUSTER_P_LY_04_C';
  const martengale: AltArtChoice = {
    family: { familyId: 9, faction: 'LY', rarity: 'C' },
    options: {
      options: [
        { reference: B, ownedQuantity: null },
        { reference: A, ownedQuantity: 3 },
        { reference: P, ownedQuantity: 1 },
      ],
      slots: [1, 2, 3].map((slotIndex) => ({ slotIndex, reference: A })),
    },
  };
  const choices = { [B]: martengale, [A]: martengale, [P]: martengale };

  afterEach(() => resetRuntimeConfigForTests());

  function setup() {
    localStorage.clear();
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks', cardApi: '', uniques: '' } });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useValue: new SignedIn() }] });
    const store = TestBed.inject(DeckStore);
    const http = TestBed.inject(HttpTestingController);
    TestBed.tick();
    flushFormats(http);
    return { store, http };
  }

  /** A deck of 3 Martengale, the 1st pinned to the promo (decks API: canonical cards + overrides). */
  async function open(store: DeckStore, http: HttpTestingController, mine: string[]) {
    store.load('source');
    TestBed.tick();
    http.expectOne((r) => r.url.endsWith('/api/decks/source')).flush({
      id: 'source',
      name: 'Kojo',
      format: 'standard',
      legal: true,
      owner: { pseudo: 'kojo-fan' },
      canonicalCards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1 },
        { cardReference: B, quantity: 3 },
      ],
      altArtOverrides: { cards: { [B]: [{ reference: P, quantity: 1 }] }, tokens: [{ reference: 'ALT_CORE_A_LY_31_C', quantity: 1 }] },
      cards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1, name: 'Fen & Crowbar', factionCode: 'LY', cardTypeReference: 'HERO' },
        { cardReference: P, quantity: 1, name: 'Martengale', factionCode: 'LY', cardTypeReference: 'CHARACTER' },
        { cardReference: B, quantity: 2, name: 'Martengale', factionCode: 'LY', cardTypeReference: 'CHARACTER' },
      ],
    });
    await Promise.resolve();
    TestBed.tick();
    http.expectOne('/api/rebuilder/my-deck-ids').flush({ ids: mine });
    await settle();
  }

  const body = (http: HttpTestingController, method: string) => http.expectOne((r) => r.method === method).request.body as Record<string, unknown>;

  it('reads the deck’s own prints and its owner, and writes them back as canonical cards and overrides', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    expect(store.owner()).toBe('kojo-fan');
    expect(store.pins().get('LY_04_C')).toEqual([P]);
    store.rename('Kojo 2');
    store.flush();
    const patched = body(http, 'PATCH');
    expect(patched).not.toHaveProperty('isDraft');
    expect(patched).toMatchObject({
      deckCards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1 },
        { cardReference: B, quantity: 3 },
      ],
      altArtOverrides: { cards: { [B]: [{ reference: P, quantity: 1 }] }, tokens: [{ reference: 'ALT_CORE_A_LY_31_C', quantity: 1 }] },
    });
  });

  it('copies someone else’s deck without its prints (the user’s preferences show), the user’s own deck with them', async () => {
    const other = setup();
    await open(other.store, other.http, []);
    other.store.duplicate('Copie').subscribe();
    expect(body(other.http, 'POST')).toMatchObject({
      deckCards: [
        { cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1 },
        { cardReference: B, quantity: 3 },
      ],
      altArtOverrides: { cards: {}, tokens: [] },
    });
    TestBed.resetTestingModule();
    const own = setup();
    await open(own.store, own.http, ['source']);
    own.store.duplicate('Copie').subscribe();
    expect(body(own.http, 'POST')).toMatchObject({ altArtOverrides: { cards: { [B]: [{ reference: P, quantity: 1 }] } } });
  });

  it('shows the preferences on the copies it does not pin, keeps the pins when copies come and go, and drops them all on demand', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    const card = store.lines().find((l) => l.card.reference === B)!.card;
    store.showPreferences(choices);
    // Copy 1: the deck's promo; copies 2 and 3: the player's alt art (what is shown only, nothing to save).
    expect(store.lines().map((l) => [l.card.reference, l.quantity])).toEqual([
      [P, 1],
      [A, 2],
    ]);
    expect(store.dirty()).toBe(false);
    const members = new Set([P, A]);
    store.setFamilyQuantity(card, martengale, members, 1);
    expect(store.lines().map((l) => [l.card.reference, l.quantity])).toEqual([[P, 1]]);
    expect(store.lastChange()).toMatchObject({ card: { reference: A }, quantity: 0, delta: -1 });
    store.pinPrints(card, martengale, new Set([P]), [A]);
    expect(store.pins().get('LY_04_C')).toEqual([A]);
    expect(store.lines().map((l) => [l.card.reference, l.quantity])).toEqual([[A, 1]]);
    expect(store.clearPins()).toBe(true);
    expect(store.pins().size).toBe(0);
    store.flush();
    expect(body(http, 'PATCH')).toMatchObject({ deckCards: [{ cardReference: 'ALT_CORE_B_LY_03_C', quantity: 1 }, { cardReference: B, quantity: 1 }], altArtOverrides: { cards: {} } });
  });

  it('forces the base art in this deck (a pin on the canonical print), shown over the player’s alt art and saved', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    const card = store.lines().find((l) => l.card.reference === B)!.card;
    store.pinPrints(card, martengale, new Set([P, B]), [B, B, B]);
    store.showPreferences(choices);
    expect(store.lines().map((l) => [l.card.reference, l.quantity])).toEqual([[B, 3]]);
    store.flush();
    expect(body(http, 'PATCH')).toMatchObject({ altArtOverrides: { cards: { [B]: [{ reference: B, quantity: 3 }] } } });
    // Adding a canonical copy from the search pins nothing more; « Utiliser mes arts par défaut » drops the pin.
    store.pinPrints(card, martengale, new Set([B]), []);
    expect(store.pins().size).toBe(0);
    http.match(() => true);
  });

  it('pins a promo added from the search, and keeps a token print for this deck only', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    store.setQuantity({ reference: 'ALT_WCS25_P_LY_10_C', name: 'Promo', cardType: { reference: 'SPELL' } }, 1);
    store.setTokenPrint(['ALT_CORE_A_LY_31_C', 'ALT_CORE_B_LY_31_C'], 'ALT_CORE_B_LY_31_C'); // ggignore: a card token print, not a secret
    store.flush();
    const sent = body(http, 'PATCH');
    expect(sent['deckCards']).toContainEqual({ cardReference: 'ALT_WCS25_P_LY_10_C', quantity: 1 });
    expect(sent['altArtOverrides']).toMatchObject({ tokens: [{ reference: 'ALT_CORE_B_LY_31_C', quantity: 1 }] });
    expect(store.pins().get('LY_10_C')).toEqual(['ALT_WCS25_P_LY_10_C']);
  });

  it('adds a Rare when the family is at its limit, and marks all its rarities', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    const rare: Card = { reference: 'ALT_CORE_B_LY_04_R1', name: 'Martengale', cardType: { reference: 'CHARACTER' }, rarity: { reference: 'RARE' } };
    expect(store.cardIssues().size).toBe(0);
    store.setQuantity(rare, 2);
    expect(store.quantityOf(rare.reference)).toBe(2);
    expect([...store.cardIssues().keys()].sort()).toEqual(['LY_04_C', 'LY_04_R1']);
    http.match(() => true);
  });

  it('does not pin global hero alt-art preference or clear canonical hero pin when saving settings without changing hero', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    const heroB = 'ALT_CORE_B_LY_03_C';
    const heroA = 'ALT_CORE_A_LY_03_C';
    const heroChoice: AltArtChoice = {
      family: { familyId: 1, faction: 'LY', rarity: 'C' },
      options: {
        options: [
          { reference: heroB, ownedQuantity: null },
          { reference: heroA, ownedQuantity: 1 },
        ],
        slots: [{ slotIndex: 1, reference: heroA }],
      },
    };
    store.showPreferences({ [heroB]: heroChoice });
    expect(store.hero()?.reference).toBe(heroA);
    expect(store.pins().has('LY_03_C')).toBe(false);

    // Saving unchanged hero with another description must NOT pin heroA.
    store.updateSettings({ hero: store.hero()!, description: 'Updated' });
    expect(store.pins().has('LY_03_C')).toBe(false);

    // Saving settings with identical values does not mark the deck dirty.
    store.flush();
    http.expectOne((r) => r.method === 'PATCH').flush({ id: 'source', name: 'Kojo' });
    expect(store.dirty()).toBe(false);
    store.updateSettings({ hero: store.hero()!, name: 'Kojo', description: 'Updated', format: 'standard', isPublic: false });
    expect(store.dirty()).toBe(false);
  });

  it('rejects adding non-deckable HERO, TOKEN, and FOILER cards in setQuantity()', async () => {
    const { store, http } = setup();
    await open(store, http, ['source']);
    const beforeCount = store.lines().length;
    store.setQuantity({ reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', cardType: { reference: 'HERO' } }, 1);
    store.setQuantity({ reference: 'ALT_CORE_B_LY_31_C', name: 'Token', cardType: { reference: 'TOKEN' } }, 2);
    store.setQuantity({ reference: 'ALT_CORE_B_FOILER_01_C', name: 'Foiler' }, 1);
    expect(store.lines().length).toBe(beforeCount);
    expect(store.dirty()).toBe(false);
    http.match(() => true);
  });
});
