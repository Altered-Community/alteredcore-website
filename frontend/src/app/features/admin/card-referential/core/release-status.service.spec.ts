import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CardApiService } from './card-api.service';
import type { AdminContext, StalePrintItem } from './models';
import { ReferentialStore } from './referential.store';
import { ReleaseStatusService } from './release-status.service';

const CTX: AdminContext = {
  configured: true,
  lang: 'fr',
  actor: 'alice',
  actorId: 'u1',
  cdnUrl: '',
  communityCdnUrl: '',
  sections: {
    cards: { access: true },
    effects: { access: false },
    catalog: { access: false },
    lore: { access: false },
    rulings: { access: false },
    releases: { access: true },
    index: { access: true },
  },
};

describe('ReleaseStatusService', () => {
  let apiMock: {
    getReleases: ReturnType<typeof vi.fn>;
    getStalePrints: ReturnType<typeof vi.fn>;
    getSearchIndex: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    apiMock = {
      getReleases: vi.fn(),
      getStalePrints: vi.fn(),
      getSearchIndex: vi.fn(),
    };
    TestBed.configureTestingModule({
      providers: [
        ReleaseStatusService,
        { provide: CardApiService, useValue: apiMock },
        { provide: ReferentialStore, useValue: { context: () => CTX } },
      ],
    });
  });

  it('tracks loaded=true even when releases array is empty and stores staleItems', async () => {
    const staleItem = { reference: 'FAN_X_B_AX_01_C' } as StalePrintItem;
    apiMock.getReleases.mockResolvedValue({ pendingChanges: 0, releases: [] });
    apiMock.getStalePrints.mockResolvedValue({ total: 1, items: [staleItem] });
    apiMock.getSearchIndex.mockResolvedValue({ builds: [] });

    const svc = TestBed.inject(ReleaseStatusService);
    await svc.ensureLoaded();
    expect(svc.loaded()).toBe(true);
    expect(svc.staleItems()).toEqual([staleItem]);
    expect(svc.staleCount()).toBe(1);
    expect(svc.releaseBadgeCount()).toBe(1);

    // Calling ensureLoaded again must NOT re-fetch
    await svc.ensureLoaded();
    expect(apiMock.getReleases).toHaveBeenCalledTimes(1);
  });

  it('coalesces concurrent refresh calls and surfaces partial errors', async () => {
    apiMock.getReleases.mockResolvedValue({
      pendingChanges: 2,
      releases: [{ id: 1, version: 5, status: 'Published' }],
    });
    apiMock.getStalePrints.mockRejectedValue(new Error('stale down'));
    apiMock.getSearchIndex.mockResolvedValue({
      builds: [{ id: 1, releaseVersion: 4, status: 'Published' }],
    });

    const svc = TestBed.inject(ReleaseStatusService);
    await Promise.all([svc.refresh(), svc.refresh()]);
    expect(apiMock.getReleases).toHaveBeenCalledTimes(1);
    expect(svc.pendingChanges()).toBe(2);
    expect(svc.indexBehind()).toBe(true);
    expect(svc.error()).toBe('stale down');
  });

  it('treats a published NonUnique build for the latest release as up to date', async () => {
    apiMock.getReleases.mockResolvedValue({
      pendingChanges: 0,
      releases: [{ id: 1, version: 5, status: 'Published' }],
    });
    apiMock.getStalePrints.mockResolvedValue({ total: 0, items: [] });
    apiMock.getSearchIndex.mockResolvedValue({
      builds: [{ id: 2, releaseVersion: 5, mode: 'NonUnique', status: 'Published' }],
    });

    const svc = TestBed.inject(ReleaseStatusService);
    await svc.refresh({ force: true });
    expect(svc.indexBehind()).toBe(false);
  });
});
