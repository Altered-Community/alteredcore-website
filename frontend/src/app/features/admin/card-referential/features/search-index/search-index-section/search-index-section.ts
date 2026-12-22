import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type IndexNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type { SearchIndexBuildSummary, SearchIndexListResponse } from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import {
  computeIndexBehind,
  isFullIndexBuild,
  latestPublishedBuild,
  latestPublishedFullBuild,
  ReleaseStatusService,
} from '../../../core/release-status.service';
import {
  errorMessage,
  formatBytes,
  formatDate,
  formatDuration,
  fullIndexConfirmOptions,
  safeHttpUrl,
  selectValue,
  statusBadgeTone,
  statusLabel,
} from '../../../core/utils';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '@ac/ui/icon';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';

@Component({
  selector: 'ac-search-index-section',
  imports: [AcIcon, ReferentialHeaderActions],
  templateUrl: './search-index-section.html',
  styleUrl: './search-index-section.scss',
})
export class SearchIndexSection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly navState = computed<IndexNavState>(() => this.nav.state().index);
  protected readonly canEdit = computed(() => !!this.store.context()?.sections.index?.canEdit);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly listData = signal<SearchIndexListResponse | null>(null);
  protected readonly buildDetail = signal<SearchIndexBuildSummary | null>(null);
  protected readonly selectedRelease = signal('');
  protected readonly submitting = signal(false);
  protected readonly submittingMode = signal<'nonunique' | 'full' | null>(null);

  protected readonly builds = computed(() => this.listData()?.builds ?? []);
  protected readonly liveSync = computed(() => this.listData()?.liveSync ?? null);
  protected readonly publishedReleases = this.releaseStatus.publishedReleases;
  protected readonly latestReleaseVersion = computed(() => this.publishedReleases()[0]?.version ?? null);
  protected readonly runningBuild = computed(
    () => this.builds().find((b) => b.status === 'Queued' || b.status === 'Building') ?? null,
  );
  protected readonly lastOk = computed(() => latestPublishedBuild(this.builds()));
  protected readonly lastFullOk = computed(() => latestPublishedFullBuild(this.builds()));
  protected readonly lastOkIsFast = computed(() => !isFullIndexBuild(this.lastOk()));
  protected readonly isFullIndexBuild = isFullIndexBuild;
  protected readonly safeArchiveUrl = computed(() => {
    const ok = this.lastOk();
    const data = this.listData();
    if (!ok || !data) return null;
    return safeHttpUrl(this.lastOkIsFast() ? data.nonUniqueArchiveUrl : data.archiveUrl);
  });
  protected readonly safeFullArchiveUrl = computed(() => {
    const full = this.lastFullOk();
    const data = this.listData();
    if (!full || !data) return null;
    return safeHttpUrl(data.archiveUrl);
  });
  protected readonly indexBehind = computed(() => computeIndexBehind(this.publishedReleases(), this.builds()));
  protected readonly detailRunning = computed(() => {
    const status = this.buildDetail()?.status;
    return status === 'Queued' || status === 'Building';
  });

  protected readonly formatBytes = formatBytes;
  protected readonly formatDuration = formatDuration;
  protected readonly statusLabel = statusLabel;
  protected readonly selectValue = selectValue;

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private reqSeq = 0;
  private lastBuildId: number | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.stopPolling();
    });
    void this.releaseStatus.ensureLoaded();
    effect(() => {
      const buildId = this.navState().buildId;
      if (buildId) {
        const isNewBuild = buildId !== this.lastBuildId;
        this.lastBuildId = buildId;
        void this.loadBuildDetail(buildId, { reset: isNewBuild });
      } else {
        this.lastBuildId = null;
        void this.loadList();
      }
    });
    effect(() => {
      const shouldPoll = this.navState().buildId ? this.detailRunning() : !!this.runningBuild();
      if (shouldPoll) this.schedulePolling();
      else this.stopPolling();
    });
  }

  protected statusBadgeClass(status: string): string {
    const tone = statusBadgeTone(status);
    return tone === 'neutral' ? 'ac-badge' : `ac-badge ac-badge--${tone}`;
  }

  protected formatDate(iso: string | null | undefined): string {
    return formatDate(iso, this.store.uiLang());
  }

  protected async triggerBuild(mode: 'nonunique' | 'full'): Promise<void> {
    if (this.submitting() || !this.canEdit() || this.runningBuild()) return;
    if (mode === 'full') {
      const ok = await this.confirm.ask(fullIndexConfirmOptions(this.selectedRelease()));
      if (!ok || this.destroyed || !this.canEdit() || this.runningBuild()) return;
    }
    this.submitting.set(true);
    this.submittingMode.set(mode);
    this.error.set(null);
    try {
      const verNum = Number(this.selectedRelease());
      const payload: { mode: 'nonunique' | 'full'; releaseVersion?: number } = { mode };
      if (Number.isInteger(verNum) && verNum > 0) payload.releaseVersion = verNum;
      const created = await this.api.createSearchIndexBuild(payload);
      this.toast.show(
        $localize`:@@cardref.index.queued:Construction de l'index n°${created.id}:id: (release v${created.releaseVersion}:version:) en file.`,
      );
      if (!this.destroyed && !this.navState().buildId) {
        await this.loadList({ silent: true });
      }
    } catch (err) {
      if (!this.destroyed) {
        this.error.set(errorMessage(err));
      }
    } finally {
      this.submitting.set(false);
      this.submittingMode.set(null);
    }
  }

  private async loadList(options?: { silent?: boolean }): Promise<void> {
    const silent = options?.silent ?? false;
    const seq = ++this.reqSeq;
    if (!silent) {
      this.loading.set(true);
      this.error.set(null);
    }
    this.buildDetail.set(null);
    try {
      const [idxRes] = await Promise.all([this.api.getSearchIndex(), this.releaseStatus.refresh({ force: true })]);
      if (seq !== this.reqSeq || this.destroyed) return;
      this.listData.set(idxRes);
      if (silent) this.error.set(null);
      if (!this.selectedRelease()) {
        const first = this.publishedReleases()[0];
        if (first) this.selectedRelease.set(String(first.version));
      }
    } catch (err) {
      if (seq === this.reqSeq && !this.destroyed) {
        this.error.set(errorMessage(err));
      }
    } finally {
      if (seq === this.reqSeq && !this.destroyed && !silent) this.loading.set(false);
    }
  }

  private async loadBuildDetail(id: number, options?: { silent?: boolean; reset?: boolean }): Promise<void> {
    const silent = options?.silent ?? false;
    const reset = options?.reset ?? false;
    const seq = ++this.reqSeq;
    if (reset) {
      this.buildDetail.set(null);
    }
    if (!silent) {
      this.loading.set(true);
      this.error.set(null);
    }
    try {
      const detail = await this.api.getSearchIndexBuild(id);
      if (seq !== this.reqSeq || this.destroyed) return;
      this.buildDetail.set(detail);
      if (silent) this.error.set(null);
    } catch (err) {
      if (seq === this.reqSeq && !this.destroyed) {
        this.error.set(errorMessage(err));
      }
    } finally {
      if (seq === this.reqSeq && !this.destroyed && !silent) this.loading.set(false);
    }
  }

  private schedulePolling(): void {
    if (this.pollTimer || this.destroyed) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      const buildId = this.navState().buildId;
      const task = buildId ? this.loadBuildDetail(buildId, { silent: true }) : this.loadList({ silent: true });
      void task.finally(() => {
        if (this.destroyed) return;
        const stillRunning = this.navState().buildId ? this.detailRunning() : !!this.runningBuild();
        if (stillRunning) this.schedulePolling();
      });
    }, 5000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
