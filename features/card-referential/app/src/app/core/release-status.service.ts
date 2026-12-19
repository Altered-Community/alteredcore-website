import { Service, computed, inject, signal } from '@angular/core';
import { CardApiService } from './card-api.service';
import type { ReleaseSummary, SearchIndexBuildSummary } from './models';
import { ReferentialStore } from './referential.store';

/**
 * Whether the newest Published search-index build is older than the newest Published CardsData release.
 * Uses max(version) on both sides (a manual rebuild of an older release must not pin the badge forever) and
 * stays false while any build is Queued/Building (e.g. the ~5 s auto-index right after a release).
 */
export function computeIndexBehind(
  releases: readonly { status: string; version: number }[],
  builds: readonly { status: string; releaseVersion: number }[],
): boolean {
  if (builds.some((b) => b.status === 'Queued' || b.status === 'Building')) return false;
  const latestRel = Math.max(0, ...releases.filter((r) => r.status === 'Published').map((r) => r.version));
  const latestIdx = Math.max(0, ...builds.filter((b) => b.status === 'Published').map((b) => b.releaseVersion));
  return latestRel > 0 && latestIdx < latestRel;
}

/**
 * The Published search-index build with the highest release version (newest build first on ties).
 */
export function latestPublishedBuild<T extends { status: string; releaseVersion: number }>(
  builds: readonly T[],
): T | null {
  let best: T | null = null;
  for (const b of builds) {
    if (b.status !== 'Published') continue;
    if (best === null || b.releaseVersion > best.releaseVersion) {
      best = b;
    }
  }
  return best;
}

@Service()
export class ReleaseStatusService {
  private readonly api = inject(CardApiService);
  private readonly store = inject(ReferentialStore);

  readonly releases = signal<ReleaseSummary[]>([]);
  readonly indexBuilds = signal<SearchIndexBuildSummary[]>([]);
  readonly staleCount = signal(0);
  readonly pendingChanges = signal(0);
  readonly indexBehind = signal(false);

  private refreshInFlight: Promise<void> | null = null;

  readonly publishedReleases = computed(() =>
    this.releases()
      .filter((r) => r.status === 'Published')
      .sort((a, b) => b.version - a.version),
  );

  readonly releaseBadgeCount = computed(() => {
    const pending = this.pendingChanges();
    if (pending > 0) return pending;
    const stale = this.staleCount();
    if (stale > 0) return stale;
    return this.indexBehind() ? 1 : 0;
  });

  readonly releasesButtonTitle = computed(() => {
    const pending = this.pendingChanges();
    const stale = this.staleCount();
    if (pending > 0 && stale > 0) {
      return $localize`:@@cards.releasesTitlePendingAndVisuals:${pending}:pending: modification(s) non exportée(s) dans CardsData et ${stale}:stale: visuel(s) à régénérer lors de la release.`;
    }
    if (pending > 0) {
      return $localize`:@@cards.releasesTitlePending:${pending}:pending: modification(s) non encore exportée(s) dans une release CardsData.`;
    }
    if (stale > 0) {
      return $localize`:@@cards.releasesTitleVisuals:${stale}:stale: visuel(s) à régénérer lors de la release.`;
    }
    if (this.indexBehind()) {
      return $localize`:@@cards.releasesTitleIndex:Instantané de l'index de recherche en retard sur la dernière release CardsData. Les éditions publiées des cartes non-uniques sont déjà synchronisées en direct ; seule la reconstruction depuis la release (Uniques comprises) reste à lancer.`;
    }
    return $localize`:@@cards.releasesTitleUpToDate:Aucune modification en attente.`;
  });

  async ensureLoaded(): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    if (this.releases().length > 0) return;
    return this.refresh();
  }

  async refresh(): Promise<void> {
    const sections = this.store.context()?.sections;
    if (!sections) return;
    const canReadReleases = !!(sections.releases?.access || sections.cards?.access || sections.history?.access || sections.index?.access);
    const canReadStale = !!(sections.releases?.access || sections.cards?.access);
    const canReadIndex = !!(sections.releases?.access || sections.cards?.access || sections.index?.access);
    if (!canReadReleases && !canReadStale && !canReadIndex) return;

    const task = (async () => {
      const [relRes, staleRes, idxRes] = await Promise.all([
        canReadReleases ? this.api.getReleases().catch(() => null) : Promise.resolve(null),
        canReadStale ? this.api.getStalePrints().catch(() => null) : Promise.resolve(null),
        canReadIndex ? this.api.getSearchIndex().catch(() => null) : Promise.resolve(null),
      ]);
      if (relRes) {
        this.releases.set(relRes.releases ?? []);
        this.pendingChanges.set(relRes.pendingChanges ?? 0);
      }
      if (staleRes) {
        this.staleCount.set(staleRes.total ?? staleRes.items?.length ?? 0);
      }
      if (idxRes) {
        this.indexBuilds.set(idxRes.builds ?? []);
      }
      if (relRes && idxRes) {
        this.indexBehind.set(computeIndexBehind(relRes.releases ?? [], idxRes.builds ?? []));
      }
    })();

    this.refreshInFlight = task;
    try {
      await task;
    } finally {
      if (this.refreshInFlight === task) this.refreshInFlight = null;
    }
  }
}
