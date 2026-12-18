import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, HistoryActionGroupDto, RevertOutcomeDto } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE, EMBED_MOUNT } from '../../../embed/host';
import { ChangeDetail } from './change-detail';

function makeBatch(id: number, overrides: Partial<HistoryActionGroupDto> = {}): HistoryActionGroupDto {
  return {
    actionId: `change:${id}`,
    batchId: null,
    primaryChangeId: id,
    createdAt: '2026-12-18T12:00:00Z',
    actor: 'alice',
    actorId: 'u1',
    reason: `Edit ${id}`,
    category: 'correction',
    releaseId: 1,
    releaseVersion: 1,
    domain: 'cards',
    cardLevel: 2,
    owningDomains: ['cards'],
    isDraft: false,
    isReverted: false,
    isRevertAction: false,
    reversible: true,
    revertDisabledReason: null,
    cardFamilyId: 302,
    cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' },
    printReference: 'ALT_CORE_B_AX_04_C',
    targetLabel: `Card #${id}`,
    summary: 'mainCost',
    changeCount: 1,
    errataImpact: null,
    changes: [
      {
        id,
        createdAt: '2026-12-18T12:00:00Z',
        actor: 'alice',
        actorId: 'u1',
        reason: `Edit ${id}`,
        entityType: 'print',
        entityKey: 'ALT_CORE_B_AX_04_C',
        operation: 'update',
        category: 'correction',
        batchId: null,
        revertedChangeId: null,
        revertedByChangeId: null,
        isReverted: false,
        releaseId: 1,
        releaseVersion: 1,
        domain: 'cards',
        cardLevel: 2,
        owningDomain: 'cards',
        reversible: true,
        revertDisabledReason: null,
        cardFamilyId: 302,
        cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' },
        printReference: 'ALT_CORE_B_AX_04_C',
        targetLabel: `Card #${id}`,
        summary: 'mainCost',
        errataImpact: null,
        diffs: [{ field: 'mainCost', before: '2', after: '3', isTechnical: false }],
        before: null,
        after: null,
      },
    ],
    ...overrides,
  };
}

function makeOutcome(overrides: Partial<RevertOutcomeDto> = {}): RevertOutcomeDto {
  return {
    ok: true,
    statusCode: 200,
    mode: 'create_revert_draft',
    dryRun: true,
    revertedChangeIds: [1],
    createdChangeIds: [],
    createdBatchId: null,
    owningDomains: ['cards'],
    requiresPublishPerm: false,
    errataRestored: { nonUniqueCount: 0, uniqueCount: 0 },
    visualsMarkedStale: 0,
    ...overrides,
  };
}

describe('ChangeDetail', () => {
  const revertHistory = vi.fn<CardApiService['revertHistory']>();
  const getHistoryChange = vi.fn<CardApiService['getHistoryChange']>();
  const getHistoryBatch = vi.fn<CardApiService['getHistoryBatch']>();
  const getCard = vi.fn<CardApiService['getCard']>();
  const sourceArtProxyUrl = vi.fn<CardApiService['sourceArtProxyUrl']>((ref: string) => `/api/source-art?reference=${ref}`);

  beforeEach(() => {
    revertHistory.mockReset();
    getHistoryChange.mockReset();
    getHistoryBatch.mockReset();
    getCard.mockReset();
    sourceArtProxyUrl.mockClear();

    TestBed.configureTestingModule({
      imports: [ChangeDetail],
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
              slug: 'cardref-history',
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
          useValue: { revertHistory, getHistoryChange, getHistoryBatch, getCard, sourceArtProxyUrl },
        },
      ],
    });

    const store = TestBed.inject(ReferentialStore);
    store.context.set({
      configured: true,
      lang: 'fr',
      actor: 'alice',
      actorId: 'u1',
      cdnUrl: '',
      communityCdnUrl: '',
      csrf: 'tok',
      sections: {
        cards: { access: true, canEdit: true, canPublish: true },
        effects: { access: true, canEdit: true, canPublish: false },
        catalog: { access: true, canEdit: true, canPublish: false },
        lore: { access: true, canEdit: true },
        rulings: { access: true, canEdit: true },
        history: { access: true, canEdit: true },
        releases: { access: true, canEdit: true },
        index: { access: true, canEdit: true },
        formats: { access: true, canEdit: true },
        banlists: { access: true, canEdit: true },
      },
    } as AdminContext);
  });

  it('generates distinct revert reason input ids across simultaneous instances', async () => {
    revertHistory.mockResolvedValue(makeOutcome());
    const f1 = TestBed.createComponent(ChangeDetail);
    const f2 = TestBed.createComponent(ChangeDetail);
    f1.componentRef.setInput('batch', makeBatch(10));
    f2.componentRef.setInput('batch', makeBatch(20));
    f1.detectChanges();
    f2.detectChanges();

    const btn1 = f1.nativeElement.querySelector('.cr-detail__header button.ac-button') as HTMLButtonElement;
    const btn2 = f2.nativeElement.querySelector('.cr-detail__header button.ac-button') as HTMLButtonElement;
    btn1.click();
    btn2.click();
    await Promise.resolve();
    f1.detectChanges();
    f2.detectChanges();

    const id1 = (f1.nativeElement.querySelector('.cr-revert-panel input.ac-input') as HTMLInputElement | null)?.id;
    const id2 = (f2.nativeElement.querySelector('.cr-revert-panel input.ac-input') as HTMLInputElement | null)?.id;
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id1).not.toBe(id2);
  });

  it('ignores stale dryRun responses after cancelRevertPanel and resets state when batch changes', async () => {
    let resolveFirst!: (val: RevertOutcomeDto) => void;
    revertHistory.mockImplementationOnce(
      () => new Promise<RevertOutcomeDto>((resolve) => {
        resolveFirst = resolve;
      }),
    );

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput('batch', makeBatch(100));
    fixture.detectChanges();

    const startBtn = fixture.nativeElement.querySelector('.cr-detail__header button.ac-button') as HTMLButtonElement;
    startBtn.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cr-revert-panel')).not.toBeNull();

    // Close panel before the pending dryRun resolves
    const closeBtn = fixture.nativeElement.querySelector('.cr-revert-panel button.ac-icon-button') as HTMLButtonElement;
    closeBtn.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cr-revert-panel')).toBeNull();

    // Resolve stale response -> panel stays closed and does not resurrect
    resolveFirst(makeOutcome());
    await Promise.resolve();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cr-revert-panel')).toBeNull();

    // Re-open with a fallback unexpected error outcome (no conflict, no error string)
    revertHistory.mockResolvedValueOnce(makeOutcome({ ok: false, statusCode: 422, conflict: null, error: null }));
    startBtn.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cr-revert-panel .ac-notice--warning p')?.textContent).toContain('Impossible');

    // Change batch input in place -> panel and cached state reset cleanly
    fixture.componentRef.setInput('batch', makeBatch(200));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cr-revert-panel')).toBeNull();
  });

  it('lazily loads raw JSON on demand in compact mode', async () => {
    getHistoryChange.mockResolvedValue({
      change: { ...makeBatch(55).changes[0], before: '{"a":1}', after: '{"a":2}' },
      batch: { ...makeBatch(55), changes: [{ ...makeBatch(55).changes[0], before: '{"a":1}', after: '{"a":2}' }] },
      revertedTarget: null,
      revertedBy: [],
    });

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput('batch', makeBatch(55));
    fixture.componentRef.setInput('compact', true);
    fixture.detectChanges();

    const checkboxes = fixture.nativeElement.querySelectorAll('input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    expect(checkboxes).toHaveLength(3);
    checkboxes[1].checked = true;
    checkboxes[1].dispatchEvent(new Event('change'));
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(getHistoryChange).toHaveBeenCalledWith(55);
    const blocks = fixture.nativeElement.querySelectorAll('pre.cr-code-block');
    expect(blocks).toHaveLength(2);
    expect(blocks[0].textContent).toContain('"a": 1');
    expect(blocks[1].textContent).toContain('"a": 2');
  });

  it('sends expectedMode on confirmRevert and shows visualsMarkedStale, truncation notice, and missingDomains', async () => {
    revertHistory
      .mockResolvedValueOnce(makeOutcome({ ok: true, mode: 'discard_draft', visualsMarkedStale: 3 }))
      .mockResolvedValueOnce(makeOutcome({ ok: true, dryRun: false, mode: 'discard_draft', visualsMarkedStale: 3 }));

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput(
      'batch',
      makeBatch(77, { isDraft: true, releaseId: null, releaseVersion: null, changeCount: 150 }),
    );
    fixture.detectChanges();

    // Truncation notice shown because changeCount (150) > changes.length (1)
    expect(fixture.nativeElement.textContent).toContain('150');

    const startBtn = fixture.nativeElement.querySelector('.cr-detail__header button.ac-button') as HTMLButtonElement;
    startBtn.click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('.cr-revert-panel')?.textContent).toContain('3');

    const confirmBtn = fixture.nativeElement.querySelector('.cr-revert-panel button.ac-button') as HTMLButtonElement;
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(revertHistory).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: 'change',
        id: 77,
        dryRun: false,
        expectedMode: 'discard_draft',
        allowAsync: true,
      }),
    );

    // 403 missingDomains renders cleanly
    revertHistory.mockResolvedValueOnce(
      makeOutcome({
        ok: false,
        statusCode: 403,
        mode: 'forbidden',
        error: 'Insufficient permissions',
        missingDomains: ['catalog'],
      }),
    );
    const retryBtn = fixture.nativeElement.querySelector('.cr-detail__header button.ac-button') as HTMLButtonElement;
    retryBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.cr-revert-panel')?.textContent).toContain('Catalogue');
  });

  it('preserves earliest Before snapshot on multi-change print batches and does not leak live artist when artistId was null', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.referentialsLoaded.set(true);
    store.artists.set([{ id: 7, nickName: 'New Artist' }]);
    store.referentials.set({
      sets: [{ reference: 'CORE', name: { fr_FR: 'BTG', en_US: 'BTG' }, isBaseSet: true, origin: 'Official', organizationReference: 'EQUINOX', hasLogo: false, logoVersion: 0, logoExtension: null }],
      factions: [],
      rarities: [],
      cardTypes: [{ reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character' } }],
      cardSubTypes: [],
      products: [],
      organizations: [],
      keywords: [],
      reminders: [],
      fragmentReminders: [],
    });

    getCard.mockResolvedValue({
      kind: 'nonUnique',
      origin: 'Official',
      organization: 'EQUINOX',
      family: { id: 302, cardTypeReference: 'CHARACTER', name: { fr_FR: 'Kélon', en_US: 'Kelon' }, flavorText: {}, subTypes: [] },
      print: {
        id: 1,
        reference: 'ALT_CORE_B_AX_04_C',
        cardFamilyId: 302,
        setReference: 'CORE',
        factionReference: 'AX',
        rarityReference: 'C',
        productReference: 'B',
        artistId: 7,
        collectorNumberFormatted: 'BTG-010-C-EN',
        isPublic: true,
        isOwnerless: false,
        reprintOf: 'ALT_OLD_B_AX_04_C',
        mainCost: 4,
        recallCost: 2,
        forestPower: 1,
        mountainPower: 3,
        oceanPower: 3,
        reserve: null,
        permanent: null,
        hasCommunityImages: true,
        imageVersion: 1,
      },
      artist: { id: 7, nickName: 'New Artist' },
      mainEffect: { fr_FR: 'Effet' },
      echoEffect: {},
      effects: [],
      status: { banned: false, suspended: false, errated: false, serialized: false },
    });

    const batch = makeBatch(100, {
      actionId: 'batch:01950f00-1234-7000-8000-000000000099',
      batchId: '01950f00-1234-7000-8000-000000000099',
      changeCount: 2,
      changes: [
        {
          ...makeBatch(100).changes[0],
          id: 100,
          before: JSON.stringify({ mainCost: 2, artistId: null, reprintOf: null }),
          after: JSON.stringify({ mainCost: 4, artistId: 7, reprintOf: 'ALT_OLD_B_AX_04_C' }),
        },
        {
          ...makeBatch(101).changes[0],
          id: 101,
          before: JSON.stringify({ mainCost: 4, artistId: 7, reprintOf: 'ALT_OLD_B_AX_04_C', imageVersion: 0 }),
          after: JSON.stringify({ mainCost: 4, artistId: 7, reprintOf: 'ALT_OLD_B_AX_04_C', imageVersion: 1 }),
        },
      ],
    });

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput('batch', batch);
    fixture.detectChanges();

    const checkboxes = fixture.nativeElement.querySelectorAll('input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    checkboxes[2].checked = true;
    checkboxes[2].dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const pair = (fixture.componentInstance as unknown as {
      visualDiffPair: () => {
        before: { mainCost: number | null; artistName?: string };
        after: { mainCost: number | null; artistName?: string };
        beforeArtUrl: string | null;
        afterArtUrl: string | null;
      } | null;
    }).visualDiffPair();

    expect(pair).not.toBeNull();
    expect(pair!.before.mainCost).toBe(2);
    expect(pair!.after.mainCost).toBe(4);
    expect(pair!.before.artistName).toBe('');
    expect(pair!.after.artistName).toBe('New Artist');
    expect(pair!.beforeArtUrl).toContain('ALT_CORE_B_AX_04_C');
    expect(pair!.afterArtUrl).toContain('ALT_OLD_B_AX_04_C');
  });

  it('handles 202 asyncRevert response cleanly without crashing and falls back to detail.artist when missing from store', async () => {
    revertHistory
      .mockResolvedValueOnce(makeOutcome({ ok: true, mode: 'create_revert_draft' }))
      .mockResolvedValueOnce({ ok: true, asyncRevert: true, jobId: 42 } as unknown as RevertOutcomeDto);

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput('batch', makeBatch(88));
    fixture.detectChanges();

    const startBtn = fixture.nativeElement.querySelector('.cr-detail__header button.ac-button') as HTMLButtonElement;
    startBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const confirmBtn = fixture.nativeElement.querySelector('.cr-revert-panel button.ac-button') as HTMLButtonElement;
    confirmBtn.click();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(revertHistory).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'change', id: 88, allowAsync: true }));
    expect(fixture.nativeElement.querySelector('.cr-revert-panel')).toBeNull();

    // Verify visual diff uses detail.artist.nickName when store.artists() does not contain the artist id
    const store = TestBed.inject(ReferentialStore);
    store.referentialsLoaded.set(true);
    store.artists.set([]);
    store.referentials.set({
      sets: [{ reference: 'CORE', name: { fr_FR: 'BTG', en_US: 'BTG' }, isBaseSet: true, origin: 'Official', organizationReference: 'EQUINOX', hasLogo: false, logoVersion: 0, logoExtension: null }],
      factions: [],
      rarities: [],
      cardTypes: [{ reference: 'CHARACTER', name: { fr_FR: 'Personnage', en_US: 'Character' } }],
      cardSubTypes: [],
      products: [],
      organizations: [],
      keywords: [],
      reminders: [],
      fragmentReminders: [],
    });
    getCard.mockResolvedValue({
      kind: 'nonUnique',
      origin: 'Official',
      organization: 'EQUINOX',
      family: { id: 302, cardTypeReference: 'CHARACTER', name: { fr_FR: 'Kélon', en_US: 'Kelon' }, flavorText: {}, subTypes: [] },
      print: {
        id: 1,
        reference: 'ALT_CORE_B_AX_04_C',
        cardFamilyId: 302,
        setReference: 'CORE',
        factionReference: 'AX',
        rarityReference: 'C',
        productReference: 'B',
        artistId: 99,
        collectorNumberFormatted: 'BTG-010-C-EN',
        isPublic: true,
        isOwnerless: false,
        reprintOf: null,
        mainCost: 3,
        recallCost: 2,
        forestPower: 1,
        mountainPower: 3,
        oceanPower: 3,
        reserve: null,
        permanent: null,
        hasCommunityImages: false,
        imageVersion: 0,
      },
      artist: { id: 99, nickName: 'Fallback Nick' },
      mainEffect: {},
      echoEffect: {},
      effects: [],
      status: { banned: false, suspended: false, errated: false, serialized: false },
    });
    getHistoryChange.mockResolvedValue({
      change: { ...makeBatch(88).changes[0], before: JSON.stringify({ mainCost: 2, artistId: 99 }), after: JSON.stringify({ mainCost: 3, artistId: 99 }) },
      batch: { ...makeBatch(88), changes: [{ ...makeBatch(88).changes[0], before: JSON.stringify({ mainCost: 2, artistId: 99 }), after: JSON.stringify({ mainCost: 3, artistId: 99 }) }] },
      revertedTarget: null,
      revertedBy: [],
    });
    const checkboxes = fixture.nativeElement.querySelectorAll('input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    checkboxes[2].checked = true;
    checkboxes[2].dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    const pair = (fixture.componentInstance as unknown as {
      visualDiffPair: () => { after: { artistName?: string } } | null;
    }).visualDiffPair();
    expect(pair?.after.artistName).toBe('Fallback Nick');
  });
});
