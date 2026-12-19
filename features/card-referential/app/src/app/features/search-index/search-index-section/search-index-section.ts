import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type IndexNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { formatBytes, formatDuration, safeHttpUrl } from '../../../core/formats-helpers';
import type { SearchIndexBuildSummary, SearchIndexListResponse } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { latestPublishedBuild, ReleaseStatusService } from '../../../core/release-status.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

@Component({
  selector: 'ac-search-index-section',
  imports: [AcIcon, DatePipe, ReferentialHeaderActions],
  templateUrl: './search-index-section.html',
})
export class SearchIndexSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);
  private readonly toast = inject(ToastService);

  protected readonly navState = computed<IndexNavState>(() => this.nav.state().index);
  protected readonly canEdit = computed(() => !!this.store.context()?.sections.index?.canEdit);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly listData = signal<SearchIndexListResponse | null>(null);
  protected readonly buildDetail = signal<SearchIndexBuildSummary | null>(null);
  protected readonly selectedRelease = signal('');
  protected readonly submitting = signal(false);

  protected readonly builds = computed(() => this.listData()?.builds ?? []);
  protected readonly publishedReleases = this.releaseStatus.publishedReleases;
  protected readonly latestReleaseVersion = computed(() => this.publishedReleases()[0]?.version ?? null);
  protected readonly runningBuild = computed(
    () => this.builds().find((b) => b.status === 'Queued' || b.status === 'Building') ?? null,
  );
  protected readonly lastOk = computed(() => latestPublishedBuild(this.builds()));
  protected readonly lastOkIsFast = computed(() => (this.lastOk()?.mode ?? 'Full') === 'NonUnique');
  protected readonly safeArchiveUrl = computed(() => {
    const ok = this.lastOk();
    const data = this.listData();
    if (!ok || !data) return null;
    return safeHttpUrl(this.lastOkIsFast() ? data.nonUniqueArchiveUrl : data.archiveUrl);
  });
  protected readonly indexBehind = computed(() => {
    const ok = this.lastOk();
    const latest = this.latestReleaseVersion();
    return !!ok && latest !== null && !this.runningBuild() && ok.releaseVersion < latest;
  });
  protected readonly detailRunning = computed(() => {
    const status = this.buildDetail()?.status;
    return status === 'Queued' || status === 'Building';
  });

  protected readonly formatBytes = formatBytes;
  protected readonly formatDuration = formatDuration;

  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private reqSeq = 0;

  constructor() {
    this.destroyRef.onDestroy(() => this.stopPolling());
    effect(() => {
      const buildId = this.navState().buildId;
      if (buildId) {
        void this.loadBuildDetail(buildId);
      } else {
        void this.loadList();
      }
    });
    effect(() => {
      const shouldPoll = this.navState().buildId ? this.detailRunning() : !!this.runningBuild();
      if (shouldPoll) this.startPolling();
      else this.stopPolling();
    });
  }

  protected statusBadgeTone(status: string): string {
    switch (status) {
      case 'Published':
        return 'ac-badge ac-badge--green';
      case 'Failed':
        return 'ac-badge ac-badge--red';
      case 'Queued':
      case 'Publishing':
      case 'Building':
        return 'ac-badge ac-badge--orange';
      default:
        return 'ac-badge';
    }
  }

  protected statusLabel(status: string): string {
    switch (status) {
      case 'Published':
        return $localize`:@@status.published:Publié`;
      case 'Failed':
        return $localize`:@@status.failed:Échec`;
      case 'Queued':
        return $localize`:@@status.queued:En file`;
      case 'Building':
        return $localize`:@@status.building:Construction…`;
      default:
        return status;
    }
  }

  protected async triggerBuild(mode: 'nonunique' | 'full'): Promise<void> {
    if (this.submitting() || !this.canEdit()) return;
    this.submitting.set(true);
    this.error.set(null);
    try {
      const verNum = Number(this.selectedRelease());
      const payload: { mode: 'nonunique' | 'full'; releaseVersion?: number } = { mode };
      if (Number.isInteger(verNum) && verNum > 0) payload.releaseVersion = verNum;
      const created = await this.api.createSearchIndexBuild(payload);
      this.toast.show(
        $localize`:@@index.queued:Construction de l'index n°${created.id}:id: (release v${created.releaseVersion}:version:) en file.`,
      );
      await this.loadList();
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      this.submitting.set(false);
    }
  }

  private async loadList(): Promise<void> {
    const seq = ++this.reqSeq;
    this.loading.set(true);
    this.error.set(null);
    this.buildDetail.set(null);
    try {
      const [idxRes] = await Promise.all([this.api.getSearchIndex(), this.releaseStatus.refresh()]);
      if (seq !== this.reqSeq) return;
      this.listData.set(idxRes);
      if (!this.selectedRelease()) {
        const first = this.publishedReleases()[0];
        if (first) this.selectedRelease.set(String(first.version));
      }
    } catch (err) {
      if (seq === this.reqSeq) this.error.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === this.reqSeq) this.loading.set(false);
    }
  }

  private async loadBuildDetail(id: number): Promise<void> {
    const seq = ++this.reqSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const detail = await this.api.getSearchIndexBuild(id);
      if (seq !== this.reqSeq) return;
      this.buildDetail.set(detail);
    } catch (err) {
      if (seq === this.reqSeq) {
        this.buildDetail.set(null);
        this.error.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.reqSeq) this.loading.set(false);
    }
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      const buildId = this.navState().buildId;
      if (buildId) void this.loadBuildDetail(buildId);
      else void this.loadList();
    }, 5000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
