import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, AuthSession } from '../../../core/auth/auth.service';
import {
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { cardBackUrl, cardImageUrl } from '../../shared/domain/card-art';
import { CARD_SETS } from '../../shared/domain/card-filters';
import { cardLocale } from '../../../core/i18n/locale.service';
import { PlaysetPage } from './playset.page';

describe('PlaysetPage', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    setRuntimeConfigForTests({
      user: { id: 1, username: 'alice', email: null, sub: 'sub-1', isAdmin: false },
      services: { collection: '/api/v1/services/collection', cdn: 'https://cdn.test' },
      flags: { collectionMode: true },
    });

    TestBed.configureTestingModule({
      imports: [PlaysetPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthSession, useExisting: AuthService },
      ],
    });

    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    resetRuntimeConfigForTests();
  });

  async function mountWithInitialData() {
    const fixture = TestBed.createComponent(PlaysetPage);
    fixture.detectChanges();
    TestBed.flushEffects();

    // 1. CollectionService initial load
    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 2 },
      { id: 12, cardReference: 'ALT_CORE_B_BR_01_R2', quantity: 1 },
    ]);

    // 2. Playset summary (10 cards in AX CORE all at 2 copies -> 67%!)
    //    and 10 cards in BR ALIZE (5 at 3+, 5 at 0 -> 50%)
    const summaryReq = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset');
    summaryReq.flush({
      byFactionAndSet: [
        { faction: 'AX', cardSet: 'CORE', quantities: { '0': 0, '1': 0, '2': 10, '3+': 0 } },
        { faction: 'BR', cardSet: 'ALIZE', quantities: { '0': 5, '1': 0, '2': 0, '3+': 5 } },
      ],
    });

    // 3. Initial playset cards
    const cardsReq = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');
    cardsReq.flush({
      items: [
        {
          baseReference: 'ALT_CORE_B_AX_01',
          name: { en: 'Kelon Elemental', fr: 'Élémentaire de Kelon' },
          cardSet: 'CORE',
          faction: 'AX',
          versions: [
            {
              reference: 'ALT_CORE_B_AX_01_C',
              faction: 'AX',
              rarity: 'COMMON',
              owned: 2,
              imagePath: 'https://broken-s3.invalid/bad.jpg',
            },
            {
              reference: 'ALT_CORE_B_BR_01_R2',
              faction: 'BR',
              rarity: 'RARE',
              transfuge: true,
              owned: 1,
              imagePath: 'https://broken-s3.invalid/bad-oof.jpg',
            },
          ],
        },
      ],
      totalItems: 1,
      summary: {
        totalOwned: 3,
        totalVersions: 2,
        ownedBuckets: { '0': 0, '1-2': 2, '3': 0, '4plus': 0 },
      },
    });

    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    return fixture;
  }

  it('computes copies-based capped completion %, renders KPIs & localized Faction x Set heatmap, and filters exploration on cell click', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;

    // Overall: AX CORE (owned=20, needed=30) + BR ALIZE (owned=15, needed=30) => owned=35, needed=60 => 58%
    // Cards to complete: 10 (AX) + 5 (BR) = 15; copies to acquire: 60 - 35 = 25
    const kpiPct = el.querySelector('.playset-kpi--global .playset-kpi__value')?.textContent ?? '';
    expect(kpiPct).toContain('58%');
    expect(el.querySelector('[data-kpi="owned"]')?.textContent?.replace(/\s/g, '')).toContain('35');
    expect(el.querySelector('[data-kpi="to-complete"]')?.textContent?.replace(/\s/g, '')).toContain('15');
    expect(el.querySelector('[data-kpi="to-acquire"]')?.textContent?.replace(/\s/g, '')).toContain('25');

    // Heatmap table has localized set names (not just raw codes) and 67% for AX x CORE (2 copies of every card!)
    const heatmap = el.querySelector<HTMLTableElement>('table.playset-heatmap');
    expect(heatmap).toBeTruthy();
    const coreLabel = CARD_SETS.find((s) => s.reference === 'CORE')!.name;
    expect(heatmap!.textContent).toContain(coreLabel);
    expect(heatmap!.textContent).toContain('Axiom');
    expect(heatmap!.textContent).toContain('Bravos');

    const axCoreBtn = heatmap!.querySelector<HTMLButtonElement>('button[data-faction="AX"][data-set="CORE"]');
    expect(axCoreBtn).toBeTruthy();
    expect(axCoreBtn!.textContent).toContain('67%');

    // Grand total cell in tfoot
    const grandCell = heatmap!.querySelector('tfoot [data-cell="grand"]');
    expect(grandCell?.textContent).toContain('58%');

    // Clicking AX x CORE heatmap cell filters exploration to faction[]=AX & cardSet[]=CORE
    axCoreBtn!.click();
    fixture.detectChanges();
    const filteredReq = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');
    expect(filteredReq.request.params.getAll('faction[]')).toEqual(['AX']);
    expect(filteredReq.request.params.getAll('cardSet[]')).toEqual(['CORE']);
    filteredReq.flush({ items: [], totalItems: 0, summary: null });
    await fixture.whenStable();
  });

  it('uses CDN cardImageUrl (never S3 imagePath), supports (error) fallback, hover version preview, OOF indicator, owned/3 progress, and a11y', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;
    const loc = cardLocale();

    // A11y: search input aria-label, progressbar role, stepper itemName
    const search = el.querySelector<HTMLInputElement>('input[type="search"]');
    expect(search?.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);

    const progressBars = Array.from(el.querySelectorAll('[role="progressbar"]'));
    expect(progressBars.length).toBeGreaterThan(0);
    for (const pb of progressBars) {
      expect(pb.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);
    }

    const steppers = el.querySelectorAll('ac-stepper');
    expect(steppers.length).toBe(2);
    const incBtn = steppers[0].querySelector<HTMLButtonElement>('button[aria-label*="Kelon"], button[aria-label*="Élémentaire"]');
    expect(incBtn).toBeTruthy();

    // Image uses CDN URL, NOT broken S3 imagePath
    const img = el.querySelector<HTMLImageElement>('.playset-card img.playset-card__img')!;
    expect(img).toBeTruthy();
    expect(img.src).toBe(cardImageUrl('ALT_CORE_B_AX_01_C', loc));
    expect(img.src).not.toContain('broken-s3.invalid');

    // Hovering version 2 (OOF R2) previews version 2's CDN image; leaving restores default
    const versionRows = Array.from(el.querySelectorAll<HTMLElement>('.playset-version'));
    expect(versionRows).toHaveLength(2);
    expect(versionRows[0].textContent).toContain('2/3');
    expect(versionRows[1].textContent).toContain('1/3');
    expect(versionRows[1].textContent).toContain('Bravos');

    versionRows[1].dispatchEvent(new MouseEvent('mouseenter'));
    fixture.detectChanges();
    expect(img.src).toBe(cardImageUrl('ALT_CORE_B_BR_01_R2', loc));

    versionRows[1].dispatchEvent(new MouseEvent('mouseleave'));
    fixture.detectChanges();
    expect(img.src).toBe(cardImageUrl('ALT_CORE_B_AX_01_C', loc));

    // Image error falls back to local card back
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(img.src).toContain(cardBackUrl());
  });

  it('sends multi-select cardSet[], faction[], rarity[], and combined copies[] (0 + 1-2) filters to getPlaysetCards()', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;

    const clickChip = (selector: string) => {
      const btn = el.querySelector<HTMLButtonElement>(selector);
      expect(btn).toBeTruthy();
      btn!.click();
      fixture.detectChanges();
      return http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');
    };

    const req1 = clickChip('.playset-filter-sets button[data-set="CORE"]');
    expect(req1.request.params.getAll('cardSet[]')).toEqual(['CORE']);
    req1.flush({ items: [], totalItems: 0, summary: null });

    const req2 = clickChip('.playset-filter-factions button[data-faction="AX"]');
    expect(req2.request.params.getAll('cardSet[]')).toEqual(['CORE']);
    expect(req2.request.params.getAll('faction[]')).toEqual(['AX']);
    req2.flush({ items: [], totalItems: 0, summary: null });

    const req3 = clickChip('.playset-filter-rarities button[data-rarity="RARE"]');
    expect(req3.request.params.getAll('rarity[]')).toEqual(['RARE']);
    req3.flush({ items: [], totalItems: 0, summary: null });

    const req4 = clickChip('.playset-filter-copies button[data-copies="0"]');
    expect(req4.request.params.getAll('copies[]')).toEqual(['0']);
    req4.flush({ items: [], totalItems: 0, summary: null });

    const req5 = clickChip('.playset-filter-copies button[data-copies="1-2"]');
    expect(req5.request.params.getAll('copies[]')).toEqual(['0', '1-2']);
    req5.flush({ items: [], totalItems: 0, summary: null });
    await fixture.whenStable();
  });

  it('rolls back stepper quantity automatically on failed PATCH without reloading summary, and refreshes summary on confirmed edit', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;

    const firstVersion = el.querySelectorAll<HTMLElement>('.playset-version')[0];
    const buttons = firstVersion.querySelectorAll<HTMLButtonElement>('ac-stepper button');
    const incBtn = buttons[1];
    expect(firstVersion.textContent).toContain('2/3');

    // 1. Increment 2 -> 3, then simulate HTTP 500 failure -> automatic rollback to 2/3, NO summary refresh
    incBtn.click();
    fixture.detectChanges();
    TestBed.flushEffects();
    expect(firstVersion.textContent).toContain('3/3');

    const failedPatch = http.expectOne('/api/v1/services/collection/api/collection/11');
    expect(failedPatch.request.method).toBe('PATCH');
    failedPatch.flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    TestBed.flushEffects();
    fixture.detectChanges();

    expect(firstVersion.textContent).toContain('2/3');
    http.expectNone('/api/v1/services/collection/api/collection/playset');

    // 2. Increment 2 -> 3 again, succeed -> stays 3/3 AND refreshes playset summary!
    incBtn.click();
    fixture.detectChanges();
    TestBed.flushEffects();
    expect(firstVersion.textContent).toContain('3/3');

    const okPatch = http.expectOne('/api/v1/services/collection/api/collection/11');
    okPatch.flush({ id: 11, cardReference: 'ALT_CORE_B_AX_01_C', quantity: 3 });
    fixture.detectChanges();
    TestBed.flushEffects();
    fixture.detectChanges();

    expect(firstVersion.textContent).toContain('3/3');
    const refreshReq = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset');
    refreshReq.flush({
      byFactionAndSet: [
        { faction: 'AX', cardSet: 'CORE', quantities: { '0': 0, '1': 0, '2': 9, '3+': 1 } },
        { faction: 'BR', cardSet: 'ALIZE', quantities: { '0': 5, '1': 0, '2': 0, '3+': 5 } },
      ],
    });
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    // AX x CORE updated from 20/30 (67%) to 21/30 (70%)!
    const axCoreBtn = el.querySelector<HTMLButtonElement>('table.playset-heatmap button[data-faction="AX"][data-set="CORE"]');
    expect(axCoreBtn?.textContent).toContain('70%');
  });
});
