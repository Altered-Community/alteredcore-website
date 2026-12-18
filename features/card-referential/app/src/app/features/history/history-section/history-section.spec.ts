import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, HistoryActionGroupDto, RevertOutcomeDto } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ALTERED_CORE } from '../../../embed/host';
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
    errataImpact: null,
    diffs: [],
    before: null,
    after: null,
  }));
  return {
    actionId: `batch:01950f00-1234-7000-8000-000000000010`,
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
    errataImpact: null,
    changes,
  };
}

function buildContext(canEditCards: boolean): AdminContext {
  return {
    configured: true,
    lang: 'fr',
    actor: 'alice',
    actorId: 'u1',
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

describe('HistorySection bulk draft permissions, batch selection, and filter reset', () => {
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const getReleases = vi.fn<CardApiService['getReleases']>();

  beforeEach(() => {
    getHistory.mockReset();
    getReleases.mockReset();
    getReleases.mockResolvedValue({ pendingChanges: 2, releases: [] });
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
          provide: CardApiService,
          useValue: { getHistory, getReleases },
        },
      ],
    });
  });

  it('hides bulk draft toolbar and checkboxes for history-only read-only actors', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(false));
    const nav = TestBed.inject(AdminNavService);
    nav.openHistory({ status: 'draft' });

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelectorAll('article.cr-action-card input[type="checkbox"]')).toHaveLength(0);
    expect(fixture.nativeElement.textContent).not.toContain('Tout annuler');
  });

  it('allows selecting multi-change draft batches, clears selection on filter change, and tolerates asyncRevert outcomes', async () => {
    const store = TestBed.inject(ReferentialStore);
    store.context.set(buildContext(true));
    const nav = TestBed.inject(AdminNavService);
    nav.openHistory({ status: 'draft' });

    const fixture = TestBed.createComponent(HistorySection);
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    fixture.detectChanges();

    const boxes = fixture.nativeElement.querySelectorAll('article.cr-action-card input[type="checkbox"]') as NodeListOf<HTMLInputElement>;
    expect(boxes).toHaveLength(1);
    boxes[0].checked = true;
    boxes[0].dispatchEvent(new Event('change'));
    fixture.detectChanges();

    const comp = fixture.componentInstance as unknown as {
      selectedDraftIds: () => number[];
      onDetailReverted: (o: RevertOutcomeDto) => void;
    };
    expect(comp.selectedDraftIds()).toEqual([50, 51]);

    // Changing any filter must immediately clear selectedDraftIds
    nav.openHistory({ q: 'Kelon' });
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    expect(comp.selectedDraftIds()).toEqual([]);

    // 202 asyncRevert outcome without createdChangeIds must not throw
    expect(() =>
      comp.onDetailReverted({
        ok: true,
        statusCode: 202,
        mode: 'create_revert_draft',
        dryRun: false,
        asyncRevert: true,
        jobId: 7,
      } as unknown as RevertOutcomeDto),
    ).not.toThrow();
  });
});
