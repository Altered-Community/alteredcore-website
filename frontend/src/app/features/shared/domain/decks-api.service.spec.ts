import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { hostConfig, setHostConfig } from '../../../core/host/host-config';
import { DecksApiService, buildAddCardPatch } from './decks-api.service';
import type { Deck } from './models';

const decks = (from: number, count: number): Deck[] => Array.from({ length: count }, (_, i) => ({ id: `d${from + i}`, name: `Deck ${from + i}` }));

describe('DecksApiService.listAllMine', () => {
  let http: HttpTestingController;
  let api: DecksApiService;

  beforeEach(() => {
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks' } });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(DecksApiService);
  });
  afterEach(() => {
    resetRuntimeConfigForTests();
    http.verify();
  });

  const expectPage = (page: number) =>
    http.expectOne((r) => r.url === `${api.baseUrl}/api/decks` && r.params.get('page') === String(page) && r.params.get('itemsPerPage') === '2');

  it('follows the pages until a short one', async () => {
    const all = lastValueFrom(api.listAllMine(2));
    expectPage(1).flush({ member: decks(1, 2) });
    expectPage(2).flush(decks(3, 2));
    expectPage(3).flush({ member: decks(5, 1) });
    expect((await all).map((d) => d.id)).toEqual(['d1', 'd2', 'd3', 'd4', 'd5']);
  });

  it('stops on an empty page, drops duplicates, and caps the number of requests', async () => {
    const all = lastValueFrom(api.listAllMine(2));
    expectPage(1).flush({ member: decks(1, 2) });
    expectPage(2).flush({ member: decks(2, 2) });
    expectPage(3).flush({ member: [] });
    expect((await all).map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);

    const capped = lastValueFrom(api.listAllMine(2, 2));
    expectPage(1).flush({ member: decks(1, 2) });
    expectPage(2).flush({ member: decks(3, 2) });
    expect((await capped).length).toBe(4);
  });

  it('stops after one request when the API ignores the pagination (every deck at once)', async () => {
    const all = lastValueFrom(api.listAllMine(2));
    expectPage(1).flush({ member: decks(1, 5) });
    expect((await all).length).toBe(5);
  });

  it('stops when a full page brings no new deck (the same page served again)', async () => {
    const all = lastValueFrom(api.listAllMine(2));
    expectPage(1).flush({ member: decks(1, 2) });
    expectPage(2).flush({ member: decks(1, 2) });
    expect((await all).map((d) => d.id)).toEqual(['d1', 'd2']);
  });

  it('uses a fresh seen set on each re-subscription', async () => {
    const obs = api.listAllMine(2);
    const first = lastValueFrom(obs);
    expectPage(1).flush({ member: decks(1, 2) });
    expectPage(2).flush({ member: decks(3, 1) });
    expect((await first).map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);

    const second = lastValueFrom(obs);
    expectPage(1).flush({ member: decks(1, 2) });
    expectPage(2).flush({ member: decks(3, 1) });
    expect((await second).map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
  });
});

describe('DecksApiService.mineIds', () => {
  let http: HttpTestingController;
  let api: DecksApiService;

  beforeEach(() => {
    setRuntimeConfigForTests({ baseUrl: '', services: { decks: '/api/v1/services/decks' } });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(DecksApiService);
  });
  afterEach(() => {
    resetRuntimeConfigForTests();
    http.verify();
  });

  const listRequest = () => http.expectOne((r) => r.url === `${api.baseUrl}/api/decks` && r.params.get('itemsPerPage') === '1000');

  it('reads the ids from the feature endpoint in the site', async () => {
    const ids = lastValueFrom(api.mineIds());
    http.expectOne('/api/rebuilder/my-deck-ids').flush({ ids: ['d1', 'd2', 3] });
    expect([...(await ids)]).toEqual(['d1', 'd2']);
  });

  it('prefixes baseUrl when configured', async () => {
    setRuntimeConfigForTests({ baseUrl: '/sub/' });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(DecksApiService);
    const ids = lastValueFrom(api.mineIds());
    http.expectOne('/sub/api/rebuilder/my-deck-ids').flush({ ids: ['d1'] });
    expect([...(await ids)]).toEqual(['d1']);
  });

  it('reads the account list without the site', async () => {
    setHostConfig({ ...hostConfig(), features: { ...hostConfig().features, siteApi: false } });
    const ids = lastValueFrom(api.mineIds());
    listRequest().flush({ member: decks(1, 2) });
    expect([...(await ids)]).toEqual(['d1', 'd2']);
  });

  it('falls back to the account list when the endpoint fails', async () => {
    const ids = lastValueFrom(api.mineIds());
    http.expectOne('/api/rebuilder/my-deck-ids').flush({ error: 'service_unreachable' }, { status: 502, statusText: 'Bad Gateway' });
    listRequest().flush({ member: decks(1, 2) });
    expect([...(await ids)]).toEqual(['d1', 'd2']);
  });
});

describe('DecksApiService.addCardToDeck', () => {
  let http: HttpTestingController;
  let api: DecksApiService;

  beforeEach(() => {
    setRuntimeConfigForTests({ services: { decks: '/api/v1/services/decks' } });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(DecksApiService);
  });
  afterEach(() => {
    resetRuntimeConfigForTests();
    http.verify();
  });

  it('builds a patch preserving canonicalCards and altArtOverrides', () => {
    const patch = buildAddCardPatch(
      {
        id: 'd1',
        name: 'Test',
        canonicalCards: [{ cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 }],
        altArtOverrides: { cards: { ALT_CORE_B_AX_01_C: [{ reference: 'ALT_CORE_A_AX_01_C', quantity: 1 }] }, tokens: [] },
      },
      'ALT_CORE_B_AX_01_C',
    );
    expect(patch).toEqual({
      deckCards: [{ cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3 }],
      altArtOverrides: { cards: { ALT_CORE_B_AX_01_C: [{ reference: 'ALT_CORE_A_AX_01_C', quantity: 1 }] }, tokens: [] },
    });
  });

  it('fetches the deck and patches it directly via the decks relay', async () => {
    const done = lastValueFrom(api.addCardToDeck('d42', 'ALT_CORE_B_AX_02_C'), { defaultValue: undefined });
    const getReq = http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/services/decks/api/decks/d42');
    getReq.flush({ id: 'd42', name: 'Deck', canonicalCards: [{ cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 }] });

    const patchReq = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/services/decks/api/decks/d42');
    expect(patchReq.request.body).toEqual({
      deckCards: [
        { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
        { cardReference: 'ALT_CORE_B_AX_02_C', quantity: 1 },
      ],
    });
    patchReq.flush({ id: 'd42', name: 'Deck' });
    await done;
  });

  it('matches canonical lines by printKey, filters non-positive lines, and pins non-canonical prints', () => {
    const patch = buildAddCardPatch(
      {
        id: 'd2',
        name: 'Test',
        canonicalCards: [
          { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
          { cardReference: 'ALT_CORE_B_AX_99_C', quantity: 0 },
        ],
      },
      'ALT_CORE_A_AX_01_C',
    );
    expect(patch).toEqual({
      deckCards: [{ cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 }],
      altArtOverrides: {
        cards: { ALT_CORE_B_AX_01_C: [{ reference: 'ALT_CORE_A_AX_01_C', quantity: 1 }] },
        tokens: [],
      },
    });

    const ksPatch = buildAddCardPatch(
      {
        id: 'd3',
        name: 'Test',
        canonicalCards: [{ cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 }],
      },
      'ALT_COREKS_B_AX_02_C',
    );
    expect(ksPatch).toEqual({
      deckCards: [
        { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
        { cardReference: 'ALT_CORE_B_AX_02_C', quantity: 1 },
      ],
      altArtOverrides: {
        cards: { ALT_CORE_B_AX_02_C: [{ reference: 'ALT_COREKS_B_AX_02_C', quantity: 1 }] },
        tokens: [],
      },
    });
  });

  it('forwards legal=true|false on listPublic() when specified (WND-047)', async () => {
    const p1 = lastValueFrom(api.listPublic({ legal: true }));
    const r1 = http.expectOne((r) => r.url === '/api/v1/services/decks/api/decks/public' && r.params.get('legal') === 'true');
    r1.flush({ member: [], totalItems: 0, currentPage: 1, lastPage: 1 });
    await p1;

    const p2 = lastValueFrom(api.listPublic({ legal: false }));
    const r2 = http.expectOne((r) => r.url === '/api/v1/services/decks/api/decks/public' && r.params.get('legal') === 'false');
    r2.flush({ member: [], totalItems: 0, currentPage: 1, lastPage: 1 });
    await p2;

    const p3 = lastValueFrom(api.listPublic({}));
    const r3 = http.expectOne((r) => r.url === '/api/v1/services/decks/api/decks/public' && !r.params.has('legal'));
    r3.flush({ member: [], totalItems: 0, currentPage: 1, lastPage: 1 });
    await p3;
  });
});
