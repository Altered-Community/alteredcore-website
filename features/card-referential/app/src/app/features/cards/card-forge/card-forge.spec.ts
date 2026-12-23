import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import { CardRendererService, DEFAULT_ART_CONFIG } from '../../../core/card-renderer.service';
import type { AdminContext, CardDetailResponse, CardFamily, CardPrint, FamilyDetailResponse } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { ToastService } from '../../../ui/toast/toast.service';
import { CardForge } from './card-forge';

function makeFamily(): CardFamily {
  return {
    id: 42,
    cardTypeReference: 'CHARACTER',
    name: { en_US: 'Kelon Elemental', fr_FR: 'Élémentaire de Kélon' },
    flavorText: { en_US: 'Original flavor' },
    subTypes: ['ELEMENTAL'],
  };
}

function makePrint(overrides: Partial<CardPrint> = {}): CardPrint {
  return {
    id: 100,
    reference: 'ALT_CORE_B_AX_04_C',
    cardFamilyId: 42,
    setReference: 'CORE',
    factionReference: 'AX',
    rarityReference: 'C',
    productReference: 'B',
    artistId: 7,
    collectorNumberFormatted: 'BTG-004-C-EN',
    isPublic: false,
    isOwnerless: false,
    isErrated: false,
    reprintOf: null,
    mainCost: 2,
    recallCost: 2,
    forestPower: 1,
    mountainPower: 3,
    oceanPower: 3,
    reserve: null,
    permanent: null,
    hasCommunityImages: true,
    imageVersion: 2,
    artConfig: { ...DEFAULT_ART_CONFIG },
    visualsStale: false,
    ...overrides,
  };
}

function makeDetail(print: CardPrint = makePrint(), family: CardFamily = makeFamily()): CardDetailResponse {
  return {
    kind: 'nonUnique',
    print,
    origin: 'Official',
    organization: 'EQUINOX',
    status: { banned: false, suspended: false, errated: !!print.isErrated, serialized: false },
    family,
    artist: { id: 7, nickName: 'Jane Doe' },
    mainEffect: { en_US: '{H} Draw a card.' },
    echoEffect: {},
    effects: [],
  };
}

describe('CardForge hardening (I4, I5, I10, DestroyRef)', () => {
  const getFamily = vi.fn<CardApiService['getFamily']>();
  const getCard = vi.fn<CardApiService['getCard']>();
  const patchFamily = vi.fn<CardApiService['patchFamily']>();
  const updateVariant = vi.fn<CardApiService['updateVariant']>();
  const patchPrint = vi.fn<CardApiService['patchPrint']>();
  const uploadPrintImages = vi.fn<CardApiService['uploadPrintImages']>();
  const exportAllLocales = vi.fn<CardRendererService['exportAllLocales']>();
  const buildUploadFormData = vi.fn<CardRendererService['buildUploadFormData']>();

  beforeEach(() => {
    getFamily.mockReset();
    getCard.mockReset();
    patchFamily.mockReset();
    updateVariant.mockReset();
    patchPrint.mockReset();
    uploadPrintImages.mockReset();
    exportAllLocales.mockReset();
    buildUploadFormData.mockReset();

    const fam = makeFamily();
    const pr = makePrint();
    const famRes: FamilyDetailResponse = {
      family: fam,
      prints: [pr],
      statuses: { [pr.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    };
    getFamily.mockResolvedValue(famRes);
    getCard.mockResolvedValue(makeDetail(pr, fam));
    patchFamily.mockResolvedValue(fam);
    updateVariant.mockResolvedValue({ updated: [pr.reference] });
    patchPrint.mockResolvedValue({ ...pr, isPublic: true });
    uploadPrintImages.mockResolvedValue(pr);
    const dummyBlob = new Blob(['x'], { type: 'image/webp' });
    exportAllLocales.mockResolvedValue({
      sd: { en: dummyBlob, fr: dummyBlob, es: dummyBlob, de: dummyBlob, it: dummyBlob },
      hd: { en: dummyBlob, fr: dummyBlob, es: dummyBlob, de: dummyBlob, it: dummyBlob },
      asset: dummyBlob,
    });
    buildUploadFormData.mockReturnValue(new FormData());

    TestBed.configureTestingModule({
      imports: [CardForge],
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
            services: { cdn: 'https://cdn.alteredcore.org' },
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
        {
          provide: EMBED_MOUNT,
          useValue: { root: document, host: document.body },
        },
        {
          provide: CardApiService,
          useValue: {
            getFamily,
            getCard,
            patchFamily,
            updateVariant,
            patchPrint,
            uploadPrintImages,
            sourceArtProxyUrl: (ref: string) => `/api/card-referential/source-art?reference=${ref}`,
          },
        },
        {
          provide: CardRendererService,
          useValue: {
            assetsBaseUrl: () => '/assets/card-renderer',
            hasUniversalRenderer: () => true,
            toCardRenderData: (input: unknown) => input,
            exportAllLocales,
            buildUploadFormData,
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
    store.referentials.set({
      factions: [{ reference: 'AX', name: { en_US: 'Axiom' } }],
      cardTypes: [{ reference: 'CHARACTER', name: { en_US: 'Character' } }],
      cardSubTypes: [{ reference: 'ELEMENTAL', name: { en_US: 'Elemental' } }],
      rarities: [{ reference: 'C', name: { en_US: 'Common' } }],
      products: [{ reference: 'B', name: { en_US: 'Booster' } }],
      sets: [{ reference: 'CORE', name: { en_US: 'Core' }, isBaseSet: true, origin: 'Official', organizationReference: 'EQUINOX' }],
      organizations: [],
      keywords: [],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function mountForge() {
    const fixture = TestBed.createComponent(CardForge);
    fixture.componentRef.setInput('familyId', 42);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    return fixture;
  }

  it('omits unchanged artistId, collectorNumberFormatted, and reprintOf on flag-only saveLevel3 (I4)', async () => {
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l3Public: { set: (v: boolean) => void };
      saveLevel3: () => Promise<void>;
    };

    comp.l3Public.set(true);
    await comp.saveLevel3();

    expect(patchPrint).toHaveBeenCalledTimes(1);
    const [ref, body] = patchPrint.mock.calls[0];
    expect(ref).toBe('ALT_CORE_B_AX_04_C');
    expect(body).not.toHaveProperty('artistId');
    expect(body).not.toHaveProperty('collectorNumberFormatted');
    expect(body).not.toHaveProperty('reprintOf');
    expect(body['flags']).toEqual({ isPublic: true });
    expect(exportAllLocales).not.toHaveBeenCalled();
    expect(uploadPrintImages).not.toHaveBeenCalled();
  });

  it('surfaces a danger toast when l3ArtDirty crop save fails to fetch /source-art (I5)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not found', { status: 404 }));
    const fixture = await mountForge();
    const toast = TestBed.inject(ToastService);
    const comp = fixture.componentInstance as unknown as {
      setZoom: (raw: string) => void;
      saveLevel3: () => Promise<void>;
    };

    comp.setZoom('140');
    await comp.saveLevel3();

    expect(uploadPrintImages).not.toHaveBeenCalled();
    expect(toast.current()?.tone).toBe('danger');
    expect(toast.current()?.text).toContain('404');
  });

  it('prevents unsaved L1/L2 edits from bleeding into L3 exported CDN images (I10)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('webp', { status: 200, headers: { 'Content-Type': 'image/webp' } }),
    );
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      setL1Name: (loc: 'en_US', val: string) => void;
      l2MainCost: { set: (v: string) => void };
      setZoom: (raw: string) => void;
      saveLevel3: () => Promise<void>;
    };

    // Unsaved edits in Level 1 and Level 2 while saving Level 3 crop
    comp.setL1Name('en_US', 'UNSAVED L1 NAME');
    comp.l2MainCost.set('9');
    comp.setZoom('150');

    await comp.saveLevel3();

    expect(exportAllLocales).toHaveBeenCalledTimes(1);
    const exportedInput = exportAllLocales.mock.calls[0][0];
    expect(exportedInput.name['en_US']).toBe('Kelon Elemental');
    expect(exportedInput.mainCost).toBe(2);
    expect(exportedInput.artConfig.zoom).toBe(150);
    expect(uploadPrintImages).toHaveBeenCalledTimes(1);
  });

  it('revokes loadedObjectUrl on component destroy', async () => {
    const createSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-art');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      onArtFileSelected: (ev: Event) => void;
    };
    const fakeFile = new File(['png'], 'art.png', { type: 'image/png' });
    comp.onArtFileSelected({ target: { files: [fakeFile] } } as unknown as Event);
    expect(createSpy).toHaveBeenCalledTimes(1);

    fixture.destroy();
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-art');
  });

  it('rolls back activePrintRef and shows danger toast when selectPrint fails (I8)', async () => {
    const fam = makeFamily();
    const pr1 = makePrint({ reference: 'ALT_CORE_B_AX_04_C' });
    const pr2 = makePrint({ id: 101, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R' });
    getFamily.mockResolvedValueOnce({
      family: fam,
      prints: [pr1, pr2],
      statuses: {},
      uniqueCount: 0,
    });
    getCard.mockResolvedValueOnce(makeDetail(pr1, fam));

    const fixture = await mountForge();
    const toast = TestBed.inject(ToastService);
    const comp = fixture.componentInstance as unknown as {
      activePrintRef: () => string | null;
      selectPrint: (ref: string) => Promise<void>;
    };

    expect(comp.activePrintRef()).toBe('ALT_CORE_B_AX_04_C');

    getCard.mockRejectedValueOnce(new Error('Network timeout'));
    await comp.selectPrint('ALT_CORE_B_AX_04_R1');

    expect(comp.activePrintRef()).toBe('ALT_CORE_B_AX_04_C');
    expect(toast.current()?.tone).toBe('danger');
    expect(toast.current()?.text).toContain('Network timeout');
  });

  it('allows forceTrue errataMode save without dummy edits on L1 and L2 and skips CDN re-render (I9)', async () => {
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l1ErrataMode: { set: (v: 'auto' | 'forceTrue' | 'forceFalse') => void };
      l2ErrataMode: { set: (v: 'auto' | 'forceTrue' | 'forceFalse') => void };
      saveLevel1: () => Promise<void>;
      saveLevel2: () => Promise<void>;
    };

    comp.l1ErrataMode.set('forceTrue');
    await comp.saveLevel1();

    expect(patchFamily).toHaveBeenCalledTimes(1);
    expect(patchFamily.mock.calls[0][1]['errataMode']).toBe('forceTrue');
    expect(exportAllLocales).not.toHaveBeenCalled();
    expect(uploadPrintImages).not.toHaveBeenCalled();

    comp.l2ErrataMode.set('forceTrue');
    await comp.saveLevel2();

    expect(updateVariant).toHaveBeenCalledTimes(1);
    expect(updateVariant.mock.calls[0][2].errataMode).toBe('forceTrue');
    expect(exportAllLocales).not.toHaveBeenCalled();
    expect(uploadPrintImages).not.toHaveBeenCalled();
  });

  it('omits artConfig from upload on L1 metadata save (I1) and forwards X-Source-Color-Space header (A2)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('webp', {
        status: 200,
        headers: {
          'Content-Type': 'image/webp',
          'X-Source-Color-Space': 'adobe-rgb',
        },
      }),
    );
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      setL1Name: (loc: 'en_US', val: string) => void;
      saveLevel1: () => Promise<void>;
    };

    comp.setL1Name('en_US', 'Kelon Elemental Updated');
    await comp.saveLevel1();

    expect(exportAllLocales).toHaveBeenCalledTimes(1);
    expect(exportAllLocales.mock.calls[0][2]).toEqual({ adobeRgbSource: true });
    expect(buildUploadFormData).toHaveBeenCalledTimes(1);
    expect(buildUploadFormData.mock.calls[0][1]).not.toHaveProperty('artConfig');
  });

  it('treats clearing artistId to empty string as no-op when print already has an artist (I10)', async () => {
    const fixture = await mountForge();
    const toast = TestBed.inject(ToastService);
    const comp = fixture.componentInstance as unknown as {
      l3ArtistId: { set: (v: string) => void };
      saveLevel3: () => Promise<void>;
    };

    comp.l3ArtistId.set('');
    await comp.saveLevel3();

    expect(patchPrint).not.toHaveBeenCalled();
    expect(toast.current()?.text).toContain('Aucune modification');
  });
});
