import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type {
  AdminContext,
  BatchDetailResponse,
  ChangeDetailResponse,
  HistoryActionGroupDto,
  RevertOutcomeDto,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ToastService } from '../../../ui/toast/toast.service';
import { HistorySection } from './history-section';

function makeDraftAction(id: number, changeCount = 2): HistoryActionGroupDto {
  const changes = Array.from({ length: changeCount }, (_, i) => ({
    id: id + i,
    createdAt: '2026-12-18T12:00:00Z',
    actor: 'alice',
    actorId: 'u1',
    reason: 'edit',
    entityType: 'print',
    entityKey: 'ALT_CORE_B_AX_04_C',
    operation: 'update' as const,
    category: 'correction' as const,
    batchId: '01950f00-1234-7000-8000-000000000010',
    revertedChangeId: null,
    revertedByChangeId: null,
    isReverted: false,
    releaseId: null,
    releaseVersion: null,
    domain: 'cards' as const,
    cardLevel: 2 as const,
    owningDomain: 'cards',
    reversible: true,
    revertDisabledReason: null,
    cardFamilyId: 302,
    cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' },
    printReference: 'ALT_CORE_B_AX_04_C',
    targetLabel: 'Kélon',
    summary: 'mainCost',
    diffs: [],
    before: null,
    after: null,
  }));
  return {
    actionId: 'batch:01950f00-1234-7000-8000-000000000010',
    batchId: '01950f00-1234-7000-8000-000000000010',
    primaryChangeId: id,
    createdAt: '2026-12-18T12:00:00Z',
    actor: 'alice',
    actorId: 'u1',
    reason: 'edit',
    category: 'correction',
    releaseId: null,
    releaseVersion: null,
    domain: 'cards' as const,
    cardLevel: 2 as const,
    owningDomains: ['cards'],
    isDraft: true,
    isReverted: false,
    isRevertAction: false,
    reversible: true,
    revertDisabledReason: null,
    cardFamilyId: 302,
    cardFamilyName: { fr_FR: 'Kélon', en_US: 'Kelon' },
    printReference: 'ALT_CORE_B_AX_04_C',
    targetLabel: 'Kélon',
    summary: 'mainCost',
    changeCount,
    changes,
  };
}

function buildContext(canEditCards: boolean, actorId = 'u1'): AdminContext {
  return {
    configured: true,
    lang: 'fr',
    actor: 'alice',
    actorId,
    cdnUrl: '',
    communityCdnUrl: '',
    csrf: 'tok',
    sections: {
      cards: { access: true, canEdit: canEditCards, canPublish: false },
      effects: { access: false, canEdit: false, canPublish: false },
      catalog: { access: false, canEdit: false, canPublish: false },
      lore: { access: false, canEdit: false },
      rulings: { access: false, canEdit: false },
      history: { access: true, canEdit: true },
      releases: { access: false, canEdit: false },
      index: { access: false, canEdit: false },
      formats: { access: false, canEdit: false },
      banlists: { access: false, canEdit: false },
    },
  };
}

describe('HistorySection', () => {
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const getHistoryChange = vi.fn<CardApiService['getHistoryChange']>();
  const getHistoryBatch = vi.fn<CardApiService['getHistoryBatch']>();
  const getReleases = vi.fn<CardApiService['getReleases']>();

  beforeEach(() => {
    window.history.replaceState(null, '', '/admin/cardref/history');
    getHistory.mockReset();
    getHistoryChange.mockReset();
    getHistoryBatch.mockReset();
    getReleases.mockReset();
    getReleases.mockResolvedValue({ pendingChanges: 2, releases: [{ id: 1, version: 3, status: 'Published' }] });
    getHistory.mockResolvedValue({
      page: 1,
      pageSize: 30,
      total: 1,
      draftCount: 2,
      items: [makeDraftAction(50, 2)],
    });

    TestBed.configureTestingModule({
      imports: [HistorySection],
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
            services: {},
            page: {
              slug: 'cardref-history',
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
            getHistory,
            getHistoryChange,
            getHistoryBatch,
            getReleases,
            getStalePrints: vi.fn().mockResolvedValue({ total: 0, items: [] }),
            getSearchIndex: vi.fn().mockResolvedValue({ builds: [] }),
          },
        },
      ],
    });
  });

  it('renders draft actions without bulk checkboxes or bulk toolbar and sets aria-pressed on draft toggle', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true));
    const nav = TestBed.inject(AdminNavService);
    nav.openHistory({ status: 'draft' });

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('article.cr-action-card')).toHaveLength(1);
    expect(fixture.nativeElement.querySelectorAll('article.cr-action-card input[type="checkbox"]')).toHaveLength(0);
    expect(fixture.nativeElement.textContent).not.toContain('Tout annuler');
    const draftBtn = fixture.nativeElement.querySelector('ac-referential-header-actions button');
    expect(draftBtn?.getAttribute('aria-pressed')).toBe('true');
    const detailsBtn = [...fixture.nativeElement.querySelectorAll('article.cr-action-card button')].find(
      (b: HTMLButtonElement) => b.textContent?.includes('Détails'),
    ) as HTMLButtonElement;
    expect(detailsBtn.getAttribute('aria-label')).toContain('Kélon');
    expect(detailsBtn.getAttribute('aria-label')).toContain('#50');

    // Switching UI lang to English localizes card names from cardFamilyName instead of hardcoded French targetLabel
    store.context.set({ ...buildContext(true), lang: 'en' });
    fixture.detectChanges();
    const headline = fixture.nativeElement.querySelector('.cr-action-card__headline strong')?.textContent?.trim();
    expect(headline).toBe('Kelon · ALT_CORE_B_AX_04_C');
    expect(detailsBtn.getAttribute('aria-label')).toContain('Kelon · ALT_CORE_B_AX_04_C');
  });

  it('navigates cleanly on synchronous detail revert outcomes', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true));
    const nav = TestBed.inject(AdminNavService);
    const closeSpy = vi.spyOn(nav, 'closeHistoryDetail');
    const openChangeSpy = vi.spyOn(nav, 'openHistoryChange');
    const openBatchSpy = vi.spyOn(nav, 'openHistoryBatch');

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));

    const comp = fixture.componentInstance as unknown as {
      onDetailReverted: (o: RevertOutcomeDto) => void;
    };

    comp.onDetailReverted({
      ok: true,
      statusCode: 200,
      mode: 'discard_draft',
      dryRun: false,
      revertedChangeIds: [50],
      createdChangeIds: [],
      createdBatchId: null,
      owningDomains: ['cards'],
      requiresPublishPerm: false,
      visualsMarkedStale: 0,
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);

    comp.onDetailReverted({
      ok: true,
      statusCode: 200,
      mode: 'create_revert_draft',
      dryRun: false,
      revertedChangeIds: [50],
      createdChangeIds: [99],
      createdBatchId: null,
      owningDomains: ['cards'],
      requiresPublishPerm: false,
      visualsMarkedStale: 0,
    });
    expect(openChangeSpy).toHaveBeenCalledWith(99);

    comp.onDetailReverted({
      ok: true,
      statusCode: 200,
      mode: 'create_revert_draft',
      dryRun: false,
      revertedChangeIds: [50, 51],
      createdChangeIds: [101, 102],
      createdBatchId: '01950f00-1234-7000-8000-000000000022',
      owningDomains: ['cards'],
      requiresPublishPerm: false,
      visualsMarkedStale: 0,
    });
    expect(openBatchSpy).toHaveBeenCalledWith('01950f00-1234-7000-8000-000000000022');
  });

  it('hides the back-to-card link when cards section access is false', async () => {
    const store = TestBed.inject(ReferentialStore);
    const ctx = buildContext(false);
    ctx.sections.cards.access = false;
    store.context.set(ctx);
    const nav = TestBed.inject(AdminNavService);
    nav.openHistory({ domain: 'cards', familyId: 302 });

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Retour à la carte');
  });

  it('does not refetch list on store.context() change when mine filter is off', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true, 'u1'));

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    expect(getHistory).toHaveBeenCalledTimes(1);

    store.context.set(buildContext(true, 'u2'));
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    expect(getHistory).toHaveBeenCalledTimes(1);
  });

  it('resets status filter when clearing release filter', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true));
    const nav = TestBed.inject(AdminNavService);
    nav.openHistory({ releaseVersion: 3, status: 'published' });

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const relSelect = fixture.nativeElement.querySelector('#cr-hist-rel') as HTMLSelectElement;
    relSelect.value = '';
    relSelect.dispatchEvent(new Event('change'));
    fixture.detectChanges();

    expect(nav.state().history.releaseVersion).toBeNull();
    expect(nav.state().history.status).toBe('');
  });

  it('loads change and batch detail modes, handles errors, and discards stale detail responses on rapid navigation', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true));
    const nav = TestBed.inject(AdminNavService);

    let resolveChange1!: (res: ChangeDetailResponse) => void;
    getHistoryChange.mockImplementationOnce(() => new Promise((r) => { resolveChange1 = r; }));

    const batchId = '01950f00-1234-7000-8000-000000000010';
    const batchRes: BatchDetailResponse = {
      batch: makeDraftAction(50, 2),
      revertedTargets: [],
      revertedBy: [],
    };
    getHistoryBatch.mockResolvedValueOnce(batchRes);

    nav.openHistoryChange(50);
    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();

    // Rapid switch to batch mode aborts previous detail request logically
    nav.openHistoryBatch(batchId);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    // Resolve stale change detail AFTER batch loaded -> must not overwrite batchDetail
    resolveChange1({
      change: makeDraftAction(50, 1).changes[0],
      batch: makeDraftAction(50, 1),
      revertedTarget: null,
      revertedBy: [],
    });
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      changeDetail: () => ChangeDetailResponse | null;
      batchDetail: () => BatchDetailResponse | null;
      detailError: () => string | null;
      error: () => string | null;
    };
    expect(comp.changeDetail()).toBeNull();
    expect(comp.batchDetail()?.batch.batchId).toBe(batchId);

    // Detail error renders inline alert
    getHistoryChange.mockRejectedValueOnce(new Error('Detail 404'));
    nav.openHistoryChange(999);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(comp.detailError()).toBe('Detail 404');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Detail 404');

    // List error renders inline alert
    getHistory.mockRejectedValueOnce(new Error('List 500'));
    nav.closeHistoryDetail();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();
    expect(comp.error()).toBe('List 500');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('List 500');
  });

  it('aborts in-flight list and detail fetch signals on destroy and falls back when clipboard API is unavailable', async () => {
    let capturedSignal: AbortSignal | undefined;
    getHistory.mockImplementationOnce((_params, signal) => {
      capturedSignal = signal;
      return new Promise(() => undefined);
    });

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    expect(capturedSignal?.aborted).toBe(false);

    let capturedDetailSignal: AbortSignal | undefined;
    getHistoryChange.mockImplementationOnce((_id, signal) => {
      capturedDetailSignal = signal;
      return new Promise(() => undefined);
    });
    const nav = TestBed.inject(AdminNavService);
    nav.openHistoryChange(42);
    fixture.detectChanges();
    expect(capturedSignal?.aborted).toBe(true);
    expect(capturedDetailSignal?.aborted).toBe(false);

    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    const toast = TestBed.inject(ToastService);
    const comp = fixture.componentInstance as unknown as { copyCurrentUrl: () => Promise<void> };
    const origExec = document.execCommand;
    document.execCommand = vi.fn().mockReturnValue(true);
    try {
      await comp.copyCurrentUrl();
      expect(document.execCommand).toHaveBeenCalledWith('copy');
      expect(toast.current()?.text).toContain('copié');
    } finally {
      document.execCommand = origExec;
      Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true });
    }

    fixture.destroy();
    expect(capturedDetailSignal?.aborted).toBe(true);
  });
});
