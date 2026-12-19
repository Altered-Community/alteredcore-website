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
    visualsMarkedStale: 0,
    ...overrides,
  };
}

describe('ChangeDetail', () => {
  const revertHistory = vi.fn<CardApiService['revertHistory']>();
  const getHistoryChange = vi.fn<CardApiService['getHistoryChange']>();
  const getHistoryBatch = vi.fn<CardApiService['getHistoryBatch']>();

  beforeEach(() => {
    revertHistory.mockReset();
    getHistoryChange.mockReset();
    getHistoryBatch.mockReset();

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
          useValue: { revertHistory, getHistoryChange, getHistoryBatch },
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
    expect(checkboxes).toHaveLength(2);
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

  it('fetches batch endpoint for truncated batches on toggleRawJson and displays load errors', async () => {
    const batchId = '01950f00-1234-7000-8000-000000000099';
    getHistoryBatch.mockRejectedValueOnce(new Error('Raw JSON failed'));

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput(
      'batch',
      makeBatch(66, { batchId, changeCount: 150 }),
    );
    fixture.detectChanges();

    const checkboxes = fixture.nativeElement.querySelectorAll('input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    checkboxes[1].checked = true;
    checkboxes[1].dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(getHistoryBatch).toHaveBeenCalledWith(batchId);
    expect(getHistoryChange).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Raw JSON failed');
  });

  it('prevents concurrent startRevert calls while checkingRevert is active and renders conflict details on confirm', async () => {
    let resolveDryRun!: (val: RevertOutcomeDto) => void;
    revertHistory.mockImplementationOnce(() => new Promise((r) => { resolveDryRun = r; }));

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput('batch', makeBatch(120));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      startRevert: (kind: 'change' | 'batch', id: number | string, label: string) => Promise<void>;
    };
    const p1 = comp.startRevert('change', 120, 'Card #120');
    const p2 = comp.startRevert('change', 120, 'Card #120');
    expect(revertHistory).toHaveBeenCalledTimes(1);

    resolveDryRun(makeOutcome({ ok: true, mode: 'create_revert_draft' }));
    await Promise.all([p1, p2]);
    fixture.detectChanges();

    // Confirm triggers conflict (e.g., concurrent modification between dryRun and confirm)
    revertHistory.mockResolvedValueOnce(
      makeOutcome({
        ok: false,
        statusCode: 409,
        dryRun: false,
        conflict: {
          errorCode: 'field_conflict',
          message: 'Row changed concurrently',
          targetChangeId: 120,
          entityType: 'print',
          entityKey: 'ALT_CORE_B_AX_04_C',
          conflictingFields: ['mainCost'],
          blockingChanges: [],
          dependencies: [
            { entityType: 'print', entityKey: 'ALT_CORE_B_AX_04_C', detail: 'dep A' },
            { entityType: 'print', entityKey: 'ALT_CORE_B_AX_04_C', detail: 'dep B' },
          ],
        },
      }),
    );

    const form = fixture.nativeElement.querySelector('.cr-revert-panel form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const alertText = fixture.nativeElement.querySelector('.cr-revert-panel [role="alert"]')?.textContent ?? '';
    expect(alertText).toContain('Row changed concurrently');
    expect(alertText).toContain('dep A');
    expect(alertText).toContain('dep B');
  });

  it('supports single-row revert inside a multi-change batch', async () => {
    const base = makeBatch(300, {
      batchId: '01950f00-1234-7000-8000-000000000033',
      changeCount: 2,
      changes: [makeBatch(300).changes[0], makeBatch(301).changes[0]],
    });
    revertHistory.mockResolvedValueOnce(makeOutcome({ revertedChangeIds: [301] }));

    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput('batch', base);
    fixture.detectChanges();

    const lineBtns = [...fixture.nativeElement.querySelectorAll('.cr-change-card button')].filter(
      (b: HTMLButtonElement) => b.textContent?.includes('Annuler cette ligne'),
    ) as HTMLButtonElement[];
    expect(lineBtns).toHaveLength(2);
    lineBtns[1].click();
    await Promise.resolve();
    fixture.detectChanges();

    expect(revertHistory).toHaveBeenCalledWith({ kind: 'change', id: 301, dryRun: true });
    expect(fixture.nativeElement.querySelector('.cr-diff-table caption')).not.toBeNull();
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

    expect(revertHistory).toHaveBeenLastCalledWith({
      kind: 'change',
      id: 77,
      reason: null,
      dryRun: false,
      expectedMode: 'discard_draft',
    });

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

  it('distinguishes revert_unsupported from system_entry, shows accurate conflict headlines, and gates Open in editor link on cards.access', async () => {
    const fixture = TestBed.createComponent(ChangeDetail);
    fixture.componentRef.setInput(
      'batch',
      makeBatch(88, { reversible: false, revertDisabledReason: 'revert_unsupported' }),
    );
    fixture.detectChanges();
    const unsupportedText = fixture.nativeElement.textContent as string;
    expect(unsupportedText).toContain('non prise en charge');
    expect(unsupportedText).not.toContain('Entrée système');

    fixture.componentRef.setInput(
      'batch',
      makeBatch(89, { reversible: false, revertDisabledReason: 'system_entry' }),
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Entrée système en lecture seule');

    // Distinct conflict headlines for all CardApi error codes (exact parity with ChangeRevertService.cs)
    const comp = fixture.componentInstance as unknown as { conflictHeadline: (code: string) => string };
    expect(comp.conflictHeadline('has_dependencies')).toContain('dépendants');
    expect(comp.conflictHeadline('entity_missing')).toContain('n’existe plus');
    expect(comp.conflictHeadline('missing_parent')).toContain('parente');
    expect(comp.conflictHeadline('entity_already_exists')).toContain('existe déjà');
    expect(comp.conflictHeadline('missing_snapshot')).toContain('instantané');
    expect(comp.conflictHeadline('field_conflict')).toContain('modifiée');
    expect(comp.conflictHeadline('modified_after_create')).toContain('modifiée');
    expect(comp.conflictHeadline('already_reverted')).toContain('déjà été annulée');
    expect(comp.conflictHeadline('newer_changes_exist')).toContain('plus récentes');
    expect(comp.conflictHeadline('has_dependencies')).not.toBe(comp.conflictHeadline('newer_changes_exist'));

    // Gate "Ouvrir dans l'éditeur" link on store.context().sections.cards.access
    const store = TestBed.inject(ReferentialStore);
    expect(fixture.nativeElement.querySelector('a.ac-button')).not.toBeNull();
    store.context.update((ctx) =>
      ctx ? { ...ctx, sections: { ...ctx.sections, cards: { ...ctx.sections.cards, access: false } } } : ctx,
    );
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a.ac-button')).toBeNull();
  });
});
