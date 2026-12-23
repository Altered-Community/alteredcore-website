import { Service, computed, inject, signal } from '@angular/core';
import { CardApiService } from './card-api.service';
import type { AdminContext, ReleaseSummary, SearchIndexBuildSummary, StalePrintItem } from './models';
import { ReferentialStore } from './referential.store';
import { errorMessage } from './utils';

/**
 * Whether a search-index build is a Full build (including Uniques). Legacy rows without `mode` default to Full.
 */
export function isFullIndexBuild(build: { mode?: string } | null | undefined): boolean {
  return (build?.mode ?? 'Full') === 'Full';
}

/**
 * Whether the newest Published full search-index build is older than the newest Published CardsData release.
 * Uses max(version) on both sides (a manual rebuild of an older release must not pin the badge forever),
 * ignores NonUnique-only builds (which do not update Uniques), and stays false while any build is Queued/Building.
 */
export function computeIndexBehind(
  releases: readonly { status: string; version: number }[],
  builds: readonly { status: string; releaseVersion: number; mode?: string }[],
): boolean {
  if (builds.some((b) => b.status === 'Queued' || b.status === 'Building')) return false;
  const latestRel = Math.max(0, ...releases.filter((r) => r.status === 'Published').map((r) => r.version));
  const latestIdx = Math.max(
    0,
    ...builds
      .filter((b) => b.status === 'Published' && isFullIndexBuild(b))
      .map((b) => b.releaseVersion),
  );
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

/**
 * The Published Full search-index build (including Uniques) with the highest release version.
 */
export function latestPublishedFullBuild<T extends { status: string; releaseVersion: number; mode?: string }>(
  builds: readonly T[],
): T | null {
  return latestPublishedBuild(builds.filter((b) => isFullIndexBuild(b)));
}

function anySectionAccess(
  sections: AdminContext['sections'],
  keys: readonly (keyof AdminContext['sections'])[],
): boolean {
  return keys.some((k) => !!sections[k]?.access);
}

@Service()
export class ReleaseStatusService {
  private readonly api = inject(CardApiService);
  private readonly store = inject(ReferentialStore);

  readonly releases = signal<ReleaseSummary[]>([]);
  readonly indexBuilds = signal<SearchIndexBuildSummary[]>([]);
  readonly staleItems = signal<StalePrintItem[]>([]);
  readonly staleCount = signal(0);
  readonly pendingChanges = signal(0);
  readonly indexBehind = signal(false);
  readonly loaded = signal(false);
  readonly error = signal<string | null>(null);

  private refreshInFlight: Promise<void> | null = null;
  private refreshSeq = 0;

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
      return $localize`:@@cardref.cards.releasesTitlePendingAndVisuals:${pending}:pending: modification(s) non exportée(s) dans CardsData et ${stale}:stale: visuel(s) à régénérer lors de la release.`;
    }
    if (pending > 0) {
      return $localize`:@@cardref.cards.releasesTitlePending:${pending}:pending: modification(s) non encore exportée(s) dans une release CardsData.`;
    }
    if (stale > 0) {
      return $localize`:@@cardref.cards.releasesTitleVisuals:${stale}:stale: visuel(s) à régénérer lors de la release.`;
    }
    if (this.indexBehind()) {
      return $localize`:@@cardref.cards.releasesTitleIndex:Instantané complet de l'index de recherche (Uniques comprises) en retard sur la dernière release CardsData. Les éditions publiées des cartes non-uniques restent synchronisées en direct.`;
    }
    return $localize`:@@cardref.cards.releasesTitleUpToDate:Aucune modification en attente.`;
  });

  async ensureLoaded(): Promise<void> {
    if (this.refreshInFlight) return this.refreshInFlight;
    if (this.loaded()) return;
    return this.refresh();
  }

  async refresh(opts?: { force?: boolean }): Promise<void> {
    if (this.refreshInFlight && !opts?.force) return this.refreshInFlight;
    const sections = this.store.context()?.sections;
    if (!sections) return;
    const canReadReleases = anySectionAccess(sections, ['releases', 'cards', 'history', 'index']);
    const canReadStale = anySectionAccess(sections, ['releases', 'cards']);
    const canReadIndex = anySectionAccess(sections, ['releases', 'cards', 'index']);
    if (!canReadReleases && !canReadStale && !canReadIndex) return;

    const seq = ++this.refreshSeq;
    const task = (async () => {
      const [relRes, staleRes, idxRes] = await Promise.allSettled([
        canReadReleases ? this.api.getReleases() : Promise.resolve(null),
        canReadStale ? this.api.getStalePrints() : Promise.resolve(null),
        canReadIndex ? this.api.getSearchIndex() : Promise.resolve(null),
      ]);
      if (seq !== this.refreshSeq) return;

      const errors: string[] = [];
      const rel = relRes.status === 'fulfilled' ? relRes.value : (errors.push(errorMessage(relRes.reason)), null);
      const stale =
        staleRes.status === 'fulfilled' ? staleRes.value : (errors.push(errorMessage(staleRes.reason)), null);
      const idx = idxRes.status === 'fulfilled' ? idxRes.value : (errors.push(errorMessage(idxRes.reason)), null);

      if (rel) {
        this.releases.set(rel.releases ?? []);
        this.pendingChanges.set(rel.pendingChanges ?? 0);
      }
      if (stale) {
        const items = stale.items ?? [];
        this.staleItems.set(items);
        this.staleCount.set(stale.total ?? items.length);
      }
      if (idx) {
        this.indexBuilds.set(idx.builds ?? []);
      }
      if (rel && idx) {
        this.indexBehind.set(computeIndexBehind(rel.releases ?? [], idx.builds ?? []));
      }
      this.error.set(errors.length > 0 ? errors.join(' · ') : null);
      this.loaded.set(errors.length === 0 || !!(rel || stale || idx));
    })();

    this.refreshInFlight = task;
    try {
      await task;
    } finally {
      if (this.refreshInFlight === task) this.refreshInFlight = null;
    }
  }
}
