import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import {
  SiteBootstrapService,
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { AcOverlayRef, AcOverlayService } from '../../../ui/overlay';
import { CardZoomOverlay, type CardZoomData } from '../../shared/card-zoom/card-zoom.overlay';
import { CardCatalogService } from '../../shared/domain/card-catalog.service';
import { HistoryDetailOverlay, type HistoryDetailData } from './history-detail.overlay';
import { resolveHistoryBoosterThumbUrl, resolveHistoryCardThumbUrl } from './history-media';
import { HistoryPage } from './history.page';

describe('HistoryPage & HistoryDetailOverlay', () => {
  let http: HttpTestingController;
  let openSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    openSpy = vi.fn().mockReturnValue(new AcOverlayRef(undefined));
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: 'alice@example.com', sub: 'alice', isAdmin: false },
      services: {
        ownership: '/api/v1/services/ownership',
        cdn: 'https://cdn.alteredcore.org',
        cards: 'https://cards.alteredcore.org',
        uniques: 'https://search.altered.re',
      },
      flags: { ownershipActive: true, disabledFeatures: [] },
    });
    TestBed.configureTestingModule({
      imports: [HistoryPage],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AcOverlayService, useValue: { open: openSpy } },
        { provide: CardCatalogService, useValue: { uniqueFaces: () => of(new Map()) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  it('renders preview strips, signed delta pills, flat .ac-list > button.ac-list__item rows, and zooms directly on single-card events', async () => {
    const fixture = TestBed.createComponent(HistoryPage);
    fixture.detectChanges();

    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history').flush([
      {
        id: 10,
        name: 'Ouverture booster',
        kind: 'BoosterOpened',
        createdAt: '2026-05-01T10:00:00Z',
        cardCount: 1,
        cardsReceived: 1,
        boostersGiven: 1,
        preview: [
          { reference: 'ALT_CORE_B_AX_106_U_530', name: 'Kelon Unique', quantity: 1, isUnique: true, isBooster: false },
          { reference: 'unique-random-axiom', name: 'Axiom Unique', quantity: 1, isUnique: false, isBooster: true },
        ],
      },
      {
        id: 11,
        name: 'Échange',
        kind: 'Trade',
        createdAt: '2026-05-02T12:00:00Z',
        cardCount: 2,
        cardsReceived: 1,
        boostersReceived: 2,
        cardsGiven: 1,
        preview: [
          { reference: 'ALT_CORE_B_AX_09_C', name: 'Fée Clochette', quantity: 1, isUnique: false, isBooster: false },
        ],
      },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // No ul > li > button.ac-list__item double nesting
    expect(el.querySelector('ul.ac-list > li > button.ac-list__item')).toBeNull();
    const rows = el.querySelectorAll<HTMLButtonElement>('.ac-list > button.ac-list__item');
    expect(rows.length).toBe(2);

    // Signed deltas on first row (+1 cards, -1 boosters) and unique card preview
    expect(rows[0].textContent).toContain('+1');
    expect(rows[0].textContent).toContain('−1');
    expect(rows[0].querySelector('ac-unique-card')).not.toBeNull();
    // BoosterOpened hides booster preview item
    expect(rows[0].querySelectorAll('.history-preview__item').length).toBe(1);

    // Clicking single-card event (cardCount === 1) opens CardZoomOverlay directly
    rows[0].click();
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history/10').flush({
      id: 10,
      name: 'Ouverture booster',
      received: [{ reference: 'ALT_CORE_B_AX_106_U_530', name: 'Kelon Unique', quantity: 1, isUnique: true, isBooster: false }],
      given: [{ reference: 'unique-random-axiom', name: 'Axiom Unique', quantity: 1, isUnique: false, isBooster: true }],
    });
    await vi.waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));

    expect(openSpy.mock.calls[0][0]).toBe(CardZoomOverlay);
    const zoomData = openSpy.mock.calls[0][1].data as CardZoomData;
    expect(zoomData.card.reference).toBe('ALT_CORE_B_AX_106_U_530');

    // Clicking multi-card event (cardCount > 1) opens HistoryDetailOverlay
    rows[1].click();
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history/11').flush({
      id: 11,
      name: 'Échange',
      received: [{ reference: 'ALT_CORE_B_AX_09_C', name: 'Fée Clochette', quantity: 1, isUnique: false, isBooster: false }],
      given: [],
    });
    await vi.waitFor(() => expect(openSpy).toHaveBeenCalledTimes(2));
    expect(openSpy.mock.calls[1][0]).toBe(HistoryDetailOverlay);
  });

  it('HistoryDetailOverlay renders <ac-unique-card> for uniques, never links boosters to /pages/card, and zooms card lines in place', () => {
    const detail: HistoryDetailData = {
      id: 22,
      name: 'Booster opening',
      received: [
        {
          reference: 'ALT_CORE_B_AX_106_U_530',
          name: 'Kelon Unique',
          quantity: 1,
          imagePath: 'https://equinox.s3.invalid/forbidden.png',
          isUnique: true,
          isBooster: false,
        },
        {
          reference: 'ALT_CORE_B_AX_09_C',
          name: 'Fée Clochette',
          quantity: 2,
          isUnique: false,
          isBooster: false,
        },
      ],
      given: [
        {
          reference: 'unique-random-axiom',
          name: 'Axiom Unique Booster',
          quantity: 1,
          imagePath: '/img/boosters/unique-random-axiom.webp',
          isUnique: false,
          isBooster: true,
        },
      ],
    };

    const ref = new AcOverlayRef<void, HistoryDetailData>(detail);
    const closeSpy = vi.spyOn(ref, 'close');

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      imports: [HistoryDetailOverlay],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AcOverlayRef, useValue: ref },
        { provide: AcOverlayService, useValue: { open: openSpy } },
        { provide: CardCatalogService, useValue: { uniqueFaces: () => of(new Map()) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);

    const fixture = TestBed.createComponent(HistoryDetailOverlay);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    // Unique card renders via <ac-unique-card>, NEVER via S3 imagePath
    expect(el.querySelector('ac-unique-card')).not.toBeNull();
    expect(el.innerHTML).not.toContain('equinox.s3.invalid');

    // Zero <a href="/pages/card..."> links for boosters or cards
    expect(el.querySelector('a[href*="/pages/card"]')).toBeNull();

    // Only the 2 card lines are zoomable buttons; booster line is static
    const zoomBtns = el.querySelectorAll<HTMLButtonElement>('.hist-line__btn');
    expect(zoomBtns.length).toBe(2);

    // Clicking a card line opens CardZoomOverlay in place without closing HistoryDetailOverlay
    zoomBtns[1].click();
    expect(closeSpy).not.toHaveBeenCalled();
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy.mock.calls[0][0]).toBe(CardZoomOverlay);
    const zoomData = openSpy.mock.calls[0][1].data as CardZoomData;
    expect(zoomData.card.reference).toBe('ALT_CORE_B_AX_09_C');
  });

  it('rejects traversal filenames in resolveHistoryBoosterThumbUrl and falls back on malformed dates', async () => {
    expect(resolveHistoryBoosterThumbUrl('/img/boosters/..', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('/img/boosters/.', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('foo..bar.webp', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('/img/boosters/core.webp', (p) => p)).toBe(
      '/features/ownership/assets/boosters/core.webp',
    );

    const fixture = TestBed.createComponent(HistoryPage);
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history').flush([
      {
        id: 30,
        name: 'Trade with booster',
        kind: 'Trade',
        createdAt: 'not-a-date',
        cardCount: 1,
        cardsReceived: 1,
        boostersReceived: 1,
        preview: [],
      },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.history-row')!;
    expect(row.textContent).toContain('not-a-date');
    expect(row.textContent).not.toContain('Invalid Date');

    // Non-BoosterOpened event with 1 card + 1 booster must open HistoryDetailOverlay (not CardZoomOverlay)
    row.click();
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history/30').flush({
      id: 30,
      name: 'Trade with booster',
      received: [
        { reference: 'ALT_CORE_B_AX_09_C', name: 'Card', quantity: 1, isBooster: false },
        { reference: 'booster-1', name: 'Booster', quantity: 1, isBooster: true },
      ],
      given: [],
    });
    await vi.waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1));
    expect(openSpy.mock.calls[0][0]).toBe(HistoryDetailOverlay);
  });

  it('rejects external http(s)/protocol-relative/schemed URLs in history-media and reacts to auth changes (NPF-012, NPF-016)', async () => {
    expect(resolveHistoryBoosterThumbUrl('https://evil.example/tracker.webp', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('http://insecure.example/b.webp', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('//evil.example/b.webp', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('javascript:alert(1)', (p) => p)).toBeNull();
    expect(resolveHistoryBoosterThumbUrl('/img/../boosters/core.webp', (p) => p)).toBeNull();
    expect(resolveHistoryCardThumbUrl('NON_ALT_1', 'https://evil.example/x.png')).not.toContain('evil.example');
    expect(resolveHistoryCardThumbUrl('NON_ALT_1', 'javascript:alert(1)')).not.toContain('javascript:');
    expect(resolveHistoryCardThumbUrl('NON_ALT_1', '/safe/local.webp')).toBe('/safe/local.webp');

    const fixture = TestBed.createComponent(HistoryPage);
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history').flush([
      { id: 1, name: 'Event 1', kind: 'Trade', createdAt: '2026-05-01T10:00:00Z', cardCount: 0, preview: [] },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.history-row').length).toBe(1);

    const bootstrap = TestBed.inject(SiteBootstrapService);
    bootstrap.setAuthState(null);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('.history-row').length).toBe(0);

    bootstrap.setAuthState({ id: 2, username: 'bob', email: 'bob@example.com', sub: 'bob', isAdmin: false });
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/ownership/api/history').flush([]);
    await fixture.whenStable();
  });
});
