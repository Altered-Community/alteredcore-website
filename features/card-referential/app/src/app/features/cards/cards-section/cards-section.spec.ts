import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, CardDetailResponse, CardFamily, CardPrint } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { CardsSection } from './cards-section';

function makeFamily(id = 1, name = 'Ordis Trooper'): CardFamily {
  return {
    id,
    cardTypeReference: 'CHARACTER',
    name: { en_US: name, fr_FR: name },
    flavorText: {},
    subTypes: ['SOLDIER'],
  };
}

function makePrint(familyId = 1): CardPrint {
  return {
    id: 10,
    reference: 'ALT_CORE_B_OR_01_C',
    cardFamilyId: familyId,
    setReference: 'CORE',
    factionReference: 'OR',
    rarityReference: 'C',
    productReference: 'B',
    artistId: 1,
    collectorNumberFormatted: '01',
    isPublic: true,
    isOwnerless: false,
    reprintOf: null,
    mainCost: 1,
    recallCost: 1,
    forestPower: 1,
    mountainPower: 1,
    oceanPower: 1,
    reserve: null,
    permanent: null,
  };
}

describe('CardsSection', () => {
  const searchFamilies = vi.fn<CardApiService['searchFamilies']>();
  const getCard = vi.fn<CardApiService['getCard']>();
  const getReferentials = vi.fn<CardApiService['getReferentials']>();
  const getArtists = vi.fn<CardApiService['getArtists']>();
  const getNextNumber = vi.fn<CardApiService['getNextNumber']>();
  const refresh = vi.fn<ReleaseStatusService['refresh']>();

  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/feature?section=cardref-cards');
    searchFamilies.mockReset();
    getCard.mockReset();
    getReferentials.mockReset();
    getArtists.mockReset();
    getNextNumber.mockReset();
    refresh.mockReset();

    searchFamilies.mockResolvedValue({ items: [makeFamily()], total: 1, page: 1, pageSize: 50 });
    getReferentials.mockResolvedValue({
      factions: [{ reference: 'AX', name: { en_US: 'Axiom' } }],
      cardTypes: [{ reference: 'CHARACTER', name: { en_US: 'Character' } }],
      cardSubTypes: [{ reference: 'SOLDIER', name: { en_US: 'Soldier' } }],
      rarities: [{ reference: 'C', name: { en_US: 'Common' } }],
      products: [{ reference: 'B', name: { en_US: 'Booster' } }],
      sets: [
        {
          reference: 'FAN1',
          name: { en_US: 'Fan Set' },
          isBaseSet: false,
          origin: 'FanContent',
          organizationReference: 'COMM',
        },
      ],
      organizations: [],
      keywords: [],
    });
    getArtists.mockResolvedValue({ artists: [], creditMembers: [] });
    getNextNumber.mockResolvedValue({
      setReference: 'FAN1',
      factionReference: 'AX',
      formatted: '01',
      nextNumber: 1,
      usedNumbers: [],
    });
    refresh.mockResolvedValue(undefined);

    TestBed.configureTestingModule({
      imports: [CardsSection],
      providers: [
        {
          provide: ALTERED_CORE,
          useValue: {
            version: 1,
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'fr',
            theme: 'dark',
            csrf: 'tok',
            services: {},
            page: {
              plugin: 'card-referential',
              slug: 'cardref-cards',
              basePath: '',
              subPath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
              mount: 'shadow',
            },
            fetch: globalThis.fetch,
            setTitle: () => undefined,
            getMount: () => {
              throw new Error('unused');
            },
          },
        },
        { provide: EMBED_MOUNT, useValue: { root: document, host: document.body } },
        {
          provide: CardApiService,
          useValue: { searchFamilies, getCard, getReferentials, getArtists, getNextNumber },
        },
        {
          provide: ReleaseStatusService,
          useValue: {
            refresh,
            releaseBadgeCount: () => 0,
            releasesButtonTitle: () => '',
          },
        },
      ],
    });

    const store = TestBed.inject(ReferentialStore);
    store.context.set({
      configured: true,
      lang: 'fr',
      actor: 'alice',
      actorId: 'u1',
      cdnUrl: 'https://cdn.alteredcore.org',
      communityCdnUrl: 'https://cdn.alteredcore.org',
      csrf: 'tok',
      sections: {
        cards: { access: true, canEdit: true, canPublish: true },
        effects: { access: true, canEdit: true },
        catalog: { access: true, canEdit: true },
        lore: { access: true, canEdit: true },
        rulings: { access: true, canEdit: true },
        history: { access: true, canEdit: true },
        releases: { access: true, canEdit: true },
      },
    } as AdminContext);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads and displays families and shows search error alert', async () => {
    const fixture = TestBed.createComponent(CardsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(searchFamilies).toHaveBeenCalledWith(
      { q: '', type: '', page: 1, pageSize: 50 },
      expect.any(AbortSignal),
    );
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ordis Trooper');

    searchFamilies.mockRejectedValueOnce(new Error('Search failed 500'));
    const nav = TestBed.inject(AdminNavService);
    nav.openSearch('foo', '', 1, true);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
      'Search failed 500',
    );
  });

  it('guards against double-submit when searching an exact print reference and opens print on hit', async () => {
    let resolveCard!: (val: CardDetailResponse) => void;
    getCard.mockReturnValue(
      new Promise<CardDetailResponse>((res) => {
        resolveCard = res;
      }),
    );

    const fixture = TestBed.createComponent(CardsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      qInput: { set: (v: string) => void };
      searching: () => boolean;
      onSearchSubmit: (ev: Event) => Promise<void>;
    };
    const nav = TestBed.inject(AdminNavService);
    const openPrintSpy = vi.spyOn(nav, 'openPrint');

    comp.qInput.set('alt_core_b_or_01_c');
    const p1 = comp.onSearchSubmit(new Event('submit'));
    const p2 = comp.onSearchSubmit(new Event('submit'));
    expect(comp.searching()).toBe(true);
    expect(getCard).toHaveBeenCalledTimes(1);

    resolveCard({
      kind: 'nonUnique',
      family: makeFamily(7),
      print: makePrint(7),
      origin: 'Official',
      organization: 'EQUINOX',
      status: { banned: false, suspended: false, errated: false, serialized: false },
      artist: null,
      mainEffect: {},
      echoEffect: {},
      effects: [],
    });
    await Promise.all([p1, p2]);
    expect(comp.searching()).toBe(false);
    expect(openPrintSpy).toHaveBeenCalledWith('ALT_CORE_B_OR_01_C', 7);
  });

  it('falls back to search list for read-only actors on &new=1 deep-link and fetches families', async () => {
    window.history.replaceState(null, '', '/admin/feature?section=cardref-cards&new=1');
    const store = TestBed.inject(ReferentialStore);
    const ctx = store.context()!;
    store.context.set({
      ...ctx,
      sections: { ...ctx.sections, cards: { access: true, canEdit: false, canPublish: false } },
    });

    const fixture = TestBed.createComponent(CardsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelector('ac-create-family')).toBeNull();
    expect(searchFamilies).toHaveBeenCalledTimes(1);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Ordis Trooper');
  });

  it('renders localized pagination aria-label when multiple pages exist', async () => {
    searchFamilies.mockResolvedValue({ items: [makeFamily()], total: 120, page: 1, pageSize: 50 });
    const fixture = TestBed.createComponent(CardsSection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const navEl = (fixture.nativeElement as HTMLElement).querySelector('nav[aria-label="Pagination"]');
    expect(navEl).not.toBeNull();
  });
});
