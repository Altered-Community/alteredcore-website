import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { setCurrentUiLocale, uiLocale } from '../../../core/i18n/locale-state';
import { OwnershipApiService } from './ownership-api.service';

describe('OwnershipApiService', () => {
  let http: HttpTestingController;
  let api: OwnershipApiService;

  beforeEach(() => {
    setRuntimeConfigForTests({ services: { ownership: '/api/v1/services/ownership' } });
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    api = TestBed.inject(OwnershipApiService);
  });
  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('saves a family’s default alt arts (« partout ») on the ownership service and emits preferenceSaved$', async () => {
    const events: { family: unknown; slotReferences: readonly string[] }[] = [];
    const sub = api.preferenceSaved$.subscribe((e) => events.push(e));
    const saved = lastValueFrom(api.setAltArtPreference({ familyId: 4, faction: 'AX', rarity: 'C' }, ['ALT_CORE_A_AX_04_C']), { defaultValue: undefined });
    const req = http.expectOne('/api/v1/services/ownership/api/alt-arts/preferences');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ familyId: 4, faction: 'AX', rarity: 'C', slotReferences: ['ALT_CORE_A_AX_04_C'] });
    req.flush(null);
    await saved;
    sub.unsubscribe();
    expect(events).toEqual([{ family: { familyId: 4, faction: 'AX', rarity: 'C' }, slotReferences: ['ALT_CORE_A_AX_04_C'] }]);
  });

  it('searches alt arts directly via the ownership service relay with faction/type/rarity/cost filters and indexes options by family key', async () => {
    const resP = lastValueFrom(
      api.searchAltArts({
        name: 'Fée',
        hideNonChoices: true,
        skip: 25,
        factions: ['AX', 'BR'],
        cardTypes: ['CHARACTER', 'SPELL'],
        rarities: ['COMMON', 'RARE'],
        cost: 3,
      }),
    );
    const req = http.expectOne(
      (r) =>
        r.url === '/api/v1/services/ownership/api/alt-arts/search' &&
        r.params.get('name') === 'Fée' &&
        r.params.get('hideNonChoices') === 'true' &&
        r.params.get('skip') === '25' &&
        r.params.get('take') === '25' &&
        r.params.get('mainCost') === '3',
    );
    expect(req.request.params.getAll('faction[]')).toEqual(['AX', 'BR']);
    expect(req.request.params.getAll('type[]')).toEqual(['CHARACTER', 'SPELL']);
    expect(req.request.params.getAll('rarity[]')).toEqual(['COMMON', 'RARE']);
    req.flush({
      families: [{ familyId: 1, faction: 'AX', rarity: 'C', cardType: 'CHARACTER', name: { fr: 'Fée', en: 'Fairy' } }],
      options: [
        {
          familyId: 1,
          faction: 'AX',
          rarity: 'C',
          options: [{ reference: 'ALT_CORE_B_AX_09_C', ownedQuantity: null }],
          slots: [
            { slotIndex: 2, reference: 'ALT_CORE_B_AX_09_C' },
            { slotIndex: 1, reference: 'ALT_CORE_B_AX_09_C' },
          ],
        },
      ],
      hasMore: true,
    });
    const res = await resP;
    expect(res.hasMore).toBe(true);
    expect(res.families).toHaveLength(1);
    expect(res.families[0].name).toBe('Fée');
    expect(res.options['1:AX:C'].slots.map((s) => s.slotIndex)).toEqual([1, 2]);
  });

  it('resolves deck alt-art choices directly with reprint set-code fallback', async () => {
    const choicesP = lastValueFrom(api.altArtChoices(['ALT_CORE_B_AX_01_C', 'ALT_EOLE_B_AX_02_C']));

    const firstResolve = http.expectOne('/api/v1/services/ownership/api/alt-arts/resolve-references');
    expect(firstResolve.request.method).toBe('POST');
    expect(firstResolve.request.body).toEqual(['ALT_CORE_B_AX_01_C', 'ALT_EOLE_B_AX_02_C']);
    firstResolve.flush([{ reference: 'ALT_CORE_B_AX_01_C', familyId: 10, faction: 'AX', rarity: 'C' }]);

    const fallbackResolve = http.expectOne('/api/v1/services/ownership/api/alt-arts/resolve-references');
    expect(fallbackResolve.request.method).toBe('POST');
    expect(fallbackResolve.request.body).toContain('ALT_CORE_B_AX_02_C');
    fallbackResolve.flush([{ reference: 'ALT_CORE_B_AX_02_C', familyId: 20, faction: 'AX', rarity: 'C' }]);

    const optReq = http.expectOne('/api/v1/services/ownership/api/alt-arts/options');
    expect(optReq.request.method).toBe('POST');
    expect(optReq.request.body).toEqual([
      { familyId: 10, faction: 'AX', rarity: 'C' },
      { familyId: 20, faction: 'AX', rarity: 'C' },
    ]);
    optReq.flush([
      {
        familyId: 10,
        faction: 'AX',
        rarity: 'C',
        options: [{ reference: 'ALT_CORE_B_AX_01_C', ownedQuantity: null }],
        slots: [{ slotIndex: 1, reference: 'ALT_CORE_B_AX_01_C' }],
      },
      {
        familyId: 20,
        faction: 'AX',
        rarity: 'C',
        options: [{ reference: 'ALT_CORE_B_AX_02_C', ownedQuantity: null }],
        slots: [{ slotIndex: 1, reference: 'ALT_CORE_B_AX_02_C' }],
      },
    ]);

    const choices = await choicesP;
    expect(choices['ALT_CORE_B_AX_01_C']?.family.familyId).toBe(10);
    expect(choices['ALT_EOLE_B_AX_02_C']?.family.familyId).toBe(20);
  });

  it('propagates primary HTTP errors from altArtChoices() so callers can retry transient failures (WND-029)', async () => {
    const failedP = lastValueFrom(api.altArtChoices(['ALT_CORE_B_AX_01_C']));
    const req = http.expectOne('/api/v1/services/ownership/api/alt-arts/resolve-references');
    req.flush('gateway timeout', { status: 504, statusText: 'Gateway Timeout' });
    await expect(failedP).rejects.toMatchObject({ status: 504 });
  });

  it('lists and opens boosters and fetches ownership history via the ownership relay', async () => {
    const listP = lastValueFrom(api.listBoosters());
    http.expectOne('/api/v1/services/ownership/api/boosters?locale=fr').flush([
      { boosterTypeKey: 'core', quantity: 2, imagePath: '/img/boosters/core.webp' },
      { boosterTypeKey: 'bad', quantity: 1, imagePath: '../evil.png' },
      { boosterTypeKey: 'dot', quantity: 1, imagePath: 'foo/..' },
      { boosterTypeKey: 'cur', quantity: 1, imagePath: '.' },
    ]);
    const boosters = await listP;
    expect(boosters[0].imagePath).toBe('/features/ownership/assets/boosters/core.webp');
    expect(boosters[1].imagePath).toBe('/features/ownership/assets/boosters/evil.png');
    expect(boosters[2].imagePath).toBeNull();
    expect(boosters[3].imagePath).toBeNull();

    const openP = lastValueFrom(api.openBooster('core', 1));
    const openReq = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/boosters/core/open' && r.method === 'POST');
    expect(openReq.request.body).toEqual({ quantity: 1 });
    openReq.flush([
      { cardReference: 'ALT_CORE_B_AX_01_C', name: 'Kelon', rarity: 'COMMON' },
      { reference: 'ALT_CORE_B_AX_02_R1' },
      { name: 'Unknown' },
    ]);
    const opened = await openP;
    expect(opened[0].reference).toBe('ALT_CORE_B_AX_01_C');
    expect(opened[0].name).toBe('Kelon');
    expect(opened[0].rarity).toBe('COMMON');
    expect(opened[1].reference).toBe('ALT_CORE_B_AX_02_R1');
    expect(opened[2].reference).toBe('');

    const histP = lastValueFrom(api.listHistory());
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history').flush([
      {
        id: 7,
        name: 'Opening',
        kind: 'BoosterOpened',
        createdAt: '2026-05-01T10:00:00Z',
        cardCount: 12,
        cardsReceived: 12,
        boostersGiven: 1,
        preview: [{ reference: 'ALT_CORE_B_AX_01_C', name: 'Kelon', quantity: 1, isUnique: false, isBooster: false }],
      },
    ]);
    const history = await histP;
    expect(history[0].kind).toBe('BoosterOpened');
    expect(history[0].cardsReceived).toBe(12);
    expect(history[0].boostersGiven).toBe(1);
    expect(history[0].preview?.[0].reference).toBe('ALT_CORE_B_AX_01_C');

    const detP = lastValueFrom(api.historyDetail<{ id: number; name: string }>(7));
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history/7').flush({ id: 7, name: 'Opening' });
    expect(await detP).toEqual({ id: 7, name: 'Opening' });
  });

  it('asks for the booster names and the history in the language of the interface', async () => {
    const initialLocale = uiLocale();
    setCurrentUiLocale('en');
    try {
      const boosters = lastValueFrom(api.listBoosters());
      http.expectOne('/api/v1/services/ownership/api/boosters?locale=en').flush([]);
      await boosters;
      const history = lastValueFrom(api.listHistory());
      http.expectOne('/api/v1/services/ownership/api/history?locale=en').flush([]);
      await history;
      const detail = lastValueFrom(api.historyDetail<{ id: number }>(7));
      http.expectOne('/api/v1/services/ownership/api/history/7?locale=en').flush({ id: 7 });
      await detail;
    } finally {
      setCurrentUiLocale(initialLocale);
    }
  });

  it('paginates tokenAltArts() while hasMore is true and normalizes localized names with en fallback', async () => {
    const tokensP = lastValueFrom(api.tokenAltArts());
    const p1 = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search' && r.params.get('skip') === '0');
    p1.flush({
      families: [{ familyId: 1, faction: 'AX', rarity: 'C', cardType: 'TOKEN', name: { en: 'Brassbug' } }],
      options: [{ familyId: 1, faction: 'AX', rarity: 'C', options: [{ reference: 'ALT_CORE_B_AX_31_C', ownedQuantity: null }], slots: [] }],
      hasMore: true,
    });
    const p2 = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search' && r.params.get('skip') === '25');
    p2.flush({
      families: [{ familyId: 2, faction: 'BR', rarity: 'C', cardType: 'TOKEN', name: 'Recrue' }],
      options: [{ familyId: 2, faction: 'BR', rarity: 'C', options: [{ reference: 'ALT_CORE_B_BR_31_C', ownedQuantity: null }], slots: [] }],
      hasMore: false,
    });
    const tokens = await tokensP;
    expect(tokens.map((t) => [t.family.familyId, t.name])).toEqual([
      [1, 'Brassbug'],
      [2, 'Recrue'],
    ]);
  });

  it('rejects setAltArtPreference() and historyDetail() without HTTP calls when baseUrl is empty', async () => {
    setRuntimeConfigForTests({ services: { ownership: '' } });
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    const unconfigured = TestBed.inject(OwnershipApiService);
    await expect(lastValueFrom(unconfigured.setAltArtPreference({ familyId: 1, faction: 'AX', rarity: 'C' }, []))).rejects.toThrow();
    await expect(lastValueFrom(unconfigured.historyDetail(1))).rejects.toThrow();
  });

  it('invalidates alt-art cache after openBooster() and skips negative-caching failed fallback chunks', async () => {
    const firstP = lastValueFrom(api.altArtChoices(['ALT_EOLE_B_AX_02_C']));
    http.expectOne('/api/v1/services/ownership/api/alt-arts/resolve-references').flush([]);
    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/resolve-references' && (r.body as string[]).includes('ALT_CORE_B_AX_02_C'))
      .flush('err', { status: 503, statusText: 'Unavailable' });
    expect(await firstP).toEqual({});

    // Retry must hit the network again because fallback failed.
    const secondP = lastValueFrom(api.altArtChoices(['ALT_EOLE_B_AX_02_C']));
    http.expectOne('/api/v1/services/ownership/api/alt-arts/resolve-references').flush([]);
    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/resolve-references' && (r.body as string[]).includes('ALT_CORE_B_AX_02_C'))
      .flush([{ reference: 'ALT_CORE_B_AX_02_C', familyId: 22, faction: 'AX', rarity: 'C' }]);
    http.expectOne('/api/v1/services/ownership/api/alt-arts/options').flush([
      {
        familyId: 22,
        faction: 'AX',
        rarity: 'C',
        options: [{ reference: 'ALT_CORE_B_AX_02_C', ownedQuantity: null }],
        slots: [{ slotIndex: 1, reference: 'ALT_CORE_B_AX_02_C' }],
      },
    ]);
    expect((await secondP)['ALT_EOLE_B_AX_02_C']?.family.familyId).toBe(22);

    // openBooster() must invalidate cached choices.
    const openP = lastValueFrom(api.openBooster('core', 1));
    http.expectOne('/api/v1/services/ownership/api/boosters/core/open?locale=fr').flush([]);
    await openP;

    const afterOpenP = lastValueFrom(api.altArtChoices(['ALT_EOLE_B_AX_02_C']));
    http.expectOne('/api/v1/services/ownership/api/alt-arts/resolve-references').flush([]);
    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/resolve-references' && (r.body as string[]).includes('ALT_CORE_B_AX_02_C'))
      .flush([]);
    expect(await afterOpenP).toEqual({});
  });
});
