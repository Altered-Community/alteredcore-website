import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthSession } from '../../../core/host/auth-session';
import { AuthService } from '../../../core/auth/auth.service';
import {
  resetRuntimeConfigForTests,
  setRuntimeConfigForTests,
} from '../../../core/bootstrap/site-bootstrap.service';
import { cardBackUrl, cardImageUrl } from '../../shared/domain/card-art';
import { CARD_SETS, NON_UNIQUE_RARITIES, defaultSetsFor } from '../../shared/domain/card-filters';
import { cardLocale } from '../../../core/i18n/locale-state';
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
    expect(summaryReq.request.params.getAll('rarity[]')).toEqual([...NON_UNIQUE_RARITIES]);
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

    // Shared default set chips match defaultSetsFor('all') (excluding COREKS and FUGUE)
    const setChipCodes = Array.from(el.querySelectorAll<HTMLButtonElement>('.playset-filter-sets button[data-set]')).map(
      (b) => b.getAttribute('data-set'),
    );
    expect(setChipCodes).toEqual(defaultSetsFor('all').map((s) => s.reference));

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

  it('folds COREKS and alt-art/promo (A/P) quantities into displayed playset count and writes booster delta (WND-004)', async () => {
    const fixture = TestBed.createComponent(PlaysetPage);
    fixture.detectChanges();
    TestBed.flushEffects();

    http.expectOne('/api/v1/services/collection/api/collection').flush([
      { id: 21, cardReference: 'ALT_COREKS_B_AX_01_C', quantity: 3 },
      { id: 22, cardReference: 'ALT_EOLE_A_AX_05_C', quantity: 2 },
    ]);
    http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset').flush({ byFactionAndSet: [] });
    http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards').flush({
      items: [
        {
          baseReference: 'ALT_CORE_B_AX_01',
          name: { en: 'Kelon Elemental' },
          cardSet: 'CORE',
          faction: 'AX',
          versions: [{ reference: 'ALT_CORE_B_AX_01_C', faction: 'AX', rarity: 'COMMON', owned: 3 }],
        },
        {
          baseReference: 'ALT_EOLE_B_AX_05',
          name: { en: 'Brass Golem' },
          cardSet: 'EOLE',
          faction: 'AX',
          versions: [{ reference: 'ALT_EOLE_B_AX_05_C', faction: 'AX', rarity: 'COMMON', owned: 2 }],
        },
      ],
      totalItems: 2,
      summary: { totalOwned: 5, totalVersions: 2, ownedBuckets: { '0': 0, '1-2': 1, '3': 1, '4plus': 0 } },
    });

    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const rows = Array.from(el.querySelectorAll<HTMLElement>('.playset-version'));
    expect(rows[0].textContent).toContain('3/3');
    expect(rows[1].textContent).toContain('2/3');

    // Decrement on COREKS-only 3/3 card is disabled via aria-disabled (min = 3 non-booster copies)
    const ksButtons = rows[0].querySelectorAll<HTMLButtonElement>('ac-stepper button');
    expect(ksButtons[0].getAttribute('aria-disabled')).toBe('true');
    ksButtons[0].click();
    fixture.detectChanges();
    expect(rows[0].textContent).toContain('3/3');

    // Incrementing EOLE alt-art card from 2 -> 3 posts quantity: 1 for canonical B print
    const altButtons = rows[1].querySelectorAll<HTMLButtonElement>('ac-stepper button');
    altButtons[1].click();
    fixture.detectChanges();
    TestBed.flushEffects();
    expect(rows[1].textContent).toContain('3/3');

    const postReq = http.expectOne('/api/v1/services/collection/api/collection');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({ cardReference: 'ALT_EOLE_B_AX_05_C', quantity: 1, isFoil: false });
    postReq.flush({ id: 99, cardReference: 'ALT_EOLE_B_AX_05_C', quantity: 1 });
    fixture.detectChanges();
    TestBed.flushEffects();
    http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset').flush({ byFactionAndSet: [] });
    await fixture.whenStable();
    fixture.detectChanges();

    // Displayed cardsSummary updates locally without an extra /playset/cards request
    expect(el.querySelector('.playset-explore-meta')?.textContent).toContain('6');
  });

  it('ignores stale out-of-order summary/cards responses and shows retryable cardsError alert (WND-005, WND-011, WND-040)', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;

    // Grand total button reflects active unfiltered state (WND-040)
    const grandBtn = el.querySelector<HTMLButtonElement>('tfoot [data-cell="grand"]')!;
    expect(grandBtn.getAttribute('aria-pressed')).toBe('true');

    // Keyboard focusin/focusout previews version image
    const img = el.querySelector<HTMLImageElement>('.playset-card img.playset-card__img')!;
    const versionRows = Array.from(el.querySelectorAll<HTMLElement>('.playset-version'));
    versionRows[1].dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    fixture.detectChanges();
    expect(img.src).toBe(cardImageUrl('ALT_CORE_B_BR_01_R2', cardLocale()));
    versionRows[1].dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    fixture.detectChanges();
    expect(img.src).toBe(cardImageUrl('ALT_CORE_B_AX_01_C', cardLocale()));

    // Trigger two rapid card filter requests; flush newer first, then older stale response
    el.querySelector<HTMLButtonElement>('.playset-filter-sets button[data-set="CORE"]')!.click();
    fixture.detectChanges();
    const req1 = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');

    el.querySelector<HTMLButtonElement>('.playset-filter-sets button[data-set="ALIZE"]')!.click();
    fixture.detectChanges();
    const req2 = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');

    req2.flush({
      items: [
        {
          baseReference: 'ALT_ALIZE_B_AX_02',
          name: { en: 'Newer Card' },
          cardSet: 'ALIZE',
          faction: 'AX',
          versions: [{ reference: 'ALT_ALIZE_B_AX_02_C', faction: 'AX', rarity: 'COMMON', owned: 1 }],
        },
      ],
      totalItems: 1,
      summary: null,
    });
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));

    req1.flush({
      items: [
        {
          baseReference: 'ALT_CORE_B_AX_99',
          name: { en: 'Stale Card' },
          cardSet: 'CORE',
          faction: 'AX',
          versions: [{ reference: 'ALT_CORE_B_AX_99_C', faction: 'AX', rarity: 'COMMON', owned: 0 }],
        },
      ],
      totalItems: 99,
      summary: null,
    });
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(el.textContent).toContain('Newer Card');
    expect(el.textContent).not.toContain('Stale Card');

    // Cards load failure shows role="alert" with retry button and clears totalCards
    el.querySelector<HTMLButtonElement>('.playset-filter-factions button[data-faction="AX"]')!.click();
    fixture.detectChanges();
    const errReq = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');
    errReq.flush({ error: 'fail' }, { status: 500, statusText: 'Server Error' });
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const alert = el.querySelector<HTMLElement>('[role="alert"]');
    expect(alert).toBeTruthy();
    const retryBtn = alert!.querySelector<HTMLButtonElement>('button')!;
    expect(retryBtn).toBeTruthy();
    retryBtn.click();
    fixture.detectChanges();
    http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards').flush({
      items: [],
      totalItems: 0,
      summary: null,
    });
    await fixture.whenStable();
  });

  it('clears error banner on silent loadSummary(true) recovery and guards baselineExtraByRef against decrement race (NCD-007)', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;

    // 1. Trigger a summary error via dashboard rarity toggle, then recover via silent confirmed edit
    const comp = fixture.componentInstance as unknown as {
      error: () => boolean;
      loadSummary: (silent?: boolean) => Promise<void>;
    };
    const errP = comp.loadSummary(false);
    http
      .expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset')
      .flush({ error: 'boom' }, { status: 500, statusText: 'Server Error' });
    await errP;
    expect(comp.error()).toBe(true);

    const silentP = comp.loadSummary(true);
    http
      .expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset')
      .flush({ byFactionAndSet: [] });
    await silentP;
    expect(comp.error()).toBe(false);

    // 2. Decrement optimistically 2 -> 1 while PATCH stays in flight, trigger a /playset/cards filter fetch
    //    returning stale owned=2 -> must stay 1/3 (min=0), and if PATCH fails roll back to 2/3 (NOT 3/3!).
    const firstRow = el.querySelectorAll<HTMLElement>('.playset-version')[0];
    const decBtn = firstRow.querySelectorAll<HTMLButtonElement>('ac-stepper button')[0];
    decBtn.click();
    fixture.detectChanges();
    TestBed.flushEffects();
    const patchReq = http.expectOne('/api/v1/services/collection/api/collection/11');

    el.querySelector<HTMLButtonElement>('.playset-filter-sets button[data-set="CORE"]')!.click();
    fixture.detectChanges();
    const staleCardsReq = http.expectOne((r) => r.url === '/api/v1/services/collection/api/collection/playset/cards');

    staleCardsReq.flush({
      items: [
        {
          baseReference: 'ALT_CORE_B_AX_01',
          name: { en: 'Kelon Elemental' },
          cardSet: 'CORE',
          faction: 'AX',
          versions: [{ reference: 'ALT_CORE_B_AX_01_C', faction: 'AX', rarity: 'COMMON', owned: 2 }],
        },
      ],
      totalItems: 1,
      summary: null,
    });
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const updatedRow = el.querySelectorAll<HTMLElement>('.playset-version')[0];
    expect(updatedRow.textContent).toContain('1/3');
    expect(updatedRow.querySelectorAll<HTMLButtonElement>('ac-stepper button')[0].getAttribute('aria-disabled')).not.toBe('true');

    // Roll back PATCH -> must return to 2/3, NOT phantom 3/3
    patchReq.flush({ error: 'fail' }, { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    TestBed.flushEffects();
    fixture.detectChanges();
    expect(el.querySelectorAll<HTMLElement>('.playset-version')[0].textContent).toContain('2/3');
  });

  it('searches playset card names accent- and ligature-insensitively (affame -> L’Affamé, ecuyer -> Écuyer, oeuf -> Œuf)', async () => {
    const fixture = await mountWithInitialData();
    const el = fixture.nativeElement as HTMLElement;

    const searchInput = el.querySelector<HTMLInputElement>('input[type="search"]')!;
    const form = searchInput.closest('form')!;
    searchInput.value = 'affame';
    searchInput.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();

    // Loads unfiltered 100-item batch (no ASCII-only server `name` param) and filters client-side
    const poolReq = http.expectOne(
      (r) =>
        r.url === '/api/v1/services/collection/api/collection/playset/cards' &&
        r.params.get('itemsPerPage') === '100' &&
        !r.params.has('name'),
    );
    poolReq.flush({
      items: [
        {
          baseReference: 'ALT_CORE_B_YZ_10',
          name: { fr: "L'Affamé", en: 'The Starving' },
          cardSet: 'CORE',
          faction: 'YZ',
          versions: [{ reference: 'ALT_CORE_B_YZ_10_C', faction: 'YZ', rarity: 'COMMON', owned: 1 }],
        },
        {
          baseReference: 'ALT_CORE_B_BR_02',
          name: { fr: 'Kojo Écuyer', en: 'Kojo Squire' },
          cardSet: 'CORE',
          faction: 'BR',
          versions: [{ reference: 'ALT_CORE_B_BR_02_C', faction: 'BR', rarity: 'COMMON', owned: 3 }],
        },
        {
          baseReference: 'ALT_CORE_B_LY_05',
          name: { fr: "Œuf d'Or", en: 'Golden Egg' },
          cardSet: 'CORE',
          faction: 'LY',
          versions: [{ reference: 'ALT_CORE_B_LY_05_C', faction: 'LY', rarity: 'COMMON', owned: 0 }],
        },
      ],
      totalItems: 3,
      summary: { totalOwned: 4, totalVersions: 3, ownedBuckets: { '0': 1, '1-2': 1, '3': 1, '4plus': 0 } },
    });

    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(el.textContent).toContain("L'Affamé");
    expect(el.textContent).not.toContain('Kojo Écuyer');

    // Subsequent accent-folded queries reuse the cached pool without extra HTTP requests
    searchInput.value = 'ecuyer';
    searchInput.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.textContent).toContain('Kojo Écuyer');
    expect(el.textContent).not.toContain("L'Affamé");

    searchInput.value = 'oeuf';
    searchInput.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.textContent).toContain("Œuf d'Or");
  });
});
