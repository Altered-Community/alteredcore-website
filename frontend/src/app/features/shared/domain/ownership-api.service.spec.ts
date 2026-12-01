import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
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

  it('saves a family’s default alt arts (« partout ») on the ownership service', async () => {
    const saved = lastValueFrom(api.setAltArtPreference({ familyId: 4, faction: 'AX', rarity: 'C' }, ['ALT_CORE_A_AX_04_C']), { defaultValue: undefined });
    const req = http.expectOne('/api/v1/services/ownership/api/alt-arts/preferences');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ familyId: 4, faction: 'AX', rarity: 'C', slotReferences: ['ALT_CORE_A_AX_04_C'] });
    req.flush(null);
    await saved;
  });

  it('searches alt arts directly via the ownership service relay and indexes options by family key', async () => {
    const resP = lastValueFrom(api.searchAltArts({ name: 'Fée', hideNonChoices: true, skip: 25 }));
    const req = http.expectOne(
      (r) =>
        r.url === '/api/v1/services/ownership/api/alt-arts/search' &&
        r.params.get('name') === 'Fée' &&
        r.params.get('hideNonChoices') === 'true' &&
        r.params.get('skip') === '25' &&
        r.params.get('take') === '25',
    );
    req.flush({
      families: [{ familyId: 1, faction: 'AX', rarity: 'C', cardType: 'CHARACTER', name: 'Fée' }],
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

  it('lists and opens boosters and fetches ownership history via the ownership relay', async () => {
    const listP = lastValueFrom(api.listBoosters());
    http.expectOne('/api/v1/services/ownership/api/boosters').flush([
      { boosterTypeKey: 'core', quantity: 2, imagePath: '/img/boosters/core.webp' },
      { boosterTypeKey: 'bad', quantity: 1, imagePath: '../evil.png' },
    ]);
    const boosters = await listP;
    expect(boosters[0].imagePath).toBe('/features/ownership/assets/boosters/core.webp');
    expect(boosters[1].imagePath).toBe('/features/ownership/assets/boosters/evil.png');

    const openP = lastValueFrom(api.openBooster('core', 1));
    const openReq = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/boosters/core/open' && r.method === 'POST');
    expect(openReq.request.body).toEqual({ quantity: 1 });
    openReq.flush([{ reference: 'ALT_CORE_B_AX_01_C' }]);
    expect(await openP).toEqual([{ reference: 'ALT_CORE_B_AX_01_C' }]);

    const histP = lastValueFrom(api.listHistory());
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history').flush([{ id: 7, name: 'Opening' }]);
    expect(await histP).toEqual([{ id: 7, name: 'Opening' }]);

    const detP = lastValueFrom(api.historyDetail<{ id: number; name: string }>(7));
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history/7').flush({ id: 7, name: 'Opening' });
    expect(await detP).toEqual({ id: 7, name: 'Opening' });
  });
});
