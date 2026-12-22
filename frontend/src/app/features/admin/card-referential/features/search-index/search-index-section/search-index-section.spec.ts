import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminNavService, type AdminNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { AdminContext, ReleaseSummary, SearchIndexBuildSummary } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { ALTERED_CORE } from '../../../cardref-host.provider';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { ToastService } from '../../../ui/toast/toast.service';
import { SearchIndexSection } from './search-index-section';

function makeNavState(buildId: number | null = null): AdminNavState {
  return {
    section: 'cardref-index',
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
    releases: { tab: 'pending', page: 1, entityType: '', mine: false },
    index: { buildId },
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
    sections: {
      cards: { access: false, canEdit: false, canPublish: false },
      effects: { access: false, canEdit: false },
      catalog: { access: false, canEdit: false },
      lore: { access: false, canEdit: false },
      rulings: { access: false, canEdit: false },
      history: { access: false, canEdit: false },
      releases: { access: true, canEdit: true },
      index: { access: true, canEdit },
      formats: { access: false, canEdit: false },
      banlists: { access: false, canEdit: false },
    },
  };
}

async function flush(fixture: { detectChanges: () => void }): Promise<void> {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  fixture.detectChanges();
}

describe('SearchIndexSection', () => {
  const navState = signal<AdminNavState>(makeNavState());
  const publishedReleasesSig = signal<ReleaseSummary[]>([{ version: 3, status: 'Published', notes: 'latest' } as ReleaseSummary]);
  const getSearchIndex = vi.fn<CardApiService['getSearchIndex']>();
  const getSearchIndexBuild = vi.fn<CardApiService['getSearchIndexBuild']>();
  const createSearchIndexBuild = vi.fn<CardApiService['createSearchIndexBuild']>();
  const ensureLoaded = vi.fn<ReleaseStatusService['ensureLoaded']>();
  const refreshStatus = vi.fn<ReleaseStatusService['refresh']>();
  const confirmAsk = vi.fn<ConfirmService['ask']>();
  const toastShow = vi.fn<ToastService['show']>();

  beforeEach(() => {
    vi.clearAllMocks();
    navState.set(makeNavState(null));
    getSearchIndex.mockResolvedValue({ builds: [], archiveUrl: null, nonUniqueArchiveUrl: null });
    ensureLoaded.mockResolvedValue();
    refreshStatus.mockResolvedValue();
    confirmAsk.mockResolvedValue(true);

    TestBed.configureTestingModule({
      imports: [SearchIndexSection],
      providers: [
        { provide: ALTERED_CORE, useValue: { baseUrl: '', page: { slug: 'cardref-index', apiUrl: '/api/' } } },
        { provide: CardApiService, useValue: { getSearchIndex, getSearchIndexBuild, createSearchIndexBuild } },
        {
          provide: AdminNavService,
          useValue: {
            state: navState,
            openIndexFromLink: vi.fn(),
            sectionUrl: (s: string) => `/admin/cardref/${s.replace(/^cardref-/, "")}`,
          },
        },
        {
          provide: ReferentialStore,
          useValue: {
            context: signal(makeContext(true)),
            uiLang: signal<'fr' | 'en'>('fr'),
          },
        },
        {
          provide: ReleaseStatusService,
          useValue: {
            publishedReleases: publishedReleasesSig,
            ensureLoaded,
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
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('calls releaseStatus.ensureLoaded() even on direct &build=<id> deep-link and keeps detail/logs on transient polling error', async () => {
    vi.useFakeTimers();
    getSearchIndexBuild
      .mockResolvedValueOnce({
        id: 7,
        releaseVersion: 3,
        status: 'Building',
        log: 'Step 1 ok',
      } as SearchIndexBuildSummary)
      .mockRejectedValueOnce(new Error('502 transient'));

    navState.set(makeNavState(7));
    const fixture = TestBed.createComponent(SearchIndexSection);
    fixture.detectChanges();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(ensureLoaded).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Step 1 ok');

    await vi.advanceTimersByTimeAsync(5000);
    fixture.detectChanges();

    expect(getSearchIndexBuild).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('502 transient');
    expect(fixture.nativeElement.textContent).toContain('Step 1 ok');
  });

  it('confirms before full rebuild and aborts when cancelled', async () => {
    confirmAsk.mockResolvedValueOnce(false);
    const fixture = TestBed.createComponent(SearchIndexSection);
    fixture.detectChanges();
    await fixture.whenStable();

    const comp = fixture.componentInstance as unknown as {
      triggerBuild: (mode: 'nonunique' | 'full') => Promise<void>;
    };
    await comp.triggerBuild('full');
    expect(confirmAsk).toHaveBeenCalledTimes(1);
    expect(createSearchIndexBuild).not.toHaveBeenCalled();

    confirmAsk.mockResolvedValueOnce(true);
    createSearchIndexBuild.mockResolvedValueOnce({ id: 9, releaseVersion: 3 } as SearchIndexBuildSummary);
    await comp.triggerBuild('full');
    expect(createSearchIndexBuild).toHaveBeenCalledWith({ mode: 'full', releaseVersion: 3 });
  });

  it('submits nonunique build without confirm dialog', async () => {
    createSearchIndexBuild.mockResolvedValueOnce({ id: 10, releaseVersion: 3 } as SearchIndexBuildSummary);
    const fixture = TestBed.createComponent(SearchIndexSection);
    fixture.detectChanges();
    await flush(fixture);

    const comp = fixture.componentInstance as unknown as {
      triggerBuild: (mode: 'nonunique' | 'full') => Promise<void>;
    };
    await comp.triggerBuild('nonunique');
    expect(confirmAsk).not.toHaveBeenCalled();
    expect(createSearchIndexBuild).toHaveBeenCalledWith({ mode: 'nonunique', releaseVersion: 3 });
  });

  it('shows index-behind warning even when no successful build exists yet', async () => {
    getSearchIndex.mockResolvedValueOnce({
      builds: [{ id: 1, releaseVersion: 3, mode: 'Full', status: 'Failed', error: 'boom' } as SearchIndexBuildSummary],
      archiveUrl: null,
      nonUniqueArchiveUrl: null,
    });
    const fixture = TestBed.createComponent(SearchIndexSection);
    fixture.detectChanges();
    await flush(fixture);

    expect(fixture.nativeElement.textContent).toContain('v0');
    expect(fixture.nativeElement.textContent).toContain('v3');
    expect(fixture.nativeElement.querySelector('.ac-notice--warning')).not.toBeNull();
  });

  it('documents full-build use cases, shows last full snapshot alongside fast build, and displays liveSync status', async () => {
    getSearchIndex.mockResolvedValueOnce({
      builds: [
        { id: 12, releaseVersion: 3, mode: 'NonUnique', status: 'Published', finishedAt: '2026-12-22T01:00:00Z' } as SearchIndexBuildSummary,
        { id: 5, releaseVersion: 1, mode: 'Full', status: 'Published', finishedAt: '2026-12-01T01:00:00Z' } as SearchIndexBuildSummary,
      ],
      archiveUrl: 'https://cdn.test/search/full_index.tar.zst',
      nonUniqueArchiveUrl: 'https://cdn.test/search/nonunique.tar.zst',
      liveSync: {
        enabled: true,
        pending: false,
        lastSucceededAt: '2026-12-22T02:00:00Z',
        lastError: null,
      },
    });
    const fixture = TestBed.createComponent(SearchIndexSection);
    fixture.detectChanges();
    await flush(fixture);

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Quand lancer une reconstruction complète ?');
    expect(text).toContain('Ajout ou suppression de cartes Uniques');
    expect(text).toContain('idGd');
    expect(text).toContain('n°5');
    expect(text).toContain('v1');
    expect(text).toContain('Synchro rapide en direct : active');
    expect(fixture.nativeElement.querySelector('.ac-notice--warning')).toBeNull();
  });
});
