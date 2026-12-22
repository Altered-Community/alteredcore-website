import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import { CardRendererService, DEFAULT_ART_CONFIG } from '../../../core/card-renderer.service';
import type {
  AdminContext,
  CardDetailResponse,
  CardFamily,
  CardPrint,
  FamilyDetailResponse,
  HistoryActionGroupDto,
} from '../../../core/models';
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
  const searchEffectFragments = vi.fn<CardApiService['searchEffectFragments']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const exportAllLocales = vi.fn<CardRendererService['exportAllLocales']>();
  const buildUploadFormData = vi.fn<CardRendererService['buildUploadFormData']>();

  beforeEach(() => {
    getFamily.mockReset();
    getCard.mockReset();
    patchFamily.mockReset();
    updateVariant.mockReset();
    patchPrint.mockReset();
    uploadPrintImages.mockReset();
    searchEffectFragments.mockReset();
    getHistory.mockReset();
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
            searchEffectFragments,
            getHistory,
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

  it('auto-prefills default ECHO_EFFECT trigger, blocks echo lines without an echo trigger, and sends slot on save', async () => {
    const fixture = await mountForge();
    const toast = TestBed.inject(ToastService);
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

    // Clearing the Echo trigger blocks saving with a danger toast.
    comp.setL2Fragment(added.uid, 'trigger', null);
    await comp.saveLevel2();
    expect(updateVariant).not.toHaveBeenCalled();
    expect(toast.current()?.tone).toBe('danger');
    expect(toast.current()?.text).toContain('déclencheur Écho');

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

  it('shows the draft search visibility hint only when the active print is not public', async () => {
    const draftFixture = await mountForge();
    draftFixture.detectChanges();
    expect(draftFixture.nativeElement.textContent).toContain('n’apparaîtra pas dans la recherche publique');
    draftFixture.destroy();

    const fam = makeFamily();
    const pub = makePrint({ isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [pub],
      statuses: { [pub.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(pub, fam));

    const pubFixture = await mountForge();
    pubFixture.detectChanges();
    expect(pubFixture.nativeElement.textContent).not.toContain('n’apparaîtra pas dans la recherche publique');
  });

  it('shows Draft indicators on variant chip, preview badge, history button, and hint when isPublic false -> true is still pending release', async () => {
    const fam = makeFamily();
    const releasedPub = makePrint({ id: 100, reference: 'ALT_CORE_B_AX_04_C', isPublic: true });
    const pendingPub = makePrint({ id: 101, reference: 'ALT_CORE_B_AX_04_E', rarityReference: 'E', isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [releasedPub, pendingPub],
      statuses: {
        [releasedPub.reference]: { banned: false, suspended: false, errated: false, serialized: false },
        [pendingPub.reference]: { banned: false, suspended: false, errated: false, serialized: false },
      },
      uniqueCount: 0,
    });
    getCard.mockImplementation(async (ref) => makeDetail(ref === pendingPub.reference ? pendingPub : releasedPub, fam));
    const draftGroup: HistoryActionGroupDto = {
      actionId: 'change:99625',
      batchId: null,
      primaryChangeId: 99625,
      createdAt: '2026-12-19T09:36:00Z',
      actor: 'alice',
      actorId: 'u1',
      reason: null,
      category: 'form',
      releaseId: null,
      releaseVersion: null,
      domain: 'cards',
      cardLevel: 3,
      owningDomains: ['cards'],
      isDraft: true,
      isReverted: false,
      isRevertAction: false,
      reversible: true,
      revertDisabledReason: null,
      cardFamilyId: fam.id,
      cardFamilyName: fam.name,
      printReference: pendingPub.reference,
      targetLabel: pendingPub.reference,
      summary: 'isPublic',
      changeCount: 1,
      changes: [
        {
          id: 99625,
          createdAt: '2026-12-19T09:36:00Z',
          actor: 'alice',
          actorId: 'u1',
          reason: null,
          entityType: 'print',
          entityKey: pendingPub.reference,
          operation: 'update',
          category: 'form',
          batchId: null,
          revertedChangeId: null,
          revertedByChangeId: null,
          isReverted: false,
          releaseId: null,
          releaseVersion: null,
          domain: 'cards',
          cardLevel: 3,
          owningDomain: 'cards',
          reversible: true,
          revertDisabledReason: null,
          cardFamilyId: fam.id,
          cardFamilyName: fam.name,
          printReference: pendingPub.reference,
          targetLabel: pendingPub.reference,
          summary: 'isPublic',
          diffs: [{ field: 'isPublic', before: 'False', after: 'True', isTechnical: false }],
          before: null,
          after: null,
        },
      ],
    };
    getHistory.mockResolvedValue({
      total: 1,
      page: 1,
      pageSize: 100,
      draftCount: 1,
      items: [draftGroup],
    });

    const fixture = TestBed.createComponent(CardForge);
    fixture.componentRef.setInput('familyId', fam.id);
    fixture.componentRef.setInput('initialPrintRef', pendingPub.reference);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      previewStatusLabel: () => string;
      previewStatusTone: () => 'green' | 'orange' | 'neutral';
      familyDraftCount: () => number;
    };
    const root: HTMLElement = fixture.nativeElement;
    const chips = Array.from(root.querySelectorAll('.cr-variant-bar .ac-chip'));
    expect(chips).toHaveLength(2);
    expect(chips[0].textContent).not.toContain('Draft');
    expect(chips[0].textContent).not.toContain('Brouillon');
    expect(chips[1].textContent).toContain('Draft');
    expect(comp.previewStatusLabel()).toBe('Draft · À publier');
    expect(comp.previewStatusTone()).toBe('orange');
    expect(comp.familyDraftCount()).toBe(1);
    expect(root.textContent).toContain('En attente de release (Draft)');
  });

  it('distinguishes already-published prints with non-visibility drafts from pending first publication', async () => {
    const fam = makeFamily();
    const pub = makePrint({ isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [pub],
      statuses: { [pub.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(pub, fam));
    getHistory.mockResolvedValue({
      total: 2,
      page: 1,
      pageSize: 100,
      draftCount: 2,
      items: [
        {
          actionId: 'change:202',
          batchId: null,
          primaryChangeId: 202,
          createdAt: '2026-12-19T09:40:00Z',
          actor: 'alice',
          actorId: 'u1',
          reason: null,
          category: 'form',
          releaseId: null,
          releaseVersion: null,
          domain: 'cards',
          cardLevel: 3,
          owningDomains: ['cards'],
          isDraft: true,
          isReverted: false,
          isRevertAction: false,
          reversible: true,
          revertDisabledReason: null,
          cardFamilyId: fam.id,
          cardFamilyName: fam.name,
          printReference: pub.reference,
          targetLabel: pub.reference,
          summary: 'isPublic',
          changeCount: 1,
          changes: [
            {
              id: 202,
              createdAt: '2026-12-19T09:40:00Z',
              actor: 'alice',
              actorId: 'u1',
              reason: null,
              entityType: 'print',
              entityKey: pub.reference,
              operation: 'update',
              category: 'form',
              batchId: null,
              revertedChangeId: null,
              revertedByChangeId: null,
              isReverted: false,
              releaseId: null,
              releaseVersion: null,
              domain: 'cards',
              cardLevel: 3,
              owningDomain: 'cards',
              reversible: true,
              revertDisabledReason: null,
              cardFamilyId: fam.id,
              cardFamilyName: fam.name,
              printReference: pub.reference,
              targetLabel: pub.reference,
              summary: 'isPublic',
              diffs: [{ field: 'isPublic', before: 'false', after: 'true', isTechnical: false }],
              before: null,
              after: null,
            },
          ],
        },
        {
          actionId: 'change:201',
          batchId: null,
          primaryChangeId: 201,
          createdAt: '2026-12-19T09:35:00Z',
          actor: 'alice',
          actorId: 'u1',
          reason: null,
          category: 'form',
          releaseId: null,
          releaseVersion: null,
          domain: 'cards',
          cardLevel: 3,
          owningDomains: ['cards'],
          isDraft: true,
          isReverted: false,
          isRevertAction: false,
          reversible: true,
          revertDisabledReason: null,
          cardFamilyId: fam.id,
          cardFamilyName: fam.name,
          printReference: pub.reference,
          targetLabel: pub.reference,
          summary: 'isPublic',
          changeCount: 1,
          changes: [
            {
              id: 201,
              createdAt: '2026-12-19T09:35:00Z',
              actor: 'alice',
              actorId: 'u1',
              reason: null,
              entityType: 'print',
              entityKey: pub.reference,
              operation: 'update',
              category: 'form',
              batchId: null,
              revertedChangeId: null,
              revertedByChangeId: null,
              isReverted: false,
              releaseId: null,
              releaseVersion: null,
              domain: 'cards',
              cardLevel: 3,
              owningDomain: 'cards',
              reversible: true,
              revertDisabledReason: null,
              cardFamilyId: fam.id,
              cardFamilyName: fam.name,
              printReference: pub.reference,
              targetLabel: pub.reference,
              summary: 'isPublic',
              diffs: [{ field: 'isPublic', before: 'true', after: 'false', isTechnical: false }],
              before: null,
              after: null,
            },
          ],
        },
      ],
    });

    const fixture = await mountForge();
    fixture.detectChanges();
    const comp = fixture.componentInstance as unknown as {
      previewStatusLabel: () => string;
      previewStatusTone: () => 'green' | 'orange' | 'neutral';
    };
    // Earliest draft isPublic.before was 'true' -> already published before; only has draft edits.
    expect(comp.previewStatusLabel()).toBe('Publiée · Draft');
    expect(comp.previewStatusTone()).toBe('orange');
    expect(fixture.nativeElement.textContent).not.toContain('En attente de release (Draft)');
    expect(fixture.nativeElement.querySelector('.cr-variant-bar .ac-chip')?.textContent).toContain('Draft');
  });

  it('ignores revert actions for pending publish and skips reverted/released sibling changes in a batch', async () => {
    const fam = makeFamily();
    const pub = makePrint({ id: 100, reference: 'ALT_CORE_B_AX_04_C', isPublic: true });
    getFamily.mockResolvedValue({
      family: fam,
      prints: [pub],
      statuses: { [pub.reference]: { banned: false, suspended: false, errated: false, serialized: false } },
      uniqueCount: 0,
    });
    getCard.mockResolvedValue(makeDetail(pub, fam));
    getHistory.mockResolvedValue({
      total: 2,
      page: 1,
      pageSize: 100,
      draftCount: 2,
      items: [
        {
          actionId: 'change:302',
          batchId: null,
          primaryChangeId: 302,
          createdAt: '2026-12-19T09:42:00Z',
          actor: 'alice',
          actorId: 'u1',
          reason: null,
          category: 'form',
          releaseId: null,
          releaseVersion: null,
          domain: 'cards',
          cardLevel: 3,
          owningDomains: ['cards'],
          isDraft: true,
          isReverted: false,
          isRevertAction: true,
          reversible: true,
          revertDisabledReason: null,
          cardFamilyId: fam.id,
          cardFamilyName: fam.name,
          printReference: pub.reference,
          targetLabel: pub.reference,
          summary: 'isPublic revert',
          changeCount: 1,
          changes: [
            {
              id: 302,
              createdAt: '2026-12-19T09:42:00Z',
              actor: 'alice',
              actorId: 'u1',
              reason: null,
              entityType: 'print',
              entityKey: pub.reference,
              operation: 'update',
              category: 'form',
              batchId: null,
              revertedChangeId: 301,
              revertedByChangeId: null,
              isReverted: false,
              releaseId: null,
              releaseVersion: null,
              domain: 'cards',
              cardLevel: 3,
              owningDomain: 'cards',
              reversible: true,
              revertDisabledReason: null,
              cardFamilyId: fam.id,
              cardFamilyName: fam.name,
              printReference: pub.reference,
              targetLabel: pub.reference,
              summary: 'isPublic revert',
              diffs: [{ field: 'isPublic', before: 'false', after: 'true', isTechnical: false }],
              before: null,
              after: null,
            },
          ],
        },
        {
          actionId: 'batch:b-mixed',
          batchId: 'b-mixed',
          primaryChangeId: 303,
          createdAt: '2026-12-19T09:43:00Z',
          actor: 'alice',
          actorId: 'u1',
          reason: null,
          category: 'form',
          releaseId: null,
          releaseVersion: null,
          domain: 'cards',
          cardLevel: 3,
          owningDomains: ['cards'],
          isDraft: true,
          isReverted: false,
          isRevertAction: false,
          reversible: true,
          revertDisabledReason: null,
          cardFamilyId: fam.id,
          cardFamilyName: fam.name,
          printReference: pub.reference,
          targetLabel: pub.reference,
          summary: 'mixed batch',
          changeCount: 2,
          changes: [
            {
              id: 303,
              createdAt: '2026-12-19T09:43:00Z',
              actor: 'alice',
              actorId: 'u1',
              reason: null,
              entityType: 'print',
              entityKey: pub.reference,
              operation: 'create',
              category: 'form',
              batchId: 'b-mixed',
              revertedChangeId: null,
              revertedByChangeId: 305,
              isReverted: true,
              releaseId: null,
              releaseVersion: null,
              domain: 'cards',
              cardLevel: 3,
              owningDomain: 'cards',
              reversible: false,
              revertDisabledReason: null,
              cardFamilyId: fam.id,
              cardFamilyName: fam.name,
              printReference: pub.reference,
              targetLabel: pub.reference,
              summary: 'reverted create',
              diffs: [],
              before: null,
              after: null,
            },
            {
              id: 304,
              createdAt: '2026-12-19T09:43:01Z',
              actor: 'alice',
              actorId: 'u1',
              reason: null,
              entityType: 'print',
              entityKey: pub.reference,
              operation: 'update',
              category: 'form',
              batchId: 'b-mixed',
              revertedChangeId: null,
              revertedByChangeId: null,
              isReverted: false,
              releaseId: 12,
              releaseVersion: 12,
              domain: 'cards',
              cardLevel: 3,
              owningDomain: 'cards',
              reversible: false,
              revertDisabledReason: null,
              cardFamilyId: fam.id,
              cardFamilyName: fam.name,
              printReference: pub.reference,
              targetLabel: pub.reference,
              summary: 'released isPublic',
              diffs: [{ field: 'isPublic', before: 'false', after: 'true', isTechnical: false }],
              before: null,
              after: null,
            },
          ],
        },
      ],
    });

    const fixture = await mountForge();
    fixture.detectChanges();
    const comp = fixture.componentInstance as unknown as {
      previewStatusLabel: () => string;
      previewStatusTone: () => 'green' | 'orange' | 'neutral';
    };
    expect(comp.previewStatusLabel()).toBe('Publiée · Draft');
    expect(comp.previewStatusTone()).toBe('orange');
    expect(fixture.nativeElement.textContent).not.toContain('En attente de release (Draft)');
    expect(fixture.nativeElement.querySelector('.cr-variant-bar .ac-chip')?.textContent).toContain('Draft');
  });
});
