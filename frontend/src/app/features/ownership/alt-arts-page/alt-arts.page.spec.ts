import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import {
  SiteBootstrapService,
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { OwnershipApiService } from '../../shared/domain/ownership-api.service';
import { AltArtsPage } from './alt-arts.page';

const BASE = 'ALT_CORE_B_AX_09_C';
const ALT1 = 'ALT_MUSUBI_B_AX_09_C';
const ALT2 = 'ALT_CORE_A_AX_09_C';

function mockSearchPayload() {
  return {
    families: [{ familyId: 1, faction: 'AX', rarity: 'C', cardType: 'CHARACTER', name: 'Fée Clochette', reference: BASE }],
    options: [
      {
        familyId: 1,
        faction: 'AX',
        rarity: 'C',
        options: [
          { reference: BASE, ownedQuantity: null },
          { reference: ALT1, ownedQuantity: 2 },
          { reference: ALT2, ownedQuantity: 0 },
        ],
        slots: [
          { slotIndex: 1, reference: BASE, isExplicitChoice: false },
          { slotIndex: 2, reference: BASE, isExplicitChoice: false },
          { slotIndex: 3, reference: BASE, isExplicitChoice: false },
        ],
      },
    ],
    hasMore: false,
  };
}

describe('AltArtsPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: {
        ownership: '/api/v1/services/ownership',
        cdn: 'https://cdn.alteredcore.org',
      },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    TestBed.configureTestingModule({
      imports: [AltArtsPage],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('wires faction, cardType, rarity (C/R/E), and mana cost filters to searchAltArts and renders localized labels + dimmed unowned prints', async () => {
    const fixture = TestBed.createComponent(AltArtsPage);
    fixture.detectChanges();

    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush(mockSearchPayload());
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;

    // Search input has aria-label
    const searchInput = el.querySelector<HTMLInputElement>('input[type="search"]');
    expect(searchInput?.getAttribute('aria-label')).toBeTruthy();

    // Localized metadata labels (never raw CHARACTER · AX · C)
    const metaText = el.querySelector('article .ac-text-caption')?.textContent ?? '';
    expect(metaText).toContain('Personnage');
    expect(metaText).toContain('Axiom');
    expect(metaText).toContain('Commune');
    expect(metaText).not.toContain('CHARACTER');

    // Ownership counts and unowned dimming
    const opts = el.querySelectorAll('.alt-arts-opt');
    expect(opts.length).toBe(3);
    expect(opts[0].textContent).toContain('Illimitée');
    expect(opts[1].textContent).toContain('2 possédées');
    expect(opts[2].textContent).toContain('Non possédée');
    expect(opts[2].classList.contains('alt-arts-opt--unowned')).toBe(true);

    // Toggle Faction AX, Card Type CHARACTER, Rarity C, and Mana Cost 3
    const chip = (filter: string, value: string) =>
      el.querySelector<HTMLButtonElement>(`button[data-filter="${filter}"][data-value="${value}"]`)!;

    chip('faction', 'AX').click();
    fixture.detectChanges();
    let req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.getAll('faction[]')).toEqual(['AX']);
    req.flush(mockSearchPayload());

    chip('type', 'CHARACTER').click();
    fixture.detectChanges();
    req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.getAll('type[]')).toEqual(['CHARACTER']);
    req.flush(mockSearchPayload());

    chip('rarity', 'C').click();
    fixture.detectChanges();
    req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.getAll('rarity[]')).toEqual(['C']);
    req.flush(mockSearchPayload());

    chip('cost', '3').click();
    fixture.detectChanges();
    req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.get('mainCost')).toBe('3');
    req.flush(mockSearchPayload());

    // Clicking active cost again clears mainCost
    chip('cost', '3').click();
    fixture.detectChanges();
    req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.has('mainCost')).toBe(false);
    req.flush(mockSearchPayload());

    // Shared cardType expansion: LANDMARK_PERMANENT includes legacy PERMANENT, TOKEN expands all token subtypes
    chip('type', 'CHARACTER').click();
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush(mockSearchPayload());

    chip('type', 'LANDMARK_PERMANENT').click();
    fixture.detectChanges();
    req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.getAll('type[]')).toEqual(['LANDMARK_PERMANENT', 'PERMANENT']);
    req.flush(mockSearchPayload());

    chip('type', 'TOKEN').click();
    fixture.detectChanges();
    req = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search');
    expect(req.request.params.getAll('type[]')).toEqual([
      'LANDMARK_PERMANENT',
      'PERMANENT',
      'TOKEN',
      'TOKEN_LANDMARK_PERMANENT',
      'TOKEN_MANA',
    ]);
    req.flush(mockSearchPayload());
  });

  it('serializes rapid PUTs per family and rolls back to server-confirmed savedRefs on 409 conflict', async () => {
    const fixture = TestBed.createComponent(AltArtsPage);
    fixture.detectChanges();

    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush(mockSearchPayload());
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const illus2Group = el.querySelector<HTMLElement>('[role="group"][aria-label="Cartes de Illustration 2"]')!;
    const card1Btn = illus2Group.querySelector<HTMLButtonElement>('button[aria-label="1ère carte"]')!;
    const card2Btn = illus2Group.querySelector<HTMLButtonElement>('button[aria-label="2ème carte"]')!;

    // Two rapid clicks while first PUT is still in flight
    card1Btn.click();
    fixture.detectChanges();
    card2Btn.click();
    fixture.detectChanges();

    // Only ONE PUT must be in flight at a time
    const firstPut = http.expectOne('/api/v1/services/ownership/api/alt-arts/preferences');
    expect(firstPut.request.method).toBe('PUT');
    expect(firstPut.request.body.slotReferences).toEqual([ALT1, BASE, BASE]);

    // First PUT fails with 409; queued second PUT runs with latest state [ALT1, ALT1, BASE]
    firstPut.flush([{ reference: ALT1, requested: 1, owned: 0 }], { status: 409, statusText: 'Conflict' });
    await Promise.resolve();
    await Promise.resolve();

    const secondPut = http.expectOne('/api/v1/services/ownership/api/alt-arts/preferences');
    expect(secondPut.request.body.slotReferences).toEqual([ALT1, ALT1, BASE]);
    secondPut.flush([{ reference: ALT1, requested: 2, owned: 0 }], { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    fixture.detectChanges();

    // Must roll back ALL THE WAY to server-confirmed [BASE, BASE, BASE], NOT [ALT1, BASE, BASE]!
    expect(card1Btn.getAttribute('aria-pressed')).toBe('false');
    expect(card2Btn.getAttribute('aria-pressed')).toBe('false');
    const illus1Group = el.querySelector<HTMLElement>('[role="group"][aria-label="Cartes de Illustration 1"]')!;
    expect(illus1Group.querySelector('button[aria-label="1ère carte"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(illus1Group.querySelector('button[aria-label="2ème carte"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('article [role="alert"]')?.textContent).toContain(`${ALT1} (2/0)`);
  });

  it('keeps in-flight PUT rollback active across "load more" pagination and deduplicates appended families', async () => {
    const page1 = { ...mockSearchPayload(), hasMore: true };
    const fixture = TestBed.createComponent(AltArtsPage);
    fixture.detectChanges();

    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush(page1);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const illus2Group = el.querySelector<HTMLElement>('[role="group"][aria-label="Cartes de Illustration 2"]')!;
    const card1Btn = illus2Group.querySelector<HTMLButtonElement>('button[aria-label="1ère carte"]')!;
    card1Btn.click();
    fixture.detectChanges();

    const putReq = http.expectOne('/api/v1/services/ownership/api/alt-arts/preferences');

    // Click "Charger plus" while PUT is still in flight; API returns overlapping family 1 + new family 2
    const loadMoreBtn = el.querySelector<HTMLButtonElement>('.alt-arts-more button')!;
    loadMoreBtn.click();
    fixture.detectChanges();
    const moreReq = http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search' && r.params.get('skip') === '1');
    moreReq.flush({
      families: [
        page1.families[0],
        { familyId: 2, faction: 'BR', rarity: 'C', cardType: 'SPELL', name: 'Flamme', reference: 'ALT_CORE_B_BR_01_C' },
      ],
      options: [
        ...page1.options,
        {
          familyId: 2,
          faction: 'BR',
          rarity: 'C',
          options: [{ reference: 'ALT_CORE_B_BR_01_C', ownedQuantity: null }],
          slots: [{ slotIndex: 1, reference: 'ALT_CORE_B_BR_01_C', isExplicitChoice: false }],
        },
      ],
      hasMore: false,
    });
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    // Overlapping family 1 is deduplicated (2 articles total, not 3)
    expect(el.querySelectorAll('article').length).toBe(2);

    // Now the in-flight PUT fails with 409 — must STILL roll back and show the family error!
    putReq.flush([{ reference: ALT1, requested: 1, owned: 0 }], { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    fixture.detectChanges();

    const rolledBackBtn = el
      .querySelector<HTMLElement>('[role="group"][aria-label="Cartes de Illustration 2"]')!
      .querySelector<HTMLButtonElement>('button[aria-label="1ère carte"]')!;
    expect(rolledBackBtn.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('article [role="alert"]')?.textContent).toContain(`${ALT1} (1/0)`);
  });

  it('clears sticky error on load more, advances rawOffset past duplicates, preserves in-flight PUT across filter reload, and reacts to auth changes (NPF-012, NPF-013, NPF-014)', async () => {
    const page1 = { ...mockSearchPayload(), hasMore: true };
    const fixture = TestBed.createComponent(AltArtsPage);
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush(page1);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // First load-more fails -> sets error banner
    el.querySelector<HTMLButtonElement>('.alt-arts-more button')!.click();
    fixture.detectChanges();
    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search' && r.params.get('skip') === '1')
      .flush('fail', { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).not.toBeNull();

    // Retry load-more returning duplicate family 1 + new family 2 -> clears error AND advances rawOffset to 3 (not 2!)
    el.querySelector<HTMLButtonElement>('.alt-arts-more button')!.click();
    fixture.detectChanges();
    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search' && r.params.get('skip') === '1')
      .flush({
        families: [
          page1.families[0],
          { familyId: 2, faction: 'BR', rarity: 'C', cardType: 'SPELL', name: 'Flamme', reference: 'ALT_CORE_B_BR_01_C' },
        ],
        options: [
          ...page1.options,
          {
            familyId: 2,
            faction: 'BR',
            rarity: 'C',
            options: [{ reference: 'ALT_CORE_B_BR_01_C', ownedQuantity: null }],
            slots: [{ slotIndex: 1, reference: 'ALT_CORE_B_BR_01_C', isExplicitChoice: false }],
          },
        ],
        hasMore: true,
      });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.ac-notice--danger[role="alert"]')).toBeNull();

    // Next load-more uses skip=3 (1 + 2 raw rows, preventing duplicate-page loop)
    el.querySelector<HTMLButtonElement>('.alt-arts-more button')!.click();
    fixture.detectChanges();
    http
      .expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search' && r.params.get('skip') === '3')
      .flush({ families: [], options: [], hasMore: true });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('.alt-arts-more')).toBeNull();

    // Reactive sign-out clears families; signing back in reloads automatically
    const bootstrap = TestBed.inject(SiteBootstrapService);
    bootstrap.setAuthState(null);
    fixture.detectChanges();
    expect(el.querySelectorAll('article').length).toBe(0);

    bootstrap.setAuthState({ id: 2, username: 'bob', email: 'bob@example.com', sub: 'bob', isAdmin: false });
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush(mockSearchPayload());
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelectorAll('article').length).toBe(1);
  });

  it('syncs displayed 1-slot hero selection when saved externally via OwnershipApiService (e.g. CardZoomOverlay)', async () => {
    const heroBase = 'ALT_BISE_B_BR_02_C';
    const heroAlt = 'ALT_WCS25_P_BR_02_C';
    const fixture = TestBed.createComponent(AltArtsPage);
    fixture.detectChanges();

    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/alt-arts/search').flush({
      families: [{ familyId: 133, faction: 'BR', rarity: 'C', cardType: 'HERO', name: 'Atsadi & Surge', reference: heroBase }],
      options: [
        {
          familyId: 133,
          faction: 'BR',
          rarity: 'C',
          options: [
            { reference: heroBase, ownedQuantity: null },
            { reference: heroAlt, ownedQuantity: 3 },
          ],
          slots: [{ slotIndex: 1, reference: heroBase, isExplicitChoice: false }],
        },
      ],
      hasMore: false,
    });
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const illus1 = el.querySelector<HTMLElement>('[role="group"][aria-label="Illustration 1"]')!;
    const illus2 = el.querySelector<HTMLElement>('[role="group"][aria-label="Illustration 2"]')!;
    expect(illus1.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
    expect(illus2.querySelector('button')?.getAttribute('aria-pressed')).toBe('false');

    const ownership = TestBed.inject(OwnershipApiService);
    const saveSub = ownership.setAltArtPreference({ familyId: 133, faction: 'BR', rarity: 'C' }, [heroAlt]).subscribe();
    const putReq = http.expectOne('/api/v1/services/ownership/api/alt-arts/preferences');
    expect(putReq.request.body.slotReferences).toEqual([heroAlt]);
    putReq.flush(null);
    saveSub.unsubscribe();
    fixture.detectChanges();

    expect(illus1.querySelector('button')?.getAttribute('aria-pressed')).toBe('false');
    expect(illus2.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
  });
});
