import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService, type AdminNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { CardVisualExportService } from '../../../core/card-visual-export.service';
import type { AdminContext, ReleaseSummary, SearchIndexBuildSummary, StalePrintItem } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { ReleasesSection } from './releases-section';

function makeNavState(releasesPatch: Partial<AdminNavState['releases']> = {}): AdminNavState {
  return {
    section: 'cardref-releases',
    familyId: null,
    printRef: null,
    creating: false,
    q: '',
    type: '',
    page: 1,
    catalog: { tab: 'sets', ref: null, creating: false, q: '' },
    effects: { q: '', type: '', slot: '', page: 1, id: null },
    history: {
      domain: '',
      level: null,
      familyId: null,
      printRef: null,
      entityType: '',
      entityKey: '',
      status: '',
      revertState: '',
      releaseVersion: null,
      category: '',
      mine: false,
      source: '',
      q: '',
      page: 1,
      changeId: null,
      batchId: null,
    },
    lore: { q: '', unresolved: false, page: 1, id: null, creating: false, familyId: null },
    rulings: { q: '', familyId: null, page: 1, id: null, creating: false },
    releases: { tab: 'releases', page: 1, entityType: '', mine: false, ...releasesPatch },
    index: { buildId: null },
    banlists: { listKey: '' },
  };
}

function makeContext(canEdit = true): AdminContext {
  return {
    configured: true,
    lang: 'fr',
    actor: 'alice',
    actorId: 'u1',
    cdnUrl: '',
    communityCdnUrl: '',
    cardsDataRepoUrl: 'https://github.com/Altered-Re-Union/CardsData',
    sections: {
      cards: { access: true, canEdit: true, canPublish: false },
      effects: { access: false, canEdit: false },
      catalog: { access: false, canEdit: false },
      lore: { access: false, canEdit: false },
      rulings: { access: false, canEdit: false },
      history: { access: true, canEdit: true },
      releases: { access: true, canEdit },
      index: { access: true, canEdit },
      formats: { access: false, canEdit: false },
      banlists: { access: false, canEdit: false },
    },
  };
}

describe('ReleasesSection', () => {
  const navState = signal<AdminNavState>(makeNavState());
  const ctxSignal = signal<AdminContext | null>(makeContext(true));
  const releasesSig = signal<ReleaseSummary[]>([]);
  const indexBuildsSig = signal<SearchIndexBuildSummary[]>([]);
  const staleItemsSig = signal<StalePrintItem[]>([]);
  const staleCountSig = signal(0);
  const pendingChangesSig = signal(2);
  const statusErrorSig = signal<string | null>(null);

  const createRelease = vi.fn<CardApiService['createRelease']>();
  const createSearchIndexBuild = vi.fn<CardApiService['createSearchIndexBuild']>();
  const getStalePrints = vi.fn<CardApiService['getStalePrints']>();
  const getHistory = vi.fn<CardApiService['getHistory']>();
  const renderAndUploadPrint = vi.fn<CardVisualExportService['renderAndUploadPrint']>();
  const refreshStatus = vi.fn<ReleaseStatusService['refresh']>();
  const confirmAsk = vi.fn<ConfirmService['ask']>();
  const toastShow = vi.fn<ToastService['show']>();
  const openReleases = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    navState.set(makeNavState());
    ctxSignal.set(makeContext(true));
    releasesSig.set([{ version: 1, status: 'Published', notes: '', actor: 'alice', createdAt: '2026-01-01T00:00:00Z', publishedAt: '2026-01-01T00:01:00Z', changeCount: 3, commitSha: 'abcdef123456' } as ReleaseSummary]);
    indexBuildsSig.set([{ id: 1, status: 'Published', releaseVersion: 1 } as SearchIndexBuildSummary]);
    staleItemsSig.set([]);
    staleCountSig.set(0);
    pendingChangesSig.set(2);
    statusErrorSig.set(null);
    refreshStatus.mockResolvedValue();
    confirmAsk.mockResolvedValue(true);
    getHistory.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 30, draftCount: 0 });

    TestBed.configureTestingModule({
      imports: [ReleasesSection],
      providers: [
        { provide: ALTERED_CORE, useValue: { baseUrl: '', page: { slug: 'cardref-releases', apiUrl: '/api/' } } },
        { provide: CardApiService, useValue: { createRelease, getStalePrints, getHistory, createSearchIndexBuild } },
        { provide: CardVisualExportService, useValue: { renderAndUploadPrint } },
        {
          provide: AdminNavService,
          useValue: {
            state: navState,
            openReleases,
            openReleasesFromLink: vi.fn(),
            openHistoryFromLink: vi.fn(),
            openIndexFromLink: vi.fn(),
            openHistoryChange: vi.fn(),
            openHistoryBatch: vi.fn(),
            sectionUrl: (s: string, params?: Record<string, unknown>) =>
              params?.['build'] ? `/admin/cardref/${s.replace(/^cardref-/, "")}?build=${params["build"]}` : `/admin/cardref/${s.replace(/^cardref-/, "")}`,
          },
        },
        {
          provide: ReferentialStore,
          useValue: {
            context: ctxSignal,
            uiLang: signal<'fr' | 'en'>('fr'),
            ensureReferentialsLoaded: vi.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: ReleaseStatusService,
          useValue: {
            releases: releasesSig,
            indexBuilds: indexBuildsSig,
            staleItems: staleItemsSig,
            staleCount: staleCountSig,
            pendingChanges: pendingChangesSig,
            error: statusErrorSig,
            refresh: refreshStatus,
            releaseBadgeCount: signal(0),
            releasesButtonTitle: signal(''),
          },
        },
        { provide: ConfirmService, useValue: { ask: confirmAsk } },
        { provide: ToastService, useValue: { show: toastShow } },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('does not call getStalePrints directly (reuses releaseStatus.staleItems)', async () => {
    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(refreshStatus).toHaveBeenCalledWith({ force: true });
    expect(getStalePrints).not.toHaveBeenCalled();
  });

  it('reports createError (not jsRegenError) when createRelease fails with allowStaleVisuals=true', async () => {
    createRelease.mockRejectedValueOnce(new Error('GitHub down'));
    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance as unknown as {
      allowStaleVisuals: { set: (v: boolean) => void };
      publishRelease: () => Promise<void>;
      progressTone: () => string;
      progressMessage: () => string | null;
    };
    comp.allowStaleVisuals.set(true);
    await comp.publishRelease();

    expect(renderAndUploadPrint).not.toHaveBeenCalled();
    expect(comp.progressTone()).toBe('danger');
    expect(comp.progressMessage()).toContain('GitHub down');
    expect(comp.progressMessage()).not.toContain('régénération');
  });

  it('reports partial progress when visual regeneration fails midway via CardVisualExportService', async () => {
    staleItemsSig.set([
      { reference: 'FAN_A_1' } as StalePrintItem,
      { reference: 'FAN_A_2' } as StalePrintItem,
      { reference: 'FAN_A_3' } as StalePrintItem,
    ]);
    staleCountSig.set(3);
    renderAndUploadPrint
      .mockResolvedValueOnce('uploaded')
      .mockRejectedValueOnce(new Error('Source art HTTP 404'));

    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance as unknown as {
      publishRelease: () => Promise<void>;
      progressMessage: () => string | null;
    };
    await comp.publishRelease();

    expect(renderAndUploadPrint).toHaveBeenCalledTimes(2);
    expect(createRelease).not.toHaveBeenCalled();
    expect(comp.progressMessage()).toContain('1/3');
    expect(comp.progressMessage()).toContain('FAN_A_2');
  });

  it('guards publishRelease when a release is already running', async () => {
    releasesSig.set([{ version: 2, status: 'Publishing' } as ReleaseSummary]);
    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    const comp = fixture.componentInstance as unknown as { publishRelease: () => Promise<void> };
    await comp.publishRelease();
    expect(confirmAsk).not.toHaveBeenCalled();
    expect(createRelease).not.toHaveBeenCalled();
  });

  it('encodes GitHub tag and commit URLs safely', () => {
    const fixture = TestBed.createComponent(ReleasesSection);
    const comp = fixture.componentInstance as unknown as {
      safeTagUrl: (v: number) => string | null;
      safeCommitUrl: (sha: string) => string | null;
    };
    expect(comp.safeTagUrl(5)).toBe('https://github.com/Altered-Re-Union/CardsData/releases/tag/v5');
    expect(comp.safeCommitUrl('abc/def')).toBe('https://github.com/Altered-Re-Union/CardsData/commit/abc%2Fdef');

    ctxSignal.set({ ...makeContext(true), cardsDataRepoUrl: 'javascript:alert(1)' });
    expect(comp.safeTagUrl(5)).toBeNull();
  });

  it('shows 1/2 release step and 2/2 fast index step with log link and failed table badge', async () => {
    releasesSig.set([{ version: 10, status: 'Publishing' } as ReleaseSummary]);
    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('1/2');
    expect(fixture.nativeElement.textContent).toContain('mise à jour rapide');

    releasesSig.set([
      { version: 10, status: 'Published', notes: '', actor: 'alice', createdAt: '2026-01-01T00:00:00Z', publishedAt: '2026-01-01T00:01:00Z', changeCount: 1, commitSha: 'abcdef123456' } as ReleaseSummary,
    ]);
    indexBuildsSig.set([{ id: 42, status: 'Building', mode: 'NonUnique', releaseVersion: 10 } as SearchIndexBuildSummary]);
    fixture.detectChanges();
    const runningText = fixture.nativeElement.textContent as string;
    expect(runningText).toContain('2/2');
    expect(runningText).toContain('n°42');
    expect(runningText).toContain('Index rapide…');
    const links = Array.from(fixture.nativeElement.querySelectorAll('a') as NodeListOf<HTMLAnchorElement>).map((a) => a.getAttribute('href'));
    expect(links.some((h) => h?.includes('/admin/cardref/index') && h.includes('build=42'))).toBe(true);

    indexBuildsSig.set([{ id: 42, status: 'Failed', mode: 'NonUnique', releaseVersion: 10, error: 'boom' } as SearchIndexBuildSummary]);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Index rapide en échec');
    expect(fixture.nativeElement.querySelector('.ac-badge--red[href*="build=42"]')).not.toBeNull();
  });

  it('triggers a fast rebuild without confirm and a confirmed full rebuild from syncSearchIndex', async () => {
    createSearchIndexBuild.mockResolvedValueOnce({ id: 76, releaseVersion: 1, mode: 'NonUnique', status: 'Queued' });
    createSearchIndexBuild.mockResolvedValueOnce({ id: 77, releaseVersion: 1, mode: 'Full', status: 'Queued' });
    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance as unknown as {
      syncSearchIndex: (mode?: 'nonunique' | 'full') => Promise<void>;
    };
    await comp.syncSearchIndex('nonunique');
    expect(confirmAsk).not.toHaveBeenCalled();
    expect(createSearchIndexBuild).toHaveBeenCalledWith({ mode: 'nonunique', releaseVersion: 1 });

    await comp.syncSearchIndex('full');
    expect(confirmAsk).toHaveBeenCalledTimes(1);
    expect(createSearchIndexBuild).toHaveBeenCalledWith({ mode: 'full', releaseVersion: 1 });
  });

  it('omits removed autoIndex field from createRelease payload', async () => {
    createRelease.mockResolvedValueOnce({ version: 2, status: 'Queued' } as ReleaseSummary);
    const fixture = TestBed.createComponent(ReleasesSection);
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance as unknown as {
      notes: { set: (v: string) => void };
      publishRelease: () => Promise<void>;
    };
    comp.notes.set('  ship v2  ');
    await comp.publishRelease();

    expect(createRelease).toHaveBeenCalledWith({ notes: 'ship v2', allowStaleVisuals: false });
    expect('autoIndex' in (createRelease.mock.calls[0]?.[0] ?? {})).toBe(false);
  });
});
