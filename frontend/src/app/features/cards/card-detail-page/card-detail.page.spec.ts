import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../../../core/auth/auth.service';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { CardCatalogService, type CardGroupLore, type CardGroupPrint, type CardGroupRuling } from '../../shared/domain/card-catalog.service';
import { defaultFilters } from '../../shared/domain/card-filters';
import { CollectionService } from '../../shared/domain/collection.service';
import { DecksApiService } from '../../shared/domain/decks-api.service';
import { FavoritesService } from '../../shared/domain/favorites.service';
import type { FormatRules } from '../../shared/domain/format-rules';
import { FormatsService } from '../../shared/domain/formats.service';
import type { Card, Deck } from '../../shared/domain/models';
import { filtersFromParams } from '../../shared/domain/search-url';
import { AcBreakpointService } from '../../../ui/layout.services';
import { PrintedImageAvailability } from '../../../ui/metier';
import { CardDetailPage } from './card-detail.page';

const emptyFormatsStub = { loaded: signal(true), error: signal(false), rulesFor: () => null, retry: () => undefined };

describe('CardDetailPage', () => {
  beforeEach(() => {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({ baseUrl: '', services: { decks: '/api/v1/services/decks' } });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);
  });

  afterEach(() => {
    TestBed.inject(PrintedImageAvailability).clear();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
    try {
      localStorage.removeItem('acCardReminders');
    } catch {
      /* ignore */
    }
  });

  function parseHrefFilters(href: string) {
    const parsed = new URL(href, 'https://altered.test');
    expect(parsed.pathname).toBe('/pages/cards');
    const sp = parsed.searchParams;
    return filtersFromParams(
      defaultFilters('all'),
      (key) => sp.getAll(key),
      (key) => sp.get(key),
    );
  }

  it('emits bracketed query params parsed by search-url for badges and Unique variants CTA', async () => {
    const sampleCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      cardSubTypes: [{ reference: 'ELEMENTAL', name: { en: 'Elemental' } }],
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const catalogStub = {
      byReference: () => of(sampleCard),
      groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
      siblingPrints: () => of([]),
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: CardCatalogService, useValue: catalogStub },
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: 'ALT_CORE_B_AX_04_C' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const badgeHrefs = Array.from(el.querySelectorAll<HTMLAnchorElement>('.card-detail-badges a')).map(
      (a) => a.getAttribute('href') ?? '',
    );
    expect(badgeHrefs.length).toBe(4);
    expect(parseHrefFilters(badgeHrefs[0]).factions).toEqual(['AX']);
    expect(parseHrefFilters(badgeHrefs[1]).rarities).toEqual(['COMMON']);
    expect(parseHrefFilters(badgeHrefs[2]).types).toEqual(['CHARACTER']);
    expect(parseHrefFilters(badgeHrefs[3]).subtypes).toEqual(['ELEMENTAL']);

    // Switch to Prints tab and verify "Chercher des variantes Uniques" CTA
    (fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } }).activeTab.set('prints');
    fixture.detectChanges();
    const ctaLink = Array.from(el.querySelectorAll<HTMLAnchorElement>('a')).find((a) =>
      (a.textContent ?? '').includes('Uniques'),
    );
    expect(ctaLink).toBeTruthy();
    const uniquesFilters = parseHrefFilters(ctaLink!.getAttribute('href') ?? '');
    expect(uniquesFilters.rarities).toEqual(['UNIQUE']);
    expect(uniquesFilters.q).toBe('Kelon Elemental');
  });

  it('renders <ac-unique-card> for Uniques reacting to cardLang, toggles to full artwork, and exposes art button a11y attributes', async () => {
    const uniqueCard: Card = {
      reference: 'ALT_CORE_B_AX_04_U_1234',
      name: { en: 'Kelon Elemental', fr: 'Élémentaire de Kelon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'UNIQUE' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character', fr: 'Personnage' } },
      cardSubTypes: [{ reference: 'ELEMENTAL', name: { en: 'Elemental', fr: 'Élémentaire' } }],
      mainCost: 3,
      recallCost: 2,
      forestPower: 2,
      mountainPower: 3,
      oceanPower: 1,
      mainEffect: { en: '{H} Draw a card.', fr: '{H} Piochez une carte.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: uniqueCard.reference, card_lang: 'en' }));
    const catalogStub = {
      byReference: () => of(uniqueCard),
      groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
      siblingPrints: () => of([]),
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: CardCatalogService, useValue: catalogStub },
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const artBtn = el.querySelector<HTMLButtonElement>('.card-detail-art-btn');
    expect(artBtn).toBeTruthy();
    expect(artBtn!.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);
    expect(artBtn!.getAttribute('aria-pressed')).toBe('false');

    // Unique face is rendered initially with EN text
    const uniqueFace = el.querySelector('ac-unique-card');
    expect(uniqueFace).toBeTruthy();
    expect(uniqueFace!.textContent).toContain('Kelon Elemental');
    expect(uniqueFace!.textContent).toContain('Draw a card.');

    // "Other Uniques of Kelon Elemental" button renders its label inside a single span (no double-space flex gap)
    const otherUniquesLink = Array.from(el.querySelectorAll<HTMLAnchorElement>('.card-unique-links a')).find((a) =>
      (a.textContent ?? '').includes('Uniques'),
    );
    expect(otherUniquesLink).toBeTruthy();
    expect(otherUniquesLink!.textContent?.trim()).toBe('Autres Uniques de Kelon Elemental');
    const otherUniquesSpan = otherUniquesLink!.querySelector('span');
    expect(otherUniquesSpan?.textContent?.trim()).toBe('Autres Uniques de Kelon Elemental');

    // Switching card_lang updates <ac-unique-card> to FR
    queryParams$.next(convertToParamMap({ ref: uniqueCard.reference, card_lang: 'fr' }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const uniqueFaceFr = el.querySelector('ac-unique-card');
    expect(uniqueFaceFr).toBeTruthy();
    expect(uniqueFaceFr!.textContent).toContain('Élémentaire de Kelon');
    expect(uniqueFaceFr!.textContent).toContain('Piochez une carte.');

    // Clicking art-toggle button swaps cleanly to full artwork (<ac-card-art>) and updates aria-pressed
    artBtn!.click();
    fixture.detectChanges();
    expect(artBtn!.getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('ac-unique-card')).toBeNull();
    expect(el.querySelector('.card-detail-art-btn > ac-card-art')).toBeTruthy();

    // Clicking again restores <ac-unique-card>
    artBtn!.click();
    fixture.detectChanges();
    expect(artBtn!.getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('ac-unique-card')).toBeTruthy();
  });

  it('renders rulings with rulingDate, structured lore elements, sibling prints with human labels, and 3-state format verdicts', async () => {
    const fugueAltCard: Card = {
      reference: 'ALT_FUGUE_A_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'FUGUE', name: 'Neverending Journey' },
    };

    const groupDetailsSpy = vi.fn().mockReturnValue(
      of({
        rulings: [
          { id: 'r1', question: 'Does it trigger?', answer: 'Yes it does.', rulingDate: '2025-02-20T00:00:00Z' },
        ],
        lore: [
          {
            id: 'l1',
            flavorText: 'Forged in Kelon fire.',
            story: 'First paragraph.\n\nSecond paragraph.',
            narrator: 'Sierra',
            date: '393 AC',
          },
        ],
        prints: [{ reference: 'ALT_FUGUE_A_AX_04_C' }],
      }),
    );

    const siblingPrintsSpy = vi.fn().mockReturnValue(
      of([
        {
          reference: 'ALT_CORE_B_AX_04_C',
          cardSet: { reference: 'CORE', name: 'Beyond the Gates' },
          rarity: { reference: 'COMMON' },
          variation: 'standard',
        },
        {
          reference: 'ALT_CORE_A_AX_04_R2',
          cardSet: { reference: 'CORE' },
          rarity: { reference: 'RARE' },
          variation: 'alt-art',
        },
      ]),
    );

    const standardRules: FormatRules = {
      code: 'standard',
      label: 'Standard All Uniques',
      minCards: 39,
      maxCards: 59,
      allowBanned: false,
      allowSuspended: false,
      limits: { unique: 3, rare: 15, exalted: null, maxCopiesPerName: 3, maxCopiesPerRarity: 3 },
      sets: { allowed: ['CORE', 'ALIZE'], forbidden: [] },
      bannedCards: [],
      suspendedCards: [],
    };
    const frontierRules: FormatRules = {
      ...standardRules,
      code: 'frontier',
      label: 'Frontier',
      // Canonical booster ref bans the alt-art print ALT_FUGUE_A_AX_04_C
      bannedCards: ['ALT_FUGUE_B_AX_04_C'],
    };
    const formatsStub = {
      rulesFor: (code: string) => {
        if (code === 'standard') return standardRules;
        if (code === 'frontier') return frontierRules;
        return null;
      },
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(fugueAltCard),
            groupDetails: groupDetailsSpy,
            siblingPrints: siblingPrintsSpy,
          },
        },
        { provide: FormatsService, useValue: formatsStub },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: fugueAltCard.reference, card_lang: 'en' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(groupDetailsSpy).toHaveBeenCalledWith(fugueAltCard.reference, 'en');
    expect(siblingPrintsSpy).toHaveBeenCalledWith('Kelon Elemental', 'AX', 'en');

    // Format legality: Standard verdict is null (FUGUE omitted from allowed) -> NOT shown in illegal!
    // Frontier explicitly bans canonical booster ref -> shown in illegal!
    const illegalText = Array.from(el.querySelectorAll('.card-detail-format-illegal')).map((n) => n.textContent?.trim());
    expect(illegalText).toContain('Frontier');
    expect(illegalText).not.toContain('Standard All Uniques');

    // Rules tab displays question, answer, AND rulingDate
    const comp = fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } };
    comp.activeTab.set('rules');
    fixture.detectChanges();
    const rulesText = el.querySelector('.card-rule-item')?.textContent ?? '';
    expect(rulesText).toContain('Does it trigger?');
    expect(rulesText).toContain('Yes it does.');
    expect(rulesText).toContain('2025-02-20');

    // Lore tab renders blockquote flavorText, story paragraphs, and narrator/date attribution
    comp.activeTab.set('lore');
    fixture.detectChanges();
    expect(el.querySelector('blockquote')?.textContent).toContain('Forged in Kelon fire.');
    const storyParas = Array.from(el.querySelectorAll('.card-lore-story')).map((p) => p.textContent?.trim());
    expect(storyParas).toEqual(['First paragraph.', 'Second paragraph.']);
    expect(el.querySelector('.card-lore-attribution')?.textContent).toContain('Sierra, 393 AC');

    // Prints tab shows sibling prints with human-readable set/rarity labels instead of raw references
    comp.activeTab.set('prints');
    fixture.detectChanges();
    const tiles = Array.from(el.querySelectorAll<HTMLAnchorElement>('.card-print-tile'));
    expect(tiles).toHaveLength(2);
    expect(tiles[0].textContent).not.toContain('ALT_CORE_B_AX_04_C');
    expect(tiles[1].textContent).not.toContain('ALT_CORE_A_AX_04_R2');
    expect(tiles[1].textContent).toMatch(/Rare|R2/i);
  });

  it('supports Deck tab faction switching, hero/count/format metadata, multi-deck added Set, and search aria-label', async () => {
    const sampleCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const decks: Deck[] = [
      {
        id: 'd-ax-1',
        name: 'Axiom Control',
        format: 'standard',
        stats: { totalCards: 40, hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra & Oddball' } },
      },
      {
        id: 'd-ax-2',
        name: 'Axiom Aggro',
        format: 'frontier',
        stats: { totalCards: 39, hero: { reference: 'ALT_CORE_B_AX_02_C', name: 'Subhash & Marmo' } },
      },
      {
        id: 'd-br-1',
        name: 'Bravos Sandbox',
        format: 'sandbox',
        stats: { totalCards: 45, hero: { reference: 'ALT_CORE_B_BR_01_C', name: 'Kojo & Booda' } },
      },
    ];

    const addCardSpy = vi.fn().mockReturnValue(of(undefined));
    const authStub = { isLoggedIn: signal(true), login: vi.fn() };
    const decksApiStub = { listAllMine: () => of(decks), addCardToDeck: addCardSpy, formats: () => of([]) };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: authStub },
        { provide: DecksApiService, useValue: decksApiStub },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(sampleCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: sampleCard.reference })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } };
    comp.activeTab.set('deck');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const searchInput = el.querySelector<HTMLInputElement>('input[type="search"]');
    expect(searchInput?.getAttribute('aria-label')?.trim().length).toBeGreaterThan(0);

    // Defaults to card faction (AX): shows 2 Axiom decks with hero, count, and format badge
    let items = Array.from(el.querySelectorAll('.card-deck-item'));
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Sierra & Oddball');
    expect(items[0].textContent).toContain('40');
    expect(items[0].textContent).toContain('Standard All Uniques');

    // Add to BOTH Axiom decks: both stay disabled in deckAddedIds Set!
    const addBtn1 = items[0].querySelector<HTMLButtonElement>('button')!;
    addBtn1.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(addBtn1.disabled).toBe(true);

    const addBtn2 = items[1].querySelector<HTMLButtonElement>('button')!;
    addBtn2.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(addBtn1.disabled).toBe(true);
    expect(addBtn2.disabled).toBe(true);
    expect(addCardSpy).toHaveBeenCalledTimes(2);

    // Switch faction to Bravos (BR) -> Sandbox deck becomes reachable!
    const brBtn = el.querySelector<HTMLButtonElement>('.card-deck-factions button[data-faction="BR"]');
    expect(brBtn).toBeTruthy();
    brBtn!.click();
    fixture.detectChanges();
    items = Array.from(el.querySelectorAll('.card-deck-item'));
    expect(items).toHaveLength(1);
    expect(items[0].textContent).toContain('Bravos Sandbox');
    expect(items[0].textContent).toContain('Kojo & Booda');
    expect(items[0].textContent).toContain('45');
    expect(items[0].textContent).toContain('Sandbox');
  });

  it('hides the Deck tab and skips loading user decks for Hero cards', async () => {
    const heroCard: Card = {
      reference: 'ALT_BISE_B_LY_03_C',
      name: { fr: 'Fen & Crowbar', en: 'Fen & Crowbar' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'HERO', name: { fr: 'Héros', en: 'Hero' } },
      set: { reference: 'BISE', name: 'Whispers from the Maze' },
    };

    const listAllMineSpy = vi.fn().mockReturnValue(of([]));
    const authStub = { isLoggedIn: signal(true), login: vi.fn() };
    const decksApiStub = { listAllMine: listAllMineSpy, addCardToDeck: vi.fn(), formats: () => of([]) };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: authStub },
        { provide: DecksApiService, useValue: decksApiStub },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(heroCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: heroCard.reference })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      tabs: () => { id: string }[];
      activeTab: { set: (v: string) => void };
    };
    expect(comp.tabs().map((t) => t.id)).not.toContain('deck');
    expect(listAllMineSpy).not.toHaveBeenCalled();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.card-deck-item')).toHaveLength(0);
    expect(el.textContent).not.toContain('Ajouter au deck');

    comp.activeTab.set('prints');
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Chercher des variantes Uniques');
  });

  it('hides the Deck tab and Unique search CTA for Token cards', async () => {
    const tokenCard: Card = {
      reference: 'ALT_CORE_B_AX_31_C',
      name: { fr: 'Scarabot', en: 'Brassbug' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'TOKEN', name: { fr: 'Jeton Personnage', en: 'Token Character' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const listAllMineSpy = vi.fn().mockReturnValue(of([]));
    const authStub = { isLoggedIn: signal(true), login: vi.fn() };
    const decksApiStub = { listAllMine: listAllMineSpy, addCardToDeck: vi.fn(), formats: () => of([]) };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: authStub },
        { provide: DecksApiService, useValue: decksApiStub },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(tokenCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: tokenCard.reference })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      tabs: () => { id: string }[];
      activeTab: { set: (v: string) => void };
    };
    expect(comp.tabs().map((t) => t.id)).not.toContain('deck');
    expect(listAllMineSpy).not.toHaveBeenCalled();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('Ajouter au deck');

    comp.activeTab.set('prints');
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Chercher des variantes Uniques');
  });

  it('links each compatible deck in the Deck tab to /pages/decks/:id instead of /pages/deck', async () => {
    const sampleCard: Card = {
      reference: 'ALT_EOLE_B_AX_107_R1',
      name: { fr: 'Petit Poucet', en: 'Hop-o-my-Thumb' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'RARE' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage', en: 'Character' } },
      set: { reference: 'EOLE', name: 'Roots of Corruption' },
    };

    const deck: Deck = {
      id: '01a23d9f-c633-71e2-a4f7-4e40b87cc8b9',
      name: '[Dev] Axiom Privé Légal',
      format: 'standard',
      isPublic: false,
      hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra & Oddball', faction: 'AX' },
      stats: { totalCards: 39, hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra & Oddball' } },
    };

    const authStub = { isLoggedIn: signal(true), login: vi.fn() };
    const decksApiStub = { listAllMine: () => of([deck]), addCardToDeck: vi.fn(), formats: () => of([]) };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: authStub },
        { provide: DecksApiService, useValue: decksApiStub },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(sampleCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: sampleCard.reference })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    (fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } }).activeTab.set('deck');
    fixture.detectChanges();

    const deckLink = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.card-deck-name');
    expect(deckLink).toBeTruthy();
    expect(deckLink!.getAttribute('href')).toBe('/pages/decks/01a23d9f-c633-71e2-a4f7-4e40b87cc8b9');
  });

  it('resets prints tab on Unique switch, renders all echoEffect entries, preserves showArt on lang switch, and toggles faction chip (WND-012, WND-014, WND-039)', async () => {
    const commonCard: Card = {
      reference: 'ALT_CORE_B_AX_04_R2',
      name: { en: 'Kelon Elemental', fr: 'Élémentaire' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'R2' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      echoEffect: [{ en: '{D} First echo.' }, { en: '{D} Second echo.' }],
      forestPower: 2,
      set: { reference: 'CORE' },
    };
    const uniqueCard: Card = {
      reference: 'ALT_CORE_B_AX_04_U_99',
      name: { en: 'Kelon Unique' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'U' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'CORE' },
    };

    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: commonCard.reference, card_lang: 'en' }));
    const authStub = { isLoggedIn: signal(true), login: vi.fn() };
    const decks: Deck[] = [
      { id: 'd-ax', name: 'AX Deck', format: 'standard', hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' } },
      { id: 'd-br', name: 'BR Deck', format: 'standard', hero: { reference: 'ALT_CORE_B_BR_01_C', name: 'Kojo', faction: 'BR' } },
    ];
    const addSubject = new Subject<void>();
    const listAllMineSpy = vi.fn().mockReturnValueOnce(throwError(() => new Error('boom'))).mockReturnValueOnce(of(decks));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: authStub },
        { provide: DecksApiService, useValue: { listAllMine: listAllMineSpy, addCardToDeck: () => addSubject.asObservable(), formats: () => of([]) } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (r: string) => of(r === uniqueCard.reference ? uniqueCard : commonCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // WND-014: R2 normalized to RARE
    const badgeHrefs = Array.from(el.querySelectorAll<HTMLAnchorElement>('.card-detail-badges a')).map((a) => a.getAttribute('href') ?? '');
    expect(parseHrefFilters(badgeHrefs[1]).rarities).toEqual(['RARE']);
    // WND-039: rarity gem has decorative empty alt=""
    expect(el.querySelector('.card-detail-badges a:nth-child(2) img')?.getAttribute('alt')).toBe('');
    // WND-012: both echoEffect entries rendered
    expect(el.textContent).toContain('First echo.');
    expect(el.textContent).toContain('Second echo.');
    // WND-039: glyph has role="img" and aria-label
    const glyph = el.querySelector<HTMLElement>('.card-glyph');
    expect(glyph?.getAttribute('role')).toBe('img');
    expect(glyph?.getAttribute('aria-label')).toBeTruthy();

    // WND-039: showArt stays true across card_lang change on same ref
    const artBtn = el.querySelector<HTMLButtonElement>('.card-detail-art-btn')!;
    artBtn.click();
    fixture.detectChanges();
    expect(artBtn.getAttribute('aria-pressed')).toBe('true');
    queryParams$.next(convertToParamMap({ ref: commonCard.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(artBtn.getAttribute('aria-pressed')).toBe('true');

    // WND-013: loadMyDecks failed -> shows error + Retry succeeds; faction chip toggles off to show all decks
    const comp = fixture.componentInstance as unknown as { activeTab: { (): string; set: (v: string) => void } };
    comp.activeTab.set('deck');
    fixture.detectChanges();
    const retryBtn = el.querySelector<HTMLButtonElement>('[role="alert"] button')!;
    expect(retryBtn).toBeTruthy();
    retryBtn.click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelectorAll('.card-deck-item')).toHaveLength(1);

    el.querySelector<HTMLButtonElement>('.card-deck-factions button[data-faction="AX"]')!.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('.card-deck-item')).toHaveLength(2);

    // WND-013: addToDeck resolves AFTER navigating to uniqueCard -> does NOT mark uniqueCard as added
    el.querySelector<HTMLButtonElement>('.card-deck-item button')!.click();
    fixture.detectChanges();

    // WND-012: navigating from prints tab to Unique resets activeTab to general
    comp.activeTab.set('prints');
    fixture.detectChanges();
    queryParams$.next(convertToParamMap({ ref: uniqueCard.reference, card_lang: 'en' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(comp.activeTab()).toBe('general');

    addSubject.next();
    addSubject.complete();
    await fixture.whenStable();
    comp.activeTab.set('deck');
    fixture.detectChanges();
    expect(el.querySelector<HTMLButtonElement>('.card-deck-item button')?.disabled).toBe(false);
  });

  it('normalizes lowercase ref, keeps displayed card on transient language-switch error, sets aria-pressed on favorite button, and skips pageTitle after destroy (NCD-005, NCD-006)', async () => {
    const sampleCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const deck: Deck = {
      id: 'd-1',
      name: 'Axiom Deck',
      format: 'standard',
      hero: { reference: 'ALT_CORE_B_AX_01_C', name: 'Sierra', faction: 'AX' },
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: 'alt_core_b_ax_04_c', card_lang: 'en' }));
    const delayed$ = new Subject<Card>();
    const byReference = vi
      .fn()
      .mockReturnValueOnce(of(sampleCard))
      .mockReturnValueOnce(throwError(() => ({ status: 500 })))
      .mockReturnValueOnce(delayed$.asObservable());
    const authStub = { isLoggedIn: signal(true), login: vi.fn() };
    const { FavoritesService } = await import('../../shared/domain/favorites.service');
    const { PageTitle } = await import('../../../core/host/page-title');
    const favLastError = signal(0);
    const favStub = {
      enabled: signal(true),
      has: vi.fn().mockReturnValue(true),
      toggle: vi.fn(),
      lastError: favLastError.asReadonly(),
    };
    const pageTitleStub = { set: vi.fn() };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: authStub },
        { provide: FavoritesService, useValue: favStub },
        { provide: PageTitle, useValue: pageTitleStub },
        { provide: DecksApiService, useValue: { listAllMine: () => of([deck]), addCardToDeck: () => of(undefined), formats: () => of([]) } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(byReference).toHaveBeenCalledWith('ALT_CORE_B_AX_04_C', 'en');
    // Favorite button exposes aria-pressed
    const favBtn = el.querySelector<HTMLButtonElement>('.card-detail-account-actions button');
    expect(favBtn?.getAttribute('aria-pressed')).toBe('true');

    // Add to deck works despite initial lowercase URL ref
    (fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } }).activeTab.set('deck');
    fixture.detectChanges();
    const addBtn = el.querySelector<HTMLButtonElement>('.card-deck-item button')!;
    addBtn.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(addBtn.disabled).toBe(true);

    // Language switch fails -> card remains rendered (NOT 404) and toast is shown
    queryParams$.next(convertToParamMap({ ref: 'alt_core_b_ax_04_c', card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.textContent).toContain('Kelon Elemental');
    expect(el.querySelector('.ac-empty')).toBeNull();
    expect(el.querySelector('ac-toast')).not.toBeNull();

    // Pending load resolving after destroy does NOT overwrite pageTitle
    pageTitleStub.set.mockClear();
    queryParams$.next(convertToParamMap({ ref: 'ALT_CORE_B_AX_05_C', card_lang: 'en' }));
    fixture.destroy();
    delayed$.next({ ...sampleCard, reference: 'ALT_CORE_B_AX_05_C', name: { en: 'Late Card' } });
    delayed$.complete();
    await new Promise((r) => setTimeout(r, 0));
    expect(pageTitleStub.set).not.toHaveBeenCalled();
  });

  it('accepts legacy ?id= query param fallback when ?ref= is absent', async () => {
    const sampleCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const byReference = vi.fn().mockReturnValue(of(sampleCard));
    const queryParams$ = new BehaviorSubject(convertToParamMap({ id: 'alt_core_b_ax_04_c', card_lang: 'en' }));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: { isLoggedIn: signal(false), login: vi.fn() } },
        { provide: DecksApiService, useValue: { listAllMine: () => of([]), addCardToDeck: () => of(undefined), formats: () => of([]) } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(byReference).toHaveBeenCalledWith('ALT_CORE_B_AX_04_C', 'en');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Kelon Elemental');
  });

  it('uses Hero permanent/reserve limits with BR_105/AX_130 fallback, hides 0/0 costs & format verdicts on non-deckables, and disables FOILER type link (V-H7, V-M19)', async () => {
    const heroGretel: Card & { permanent?: number; reserve?: number } = {
      reference: 'ALT_EOLE_B_BR_105_C',
      name: { fr: 'Gretel & Rust' },
      faction: { code: 'BR', name: 'Bravos' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'HERO', name: { fr: 'Héros' } },
      set: { reference: 'EOLE', name: 'Les Racines de la Corruption' },
    };
    const tokenMana: Card = {
      reference: 'ALT_CORE_B_NE_01_C',
      name: { fr: 'Orbe de Mana' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'TOKEN_MANA', name: { fr: 'Mana' } },
      mainCost: 0,
      recallCost: 0,
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const foiler: Card = {
      reference: 'ALT_CORE_B_AX_FOILER_C',
      name: { fr: 'Foiler' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'FOILER', name: { fr: 'Foiler' } },
      mainCost: 0,
      recallCost: 0,
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const byRefMap: Record<string, Card> = {
      [heroGretel.reference]: heroGretel,
      [tokenMana.reference]: tokenMana,
      [foiler.reference]: foiler,
    };
    const standardRules: FormatRules = {
      code: 'standard',
      label: 'Standard',
      minCards: 39,
      maxCards: 59,
      allowBanned: false,
      allowSuspended: false,
      limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null },
      sets: { allowed: ['CORE', 'EOLE'], forbidden: [] },
      bannedCards: [],
      suspendedCards: [],
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: heroGretel.reference, card_lang: 'fr' }));
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: { isLoggedIn: signal(false), login: vi.fn() } },
        { provide: DecksApiService, useValue: { listAllMine: () => of([]), addCardToDeck: () => of(undefined) } },
        { provide: FormatsService, useValue: { rulesFor: (code: string) => (code === 'standard' ? standardRules : null) } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (r: string) => of(byRefMap[r]),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.card-stats-row')?.textContent).toContain('Repères 3');
    expect(el.textContent).toContain('Autorisée en');

    // Switch to TOKEN_MANA: no 0/0 cost badges, no format legality verdicts
    queryParams$.next(convertToParamMap({ ref: tokenMana.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('.card-stats-row [title="Main"]')).toBeNull();
    expect(el.querySelector('.card-stats-row [title="Réserve"]')).toBeNull();
    expect(el.textContent).not.toContain('Autorisée en');

    // Switch to FOILER: type badge is rendered as non-link <span> (no broken type[]=FOILER URL)
    queryParams$.next(convertToParamMap({ ref: foiler.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('a[href*="FOILER"]')).toBeNull();
    expect(el.querySelector('.card-detail-badges')?.textContent).toContain('Foiler');
  });

  it('shows positive Reserve cost on FUGUE Signature Tokens while hiding Hand cost, 0/0 vanilla Token costs, and format verdicts', async () => {
    const signatureToken: Card = {
      reference: 'ALT_FUGUE_B_AX_148_C',
      name: { fr: 'Jeton Signature Axiom' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'TOKEN', name: { fr: 'Jeton' } },
      mainCost: null,
      recallCost: 2,
      forestPower: 2,
      mountainPower: 2,
      oceanPower: 2,
      set: { reference: 'FUGUE', name: 'Fugue' },
    };
    const vanillaTokenNull: Card = {
      reference: 'ALT_CORE_B_OR_31_C',
      name: { fr: 'Recrue Ordis' },
      faction: { code: 'OR', name: 'Ordis' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'TOKEN', name: { fr: 'Jeton' } },
      mainCost: null,
      recallCost: null,
      forestPower: 1,
      mountainPower: 1,
      oceanPower: 1,
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const vanillaTokenZero: Card = {
      reference: 'ALT_CORE_B_AX_31_C',
      name: { fr: 'Scarabée' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'TOKEN', name: { fr: 'Jeton' } },
      mainCost: 0,
      recallCost: 0,
      forestPower: 2,
      mountainPower: 2,
      oceanPower: 2,
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const landmarkToken: Card = {
      reference: 'ALT_EOLE_B_LY_99_C',
      name: { fr: 'Jeton Repère' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'TOKEN_LANDMARK_PERMANENT', name: { fr: 'Jeton Repère' } },
      mainCost: null,
      recallCost: 2,
      set: { reference: 'EOLE', name: 'Les Racines de la Corruption' },
    };
    const byRefMap: Record<string, Card> = {
      [signatureToken.reference]: signatureToken,
      [vanillaTokenNull.reference]: vanillaTokenNull,
      [vanillaTokenZero.reference]: vanillaTokenZero,
      [landmarkToken.reference]: landmarkToken,
    };
    const standardRules: FormatRules = {
      code: 'standard',
      label: 'Standard',
      minCards: 39,
      maxCards: 59,
      allowBanned: false,
      allowSuspended: false,
      limits: { unique: 3, rare: 15, exalted: 3, maxCopiesPerName: 3, maxCopiesPerRarity: null },
      sets: { allowed: ['CORE', 'FUGUE', 'EOLE'], forbidden: [] },
      bannedCards: [],
      suspendedCards: [],
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: signatureToken.reference, card_lang: 'fr' }));
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: { isLoggedIn: signal(false), login: vi.fn() } },
        { provide: DecksApiService, useValue: { listAllMine: () => of([]), addCardToDeck: () => of(undefined) } },
        { provide: FormatsService, useValue: { rulesFor: (code: string) => (code === 'standard' ? standardRules : null) } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (r: string) => of(byRefMap[r]),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // FUGUE Signature Token: Reserve cost badge shown, Hand cost hidden, format verdicts hidden
    expect(el.querySelector('.card-stats-row [title="Main"]')).toBeNull();
    const reserveBadge = el.querySelector('.card-stats-row [title="Réserve"]');
    expect(reserveBadge).not.toBeNull();
    expect(reserveBadge?.getAttribute('aria-label')).toBe('Réserve 2');
    expect(reserveBadge?.textContent?.trim()).toBe('2');
    expect(el.textContent).not.toContain('Autorisée en');

    // Vanilla Token with null recallCost: neither Hand nor Reserve cost badge shown
    queryParams$.next(convertToParamMap({ ref: vanillaTokenNull.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('.card-stats-row [title="Main"]')).toBeNull();
    expect(el.querySelector('.card-stats-row [title="Réserve"]')).toBeNull();

    // Vanilla Token with legacy 0/0 costs: neither Hand nor Reserve cost badge shown
    queryParams$.next(convertToParamMap({ ref: vanillaTokenZero.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('.card-stats-row [title="Main"]')).toBeNull();
    expect(el.querySelector('.card-stats-row [title="Réserve"]')).toBeNull();

    // TOKEN_LANDMARK_PERMANENT: Reserve cost badge stays hidden
    queryParams$.next(convertToParamMap({ ref: landmarkToken.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('.card-stats-row [title="Main"]')).toBeNull();
    expect(el.querySelector('.card-stats-row [title="Réserve"]')).toBeNull();
  });

  it('hides Unique search CTA on Spells/Exalted, caps Unique physical collection stepper at 1, marks Unique art decorative, adds aria-label to cost digits, and shows Unique links (V-H8, V-M18, V-M19, V-L7)', async () => {
    const spellCard: Card = {
      reference: 'ALT_CORE_B_AX_20_C',
      name: { fr: 'Boule de feu' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'SPELL', name: { fr: 'Sort' } },
      mainEffect: { fr: 'Coût {2} : Piochez.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const exaltedChar: Card = {
      reference: 'ALT_DUSTER_B_LY_98_E',
      name: { fr: 'Exalté' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'EXALTED' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      set: { reference: 'DUSTER', name: 'Les Graines de l’Unité' },
    };
    const uniqueCard: Card = {
      reference: 'ALT_CORE_B_AX_04_U_42',
      name: { fr: 'Élémentaire de Kélon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'UNIQUE' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const byRefMap: Record<string, Card> = {
      [spellCard.reference]: spellCard,
      [exaltedChar.reference]: exaltedChar,
      [uniqueCard.reference]: uniqueCard,
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: spellCard.reference, card_lang: 'fr' }));
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: AuthService, useValue: { isLoggedIn: signal(true), login: vi.fn() } },
        { provide: CollectionService, useValue: { enabled: signal(true), quantity: () => 0, set: vi.fn(), lastError: signal(0) } },
        { provide: FavoritesService, useValue: { enabled: signal(false), has: () => false, toggle: vi.fn(), lastError: signal(0) } },
        { provide: DecksApiService, useValue: { listAllMine: () => of([]), addCardToDeck: () => of(undefined), formats: () => of([]) } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (r: string) => of(byRefMap[r]),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Circled cost digit carries role="img" and aria-label="2"
    const digit = el.querySelector('.card-cost-digit');
    expect(digit?.getAttribute('role')).toBe('img');
    expect(digit?.getAttribute('aria-label')).toBe('2');

    // Spell hides Unique CTA in Prints tab
    (fixture.componentInstance as unknown as { activeTab: { set: (v: string) => void } }).activeTab.set('prints');
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Chercher des variantes Uniques');

    // Exalted Character hides Unique CTA in Prints tab
    queryParams$.next(convertToParamMap({ ref: exaltedChar.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Chercher des variantes Uniques');

    // Unique card: decorative art inside button, Copy image button, stepper max=1, and base/sibling links
    queryParams$.next(convertToParamMap({ ref: uniqueCard.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('button.card-detail-art-btn ac-unique-card')?.getAttribute('aria-hidden')).toBe('true');
    expect(el.textContent).toContain('Copier l’image');
    expect(el.querySelector('a[href*="ALT_CORE_B_AX_04_C"]')).not.toBeNull();
    expect(el.querySelector('.card-unique-links a[href*="UNIQUE"]')).not.toBeNull();
    const stepperCmp = fixture.debugElement.query((d) => d.name === 'ac-stepper')?.componentInstance as { max: () => number };
    expect(stepperCmp.max()).toBe(1);
  });

  it('displays Frontier seasons for a Unique card (badges with current flag, empty state, and hidden on null)', async () => {
    const uniqueA: Card = {
      reference: 'ALT_CORE_B_AX_04_U_10',
      name: { fr: 'Unique A' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'UNIQUE' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const uniqueB: Card = { ...uniqueA, reference: 'ALT_CORE_B_AX_04_U_11', name: { fr: 'Unique B' } };
    const uniqueC: Card = { ...uniqueA, reference: 'ALT_CORE_B_AX_04_U_12', name: { fr: 'Unique C' } };
    const byRef: Record<string, Card> = {
      [uniqueA.reference]: uniqueA,
      [uniqueB.reference]: uniqueB,
      [uniqueC.reference]: uniqueC,
    };
    const seasonsByRef: Record<string, { code?: string; label?: string; current?: boolean }[] | null> = {
      [uniqueA.reference]: [
        { code: 'S03', label: 'F01 · S03', current: false },
        { code: 'S04', label: 'F01 · S04', current: true },
      ],
      [uniqueB.reference]: [],
      [uniqueC.reference]: null,
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: uniqueA.reference, card_lang: 'fr' }));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (r: string) => of(byRef[r]),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
            frontierSeasons: (r: string) => of(seasonsByRef[r] ?? null),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Saisons Frontier');
    const violetBadges = Array.from(el.querySelectorAll('.card-info-dl .ac-badge--violet')).map((b) =>
      (b.textContent ?? '').replace(/\s+/g, ' ').trim(),
    );
    expect(violetBadges).toEqual(['F01 · S03', 'F01 · S04 · en cours']);

    // Empty seasons -> "Aucune"
    queryParams$.next(convertToParamMap({ ref: uniqueB.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.textContent).toContain('Saisons Frontier');
    expect(el.textContent).toContain('Aucune');

    // Unavailable CardApi (null) -> row hidden
    queryParams$.next(convertToParamMap({ ref: uniqueC.reference, card_lang: 'fr' }));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Saisons Frontier');
  });

  it('switches card detail tabs to wrapping pills on compact viewports and underline on desktop', async () => {
    const sampleCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const catalogStub = {
      byReference: () => of(sampleCard),
      groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
      siblingPrints: () => of([]),
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
        { provide: CardCatalogService, useValue: catalogStub },
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: 'ALT_CORE_B_AX_04_C' })) } },
      ],
    });

    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(1280);

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const tabsEl = (fixture.nativeElement as HTMLElement).querySelector('ac-tabs.card-detail-tabs');
    expect(tabsEl).toBeTruthy();
    expect(tabsEl!.classList.contains('ac-tabs--underline')).toBe(true);
    expect(tabsEl!.classList.contains('ac-tabs--pill')).toBe(false);

    bp.setWidth(390);
    fixture.detectChanges();
    expect(tabsEl!.classList.contains('ac-tabs--pill')).toBe(true);
    expect(tabsEl!.classList.contains('ac-tabs--underline')).toBe(false);
  });

  it('toggles rules reminder mode (printed/beginner/expert), reloads card effects without refetching group details, persists preference, and reverts on transient error', async () => {
    const printedCard: Card = {
      reference: 'ALT_CORE_B_LY_04_R1',
      name: { fr: 'Ouroboros' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'R1' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainEffect: { fr: 'Ajoutez 1 au résultat. (Choisissez après avoir vu le résultat.)' },
      echoEffect: { fr: '{D} : Coûte {1} de moins.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const beginnerCard: Card = {
      ...printedCard,
      echoEffect: { fr: '{D} : Coûte {1} de moins. (Défaussez-moi de la Réserve pour ça.)' },
    };
    const expertCard: Card = {
      ...printedCard,
      mainEffect: { fr: 'Ajoutez 1 au résultat.' },
    };

    const byReference = vi.fn((_ref: string, _lang: string, reminders?: string) => {
      if (reminders === 'beginner') return of(beginnerCard);
      if (reminders === 'expert') return of(expertCard);
      return of(printedCard);
    });
    const groupDetails = vi.fn().mockReturnValue(of({ rulings: [], lore: [], prints: [] }));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails,
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: printedCard.reference, card_lang: 'fr' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const remindersBlock = el.querySelector('.card-detail-media .card-reminders-block');
    expect(remindersBlock).not.toBeNull();
    expect(remindersBlock!.textContent).toContain('Aide de jeu');
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.card-detail-media .card-detail-reminders button'));
    expect(buttons).toHaveLength(3);
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(el.textContent).toContain('Choisissez après avoir vu le résultat.');
    expect(el.textContent).not.toContain('Défaussez-moi de la Réserve pour ça.');
    expect(el.querySelector('ac-rendered-card')).toBeNull();
    expect(el.querySelector('.card-detail-art-btn > ac-card-art')).not.toBeNull();
    expect(groupDetails).toHaveBeenCalledTimes(1);

    // Switch to beginner -> requests reminders=beginner without refetching groupDetails, persists to localStorage,
    // and switches the non-unique card face to live <ac-rendered-card> with beginner reminder text
    buttons[1].click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(byReference).toHaveBeenLastCalledWith('ALT_CORE_B_LY_04_R1', 'fr', 'beginner');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('acCardReminders')).toBe('beginner');
    expect(el.textContent).toContain('Défaussez-moi de la Réserve pour ça.');
    const renderedBeginner = el.querySelector('ac-rendered-card');
    expect(renderedBeginner).not.toBeNull();
    expect(renderedBeginner!.querySelector('.ac-card-echo')?.textContent).toContain('Défaussez-moi de la Réserve pour ça.');
    expect(el.textContent).toContain('Copier l’image');
    expect(groupDetails).toHaveBeenCalledTimes(1);

    // Switch to expert -> strips reminders both in panel and live-rendered card face
    buttons[2].click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(byReference).toHaveBeenLastCalledWith('ALT_CORE_B_LY_04_R1', 'fr', 'expert');
    expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('acCardReminders')).toBe('expert');
    expect(el.textContent).not.toContain('Choisissez après avoir vu le résultat.');
    const renderedExpert = el.querySelector('ac-rendered-card');
    expect(renderedExpert).not.toBeNull();
    expect(renderedExpert!.querySelector('.ac-card-effects')?.textContent).not.toContain('Choisissez après avoir vu le résultat.');

    // Clicking the card art toggle swaps live renderer to full artwork and back
    const artBtn = el.querySelector<HTMLButtonElement>('.card-detail-art-btn')!;
    artBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('ac-rendered-card')).toBeNull();
    expect(el.querySelector('.card-detail-art-btn > ac-card-art')).not.toBeNull();
    artBtn.click();
    fixture.detectChanges();
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();

    // Transient error on mode switch -> restores previous mode & keeps live card displayed with toast
    byReference.mockReturnValueOnce(throwError(() => ({ status: 503 })));
    buttons[0].click();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('acCardReminders')).toBe('expert');
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();
    expect(el.querySelector('ac-toast')).not.toBeNull();
  });

  it('hides the rules reminder toggle on cards without effects', async () => {
    const vanillaCard: Card = {
      reference: 'ALT_CORE_B_AX_31_C',
      name: { fr: 'Scarabot' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'TOKEN', name: { fr: 'Jeton Personnage' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(vanillaCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: vanillaCard.reference })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.card-detail-reminders')).toBeNull();
  });

  it('keeps the rules reminder toggle and live renderer active when landing directly in expert mode on a reminder-only card', async () => {
    localStorage.setItem('acCardReminders', 'expert');
    const expertToken: Card = {
      reference: 'ALT_CORE_B_OR_31_C',
      name: { fr: 'Recrue Ordis' },
      faction: { code: 'OR', name: 'Ordis' },
      rarity: { reference: 'C' },
      cardType: { reference: 'TOKEN', name: { fr: 'Jeton Personnage' } },
      mainEffect: { fr: '' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(expertToken),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: expertToken.reference, card_lang: 'fr' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.card-detail-reminders')).not.toBeNull();
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();
  });

  it('always displays the copy-image button, disables it when unavailable, and copies printed card images once loaded', async () => {
    const printedCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Élémentaire de Kélon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainEffect: { fr: '{H} Mettez une carte de votre main en Réserve.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    const write = vi.fn().mockResolvedValue(undefined);
    class FakeClipboardItem {
      constructor(readonly data: Record<string, Blob>) {}
    }
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    const prevClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { value: { write }, configurable: true });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { 'Content-Type': 'image/png' } }),
    );

    try {
      TestBed.configureTestingModule({
        imports: [CardDetailPage],
        providers: [
          provideRouter([]),
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: FormatsService, useValue: emptyFormatsStub },
          { provide: DOCUMENT, useValue: document },
          {
            provide: CardCatalogService,
            useValue: {
              byReference: () => of(printedCard),
              groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
              siblingPrints: () => of([]),
            },
          },
          { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: printedCard.reference, card_lang: 'fr' })) } },
        ],
      });

      const fixture = TestBed.createComponent(CardDetailPage);
      fixture.detectChanges();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();

      const el = fixture.nativeElement as HTMLElement;
      const copyBtn = el.querySelector<HTMLButtonElement>('.card-detail-copy-btn');
      expect(copyBtn).not.toBeNull();
      // Disabled while the printed <ac-card-art> image has not loaded yet
      expect(copyBtn!.disabled).toBe(true);

      // Once the printed card <img> loads, the button enables and copies a PNG blob to the clipboard
      const img = el.querySelector<HTMLImageElement>('.card-detail-art-btn ac-card-art img')!;
      img.dispatchEvent(new Event('load'));
      fixture.detectChanges();
      expect(copyBtn!.disabled).toBe(false);

      copyBtn!.click();
      await fixture.whenStable();
      await new Promise((r) => setTimeout(r, 10));
      fixture.detectChanges();

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      expect(write).toHaveBeenCalledTimes(1);
      expect(el.querySelector('ac-toast')?.textContent).toContain('Image copiée');

      // Toggling to full artwork keeps the button mounted (no layout shift) and disables it until artwork loads
      el.querySelector<HTMLButtonElement>('.card-detail-art-btn')!.click();
      fixture.detectChanges();
      expect(el.querySelector('.card-detail-copy-btn')).not.toBeNull();
      expect(el.querySelector<HTMLButtonElement>('.card-detail-copy-btn')!.disabled).toBe(true);
    } finally {
      fetchSpy.mockRestore();
      vi.unstubAllGlobals();
      Object.defineProperty(navigator, 'clipboard', { value: prevClipboard, configurable: true });
    }
  });

  it('hides Printed, falls back to Expert live renderer without overwriting localStorage or refetching groupDetails when printed image errors', async () => {
    const unprintedCard: Card = {
      reference: 'ALT_ALIZE_B_LY_39_E',
      name: { fr: 'Tour de Passe-Passe' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'EXALTED' },
      cardType: { reference: 'SPELL', name: { fr: 'Sort' } },
      mainCost: 1,
      recallCost: 1,
      mainEffect: { fr: 'Échangez une carte ciblée de votre Réserve contre une carte de votre main. [Ravitaillez].' },
      set: { reference: 'ALIZE', name: 'Trial by Frost' },
    };
    localStorage.setItem('acCardReminders', 'printed');

    const byReference = vi.fn(() => of(unprintedCard));
    const groupDetails = vi.fn().mockReturnValue(of({ rulings: [], lore: [], prints: [] }));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails,
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: unprintedCard.reference, card_lang: 'fr' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const img = el.querySelector<HTMLImageElement>('.card-detail-art-btn ac-card-art img')!;
    expect(img).not.toBeNull();
    expect(el.querySelectorAll('.card-detail-reminders button')).toHaveLength(3);

    img.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.card-detail-reminders button'));
    expect(buttons).toHaveLength(2);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Débutant', 'Expert']);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();
    expect(byReference).toHaveBeenLastCalledWith('ALT_ALIZE_B_LY_39_E', 'fr', 'expert');
    expect(groupDetails).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('acCardReminders')).toBe('printed');
  });

  it('immediately hides Printed and renders Expert live on unrendered FAN_ cards without mounting <ac-card-art>', async () => {
    const fanCard: Card = {
      reference: 'FAN_RUA1_B_LY_01_C',
      name: { fr: 'Sort Fan' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'C' },
      cardType: { reference: 'SPELL', name: { fr: 'Sort' } },
      mainCost: 2,
      recallCost: 2,
      mainEffect: { fr: 'Piochez une carte.' },
      hasCommunityImages: false,
      set: { reference: 'RUA1', name: 'Fan Set' },
    };

    const byReference = vi.fn(() => of(fanCard));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: fanCard.reference, card_lang: 'fr' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(el.querySelectorAll<HTMLButtonElement>('.card-detail-reminders button'));
    expect(buttons).toHaveLength(2);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Débutant', 'Expert']);
    expect(buttons[1].getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('.card-detail-art-btn > ac-card-art')).toBeNull();
    expect(el.querySelector('ac-rendered-card')).not.toBeNull();
    expect(byReference).toHaveBeenCalledWith('FAN_RUA1_B_LY_01_C', 'fr', 'expert');
  });

  it('does not hide Printed when full artwork errors while showArt is toggled on', async () => {
    const normalCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Élémentaire de Kélon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainEffect: { fr: '{H} Mettez une carte de votre main en Réserve.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(normalCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: normalCard.reference, card_lang: 'fr' })) } },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const artBtn = el.querySelector<HTMLButtonElement>('.card-detail-art-btn')!;
    artBtn.click();
    fixture.detectChanges();

    const img = el.querySelector<HTMLImageElement>('.card-detail-art-btn ac-card-art img')!;
    img.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(el.querySelectorAll('.card-detail-reminders button')).toHaveLength(3);
  });

  interface DetailInternals {
    notFound: () => boolean;
    loadError: () => boolean;
    card: () => Card | null;
    printedUnavailable: () => boolean;
    toast: () => string | null;
    prints: () => { reference: string }[];
    activeTab: { set: (v: string) => void };
    onHeroArtMissing: () => void;
  }

  const httpError = (status: number) => new HttpErrorResponse({ status, statusText: `HTTP ${status}` });

  async function settle(fixture: ComponentFixture<CardDetailPage>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
  }

  async function mountDetail(catalog: Record<string, unknown>, params: Record<string, string>) {
    const queryParams$ = new BehaviorSubject(convertToParamMap(params));
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
            ...catalog,
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    await settle(fixture);
    return {
      fixture,
      queryParams$,
      comp: fixture.componentInstance as unknown as DetailInternals,
      el: fixture.nativeElement as HTMLElement,
    };
  }

  it('shows not-found state and no card content when byReference returns 404 for a draft card', async () => {
    const { comp, el } = await mountDetail(
      { byReference: () => throwError(() => httpError(404)) },
      { ref: 'FAN_VMDRAFT_B_LY_01_C', card_lang: 'fr' },
    );
    expect(comp.notFound()).toBe(true);
    expect(comp.loadError()).toBe(false);
    expect(comp.card()).toBeNull();
    expect(el.querySelector('ac-rendered-card')).toBeNull();
    expect(el.querySelector('ac-unique-card')).toBeNull();
  });

  it('shows not-found (not a retryable error) when a syntactically malformed Unique reference gets HTTP 400', async () => {
    const { comp, el } = await mountDetail(
      { byReference: () => throwError(() => httpError(400)) },
      { ref: 'ALT_CORE_B_AX_04_U_12X', card_lang: 'fr' },
    );
    expect(comp.notFound()).toBe(true);
    expect(comp.loadError()).toBe(false);
    expect(el.textContent).toContain('Carte introuvable.');
  });

  it('shows not-found when an unknown but well-formed Unique reference gets HTTP 404', async () => {
    const { comp, el } = await mountDetail(
      { byReference: () => throwError(() => httpError(404)) },
      { ref: 'ALT_CORE_B_AX_04_U_999999', card_lang: 'fr' },
    );
    expect(comp.notFound()).toBe(true);
    expect(comp.loadError()).toBe(false);
    expect(el.textContent).toContain('Carte introuvable.');
  });

  it('shows a retryable load error (not not-found) for HTTP 400 on a well-formed reference', async () => {
    const { comp, el } = await mountDetail(
      { byReference: () => throwError(() => httpError(400)) },
      { ref: 'ALT_CORE_B_AX_04_C', card_lang: 'fr' },
    );
    expect(comp.loadError()).toBe(true);
    expect(comp.notFound()).toBe(false);
    expect(el.querySelector('.ac-empty[role="alert"] button')).not.toBeNull();
  });

  it.each([
    ['HTTP 500', () => httpError(500)],
    ['network failure (status 0)', () => httpError(0)],
    ['JS runtime error (no status)', () => new TypeError('boom')],
  ])('shows a retryable load error (not not-found) on %s', async (_label, makeError) => {
    const { comp, el } = await mountDetail(
      { byReference: () => throwError(() => makeError()) },
      { ref: 'ALT_CORE_B_AX_04_C', card_lang: 'fr' },
    );
    expect(comp.loadError()).toBe(true);
    expect(comp.notFound()).toBe(false);
    expect(comp.card()).toBeNull();
    expect(el.querySelector('.ac-empty[role="alert"] button')).not.toBeNull();
  });

  it('clears the displayed card and shows not-found when a refetch of the same ref returns 404 (just unpublished)', async () => {
    const card: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental', fr: 'Élémentaire de Kelon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const byReference = vi
      .fn()
      .mockReturnValueOnce(of(card))
      .mockImplementation(() => throwError(() => httpError(404)));
    const { comp, el, queryParams$, fixture } = await mountDetail({ byReference }, { ref: card.reference, card_lang: 'fr' });
    expect(comp.card()?.reference).toBe(card.reference);

    queryParams$.next(convertToParamMap({ ref: card.reference, card_lang: 'en' }));
    await settle(fixture);

    expect(byReference).toHaveBeenCalledTimes(2);
    expect(comp.card()).toBeNull();
    expect(comp.notFound()).toBe(true);
    expect(el.textContent).toContain('Carte introuvable.');
    expect(el.querySelector('.card-detail-grid')).toBeNull();
  });

  it('shows not-found with no leftover card when navigating to an unpublished sibling print (404)', async () => {
    const published: Card = {
      reference: 'FAN_VMMIX_B_AX_01_C',
      name: { fr: 'Carte Publiée Live' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      hasCommunityImages: true,
      set: { reference: 'VMMIX', name: 'VM Mix' },
    };
    const byReference = vi.fn((ref: string) => (ref === published.reference ? of(published) : throwError(() => httpError(404))));
    const { comp, el, queryParams$, fixture } = await mountDetail({ byReference }, { ref: published.reference, card_lang: 'fr' });
    expect(comp.card()?.reference).toBe(published.reference);
    expect(el.textContent).toContain('Carte Publiée Live');

    queryParams$.next(convertToParamMap({ ref: 'FAN_VMMIX_B_AX_01_R1', card_lang: 'fr' }));
    await settle(fixture);

    expect(comp.card()).toBeNull();
    expect(comp.notFound()).toBe(true);
    expect(comp.loadError()).toBe(false);
    expect(el.textContent).toContain('Carte introuvable.');
    expect(el.textContent).not.toContain('Carte Publiée Live');
    expect(el.querySelector('ac-rendered-card')).toBeNull();
  });

  it('keeps printedUnavailable true when the Expert refetch after a missing hero image fails (no ping-pong loop)', async () => {
    const card: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Élémentaire de Kelon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainEffect: { fr: '{H} Mettez une carte de votre main en Réserve.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const byReference = vi
      .fn()
      .mockReturnValueOnce(of(card))
      .mockImplementation(() => throwError(() => httpError(503)));
    const { comp, fixture } = await mountDetail({ byReference }, { ref: card.reference, card_lang: 'fr' });
    expect(comp.printedUnavailable()).toBe(false);

    comp.onHeroArtMissing();
    expect(comp.printedUnavailable()).toBe(true);
    await settle(fixture);

    expect(byReference).toHaveBeenLastCalledWith(card.reference, 'fr', 'expert');
    expect(comp.printedUnavailable()).toBe(true);
    expect(comp.card()?.reference).toBe(card.reference);
    expect(comp.toast()).toBe('Une erreur est survenue.');
  });

  it('fetches a new FAN_ card with community images exactly once, in printed mode', async () => {
    const fanCard: Card = {
      reference: 'FAN_VMMIX_B_AX_01_C',
      name: { fr: 'Carte Communautaire' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainEffect: { fr: '{H} Piochez une carte.' },
      hasCommunityImages: true,
      imageVersion: 3,
      set: { reference: 'VMMIX', name: 'VM Mix' },
    };
    const byReference = vi.fn(() => of(fanCard));
    const { comp, el } = await mountDetail({ byReference }, { ref: fanCard.reference, card_lang: 'fr' });

    expect(byReference).toHaveBeenCalledTimes(1);
    expect(byReference).toHaveBeenCalledWith('FAN_VMMIX_B_AX_01_C', 'fr');
    expect(comp.printedUnavailable()).toBe(false);
    expect(el.querySelectorAll('.card-detail-reminders button')).toHaveLength(3);
  });

  it('renders newly published live card and only its public sibling prints in a mixed family', async () => {
    const pubCard: Card = {
      reference: 'FAN_VMMIX_B_AX_01_C',
      name: { en: 'Published Live Card', fr: 'Carte Publiée Live' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character', fr: 'Personnage' } },
      mainEffect: { fr: '{H} Piochez une carte.' },
      set: { reference: 'VMMIX', name: 'VM Mix' },
    };
    const { comp, el, fixture } = await mountDetail(
      {
        byReference: () => of(pubCard),
        groupDetails: () =>
          of({
            rulings: [],
            lore: [],
            prints: [{ reference: 'FAN_VMMIX_B_AX_01_C', set: { reference: 'VMMIX', name: 'VM Mix' }, variation: 'standard' }],
          }),
        siblingPrints: () =>
          of([
            {
              reference: 'FAN_VMMIX_B_AX_01_C',
              cardSet: { reference: 'VMMIX', name: 'VM Mix' },
              rarity: { reference: 'COMMON' },
              variation: 'standard',
            },
          ]),
      },
      { ref: pubCard.reference, card_lang: 'fr' },
    );

    expect(comp.notFound()).toBe(false);
    expect(el.textContent).toContain('Carte Publiée Live');
    expect(comp.prints().map((p) => p.reference)).toEqual(['FAN_VMMIX_B_AX_01_C']);

    comp.activeTab.set('prints');
    fixture.detectChanges();
    const tileHrefs = Array.from(el.querySelectorAll<HTMLAnchorElement>('.card-print-tile')).map((a) => a.getAttribute('href') ?? '');
    expect(tileHrefs).toHaveLength(1);
    expect(tileHrefs[0]).toContain('ref=FAN_VMMIX_B_AX_01_C');
    expect(tileHrefs.some((href) => href.includes('FAN_VMMIX_B_AX_01_R1'))).toBe(false);
  });

  it('localizes collectorNumberFormatedId and uses rarity.name according to card_lang, falling back when absent', async () => {
    const nuCard: Card = {
      reference: 'ALT_BISE_B_LY_52_C',
      name: { en: 'BLISS Keytarist', fr: 'Claviériste de Bliss' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'COMMON', name: { en: 'Common', fr: 'Commun' } },
      cardType: { reference: 'CHARACTER', name: { en: 'Character', fr: 'Personnage' } },
      collectorNumberFormatedId: 'WFM-040-C-EN',
      set: { reference: 'BISE', name: 'Whispers from the Maze' },
    };
    const queryParams$ = new BehaviorSubject(convertToParamMap({ ref: nuCard.reference, card_lang: 'fr' }));
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(nuCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams$.asObservable() } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.card-detail-badges')?.textContent).toContain('Commun');
    expect(el.querySelector('.card-info-dl')?.textContent).toContain('WFM-040-C-FR');

    queryParams$.next(convertToParamMap({ ref: nuCard.reference, card_lang: 'en' }));
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(el.querySelector('.card-detail-badges')?.textContent).toContain('Common');
    expect(el.querySelector('.card-info-dl')?.textContent).toContain('WFM-040-C-EN');
  });

  it('keeps unique collector numbers without a locale suffix unchanged and falls back to rarityLabel when rarity.name is absent', async () => {
    const uniqueCard: Card = {
      reference: 'ALT_ALIZE_B_AX_32_U_5919',
      name: { en: 'The Machine in the Ice', fr: 'La Machine dans la Glace' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'UNIQUE' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character', fr: 'Personnage' } },
      collectorNumberFormatedId: 'TBF-003-U-5919',
      set: { reference: 'ALIZE', name: 'Trial by Frost' },
    };
    const { el } = await mountDetail({ byReference: () => of(uniqueCard) }, { ref: uniqueCard.reference, card_lang: 'fr' });
    expect(el.querySelector('.card-detail-badges')?.textContent).toContain('Unique');
    expect(el.querySelector('.card-info-dl')?.textContent).toContain('TBF-003-U-5919');
  });

  it('prefers live API set.name over static CARD_SETS and falls back when missing or echoing raw code', async () => {
    const renamedEn: Card = {
      reference: 'ALT_BISE_B_LY_52_C',
      name: { en: 'BLISS Keytarist QA' },
      faction: { code: 'LY', name: 'Lyra' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'BISE', name: 'Whispers from the Maze QA' },
    };
    const enView = await mountDetail({ byReference: () => of(renamedEn) }, { ref: renamedEn.reference, card_lang: 'en' });
    expect(enView.el.querySelector('.card-info-dl')?.textContent).toContain('Whispers from the Maze QA');
    enView.fixture.destroy();
    TestBed.resetTestingModule();

    const renamedFr: Card = {
      ...renamedEn,
      set: { reference: 'BISE', name: 'Murmures du Labyrinthe QA' },
    };
    const frView = await mountDetail({ byReference: () => of(renamedFr) }, { ref: renamedFr.reference, card_lang: 'fr' });
    expect(frView.el.querySelector('.card-info-dl')?.textContent).toContain('Murmures du Labyrinthe QA');
    frView.fixture.destroy();
    TestBed.resetTestingModule();

    const missingName: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
      set: { reference: 'CORE' },
    };
    const missingView = await mountDetail({ byReference: () => of(missingName) }, { ref: missingName.reference, card_lang: 'en' });
    expect(missingView.el.querySelector('.card-info-dl')?.textContent).toContain('Au-delà des portes');
    missingView.fixture.destroy();
    TestBed.resetTestingModule();

    const rawCodeName: Card = {
      ...missingName,
      set: { reference: 'CORE', name: 'CORE' },
    };
    const rawView = await mountDetail({ byReference: () => of(rawCodeName) }, { ref: rawCodeName.reference, card_lang: 'en' });
    expect(rawView.el.querySelector('.card-info-dl')?.textContent).toContain('Au-delà des portes');
  });

  it('preserves i18n CARD_SETS fallback for English-only set sources while honoring localized set.names', async () => {
    const baseCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { en: 'Kelon Elemental' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { en: 'Character' } },
    };

    // 1a. CardApi with English-only set.names falls back to CARD_SETS in FR
    const enOnlyMapView = await mountDetail(
      {
        byReference: () =>
          of({ ...baseCard, set: { reference: 'CORE', name: 'Beyond the Gates', names: { en: 'Beyond the Gates' } } }),
      },
      { ref: baseCard.reference, card_lang: 'fr' },
    );
    expect(enOnlyMapView.el.querySelector('.card-info-dl')?.textContent).toContain('Au-delà des portes');
    enOnlyMapView.fixture.destroy();
    TestBed.resetTestingModule();

    // 1b. Renamed set.names with FR shows localized override in FR and EN override in EN
    const renamedMapCard: Card = {
      ...baseCard,
      set: { reference: 'CORE', name: 'Beyond the Gates QA', names: { en: 'Beyond the Gates QA', fr: 'Au-delà des Portes QA' } },
    };
    const renamedFrView = await mountDetail(
      { byReference: () => of(renamedMapCard) },
      { ref: renamedMapCard.reference, card_lang: 'fr' },
    );
    expect(renamedFrView.el.querySelector('.card-info-dl')?.textContent).toContain('Au-delà des Portes QA');
    renamedFrView.fixture.destroy();
    TestBed.resetTestingModule();

    const renamedEnView = await mountDetail(
      { byReference: () => of(renamedMapCard) },
      { ref: renamedMapCard.reference, card_lang: 'en' },
    );
    expect(renamedEnView.el.querySelector('.card-info-dl')?.textContent).toContain('Beyond the Gates QA');
    renamedEnView.fixture.destroy();
    TestBed.resetTestingModule();

    // 1c. Unknown set REU1 with English-only names shows live English name even in FR
    const unknownSetCard: Card = {
      ...baseCard,
      reference: 'FAN_REU1_B_AX_01_C',
      set: { reference: 'REU1', name: 'ReUnion Alpha 1', names: { en: 'ReUnion Alpha 1' } },
    };
    const unknownMapView = await mountDetail(
      { byReference: () => of(unknownSetCard) },
      { ref: unknownSetCard.reference, card_lang: 'fr' },
    );
    expect(unknownMapView.el.querySelector('.card-info-dl')?.textContent).toContain('ReUnion Alpha 1');
    unknownMapView.fixture.destroy();
    TestBed.resetTestingModule();

    // 2. SearchApi / Unique card with englishOnly: true falls back in FR, keeps English in EN, keeps unknown set in FR
    const v2Card: Card = {
      ...baseCard,
      set: { reference: 'CORE', name: 'Beyond the Gates', englishOnly: true },
    };
    const v2FrView = await mountDetail({ byReference: () => of(v2Card) }, { ref: v2Card.reference, card_lang: 'fr' });
    expect(v2FrView.el.querySelector('.card-info-dl')?.textContent).toContain('Au-delà des portes');
    v2FrView.fixture.destroy();
    TestBed.resetTestingModule();

    const v2EnView = await mountDetail({ byReference: () => of(v2Card) }, { ref: v2Card.reference, card_lang: 'en' });
    expect(v2EnView.el.querySelector('.card-info-dl')?.textContent).toContain('Beyond the Gates');
    v2EnView.fixture.destroy();
    TestBed.resetTestingModule();

    const v2UnknownCard: Card = {
      ...baseCard,
      reference: 'FAN_REU1_B_AX_01_C',
      set: { reference: 'REU1', name: 'ReUnion Alpha 1', englishOnly: true },
    };
    const v2UnknownView = await mountDetail(
      { byReference: () => of(v2UnknownCard) },
      { ref: v2UnknownCard.reference, card_lang: 'fr' },
    );
    expect(v2UnknownView.el.querySelector('.card-info-dl')?.textContent).toContain('ReUnion Alpha 1');
    v2UnknownView.fixture.destroy();
    TestBed.resetTestingModule();

    // 3. Sibling prints tab in FR: uses set.names.fr when present, falls back to CARD_SETS when only English name is returned
    const printsView = await mountDetail(
      {
        byReference: () => of(baseCard),
        groupDetails: () =>
          of({
            rulings: [],
            lore: [],
            prints: [],
          }),
        siblingPrints: () =>
          of([
            {
              reference: 'ALT_CORE_B_AX_04_C',
              set: { reference: 'CORE', name: 'Beyond the Gates QA', names: { en: 'Beyond the Gates QA', fr: 'Au-delà des Portes QA' } },
              rarity: { reference: 'COMMON' },
              variation: 'standard',
            },
            {
              reference: 'ALT_CORE_A_AX_04_R2',
              set: { reference: 'CORE', name: 'Beyond the Gates' },
              rarity: { reference: 'RARE' },
              variation: 'alt-art',
            },
          ]),
      },
      { ref: baseCard.reference, card_lang: 'fr' },
    );
    printsView.comp.activeTab.set('prints');
    printsView.fixture.detectChanges();
    const tiles = Array.from(printsView.el.querySelectorAll<HTMLAnchorElement>('.card-print-tile')).map((t) => t.textContent ?? '');
    expect(tiles).toHaveLength(2);
    expect(tiles.some((t) => t.includes('Au-delà des Portes QA'))).toBe(true);
    expect(tiles.some((t) => t.includes('Au-delà des portes'))).toBe(true);
  });

  it('tombstones failed sibling expert fetches so CD never retries infinitely', async () => {
    const byRefCalls: string[] = [];
    const baseCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Automate', en: 'Automaton' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainCost: 2,
      recallCost: 2,
      forestPower: 2,
      mountainPower: 1,
      oceanPower: 1,
      mainEffect: { fr: '{H} Piochez.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const siblingRef = 'ALT_CORE_A_AX_04_R2';
    const siblingPrint: CardGroupPrint = {
      reference: siblingRef,
      set: { reference: 'CORE', name: 'Beyond the Gates' },
      rarity: { reference: 'RARE' },
      variation: 'alt-art',
    };
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (ref: string, _lang: string, reminders?: string) => {
              byRefCalls.push(`${ref}:${reminders ?? 'printed'}`);
              if (ref === siblingRef) return throwError(() => ({ status: 500 }));
              return of(baseCard);
            },
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([siblingPrint]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: baseCard.reference, card_lang: 'fr' })) } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    const comp = fixture.componentInstance as unknown as {
      activeTab: { set: (v: string) => void };
      onSiblingArtMissing: (pr: CardGroupPrint) => void;
      siblingRenderedCard: (pr: CardGroupPrint) => unknown;
    };
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 10));
    comp.activeTab.set('prints');
    fixture.detectChanges();
    comp.onSiblingArtMissing(siblingPrint);
    await new Promise((r) => setTimeout(r, 20));
    fixture.detectChanges();
    expect(comp.siblingRenderedCard(siblingPrint)).toBeNull();
    fixture.detectChanges();
    expect(byRefCalls.filter((c) => c.startsWith(siblingRef))).toHaveLength(1);
    fixture.destroy();
  });

  it('keeps printedUnavailable true when expert refetch fails after onHeroArtMissing (no ping-pong loop)', async () => {
    const baseCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Automate', en: 'Automaton' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainCost: 2,
      recallCost: 2,
      forestPower: 2,
      mountainPower: 1,
      oceanPower: 1,
      mainEffect: { fr: '{H} Piochez.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (_ref: string, _lang: string, reminders?: string) =>
              reminders === 'expert' ? throwError(() => ({ status: 500 })) : of(baseCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: baseCard.reference, card_lang: 'fr' })) } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    const comp = fixture.componentInstance as unknown as {
      printedUnavailable: () => boolean;
      onHeroArtMissing: () => void;
    };
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 10));
    comp.onHeroArtMissing();
    await new Promise((r) => setTimeout(r, 20));
    fixture.detectChanges();
    expect(comp.printedUnavailable()).toBe(true);
    fixture.destroy();
  });

  it('does not drop in-flight groupDetails when a reminder switch runs concurrently', async () => {
    const baseCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Automate', en: 'Automaton' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainCost: 2,
      recallCost: 2,
      forestPower: 2,
      mountainPower: 1,
      oceanPower: 1,
      mainEffect: { fr: '{H} Piochez.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const details$ = new Subject<{ rulings: CardGroupRuling[]; lore: CardGroupLore[]; prints: CardGroupPrint[] }>();
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: () => of(baseCard),
            groupDetails: () => details$.asObservable(),
            siblingPrints: () => of([]),
          },
        },
        { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ ref: baseCard.reference, card_lang: 'fr' })) } },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    const comp = fixture.componentInstance as unknown as {
      rulings: () => CardGroupRuling[];
      switchReminderMode: (mode: 'printed' | 'beginner' | 'expert') => void;
    };
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 10));
    comp.switchReminderMode('expert');
    await new Promise((r) => setTimeout(r, 10));
    details$.next({
      rulings: [{ id: '1', question: { fr: 'Q?' }, answer: { fr: 'R.' } }],
      lore: [],
      prints: [],
    });
    details$.complete();
    await new Promise((r) => setTimeout(r, 20));
    expect(comp.rulings()).toHaveLength(1);
    fixture.destroy();
  });

  it('rolls back ?reminders= URL query param when switching reminder mode fails', async () => {
    const baseCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Automate', en: 'Automaton' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'C' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainCost: 2,
      recallCost: 2,
      forestPower: 2,
      mountainPower: 1,
      oceanPower: 1,
      mainEffect: { fr: '{H} Piochez.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const qpm$ = new BehaviorSubject(convertToParamMap({ ref: baseCard.reference, card_lang: 'fr', reminders: 'printed' }));
    const navigate = vi.fn().mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        { provide: Router, useValue: { navigate, createUrlTree: vi.fn(), serializeUrl: vi.fn(() => ''), events: of() } },
        {
          provide: CardCatalogService,
          useValue: {
            byReference: (_ref: string, _lang: string, reminders?: string) =>
              reminders === 'beginner' ? throwError(() => ({ status: 500 })) : of(baseCard),
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: qpm$.asObservable(),
            get snapshot() {
              return { queryParamMap: qpm$.value };
            },
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 15));
    qpm$.next(convertToParamMap({ ref: baseCard.reference, card_lang: 'fr', reminders: 'beginner' }));
    await new Promise((r) => setTimeout(r, 20));
    expect(navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ reminders: 'printed' }),
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
    fixture.destroy();
  });

  it('highlights Rare-vs-Common stat and effect divergences on live render and detail panel without #...# markers', async () => {
    const commonCard: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Élémentaire de Kélon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainCost: 2,
      recallCost: 2,
      forestPower: 1,
      mountainPower: 3,
      oceanPower: 3,
      mainEffect: { fr: '{H} Mettez une carte de votre main en Réserve.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const rareCard: Card = {
      ...commonCard,
      reference: 'ALT_CORE_B_AX_04_R1',
      rarity: { reference: 'RARE' },
      mainCost: 3,
      forestPower: 2,
      mainEffect: { fr: '{H} Vous pouvez mettre une carte de votre main en Réserve.' },
    };

    const byReference = vi.fn((ref: string) => of(ref === rareCard.reference ? rareCard : commonCard));
    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () => of([]),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ ref: rareCard.reference, card_lang: 'fr', reminders: 'expert' })),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 10));
    fixture.detectChanges();

    expect(byReference).toHaveBeenCalledWith('ALT_CORE_B_AX_04_C', 'fr');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('ac-rendered-card .ac-card-cost--main.is-rare-diff')).not.toBeNull();
    expect(el.querySelector('ac-rendered-card .ac-card-cost--recall.is-rare-diff')).toBeNull();
    expect(el.querySelector('ac-rendered-card .ac-card-biome-row--f.is-rare-diff')).not.toBeNull();
    expect(el.querySelector('ac-rendered-card .ac-card-effects .gold')?.textContent).toContain('Vous pouvez mettre');
    expect(el.querySelector('.card-stats-row [title="Main"]')?.classList.contains('card-stat-gold')).toBe(true);
    expect(el.querySelector('.card-stats-row [title="Réserve"]')?.classList.contains('card-stat-gold')).toBe(false);
    expect(el.querySelector('.card-effect-gold')?.textContent).toContain('Vous pouvez mettre');
    fixture.destroy();
  });

  it('uses the hero Common card directly for unprinted Rare sibling live renders without extra baseline fetch', async () => {
    const commonHero: Card = {
      reference: 'ALT_CORE_B_AX_04_C',
      name: { fr: 'Élémentaire de Kélon' },
      faction: { code: 'AX', name: 'Axiom' },
      rarity: { reference: 'COMMON' },
      cardType: { reference: 'CHARACTER', name: { fr: 'Personnage' } },
      mainCost: 2,
      recallCost: 2,
      forestPower: 1,
      mountainPower: 3,
      oceanPower: 3,
      mainEffect: { fr: '{H} Mettez une carte en Réserve.' },
      set: { reference: 'CORE', name: 'Beyond the Gates' },
    };
    const rareSibling: Card = {
      ...commonHero,
      reference: 'ALT_CORE_B_AX_04_R1',
      rarity: { reference: 'RARE' },
      mainCost: 3,
    };
    const byReference = vi.fn((ref: string) => of(ref === rareSibling.reference ? rareSibling : commonHero));

    TestBed.configureTestingModule({
      imports: [CardDetailPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: FormatsService, useValue: emptyFormatsStub },
        { provide: DOCUMENT, useValue: document },
        {
          provide: CardCatalogService,
          useValue: {
            byReference,
            groupDetails: () => of({ rulings: [], lore: [], prints: [] }),
            siblingPrints: () =>
              of([
                { reference: commonHero.reference, rarity: { reference: 'COMMON' }, set: { reference: 'CORE' } },
                { reference: rareSibling.reference, rarity: { reference: 'RARE' }, set: { reference: 'CORE' } },
              ]),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(convertToParamMap({ ref: commonHero.reference, card_lang: 'fr' })),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(CardDetailPage);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 10));
    fixture.detectChanges();

    // Open Éditions & Variantes tab and trigger missing art on Rare sibling.
    const tabs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    tabs.find((t) => t.textContent?.includes('Éditions'))?.click();
    fixture.detectChanges();
    const sibImgs = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLImageElement>('.card-prints-grid img'));
    const rareImg = sibImgs.find((img) => img.getAttribute('src')?.includes('ALT_CORE_B_AX_04_R1'));
    if (rareImg) {
      for (let i = 0; i < 4; i++) {
        rareImg.dispatchEvent(new Event('error'));
        fixture.detectChanges();
      }
    }
    await fixture.whenStable();
    await new Promise((r) => setTimeout(r, 10));
    fixture.detectChanges();

    expect(byReference).toHaveBeenCalledTimes(2);
    expect(byReference).toHaveBeenCalledWith('ALT_CORE_B_AX_04_C', 'fr');
    expect(byReference).toHaveBeenCalledWith('ALT_CORE_B_AX_04_R1', 'fr', 'expert');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('.card-prints-grid ac-rendered-card .ac-card-cost--main.is-rare-diff'),
    ).not.toBeNull();
    fixture.destroy();
  });
});
