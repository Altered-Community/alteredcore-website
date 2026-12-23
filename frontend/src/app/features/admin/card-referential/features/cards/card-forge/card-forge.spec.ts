import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, CardApiService } from '../../../core/card-api.service';
import { CardRendererService, DEFAULT_ART_CONFIG } from '../../../core/card-renderer.service';
import type {
  AdminContext,
  CardDetailResponse,
  CardFamily,
  CardPrint,
  FamilyDetailResponse,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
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
  const createVariant = vi.fn<CardApiService['createVariant']>();
  const createAltArt = vi.fn<CardApiService['createAltArt']>();
  const deleteEntity = vi.fn<CardApiService['deleteEntity']>();
  const searchEffectFragments = vi.fn<CardApiService['searchEffectFragments']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const fetchSourceArt = vi.fn<CardApiService['fetchSourceArt']>();
  const exportAllLocales = vi.fn<CardRendererService['exportAllLocales']>();
  const buildUploadFormData = vi.fn<CardRendererService['buildUploadFormData']>();

  beforeEach(() => {
    getFamily.mockReset();
    getCard.mockReset();
    patchFamily.mockReset();
    updateVariant.mockReset();
    patchPrint.mockReset();
    uploadPrintImages.mockReset();
    createVariant.mockReset();
    createAltArt.mockReset();
    deleteEntity.mockReset();
    searchEffectFragments.mockReset();
    getHistory.mockReset();
    fetchSourceArt.mockReset();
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
    createVariant.mockResolvedValue(makePrint({ id: 201, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R' }));
    createAltArt.mockResolvedValue(makePrint({ id: 202, reference: 'ALT_CORE_A_AX_04_C', productReference: 'A' }));
    getHistory.mockResolvedValue({
      total: 0,
      page: 1,
      pageSize: 100,
      draftCount: 0,
      items: [],
    });
    searchEffectFragments.mockResolvedValue({
      items: [
        {
          idGd: 192,
          type: 'Trigger',
          slot: 'ECHO_EFFECT',
          keywordReference: null,
          text: { en_US: '{D} :', fr_FR: '{D} :' },
        },
      ],
      total: 1,
      page: 1,
      pageSize: 1,
    });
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
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ALTERED_CORE,
          useValue: {
            baseUrl: '',
            siteName: 'AlteredCore',
            lang: 'fr',
            theme: 'dark',
            csrf: 'tok',
            services: { cdn: 'https://cdn.alteredcore.org' },
            page: {
              slug: 'cardref-cards',
              basePath: '',
              assetsUrl: '',
              apiUrl: '/api/card-referential/',
            },
            setTitle: () => undefined,
          },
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
            createVariant,
            createAltArt,
            deleteEntity,
            searchEffectFragments,
            getHistory,
            fetchSourceArt,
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
        cards: { access: true, canEdit: true, canPublish: true, canDelete: true },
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

  it('surfaces a persistent inline error alert when l3ArtDirty crop save fails to fetch /source-art (I5)', async () => {
    fetchSourceArt.mockRejectedValue(new ApiError(404, 'not found'));
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      setZoom: (raw: string) => void;
      saveLevel3: () => Promise<void>;
    };

    comp.setZoom('140');
    await comp.saveLevel3();
    fixture.detectChanges();

    expect(uploadPrintImages).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain('404');
  });

  it('prevents unsaved L1/L2 edits from bleeding into L3 exported CDN images (I10)', async () => {
    fetchSourceArt.mockResolvedValue({ blob: new Blob(['webp'], { type: 'image/webp' }), colorSpace: null });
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

  it('rolls back activePrintRef and shows inline error alert when selectPrint fails (I8)', async () => {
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
    const comp = fixture.componentInstance as unknown as {
      activePrintRef: () => string | null;
      selectPrint: (ref: string) => Promise<void>;
    };

    expect(comp.activePrintRef()).toBe('ALT_CORE_B_AX_04_C');

    getCard.mockRejectedValueOnce(new Error('Network timeout'));
    await comp.selectPrint('ALT_CORE_B_AX_04_R1');
    fixture.detectChanges();

    expect(comp.activePrintRef()).toBe('ALT_CORE_B_AX_04_C');
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
      'Network timeout',
    );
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
    fetchSourceArt.mockResolvedValue({ blob: new Blob(['webp'], { type: 'image/webp' }), colorSpace: 'adobe-rgb' });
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

  it('auto-prefills default ECHO_EFFECT trigger, blocks echo lines without an echo trigger, and sends slot on save', async () => {
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l2Lines: () => { uid: number; slot: 'MAIN_EFFECT' | 'ECHO_EFFECT'; trigger: { id: number } | null; output: { id: number } | null }[];
      addL2Line: (slot: 'MAIN_EFFECT' | 'ECHO_EFFECT') => void;
      setL2Fragment: (
        uid: number,
        part: 'trigger' | 'condition' | 'output',
        val: { id: number; type: 'Trigger' | 'Condition' | 'Output'; slot?: 'MAIN_EFFECT' | 'ECHO_EFFECT' | null; keywordReference: string | null; text: Record<string, string> } | null,
      ) => void;
      saveLevel2: () => Promise<void>;
    };

    comp.addL2Line('ECHO_EFFECT');
    await Promise.resolve();
    await Promise.resolve();

    expect(searchEffectFragments).toHaveBeenCalledWith({
      type: 'Trigger',
      slot: 'ECHO_EFFECT',
      page: 1,
      pageSize: 1,
    });
    const added = comp.l2Lines()[0];
    expect(added.slot).toBe('ECHO_EFFECT');
    expect(added.trigger?.id).toBe(192);

    comp.setL2Fragment(added.uid, 'output', {
      id: 51,
      type: 'Output',
      keywordReference: 'RESUPPLY',
      text: { en_US: '[RESUPPLY].', fr_FR: '[RESUPPLY].' },
    });

    // Clearing the Echo trigger blocks saving with a persistent inline error alert.
    comp.setL2Fragment(added.uid, 'trigger', null);
    await comp.saveLevel2();
    fixture.detectChanges();
    expect(updateVariant).not.toHaveBeenCalled();
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain(
      'déclencheur Écho',
    );

    // Re-attaching the Echo trigger allows saving and sends slot: 'ECHO_EFFECT'.
    comp.setL2Fragment(added.uid, 'trigger', {
      id: 192,
      type: 'Trigger',
      slot: 'ECHO_EFFECT',
      keywordReference: null,
      text: { en_US: '{D} :', fr_FR: '{D} :' },
    });
    await comp.saveLevel2();
    expect(updateVariant).toHaveBeenCalledTimes(1);
    expect(updateVariant.mock.calls[0][2].lines).toEqual([
      {
        triggerId: 192,
        conditionId: null,
        effectId: 51,
        reminders: null,
        slot: 'ECHO_EFFECT',
      },
    ]);
  });

  const matrixCases: {
    isPublic: boolean;
    visualsStale: boolean;
    familyDraftCount: number;
    role: 'readonly' | 'editor' | 'publisher';
    canEdit: boolean;
    canPublish: boolean;
  }[] = [];
  for (const isPublic of [false, true]) {
    for (const visualsStale of [false, true]) {
      for (const familyDraftCount of [0, 2]) {
        for (const [role, canEdit, canPublish] of [
          ['readonly', false, false],
          ['editor', true, false],
          ['publisher', true, true],
        ] as const) {
          matrixCases.push({ isPublic, visualsStale, familyDraftCount, role, canEdit, canPublish });
        }
      }
    }
  }

  it.each(matrixCases)(
    'visibility matrix: isPublic=$isPublic visualsStale=$visualsStale drafts=$familyDraftCount role=$role',
    async ({ isPublic, visualsStale, familyDraftCount, canEdit, canPublish }) => {
      const store = TestBed.inject(ReferentialStore);
      const ctx = store.context()!;
      store.context.set({
        ...ctx,
        sections: {
          ...ctx.sections,
          cards: { access: true, canEdit, canPublish },
        },
      });

      const fam = makeFamily();
      const pr = makePrint({ isPublic, visualsStale });
      getFamily.mockResolvedValue({
        family: fam,
        prints: [pr],
        statuses: { [pr.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
        uniqueCount: 0,
      });
      getCard.mockResolvedValue(makeDetail(pr, fam));
      getHistory.mockResolvedValue({ total: familyDraftCount, page: 1, pageSize: 1, draftCount: familyDraftCount, items: [] });

      const fixture = await mountForge();
      fixture.detectChanges();

      const root: HTMLElement = fixture.nativeElement;

      // Chip tag: Brouillon iff !isPublic (never leaks Draft on published prints, even with pending release history)
      const chip = root.querySelector('.cr-variant-bar .ac-chip');
      expect(chip).not.toBeNull();
      if (!isPublic) {
        expect(chip!.textContent).toContain('Brouillon');
      } else {
        expect(chip!.textContent).not.toContain('Brouillon');
        expect(chip!.textContent).not.toContain('Draft');
      }
      expect(root.textContent).not.toContain('En attente de release');

      // Rendered <ac-card-preview> badge DOM: compound badge when both !isPublic and visualsStale
      const previewBadge = root.querySelector('ac-card-preview .ac-badge');
      expect(previewBadge).not.toBeNull();
      const expectedLabel =
        !isPublic && visualsStale
          ? 'Brouillon · Visuel à régénérer'
          : visualsStale
            ? 'Visuel à régénérer'
            : isPublic
              ? 'Publiée'
              : 'Brouillon';
      expect(previewBadge!.textContent?.trim()).toBe(expectedLabel);
      expect(previewBadge!.classList.contains('ac-badge--orange')).toBe(visualsStale);
      expect(previewBadge!.classList.contains('ac-badge--green')).toBe(isPublic && !visualsStale);

      // Admin-only draft hint iff !isPublic
      if (!isPublic) {
        expect(root.textContent).toContain('visible uniquement dans l’administration');
      } else {
        expect(root.textContent).not.toContain('visible uniquement dans l’administration');
      }

      // Read-only notice iff !canEdit
      if (!canEdit) {
        expect(root.textContent).toContain('Lecture seule');
      } else {
        expect(root.textContent).not.toContain('Lecture seule');
      }

      // Publiée checkbox checked === isPublic, disabled === !canPublish
      const publicCheckbox = root.querySelector<HTMLInputElement>('.cr-level--3 .ac-check input[type="checkbox"]');
      expect(publicCheckbox).not.toBeNull();
      expect(publicCheckbox!.checked).toBe(isPublic);
      expect(publicCheckbox!.disabled).toBe(!canPublish);

      // Quick-add variant buttons iff canEdit
      const quickAddButtons = root.querySelectorAll('.cr-variant-bar .ac-button');
      expect(quickAddButtons.length > 0).toBe(canEdit);

      // Historique badge count iff familyDraftCount > 0
      const historyBadge = root.querySelector('a[href*="/admin/cardref/history"] .ac-badge--orange');
      if (familyDraftCount > 0) {
        expect(historyBadge?.textContent?.trim()).toBe(String(familyDraftCount));
      } else {
        expect(historyBadge).toBeNull();
      }

      fixture.destroy();
    },
  );

  it('switches preview badge DOM, pressed state, checkbox, and draft hint when clicking variant chips', async () => {
    const fam = makeFamily();
    const draftC = makePrint({ id: 100, reference: 'ALT_CORE_B_AX_04_C', rarityReference: 'C', isPublic: false, visualsStale: false });
    const pubR1 = makePrint({ id: 101, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R', isPublic: true, visualsStale: false });
    const staleE = makePrint({ id: 102, reference: 'ALT_CORE_B_AX_04_E', rarityReference: 'E', isPublic: true, visualsStale: true });

    getFamily.mockResolvedValue({
      family: fam,
      prints: [draftC, pubR1, staleE],
      statuses: {
        [draftC.reference]: { banned: false, suspended: false, errated: false, serialized: false },
        [pubR1.reference]: { banned: false, suspended: false, errated: false, serialized: false },
        [staleE.reference]: { banned: false, suspended: false, errated: false, serialized: false },
      },
      uniqueCount: 0,
    });
    getCard.mockImplementation(async (ref) => {
      if (ref === pubR1.reference) return makeDetail(pubR1, fam);
      if (ref === staleE.reference) return makeDetail(staleE, fam);
      return makeDetail(draftC, fam);
    });
    getHistory.mockResolvedValue({ total: 1, page: 1, pageSize: 1, draftCount: 1, items: [] });

    const fixture = TestBed.createComponent(CardForge);
    fixture.componentRef.setInput('familyId', fam.id);
    fixture.componentRef.setInput('initialPrintRef', draftC.reference);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    const chips = () => Array.from(root.querySelectorAll<HTMLButtonElement>('.cr-variant-bar .ac-chip'));
    const previewBadge = () => root.querySelector('ac-card-preview .ac-badge');
    const publicCheckbox = () => root.querySelector<HTMLInputElement>('.cr-level--3 .ac-check input[type="checkbox"]');
    const flush = async () => {
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
    };

    // Initially draft C
    expect(chips()[0].getAttribute('aria-pressed')).toBe('true');
    expect(chips()[1].getAttribute('aria-pressed')).toBe('false');
    expect(chips()[2].getAttribute('aria-pressed')).toBe('false');
    expect(chips()[0].textContent).toContain('Brouillon');
    expect(chips()[1].textContent).not.toContain('Brouillon');
    expect(previewBadge()?.textContent?.trim()).toBe('Brouillon');
    expect(previewBadge()?.classList.contains('ac-badge--green')).toBe(false);
    expect(previewBadge()?.classList.contains('ac-badge--orange')).toBe(false);
    expect(publicCheckbox()?.checked).toBe(false);
    expect(root.textContent).toContain('visible uniquement dans l’administration');

    // Click chip for published R1
    chips()[1].click();
    await flush();
    expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
    expect(chips()[1].getAttribute('aria-pressed')).toBe('true');
    expect(previewBadge()?.textContent?.trim()).toBe('Publiée');
    expect(previewBadge()?.classList.contains('ac-badge--green')).toBe(true);
    expect(previewBadge()?.classList.contains('ac-badge--orange')).toBe(false);
    expect(publicCheckbox()?.checked).toBe(true);
    expect(root.textContent).not.toContain('visible uniquement dans l’administration');

    // Click chip for stale published E
    chips()[2].click();
    await flush();
    expect(chips()[2].getAttribute('aria-pressed')).toBe('true');
    expect(previewBadge()?.textContent?.trim()).toBe('Visuel à régénérer');
    expect(previewBadge()?.classList.contains('ac-badge--orange')).toBe(true);
    expect(previewBadge()?.classList.contains('ac-badge--green')).toBe(false);
    expect(publicCheckbox()?.checked).toBe(true);
    expect(root.textContent).not.toContain('visible uniquement dans l’administration');
  });

  it('sends flags.isPublic=false when a publisher unpublishes a live print in saveLevel3', async () => {
    const fam = makeFamily();
    const pub = makePrint({ isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [pub],
      statuses: { [pub.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(pub, fam));
    patchPrint.mockResolvedValue(pub);

    const fixture = await mountForge();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;

    const publicCheckbox = root.querySelector<HTMLInputElement>('.cr-level--3 .ac-check input[type="checkbox"]')!;
    expect(publicCheckbox.checked).toBe(true);
    expect(publicCheckbox.disabled).toBe(false);

    publicCheckbox.checked = false;
    publicCheckbox.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const saveBtn = root.querySelector<HTMLButtonElement>('.cr-level--3 .cr-level__footer .ac-button')!;
    saveBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(patchPrint).toHaveBeenCalledTimes(1);
    expect(patchPrint).toHaveBeenCalledWith(
      pub.reference,
      expect.objectContaining({ flags: { isPublic: false } }),
    );
  });

  it('blocks toggling isPublic in saveLevel3 when the actor lacks canPublish', async () => {
    const store = TestBed.inject(ReferentialStore);
    const ctx = store.context()!;
    store.context.set({
      ...ctx,
      sections: {
        ...ctx.sections,
        cards: { access: true, canEdit: true, canPublish: false },
      },
    });

    const fam = makeFamily();
    const pub = makePrint({ isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [pub],
      statuses: { [pub.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(pub, fam));
    patchPrint.mockResolvedValue(pub);

    const fixture = await mountForge();
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      l3Public: { set: (v: boolean) => void };
      saveLevel3: () => Promise<void>;
    };
    comp.l3Public.set(false);
    await comp.saveLevel3();
    fixture.detectChanges();

    expect(patchPrint).not.toHaveBeenCalled();
  });

  it('hides Imprimé and falls back to Expert for official prints without a CDN scan, restoring it on prints that have one', async () => {
    const origImage = globalThis.Image;
    class FakeImage {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(url: string) {
        queueMicrotask(() => {
          if (url.includes('ALT_ALIZE_B_LY_39_E')) this.onerror?.();
          else this.onload?.();
        });
      }
    }
    globalThis.Image = FakeImage as unknown as typeof Image;

    try {
      const fam: CardFamily = { ...makeFamily(), id: 1 };
      const exalted = makePrint({
        id: 3475,
        reference: 'ALT_ALIZE_B_LY_39_E',
        cardFamilyId: 1,
        setReference: 'ALIZE',
        factionReference: 'LY',
        rarityReference: 'E',
        hasCommunityImages: false,
      });
      const common = makePrint({
        id: 1,
        reference: 'ALT_ALIZE_B_LY_39_C',
        cardFamilyId: 1,
        setReference: 'ALIZE',
        factionReference: 'LY',
        rarityReference: 'C',
        hasCommunityImages: false,
      });
      getFamily.mockResolvedValue({
        family: fam,
        prints: [common, exalted],
        statuses: {
          [common.reference]: { banned: false, suspended: false, errated: false, serialized: false },
          [exalted.reference]: { banned: false, suspended: false, errated: false, serialized: false },
        },
        uniqueCount: 0,
      });
      getCard.mockImplementation(async (ref: string) => makeDetail(ref === exalted.reference ? exalted : common, fam));

      const fixture = TestBed.createComponent(CardForge);
      fixture.componentRef.setInput('familyId', 1);
      fixture.componentRef.setInput('initialPrintRef', exalted.reference);
      fixture.detectChanges();
      await new Promise((r) => setTimeout(r, 15));
      fixture.detectChanges();

      const root: HTMLElement = fixture.nativeElement;
      const reminderButtons = () =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('.cr-preview-reminders .ac-segmented button'));

      expect(reminderButtons().map((b) => b.textContent?.trim())).toEqual(['Débutant', 'Expert']);
      expect(reminderButtons()[1].getAttribute('aria-pressed')).toBe('true');

      // Switch to common sibling whose CDN image exists: Imprimé returns and is selected again.
      const chips = Array.from(root.querySelectorAll<HTMLButtonElement>('.cr-variant-bar .ac-chip'));
      chips[0].click();
      await new Promise((r) => setTimeout(r, 15));
      fixture.detectChanges();

      expect(reminderButtons().map((b) => b.textContent?.trim())).toEqual(['Imprimé', 'Débutant', 'Expert']);
      expect(reminderButtons()[0].getAttribute('aria-pressed')).toBe('true');
    } finally {
      globalThis.Image = origImage;
    }
  });

  it('keeps Imprimé visible for editable unrendered FAN_ prints, hides it for read-only ones, and shows it when community images exist', async () => {
    const fam: CardFamily = { ...makeFamily(), id: 500 };
    const fan = makePrint({
      id: 500,
      reference: 'FAN_RUA1_B_LY_01_C',
      cardFamilyId: 500,
      setReference: 'RUA1',
      factionReference: 'LY',
      rarityReference: 'C',
      hasCommunityImages: false,
    });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [fan],
      statuses: { [fan.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(fan, fam));

    // Editable FAN_ without community images: keeps all 3 buttons so reminders can be configured.
    const editFixture = TestBed.createComponent(CardForge);
    editFixture.componentRef.setInput('familyId', 500);
    editFixture.componentRef.setInput('initialPrintRef', fan.reference);
    editFixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    editFixture.detectChanges();
    const editButtons = () =>
      Array.from(editFixture.nativeElement.querySelectorAll('.cr-preview-reminders .ac-segmented button')) as HTMLButtonElement[];
    expect(editButtons().map((b) => b.textContent?.trim())).toEqual(['Imprimé', 'Débutant', 'Expert']);

    // Read-only FAN_ without community images: hides Imprimé and falls back to Expert.
    const store = TestBed.inject(ReferentialStore);
    const ctx = store.context()!;
    store.context.set({
      ...ctx,
      sections: { ...ctx.sections, cards: { access: true, canEdit: false, canPublish: false } },
    });
    editFixture.detectChanges();
    expect(editButtons().map((b) => b.textContent?.trim())).toEqual(['Débutant', 'Expert']);
    expect(editButtons()[1].getAttribute('aria-pressed')).toBe('true');

    // Read-only FAN_ with community images: keeps all 3 buttons visible.
    const fanWithImg = makePrint({ ...fan, hasCommunityImages: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [fanWithImg],
      statuses: { [fanWithImg.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(fanWithImg, fam));
    const imgFixture = TestBed.createComponent(CardForge);
    imgFixture.componentRef.setInput('familyId', 500);
    imgFixture.componentRef.setInput('initialPrintRef', fanWithImg.reference);
    imgFixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    imgFixture.detectChanges();
    const imgButtons = Array.from(
      imgFixture.nativeElement.querySelectorAll('.cr-preview-reminders .ac-segmented button'),
    ) as HTMLButtonElement[];
    expect(imgButtons.map((b) => b.textContent?.trim())).toEqual(['Imprimé', 'Débutant', 'Expert']);
  });

  it('preserves unsaved edits across levels after saveLevel1, saveLevel2, and saveLevel3', async () => {
    fetchSourceArt.mockImplementation(async () => ({ blob: new Blob(['webp'], { type: 'image/webp' }), colorSpace: null }));
    const fam = makeFamily();
    patchFamily.mockResolvedValue({ ...fam, name: { ...fam.name, en_US: 'Renamed Elemental' } });

    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l1Names: () => Record<string, string>;
      setL1Name: (loc: 'en_US', val: string) => void;
      l2MainCost: { (): string; set: (v: string) => void };
      l3CollectorNum: { (): string; set: (v: string) => void };
      saveLevel1: () => Promise<void>;
      saveLevel2: () => Promise<void>;
      saveLevel3: () => Promise<void>;
    };

    // Unsaved edits on all 3 levels
    comp.setL1Name('en_US', 'Renamed Elemental');
    comp.l2MainCost.set('5');
    comp.l3CollectorNum.set('CUSTOM-04');

    // Save L1: L2 and L3 dirty values must survive!
    await comp.saveLevel1();
    expect(comp.l1Names()['en_US']).toBe('Renamed Elemental');
    expect(comp.l2MainCost()).toBe('5');
    expect(comp.l3CollectorNum()).toBe('CUSTOM-04');

    // Re-dirty L1, save L2: L1 and L3 dirty values must survive!
    comp.setL1Name('en_US', 'Unsaved L1 Again');
    getCard.mockResolvedValue(makeDetail(makePrint({ mainCost: 5 }), fam));
    await comp.saveLevel2();
    expect(comp.l1Names()['en_US']).toBe('Unsaved L1 Again');
    expect(comp.l2MainCost()).toBe('5');
    expect(comp.l3CollectorNum()).toBe('CUSTOM-04');

    // Re-dirty L2, save L3: L1 and L2 dirty values must survive!
    comp.l2MainCost.set('8');
    getCard.mockResolvedValue(makeDetail(makePrint({ mainCost: 5, collectorNumberFormatted: 'CUSTOM-04' }), fam));
    await comp.saveLevel3();
    expect(comp.l1Names()['en_US']).toBe('Unsaved L1 Again');
    expect(comp.l2MainCost()).toBe('8');
    expect(comp.l3CollectorNum()).toBe('CUSTOM-04');
  });

  it('keeps editor open with inline warning and resets reason when reload fails after metaSaved=true', async () => {
    fetchSourceArt.mockRejectedValue(new ApiError(404, 'not found'));
    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l1Reason: { (): string; set: (v: string) => void };
      setL1Name: (loc: 'en_US', val: string) => void;
      loadError: () => string | null;
      actionWarning: () => string | null;
      saveLevel1: () => Promise<void>;
    };

    comp.setL1Name('en_US', 'Updated Name');
    comp.l1Reason.set('typo fix');
    getFamily.mockRejectedValueOnce(new Error('reload boom'));
    await comp.saveLevel1();
    fixture.detectChanges();

    expect(comp.loadError()).toBeNull();
    expect(comp.l1Reason()).toBe('');
    expect(comp.actionWarning()).toContain('reload boom');
    expect((fixture.nativeElement as HTMLElement).querySelector('.cr-level--1')).not.toBeNull();
  });

  it('warns when other impacted prints stay visualsStale on saveLevel1 and when alsoApplyTo common refresh fails', async () => {
    fetchSourceArt.mockImplementation(async () => ({ blob: new Blob(['webp'], { type: 'image/webp' }), colorSpace: null }));
    const fam = makeFamily();
    const prC = makePrint({ id: 100, reference: 'ALT_CORE_B_AX_04_C', rarityReference: 'C' });
    const prR = makePrint({ id: 101, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R' });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [prC, prR],
      statuses: {},
      uniqueCount: 0,
    });
    getCard.mockImplementation(async (ref) => makeDetail(ref === prR.reference ? prR : prC, fam));

    const fixture = TestBed.createComponent(CardForge);
    fixture.componentRef.setInput('familyId', fam.id);
    fixture.componentRef.setInput('initialPrintRef', prR.reference);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      setL1Name: (loc: 'en_US', val: string) => void;
      onToggleSibling: (ev: { key: string; checked: boolean }) => void;
      actionWarning: () => string | null;
      saveLevel1: () => Promise<void>;
      saveLevel2: () => Promise<void>;
    };

    comp.setL1Name('en_US', 'Multi Print Update');
    await comp.saveLevel1();
    expect(comp.actionWarning()).toContain('1');
    expect(comp.actionWarning()).toContain('visuel');

    // alsoApplyTo triggers common baseline refresh; simulate failure
    comp.onToggleSibling({ key: 'AX:C', checked: true });
    getCard.mockImplementation(async (ref) => {
      if (ref === prC.reference) throw new Error('common offline');
      return makeDetail(prR, fam);
    });
    await comp.saveLevel2();
    expect(comp.actionWarning()).toContain('common offline');
  });

  it('revokes object URL on reprint selection and restores active print artConfig when clearing reprint', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:custom-local');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);

    const fam = makeFamily();
    const orig = makePrint({
      id: 1,
      reference: 'ALT_CORE_B_AX_04_C',
      artConfig: { zoom: 160, x: 25, y: 75, flipX: true },
    });
    const active = makePrint({
      id: 2,
      reference: 'ALT_CORE_A_AX_04_C',
      productReference: 'A',
      artConfig: { zoom: 120, x: 40, y: 60, flipX: false },
    });
    getFamily.mockResolvedValue({ family: fam, prints: [active, orig], statuses: {}, uniqueCount: 0 });
    getCard.mockResolvedValue(makeDetail(active, fam));

    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l3ArtConfig: () => { zoom: number; x: number; y: number; flipX: boolean };
      onArtFileSelected: (ev: Event) => void;
      onReprintChange: (ref: string) => void;
    };

    comp.onArtFileSelected({ target: { files: [new File(['a'], 'a.png', { type: 'image/png' })] } } as unknown as Event);
    expect(revokeSpy).toHaveBeenCalledTimes(0);

    comp.onReprintChange(orig.reference);
    expect(revokeSpy).toHaveBeenCalledWith('blob:custom-local');
    expect(comp.l3ArtConfig()).toEqual({ zoom: 160, x: 25, y: 75, flipX: true });

    comp.onReprintChange('');
    expect(comp.l3ArtConfig()).toEqual({ zoom: 120, x: 40, y: 60, flipX: false });
  });

  it('detects slot change in isLevel2Dirty and resets drawers and L2/L3 state when family has no prints', async () => {
    const fam = makeFamily();
    const pr = makePrint();
    const detail = makeDetail(pr, fam);
    detail.effects = [
      {
        slot: 'MAIN_EFFECT',
        displayIndex: 0,
        trigger: { id: 1, type: 'Trigger', keywordReference: null, text: { en_US: '{J}' } },
        condition: null,
        output: { id: 2, type: 'Output', keywordReference: null, text: { en_US: 'Draw.' } },
        reminders: [],
      },
    ];
    getCard.mockResolvedValue(detail);

    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      isLevel2Dirty: () => boolean;
      l2Lines: { set: (v: unknown[]) => void };
      showR2Picker: { (): boolean; set: (v: boolean) => void };
      showAltArtForm: { (): boolean; set: (v: boolean) => void };
      cardDetail: () => CardDetailResponse | null;
      l2MainCost: () => string;
      l3CollectorNum: () => string;
    };

    expect(comp.isLevel2Dirty()).toBe(false);
    comp.l2Lines.set([
      {
        uid: 99,
        slot: 'ECHO_EFFECT',
        trigger: { id: 1, type: 'Trigger', keywordReference: null, text: { en_US: '{J}' } },
        condition: null,
        output: { id: 2, type: 'Output', keywordReference: null, text: { en_US: 'Draw.' } },
        reminders: [],
        gold: {},
      },
    ]);
    expect(comp.isLevel2Dirty()).toBe(true);

    // Confirm discarding when loading a new family that has zero prints
    const confirm = TestBed.inject(ConfirmService);
    vi.spyOn(confirm, 'ask').mockResolvedValue(true);
    comp.showR2Picker.set(true);
    comp.showAltArtForm.set(true);
    getFamily.mockResolvedValue({ family: { ...fam, id: 99 }, prints: [], statuses: {}, uniqueCount: 0 });
    fixture.componentRef.setInput('familyId', 99);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(comp.showR2Picker()).toBe(false);
    expect(comp.showAltArtForm()).toBe(false);
    expect(comp.cardDetail()).toBeNull();
    expect(comp.l2MainCost()).toBe('');
    expect(comp.l3CollectorNum()).toBe('');
  });

  it('supports quickAddVariant, submitAltArt, and unsaved changes confirmation on selectPrint/back', async () => {
    const fam = makeFamily();
    const pr1 = makePrint({ reference: 'ALT_CORE_B_AX_04_C' });
    const pr2 = makePrint({ id: 201, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R' });
    getFamily.mockResolvedValue({ family: fam, prints: [pr1, pr2], statuses: {}, uniqueCount: 0 });
    getCard.mockImplementation(async (ref) => makeDetail(ref === pr2.reference ? pr2 : pr1, fam));

    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      activePrintRef: () => string | null;
      l2MainCost: { set: (v: string) => void };
      selectPrint: (ref: string) => Promise<void>;
      quickAddVariant: (seg: 'R1' | 'R2' | 'E', faction?: string) => Promise<void>;
      openAltArtDrawer: () => void;
      submitAltArt: () => Promise<void>;
      showAltArtForm: () => boolean;
      onBackToList: () => Promise<void>;
    };

    const confirm = TestBed.inject(ConfirmService);
    const askSpy = vi.spyOn(confirm, 'ask').mockResolvedValue(false);
    const backSpy = vi.fn();
    fixture.componentInstance.backToList.subscribe(backSpy);

    comp.l2MainCost.set('9');
    await comp.selectPrint(pr2.reference);
    expect(askSpy).toHaveBeenCalledTimes(1);
    expect(comp.activePrintRef()).toBe(pr1.reference);

    await comp.onBackToList();
    expect(askSpy).toHaveBeenCalledTimes(2);
    expect(backSpy).not.toHaveBeenCalled();

    // Accept discard -> quickAddVariant & submitAltArt succeed
    askSpy.mockResolvedValue(true);
    await comp.quickAddVariant('E');
    expect(createVariant).toHaveBeenCalledWith(
      fam.id,
      expect.objectContaining({ raritySegment: 'E', setReference: 'CORE', number: '04' }),
    );

    comp.openAltArtDrawer();
    expect(comp.showAltArtForm()).toBe(true);
    await comp.submitAltArt();
    expect(createAltArt).toHaveBeenCalledWith(
      expect.objectContaining({ sourceReference: expect.any(String), productReference: 'A' }),
    );
    expect(comp.showAltArtForm()).toBe(false);
  });

  it('retries default echo trigger lookup after transient failure', async () => {
    searchEffectFragments
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce({
        items: [
          {
            idGd: 192,
            type: 'Trigger',
            slot: 'ECHO_EFFECT',
            keywordReference: null,
            text: { en_US: '{D} :', fr_FR: '{D} :' },
          },
        ],
        total: 1,
        page: 1,
        pageSize: 1,
      });

    const fixture = await mountForge();
    const comp = fixture.componentInstance as unknown as {
      l2Lines: () => { uid: number; trigger: { id: number } | null }[];
      addL2Line: (slot: 'MAIN_EFFECT' | 'ECHO_EFFECT') => void;
      removeL2Line: (uid: number) => void;
    };

    comp.addL2Line('ECHO_EFFECT');
    await new Promise((r) => setTimeout(r, 0));
    expect(comp.l2Lines()[0].trigger).toBeNull();

    comp.removeL2Line(comp.l2Lines()[0].uid);
    comp.addL2Line('ECHO_EFFECT');
    await new Promise((r) => setTimeout(r, 0));
    expect(comp.l2Lines()[0].trigger?.id).toBe(192);
    expect(searchEffectFragments).toHaveBeenCalledTimes(2);
  });

  it('locks L1/L2/L3 editing for non-publishers on published cards while keeping draft variant creation enabled (A3)', async () => {
    const store = TestBed.inject(ReferentialStore);
    const ctx = store.context()!;
    store.context.set({
      ...ctx,
      sections: {
        ...ctx.sections,
        cards: { access: true, canEdit: true, canPublish: false },
      },
    });

    const fam = makeFamily();
    const pub = makePrint({ isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [pub],
      statuses: { [pub.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(pub, fam));

    const fixture = await mountForge();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).toContain('droit de publication est requis');
    expect(root.textContent).not.toContain('Lecture seule');
    expect(root.querySelector<HTMLInputElement>('#cr-l1-name')?.disabled).toBe(true);
    expect(root.querySelector<HTMLInputElement>('#cr-l2-mc')?.disabled).toBe(true);
    expect(root.querySelector<HTMLInputElement>('#cr-l3-colnum')?.disabled).toBe(true);
    expect(root.querySelectorAll('.cr-variant-bar .ac-button').length).toBeGreaterThan(0);

    const comp = fixture.componentInstance as unknown as {
      canEditLevel1: () => boolean;
      canEditLevel2: () => boolean;
      canEditLevel3: () => boolean;
      setL1Name: (loc: 'en_US', val: string) => void;
      l2MainCost: { set: (v: string) => void };
      l3CollectorNum: { set: (v: string) => void };
      saveLevel1: () => Promise<void>;
      saveLevel2: () => Promise<void>;
      saveLevel3: () => Promise<void>;
    };
    expect(comp.canEditLevel1()).toBe(false);
    expect(comp.canEditLevel2()).toBe(false);
    expect(comp.canEditLevel3()).toBe(false);

    comp.setL1Name('en_US', 'Blocked Name');
    comp.l2MainCost.set('9');
    comp.l3CollectorNum.set('999');
    await comp.saveLevel1();
    await comp.saveLevel2();
    await comp.saveLevel3();
    expect(patchFamily).not.toHaveBeenCalled();
    expect(updateVariant).not.toHaveBeenCalled();
    expect(patchPrint).not.toHaveBeenCalled();
  });

  it('allows non-publishers to edit draft prints in a mixed family while locking L1 and public sibling checkboxes (A3)', async () => {
    const store = TestBed.inject(ReferentialStore);
    const ctx = store.context()!;
    store.context.set({
      ...ctx,
      sections: {
        ...ctx.sections,
        cards: { access: true, canEdit: true, canPublish: false },
      },
    });

    const fam = makeFamily();
    const draftC = makePrint({ id: 100, reference: 'ALT_CORE_B_AX_04_C', rarityReference: 'C', isPublic: false });
    const pubR1 = makePrint({ id: 101, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R', isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [draftC, pubR1],
      statuses: {},
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(draftC, fam));

    const fixture = TestBed.createComponent(CardForge);
    fixture.componentRef.setInput('familyId', fam.id);
    fixture.componentRef.setInput('initialPrintRef', draftC.reference);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector<HTMLInputElement>('#cr-l1-name')?.disabled).toBe(true);
    expect(root.querySelector<HTMLInputElement>('#cr-l2-mc')?.disabled).toBe(false);
    expect(root.querySelector<HTMLInputElement>('#cr-l3-colnum')?.disabled).toBe(false);
    const siblingCheckbox = root.querySelector<HTMLInputElement>('.cr-level--2 .ac-check input[type="checkbox"]');
    expect(siblingCheckbox).not.toBeNull();
    expect(siblingCheckbox!.disabled).toBe(true);
  });

  it('allows non-publishers to edit L1/L2/L3 on an all-draft family without publish lock notice (A3)', async () => {
    const store = TestBed.inject(ReferentialStore);
    const ctx = store.context()!;
    store.context.set({
      ...ctx,
      sections: {
        ...ctx.sections,
        cards: { access: true, canEdit: true, canPublish: false },
      },
    });

    const fixture = await mountForge();
    const root: HTMLElement = fixture.nativeElement;
    expect(root.textContent).not.toContain('droit de publication est requis');
    expect(root.querySelector<HTMLInputElement>('#cr-l1-name')?.disabled).toBe(false);
    expect(root.querySelector<HTMLInputElement>('#cr-l2-mc')?.disabled).toBe(false);
    expect(root.querySelector<HTMLInputElement>('#cr-l3-colnum')?.disabled).toBe(false);
  });

  describe('gold text of a Rare', () => {
    const RARE = 'ALT_CORE_B_AX_04_R1';
    const fragment = (id: number, fr: string, en: string) => ({
      id,
      type: 'Output' as const,
      keywordReference: null,
      text: { fr_FR: fr, en_US: en },
    });
    const line = (output: ReturnType<typeof fragment>, gold: Record<string, string> | null = null) => ({
      slot: 'MAIN_EFFECT' as const,
      displayIndex: 0,
      trigger: null,
      condition: null,
      output,
      reminders: null,
      gold,
    });

    async function mountRare(gold: Record<string, string> | null = null) {
      const common = makePrint();
      const rare = makePrint({ id: 101, reference: RARE, rarityReference: 'R' });
      getFamily.mockResolvedValue({ family: makeFamily(), prints: [rare, common], statuses: {}, uniqueCount: 0 });
      getCard.mockImplementation(async (ref) =>
        ref === RARE
          ? { ...makeDetail(rare), effects: [line(fragment(2, 'Piochez deux cartes.', 'Draw two cards.'), gold)] }
          : { ...makeDetail(common), effects: [line(fragment(1, 'Piochez une carte.', 'Draw a card.'))] },
      );
      fetchSourceArt.mockResolvedValue({ blob: new Blob(['webp'], { type: 'image/webp' }), colorSpace: null });
      const fixture = await mountForge();
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const words = () => [...root.querySelectorAll<HTMLButtonElement>('.cr-gold-token')];
      const click = (text: string, shiftKey = false) => {
        words()
          .find((b) => b.textContent === text)!
          .dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey }));
        fixture.detectChanges();
      };
      return {
        fixture,
        root,
        click,
        goldWords: () => words().filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent),
        comp: fixture.componentInstance as unknown as {
          isLevel2Dirty: () => boolean;
          previewLang: { set: (v: 'fr' | 'en') => void };
          previewInput: () => { goldText?: Record<string, string> | null };
          l2Lines: () => { uid: number }[];
          l2MainCost: { set: (v: string) => void };
          setL2Fragment: (uid: number, part: 'output', val: unknown) => void;
          saveLevel2: () => Promise<void>;
        },
      };
    }

    it('starts from the automatic zones, marks words by hand and saves them without an erratum', async () => {
      const { comp, root, click, goldWords } = await mountRare();
      const automatic = goldWords();
      expect(automatic).toContain('deux');
      expect(automatic).not.toContain('Piochez');
      expect(comp.isLevel2Dirty()).toBe(false);

      for (const word of automatic) click(word!);
      click('Piochez');
      click('deux', true);
      expect(goldWords()).toEqual(['Piochez', 'deux']);
      expect(comp.isLevel2Dirty()).toBe(true);
      expect(comp.previewInput().goldText).toEqual({ fr_FR: '#Piochez deux# cartes.' });
      expect(root.querySelector('.cr-line-gold')?.textContent).toContain('choisi à la main');

      await comp.saveLevel2();
      const [, , body] = updateVariant.mock.calls[0];
      expect(body.lines![0].gold).toEqual({ fr_FR: '#Piochez deux# cartes.' });
      expect(body.category).toBe('form');
      expect(body.errataMode).toBe('auto');
    });

    it('goes back to automatic, one language at a time', async () => {
      const { fixture, comp, root, goldWords } = await mountRare({
        fr_FR: 'Piochez deux #cartes.#',
        en_US: 'Draw two cards.',
      });
      expect(goldWords()).toEqual(['cartes', '.']);

      comp.previewLang.set('en');
      fixture.detectChanges();
      expect(goldWords()).toEqual([]);

      root.querySelector<HTMLButtonElement>('.cr-line-gold .ac-button')!.click();
      fixture.detectChanges();
      expect(goldWords()).toContain('two');
      expect(comp.previewInput().goldText).toEqual({ fr_FR: 'Piochez deux #cartes.#' });
      expect(comp.isLevel2Dirty()).toBe(true);
    });

    it('drops the zones of a line whose text changes, and keeps the category of a gameplay change', async () => {
      const { fixture, comp, goldWords } = await mountRare({ fr_FR: '#Piochez# deux cartes.' });
      expect(goldWords()).toEqual(['Piochez']);

      comp.setL2Fragment(comp.l2Lines()[0].uid, 'output', fragment(3, 'Piochez trois cartes.', 'Draw three cards.'));
      fixture.detectChanges();
      expect(goldWords()).toContain('trois');
      expect(goldWords()).not.toContain('Piochez');

      await comp.saveLevel2();
      const [, , body] = updateVariant.mock.calls[0];
      expect(body.lines![0]).not.toHaveProperty('gold');
      expect(body.category).toBe('correction');
    });

    it('sends saved zones to the printed visuals', async () => {
      const { comp } = await mountRare({ fr_FR: '#Piochez# deux cartes.' });
      comp.l2MainCost.set('5');
      await comp.saveLevel2();
      expect(exportAllLocales.mock.calls[0][0].goldText).toEqual({ fr_FR: '#Piochez# deux cartes.' });
    });

    it('is not offered on a Common', async () => {
      getCard.mockResolvedValue({ ...makeDetail(), effects: [line(fragment(1, 'Piochez une carte.', 'Draw a card.'))] });
      const fixture = await mountForge();
      expect((fixture.nativeElement as HTMLElement).querySelector('.cr-line-gold')).toBeNull();
    });
  });

  describe('deletion', () => {
    const rare = makePrint({ id: 101, reference: 'ALT_CORE_B_AX_04_R1', rarityReference: 'R' });
    const result = { entityType: 'print', entityKey: '', dryRun: true, prints: [rare.reference], hasPublicPrints: false, batchId: null };

    function withPrints(prints: CardPrint[], uniqueCount = 0): void {
      getFamily.mockResolvedValue({ family: makeFamily(), prints, statuses: {}, uniqueCount });
      getCard.mockImplementation((ref) => Promise.resolve(makeDetail(prints.find((p) => p.reference === ref) ?? prints[0])));
    }

    const button = (root: HTMLElement, label: string) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(label));

    async function click(fixture: Awaited<ReturnType<typeof mountForge>>, label: string): Promise<void> {
      button(fixture.nativeElement, label)!.click();
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
    }

    beforeEach(() => {
      vi.spyOn(TestBed.inject(ConfirmService), 'ask').mockResolvedValue(true);
      deleteEntity.mockResolvedValue(result);
    });

    it('deletes the active print and shows another one', async () => {
      withPrints([makePrint(), rare]);
      const fixture = await mountForge();
      await click(fixture, 'R1');
      withPrints([makePrint()]);
      const stale = vi.fn();
      fixture.componentInstance.staleChanged.subscribe(stale);

      await click(fixture, 'Supprimer cette édition');

      expect(deleteEntity).toHaveBeenLastCalledWith('prints', rare.reference, { reason: null });
      expect(stale).toHaveBeenCalled();
      const chips = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.cr-variant-bar .ac-chip')];
      expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['true']);
      // The last print only goes with its card.
      expect(button(fixture.nativeElement, 'Supprimer cette édition')).toBeUndefined();
    });

    it('deletes the whole card and goes back to the search', async () => {
      const fixture = await mountForge();
      const back = vi.fn();
      fixture.componentInstance.backToList.subscribe(back);
      await click(fixture, 'Supprimer la carte');
      expect(deleteEntity).toHaveBeenLastCalledWith('families', 42, { reason: null });
      expect(back).toHaveBeenCalledTimes(1);
    });

    it('stays on the card and says why when it cannot go', async () => {
      deleteEntity.mockRejectedValue(new ApiError(409, 'detail', 'released'));
      const fixture = await mountForge();
      const back = vi.fn();
      fixture.componentInstance.backToList.subscribe(back);
      await click(fixture, 'Supprimer la carte');
      expect((fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent).toContain('release CardsData');
      expect(back).not.toHaveBeenCalled();
    });

    it('offers it only with the delete right, the publishing right for a public card, and no unique', async () => {
      const store = TestBed.inject(ReferentialStore);
      const setRights = (canDelete: boolean, canPublish: boolean) =>
        store.context.update((c) => ({ ...c!, sections: { ...c!.sections, cards: { access: true, canEdit: true, canPublish, canDelete } } }));
      const offered = async () => {
        const root: HTMLElement = (await mountForge()).nativeElement;
        return [!!button(root, 'Supprimer cette édition'), !!button(root, 'Supprimer la carte')];
      };
      withPrints([makePrint({ isPublic: true }), rare]);
      expect(await offered()).toEqual([true, true]);
      setRights(true, false);
      expect(await offered()).toEqual([false, false]);
      setRights(false, true);
      expect(await offered()).toEqual([false, false]);
      setRights(true, true);
      withPrints([makePrint(), rare], 3);
      expect(await offered()).toEqual([true, false]);
    });
  });
});
