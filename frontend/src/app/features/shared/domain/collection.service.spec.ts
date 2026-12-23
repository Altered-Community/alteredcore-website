import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthSession } from '../../../core/host/auth-session';
import { AuthService } from '../../../core/auth/auth.service';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { CollectionService, parseCollectionText, summarizeCollectionEntries } from './collection.service';

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe('CollectionService pure helpers', () => {
  it('parses text lines, ignores foilers and clamps to 99', () => {
    const parsed = parseCollectionText('3 alt_core_b_ax_01_c\n120 ALT_CORE_B_AX_02_R1\n2 ALT_CORE_B_FOILER_01_C\ninvalid');
    expect(parsed.get('ALT_CORE_B_AX_01_C')).toBe(3);
    expect(parsed.get('ALT_CORE_B_AX_02_R1')).toBe(99);
    expect(parsed.has('ALT_CORE_B_FOILER_01_C')).toBe(false);
    expect(parsed.size).toBe(2);

    // Duplicate references are summed and clamped to 99 (NSC-003).
    const summed = parseCollectionText('2 ALT_CORE_B_AX_01_C\n3 alt_core_b_ax_01_c\n60 ALT_CORE_B_AX_02_C\n60 ALT_CORE_B_AX_02_C');
    expect(summed.get('ALT_CORE_B_AX_01_C')).toBe(5);
    expect(summed.get('ALT_CORE_B_AX_02_C')).toBe(99);
  });

  it('preserves isFoil entries in totals/rarity without polluting editable non-foil text (NSC-003)', () => {
    const summary = summarizeCollectionEntries([
      { id: 1, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2, isFoil: false },
      { id: 2, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1, isFoil: true },
      { id: 3, cardReference: 'ALT_CORE_B_AX_02_R1', quantity: 1, isFoil: true },
    ]);
    expect(summary.lineCount).toBe(2);
    expect(summary.totalQty).toBe(4);
    expect(summary.byRarity).toEqual({ C: 3, R: 1, E: 0, U: 0 });
    expect(summary.text).toBe('2 ALT_CORE_B_AX_01_C');
  });

  it('computes rarity totals (R1+R2 -> R, E -> E), updatedAt, and sorted text from entries', () => {
    const summary = summarizeCollectionEntries([
      { id: 1, cardReference: 'ALT_CORE_B_AX_02_R', quantity: 2, updatedAt: '2026-05-01T10:00:00Z' },
      { id: 2, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3, updatedAt: '2026-05-02T10:00:00Z' },
      { id: 3, cardReference: 'ALT_CORE_B_AX_03_R2', quantity: 1 },
      { id: 4, cardReference: 'ALT_CORE_B_AX_05_R1', quantity: 4 },
      { id: 5, cardReference: 'ALT_CORE_B_AX_06_E', quantity: 2 },
      { id: 6, cardReference: 'ALT_CORE_B_AX_04_U_1', quantity: 1 },
    ]);
    expect(summary.lineCount).toBe(6);
    expect(summary.totalQty).toBe(13);
    expect(summary.byRarity).toEqual({ C: 3, R: 7, E: 2, U: 1 });
    expect(summary.updatedAt).toBe('2026-05-02T10:00:00Z');
    expect(summary.text).toBe(
      [
        '1 ALT_CORE_B_AX_03_R2',
        '1 ALT_CORE_B_AX_04_U_1',
        '2 ALT_CORE_B_AX_02_R',
        '2 ALT_CORE_B_AX_06_E',
        '3 ALT_CORE_B_AX_01_C',
        '4 ALT_CORE_B_AX_05_R1',
      ].join('\n'),
    );
  });
});

describe('CollectionService relay operations', () => {
  let http: HttpTestingController;
  let service: CollectionService;

  beforeEach(() => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: null, sub: 'sub-1', isAdmin: false },
      services: { collection: '/api/v1/services/collection' },
      flags: { collectionMode: true },
    });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useExisting: AuthService }],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(CollectionService);
    TestBed.flushEffects();
    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
    ]);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('creates, updates, and deletes individual collection entries via the relay', () => {
    expect(service.enabled()).toBe(true);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(2);

    // PATCH existing entry
    service.set('ALT_CORE_B_AX_01_C', 3);
    const patchReq = http.expectOne('/api/v1/services/collection/api/collection/11');
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ quantity: 3 });
    patchReq.flush({ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3 });
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(3);

    // DELETE when quantity drops to 0
    service.set('ALT_CORE_B_AX_01_C', 0);
    const delReq = http.expectOne('/api/v1/services/collection/api/collection/11');
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(0);

    // POST new entry
    service.set('ALT_CORE_B_AX_02_C', 1);
    const postReq = http.expectOne('/api/v1/services/collection/api/collection');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({ cardReference: 'ALT_CORE_B_AX_02_C', quantity: 1, isFoil: false });
    postReq.flush({ id: 22, cardReference: 'ALT_CORE_B_AX_02_C', quantity: 1 });
    expect(service.quantity('ALT_CORE_B_AX_02_C')).toBe(1);
  });

  it('fetches playset summary and cards directly from the collection relay with array params', async () => {
    const sumP = service.getPlaysetSummary('RARE');
    const sumReq = http.expectOne(
      (r) => r.url === '/api/v1/services/collection/api/collection/playset' && r.params.get('rarity[]') === 'RARE',
    );
    sumReq.flush({
      byFactionAndSet: [
        { faction: 'AX', cardSet: 'CORE', quantities: { '0': 1, '1': 2, '2': 3, '3+': 4 } },
        { faction: 'BR', cardSet: 'CORE', zero: 2, owned1: 1, owned2: 1, owned3: 5 },
      ],
      byFaction: [],
      bySet: [],
    });
    const buckets = await sumP;
    expect(buckets).toHaveLength(2);
    expect(buckets[0].total).toBe(10);
    expect(buckets[0].playsetComplete).toBe(4);
    expect(buckets[1].owned3).toBe(5);
    expect(buckets[1].playsetComplete).toBe(5);

    const cardsP = service.getPlaysetCards({
      page: 2,
      itemsPerPage: 20,
      cardSets: ['CORE', 'ALIZE'],
      factions: ['AX', 'BR'],
      rarities: ['COMMON', 'RARE'],
      copies: ['0', '1-2'],
      name: 'Robin',
    });
    const cardsReq = http.expectOne(
      (r) =>
        r.url === '/api/v1/services/collection/api/collection/playset/cards' &&
        r.params.get('page') === '2' &&
        r.params.get('itemsPerPage') === '20' &&
        r.params.get('name') === 'Robin',
    );
    expect(cardsReq.request.params.getAll('cardSet[]')).toEqual(['CORE', 'ALIZE']);
    expect(cardsReq.request.params.getAll('faction[]')).toEqual(['AX', 'BR']);
    expect(cardsReq.request.params.getAll('rarity[]')).toEqual(['COMMON', 'RARE']);
    expect(cardsReq.request.params.getAll('copies[]')).toEqual(['0', '1-2']);
    cardsReq.flush({
      items: [
        {
          baseReference: 'ALT_CORE_B_AX_01',
          name: 'Robin',
          cardSet: 'CORE',
          cardType: 'CHARACTER',
          versions: [
            { reference: 'ALT_CORE_B_AX_01_R1', faction: 'AX', rarity: 'RARE', owned: 0, imagePath: 'https://s3.broken/2.jpg' },
            { reference: 'ALT_CORE_B_AX_01_C', faction: 'AX', rarity: 'COMMON', owned: 2, imagePath: 'https://s3.broken/1.jpg' },
          ],
        },
      ],
      totalItems: 1,
      summary: {
        totalOwned: 12,
        totalVersions: 20,
        ownedBuckets: { '0': 5, '1-2': 6, '3': 7, '4plus': 2 },
      },
    });
    const page = await cardsP;
    expect(page.totalItems).toBe(1);
    expect(page.cards[0].reference).toBe('ALT_CORE_B_AX_01_C');
    expect(page.cards[0].imagePath).toBeNull();
    expect(page.cards[0].versions.every((v) => v.imagePath === null)).toBe(true);
    expect(page.cards[0].versions).toHaveLength(2);
    expect(page.cards[0].versions[1].owned).toBe(2);
    expect(page.summary).toEqual({
      totalOwned: 12,
      totalVersions: 20,
      ownedBuckets: { '0': 5, '1-2': 6, '3': 7, '4plus': 2 },
    });
  });

  it('diffs replaceCollection safely (POST added, PATCH changed, DELETE removed last) and increments confirmedRevision', async () => {
    const startRev = service.confirmedRevision();
    const saveP = service.saveText('4 ALT_CORE_B_AX_01_C\n2 ALT_CORE_B_AX_03_C');
    await flushMicrotasks();

    // Interleaved single-card set() is ignored while bulk write holds the lock.
    service.set('ALT_CORE_B_AX_99_C', 1);

    const getExisting = http.expectOne('/api/v1/services/collection/api/collection');
    expect(getExisting.request.method).toBe('GET');
    getExisting.flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
      { id: 12, cardReference: 'ALT_CORE_B_AX_02_C', quantity: 1 },
    ]);
    await flushMicrotasks();

    const postReq = http.expectOne('/api/v1/services/collection/api/collection/batch');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({
      cards: [{ cardReference: 'ALT_CORE_B_AX_03_C', quantity: 2, isFoil: false }],
    });
    postReq.flush(null);
    await flushMicrotasks();

    const patchReq = http.expectOne('/api/v1/services/collection/api/collection/11');
    expect(patchReq.request.method).toBe('PATCH');
    expect(patchReq.request.body).toEqual({ quantity: 4 });
    patchReq.flush({ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 4 });
    await flushMicrotasks();

    const delReq = http.expectOne('/api/v1/services/collection/api/collection/batch');
    expect(delReq.request.method).toBe('DELETE');
    expect(delReq.request.body).toEqual({ ids: [12] });
    delReq.flush(null);
    await flushMicrotasks();

    const refreshReq = http.expectOne('/api/v1/services/collection/api/collection');
    refreshReq.flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 4 },
      { id: 13, cardReference: 'ALT_CORE_B_AX_03_C', quantity: 2 },
    ]);

    const res = await saveP;
    expect(res.ok).toBe(true);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(4);
    expect(service.quantity('ALT_CORE_B_AX_02_C')).toBe(0);
    expect(service.quantity('ALT_CORE_B_AX_03_C')).toBe(2);
    expect(service.quantity('ALT_CORE_B_AX_99_C')).toBe(0);
    expect(service.confirmedRevision()).toBe(startRev + 1);
  });

  it('does not delete existing entries or retry non-idempotent POST on failure, and resyncs local state', async () => {
    const saveP = service.saveText('1 ALT_CORE_B_AX_09_C');
    // Attach handler before rejecting so Vitest never sees an unhandled rejection.
    const caught = saveP.then(
      () => null,
      (err: unknown) => err,
    );
    await flushMicrotasks();

    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
    ]);
    await flushMicrotasks();

    const postReq = http.expectOne('/api/v1/services/collection/api/collection/batch');
    expect(postReq.request.method).toBe('POST');
    postReq.flush('Server error', { status: 500, statusText: 'Internal Server Error' });
    await flushMicrotasks();

    // No retry on POST and no DELETE issued; resync GET runs instead.
    http.expectNone((r) => r.url.endsWith('/batch'));
    const resync = http.expectOne('/api/v1/services/collection/api/collection');
    resync.flush([{ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 }]);

    expect(await caught).not.toBeNull();
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(2);
  });

  it('serializes clearAll after replaceCollection and increments confirmedRevision', async () => {
    const startRev = service.confirmedRevision();
    const saveP = service.saveText('2 ALT_CORE_B_AX_01_C');
    const clearP = service.clearAll();
    await flushMicrotasks();

    // Only the first operation fetches initially.
    const firstGet = http.expectOne('/api/v1/services/collection/api/collection');
    firstGet.flush([{ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 }]);
    await saveP;
    await flushMicrotasks();

    // Now clearAll runs.
    const secondGet = http.expectOne('/api/v1/services/collection/api/collection');
    secondGet.flush([{ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 }]);
    await flushMicrotasks();

    const delReq = http.expectOne('/api/v1/services/collection/api/collection/batch');
    expect(delReq.request.method).toBe('DELETE');
    expect(delReq.request.body).toEqual({ ids: [11] });
    delReq.flush(null);

    const cleared = await clearP;
    expect(cleared.totalQty).toBe(0);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(0);
    expect(service.confirmedRevision()).toBe(startRev + 2);
  });

  it('increments confirmedRevision before dispatching queued write, bumps lastError on failure, and unsubscribes unit writes on bulk op (NSC-002)', async () => {
    const startRev = service.confirmedRevision();
    const startErr = service.lastError();

    service.set('ALT_CORE_B_AX_05_C', 1);
    service.set('ALT_CORE_B_AX_05_C', 2); // queued
    const post = http.expectOne('/api/v1/services/collection/api/collection');
    post.flush({ id: 55, cardReference: 'ALT_CORE_B_AX_05_C', quantity: 1 });
    expect(service.confirmedRevision()).toBe(startRev + 1);

    const patch = http.expectOne('/api/v1/services/collection/api/collection/55');
    patch.flush('fail', { status: 500, statusText: 'Error' });
    expect(service.quantity('ALT_CORE_B_AX_05_C')).toBe(1);
    expect(service.lastError()).toBe(startErr + 1);

    // getSummary() must not overwrite optimistic state while a unit write is in flight.
    service.set('ALT_CORE_B_AX_01_C', 5);
    const inFlightPatch = http.expectOne('/api/v1/services/collection/api/collection/11');
    const summaryP = service.getSummary();
    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
    ]);
    await summaryP;
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(5);

    // Starting a bulk op cancels the in-flight unit write subscription.
    const clearP = service.clearAll();
    await flushMicrotasks();
    expect(inFlightPatch.cancelled).toBe(true);
    http.expectOne('/api/v1/services/collection/api/collection').flush([]);
    await clearP;
  });

  it('preserves isFoil: true entries on saveText() and does not overwrite non-foil entryIds (NSC-003)', async () => {
    const saveP = service.saveText('3 ALT_CORE_B_AX_01_C');
    await flushMicrotasks();

    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2, isFoil: false },
      { id: 99, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1, isFoil: true },
    ]);
    await flushMicrotasks();

    const patch = http.expectOne('/api/v1/services/collection/api/collection/11');
    expect(patch.request.body).toEqual({ quantity: 3 });
    patch.flush({ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3, isFoil: false });
    await flushMicrotasks();

    // Foil entry id 99 must NOT be deleted.
    http.expectNone((r) => r.method === 'DELETE');
    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3, isFoil: false },
      { id: 99, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1, isFoil: true },
    ]);

    const res = await saveP;
    expect(res.totalQty).toBe(4);
    expect(res.text).toBe('3 ALT_CORE_B_AX_01_C');
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(4);
    expect(service.foilQuantity('ALT_CORE_B_AX_01_C')).toBe(1);

    // Subsequent unit set() targets non-foil id 11 (5 total - 1 foil = 4 non-foil), never foil id 99.
    service.set('ALT_CORE_B_AX_01_C', 5);
    const unitPatch = http.expectOne('/api/v1/services/collection/api/collection/11');
    expect(unitPatch.request.body).toEqual({ quantity: 4 });
    unitPatch.flush({ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 4 });
  });

  it('does not retry non-transient HTTP 404/409/422 errors during replaceCollection (NSC-004)', async () => {
    for (const status of [404, 409, 422]) {
      const saveP = service.saveText('5 ALT_CORE_B_AX_01_C');
      const caught = saveP.then(
        () => null,
        (err: unknown) => err,
      );
      await flushMicrotasks();
      http.expectOne('/api/v1/services/collection/api/collection').flush([
        { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
      ]);
      await flushMicrotasks();
      http.expectOne('/api/v1/services/collection/api/collection/11').flush('err', { status, statusText: 'Client Error' });
      await flushMicrotasks();
      http.expectOne('/api/v1/services/collection/api/collection').flush([
        { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
      ]);
      expect(await caught).not.toBeNull();
    }
  });
});

describe('CollectionService session isolation', () => {
  let http: HttpTestingController;
  let service: CollectionService;
  const loggedIn = signal(true);
  const username = signal<string | null>('alice');

  beforeEach(() => {
    loggedIn.set(true);
    username.set('alice');
    setRuntimeConfigForTests({
      services: { collection: '/api/v1/services/collection' },
      flags: { collectionMode: true },
    });
    const stubSession: AuthSession = {
      isLoggedIn: loggedIn.asReadonly(),
      username: username.asReadonly(),
      login: () => undefined,
    };
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthSession, useValue: stubSession }],
    });
    http = TestBed.inject(HttpTestingController);
    service = TestBed.inject(CollectionService);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('cancels in-flight initial load when user signs out', () => {
    TestBed.flushEffects();
    const aliceReq = http.expectOne('/api/v1/services/collection/api/collection');
    expect(aliceReq.cancelled).toBe(false);

    loggedIn.set(false);
    username.set(null);
    TestBed.flushEffects();

    expect(aliceReq.cancelled).toBe(true);
    expect(service.enabled()).toBe(false);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(0);
  });

  it('drops queued writes and ignores stale write responses after account switch', () => {
    TestBed.flushEffects();
    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
    ]);

    service.set('ALT_CORE_B_AX_01_C', 2);
    service.set('ALT_CORE_B_AX_01_C', 3); // queued behind PATCH 2
    const stalePatch = http.expectOne('/api/v1/services/collection/api/collection/11');

    // Switch account to bob before alice's PATCH finishes.
    username.set('bob');
    TestBed.flushEffects();
    http.expectOne('/api/v1/services/collection/api/collection').flush([]);

    expect(stalePatch.cancelled).toBe(true);

    // Queued PATCH for alice must NOT fire for bob, and bob's state stays empty.
    http.expectNone('/api/v1/services/collection/api/collection/11');
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(0);
  });

  it('aggregates foil quantities into quantity(), preserves foil entries on non-foil edits, and deletes foil-only entries when lowered to 0', () => {
    TestBed.flushEffects();
    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 99, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1, isFoil: true },
      { id: 10, cardReference: 'ALT_CORE_B_AX_02_C', quantity: 2, isFoil: false },
      { id: 12, cardReference: 'ALT_CORE_B_AX_02_C', quantity: 1, isFoil: true },
    ]);

    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(1);
    expect(service.foilQuantity('ALT_CORE_B_AX_01_C')).toBe(1);
    expect(service.quantity('ALT_CORE_B_AX_02_C')).toBe(3);

    // Incrementing foil-only card from 1 -> 2 creates 1 non-foil entry while keeping foil intact.
    service.set('ALT_CORE_B_AX_01_C', 2);
    const postReq = http.expectOne('/api/v1/services/collection/api/collection');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({ cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1, isFoil: false });
    postReq.flush({ id: 101, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1, isFoil: false });
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(2);

    // Decrementing back to 1 deletes the non-foil entry and retains the foil entry.
    service.set('ALT_CORE_B_AX_01_C', 1);
    const delNonFoil = http.expectOne('/api/v1/services/collection/api/collection/101');
    expect(delNonFoil.request.method).toBe('DELETE');
    delNonFoil.flush(null);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(1);

    // Decrementing foil-only card to 0 deletes the foil entry directly.
    service.set('ALT_CORE_B_AX_01_C', 0);
    const delFoil = http.expectOne('/api/v1/services/collection/api/collection/99');
    expect(delFoil.request.method).toBe('DELETE');
    delFoil.flush(null);
    expect(service.quantity('ALT_CORE_B_AX_01_C')).toBe(0);
    expect(service.foilQuantity('ALT_CORE_B_AX_01_C')).toBe(0);
  });
});
