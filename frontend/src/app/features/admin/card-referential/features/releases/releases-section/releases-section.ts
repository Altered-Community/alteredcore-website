import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type ReleasesNavState } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { CardVisualExportService } from '../../../core/card-visual-export.service';
import { entityLabel } from '../../../core/entity-labels';
import type {
  CardDetailResponse,
  FamilyDetailResponse,
  HistoryActionGroupDto,
  SearchIndexBuildSummary,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import {
  ReleaseStatusService,
  computeIndexBehind,
  isFullIndexBuild,
  latestPublishedBuild,
} from '../../../core/release-status.service';
import {
  CR_RELEASE_ENTITY_TYPES,
  checkboxChecked,
  errorMessage,
  formatDate,
  fullIndexConfirmOptions,
  inputValue,
  releaseConfirmTexts,
  safeHttpUrl,
  selectValue,
  statusBadgeTone,
  statusLabel,
} from '../../../core/utils';
import { ActionGroupCard } from '../../../ui/action-group-card/action-group-card';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '@ac/ui/icon';
import { AdminPagination } from '../../../../ui/admin-pagination/admin-pagination';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { ChangeDetail } from '../../history/change-detail/change-detail';

@Component({
  selector: 'ac-releases-section',
  imports: [AcIcon, ActionGroupCard, AdminPagination, ChangeDetail, NgTemplateOutlet, ReferentialHeaderActions],
  templateUrl: './releases-section.html',
  styleUrl: './releases-section.scss',
})
export class ReleasesSection {
  private readonly api = inject(CardApiService);
  private readonly visualExport = inject(CardVisualExportService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);
  private readonly confirm = inject(ConfirmService);
  private readonly toast = inject(ToastService);

  protected readonly entityTypes = CR_RELEASE_ENTITY_TYPES;
  protected readonly entityLabel = entityLabel;
  protected readonly statusLabel = statusLabel;
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;
  protected readonly checkboxChecked = checkboxChecked;
  protected readonly navState = computed<ReleasesNavState>(() => this.nav.state().releases);
  protected readonly canEdit = computed(() => !!this.store.context()?.sections?.releases?.canEdit);
  protected readonly canAccessIndex = computed(() => !!this.store.context()?.sections?.index?.access);
  protected readonly canEditIndex = computed(() => !!this.store.context()?.sections?.index?.canEdit);
  protected readonly repoUrl = computed(() =>
    (this.store.context()?.cardsDataRepoUrl || 'https://github.com/Altered-Re-Union/CardsData').replace(/\/+$/, ''),
  );

  protected readonly loadingOverview = signal(false);
  protected readonly overviewError = signal<string | null>(null);
  protected readonly notes = signal('');
  protected readonly allowStaleVisuals = signal(false);
  protected readonly publishing = signal(false);
  protected readonly reindexing = signal(false);
  protected readonly reindexingMode = signal<'nonunique' | 'full' | null>(null);
  protected readonly progressTone = signal<'' | 'danger'>('');
  protected readonly progressMessage = signal<string | null>(null);

  // Pending tab (uses unified history draft view)
  protected readonly pendingLoading = signal(false);
  protected readonly pendingError = signal<string | null>(null);
  protected readonly pendingItems = signal<HistoryActionGroupDto[]>([]);
  protected readonly pendingTotal = signal(0);
  protected readonly pendingPageSize = signal(30);
  protected readonly expandedActionId = signal<string | null>(null);
  protected readonly pendingTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.pendingTotal() / Math.max(1, this.pendingPageSize()))),
  );

  protected readonly releases = this.releaseStatus.releases;
  protected readonly pendingCount = this.releaseStatus.pendingChanges;
  protected readonly staleItems = this.releaseStatus.staleItems;
  protected readonly staleCount = computed(() => this.releaseStatus.staleCount() || this.staleItems().length);
  protected readonly runningRelease = computed(
    () => this.releases().find((r) => r.status === 'Queued' || r.status === 'Publishing') ?? null,
  );
  protected readonly runningIndex = computed(
    () => this.releaseStatus.indexBuilds().find((b) => b.status === 'Queued' || b.status === 'Building') ?? null,
  );
  protected readonly isFullIndexBuild = isFullIndexBuild;
  protected readonly runningIndexIsFull = computed(() => isFullIndexBuild(this.runningIndex()));
  protected readonly latestBuildByRelease = computed(() => {
    const map = new Map<number, SearchIndexBuildSummary>();
    for (const b of this.releaseStatus.indexBuilds()) {
      const cur = map.get(b.releaseVersion);
      if (!cur || b.id > cur.id) map.set(b.releaseVersion, b);
    }
    return map;
  });
  protected readonly latestRel = computed(() =>
    Math.max(0, ...this.releases().filter((r) => r.status === 'Published').map((r) => r.version)),
  );
  protected readonly nextVersion = computed(() => 1 + this.latestRel());
  protected readonly latestIdx = computed(
    () => latestPublishedBuild(this.releaseStatus.indexBuilds())?.releaseVersion ?? 0,
  );
  protected readonly indexBehind = computed(() => computeIndexBehind(this.releases(), this.releaseStatus.indexBuilds()));

  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private refreshInFlight = false;
  private pendingSeq = 0;
  private pendingAbort: AbortController | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      this.pendingAbort?.abort();
      this.stopPolling();
    });
    void this.store.ensureReferentialsLoaded();
    void this.refreshOverview();
    effect(() => {
      const s = this.navState();
      if (s.tab === 'pending') {
        void this.loadPending(s.entityType, s.mine, s.page);
      }
    });
    effect(() => {
      if (this.runningRelease() || this.runningIndex()) {
        this.schedulePolling();
      } else {
        this.stopPolling();
      }
    });
  }

  protected safeTagUrl(version: number): string | null {
    return safeHttpUrl(`${this.repoUrl()}/releases/tag/v${encodeURIComponent(String(version))}`);
  }

  protected safeCommitUrl(commitSha: string): string | null {
    return safeHttpUrl(`${this.repoUrl()}/commit/${encodeURIComponent(commitSha)}`);
  }

  protected statusBadgeClass(status: string): string {
    const tone = statusBadgeTone(status);
    return tone === 'neutral' ? 'ac-badge' : `ac-badge ac-badge--${tone}`;
  }

  protected formatDate(iso: string | null | undefined): string {
    return formatDate(iso, this.store.uiLang());
  }

  protected setEntityFilter(entityType: string): void {
    this.nav.openReleases({ tab: 'pending', entityType, page: 1 }, true);
  }

  protected setMineFilter(mine: boolean): void {
    this.nav.openReleases({ tab: 'pending', mine, page: 1 }, true);
  }

  protected goToPendingPage(page: number): void {
    this.nav.openReleases({ tab: 'pending', page: Math.max(1, page) }, true);
  }

  protected toggleExpand(actionId: string): void {
    this.expandedActionId.update((cur) => (cur === actionId ? null : actionId));
  }

  protected onPendingReverted(): void {
    this.expandedActionId.set(null);
    void this.refreshOverview();
    const s = this.navState();
    void this.loadPending(s.entityType, s.mine, s.page);
  }

  protected async publishRelease(): Promise<void> {
    if (this.publishing() || !this.canEdit() || this.runningRelease()) return;
    const next = this.nextVersion();
    const texts = releaseConfirmTexts(this.pendingCount(), this.staleCount(), next);
    const skipVisuals = this.allowStaleVisuals();
    const ok = await this.confirm.ask({
      title: $localize`:@@cardref.releases.confirmTitle:Publier la release v${next}:next: ?`,
      message: !skipVisuals && this.staleCount() > 0 ? texts.visuals : texts.skip,
      confirmLabel: $localize`:@@cardref.releases.publishBtnConfirm:Publier la v${next}:next:`,
    });
    if (!ok || this.destroyed || !this.canEdit() || this.runningRelease()) return;

    const startSection = this.nav.state().section;
    this.publishing.set(true);
    this.progressTone.set('');
    this.progressMessage.set(null);
    let step: 'regen' | 'create' | 'refresh' = skipVisuals ? 'create' : 'regen';
    try {
      if (!skipVisuals) {
        await this.regenerateLiveStaleQueue();
      }
      step = 'create';
      this.progressMessage.set($localize`:@@cardref.releases.jsSubmitting:Lancement de la release…`);
      const created = await this.api.createRelease({
        notes: this.notes().trim() || null,
        allowStaleVisuals: skipVisuals,
      });
      this.toast.show($localize`:@@cardref.releases.queued:Release v${created.version}:version: en file : elle est publiée en arrière-plan.`);
      this.notes.set('');
      this.allowStaleVisuals.set(false);
      this.progressMessage.set(null);
      step = 'refresh';
      try {
        await this.refreshOverview({ silent: true });
      } catch (refreshErr) {
        this.overviewError.set(errorMessage(refreshErr));
      }
      if (!this.destroyed && this.nav.state().section === startSection) {
        this.nav.openReleases({ tab: 'releases', page: 1 });
      }
    } catch (err) {
      const msg = errorMessage(err);
      this.progressTone.set('danger');
      if (step === 'regen') {
        this.progressMessage.set($localize`:@@cardref.releases.jsRegenError:Échec de la régénération des visuels : ${msg}:error:`);
      } else if (step === 'create') {
        this.progressMessage.set($localize`:@@cardref.releases.createError:Échec de la création de la release : ${msg}:error:`);
      }
    } finally {
      this.publishing.set(false);
    }
  }

  protected async syncSearchIndex(mode: 'nonunique' | 'full' = 'nonunique'): Promise<void> {
    if (this.reindexing() || !this.canEditIndex() || this.runningRelease() || this.runningIndex()) return;
    const rel = this.latestRel();
    if (mode === 'full') {
      const ok = await this.confirm.ask(fullIndexConfirmOptions(rel > 0 ? rel : null));
      if (!ok || this.destroyed || !this.canEditIndex() || this.runningRelease() || this.runningIndex()) return;
    }
    const startSection = this.nav.state().section;
    this.reindexing.set(true);
    this.reindexingMode.set(mode);
    try {
      const created = await this.api.createSearchIndexBuild({ mode, releaseVersion: rel > 0 ? rel : undefined });
      this.toast.show(
        $localize`:@@cardref.index.queued:Construction de l'index n°${created.id}:id: (release v${created.releaseVersion}:version:) en file.`,
      );
      await this.refreshOverview({ silent: true });
      if (!this.destroyed && this.nav.state().section === startSection) {
        this.nav.openReleases({ tab: 'releases', page: 1 });
      }
    } catch (err) {
      this.toast.show(errorMessage(err), 'danger');
    } finally {
      this.reindexing.set(false);
      this.reindexingMode.set(null);
    }
  }

  private async regenerateLiveStaleQueue(): Promise<void> {
    this.progressMessage.set($localize`:@@cardref.releases.jsLoadingRefs:Chargement des référentiels…`);
    await this.releaseStatus.refresh({ force: true });
    const pendingItems = this.releaseStatus.staleItems().filter((item) => !!item.reference);
    if (pendingItems.length === 0) return;

    await this.store.ensureReferentialsLoaded();
    const familyCache = new Map<number, FamilyDetailResponse | null>();
    const commonCache = new Map<string, CardDetailResponse | null>();

    for (let i = 0; i < pendingItems.length; i++) {
      const item = pendingItems[i];
      const done = i + 1;
      const total = pendingItems.length;
      const ref = item.reference;
      this.progressMessage.set(
        $localize`:@@cardref.releases.jsRegenStep:Régénération des visuels ${done}:done:/${total}:total: (${ref}:ref:)…`,
      );
      try {
        await this.visualExport.renderAndUploadPrint(ref, {
          reason: 'Auto-regenerate stale visuals on release',
          requireSourceArt: true,
          printHint: item,
          setMetaHint: item.set ?? null,
          familyCache,
          commonCache,
        });
      } catch (err) {
        const msg = errorMessage(err);
        throw new Error(
          $localize`:@@cardref.releases.jsRegenPartialError:${i}:done:/${total}:total: régénéré(s) avant l'échec sur ${ref}:ref: : ${msg}:error:`,
          { cause: err },
        );
      }
    }
  }

  private async refreshOverview(options?: { silent?: boolean }): Promise<void> {
    if (this.refreshInFlight) return;
    const silent = options?.silent ?? false;
    this.refreshInFlight = true;
    if (!silent) {
      this.loadingOverview.set(true);
      this.overviewError.set(null);
    }
    try {
      await this.releaseStatus.refresh({ force: true });
      if (this.destroyed) return;
      const err = this.releaseStatus.error();
      if (err) this.overviewError.set(err);
      else if (silent) this.overviewError.set(null);
    } catch (err) {
      if (!this.destroyed) {
        this.overviewError.set(errorMessage(err));
      }
    } finally {
      this.refreshInFlight = false;
      if (!this.destroyed && !silent) this.loadingOverview.set(false);
    }
  }

  private async loadPending(entityType: string, mine: boolean, page: number): Promise<void> {
    this.pendingAbort?.abort();
    const controller = new AbortController();
    this.pendingAbort = controller;
    const seq = ++this.pendingSeq;
    this.pendingLoading.set(true);
    this.pendingError.set(null);
    const actorId = mine ? this.store.context()?.actorId || null : null;
    try {
      const res = await this.api.getHistory(
        {
          status: 'draft',
          entityType: entityType || null,
          actorId,
          page,
          pageSize: 30,
        },
        controller.signal,
      );
      if (seq !== this.pendingSeq || controller.signal.aborted) return;
      this.pendingItems.set(res.items ?? []);
      this.pendingTotal.set(res.total ?? 0);
      this.pendingPageSize.set(res.pageSize ?? 30);
    } catch (err) {
      if (seq === this.pendingSeq && !controller.signal.aborted) this.pendingError.set(errorMessage(err));
    } finally {
      if (seq === this.pendingSeq) this.pendingLoading.set(false);
    }
  }

  private schedulePolling(): void {
    if (this.pollTimer || this.destroyed) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.refreshOverview({ silent: true }).finally(() => {
        if (!this.destroyed && (this.runningRelease() || this.runningIndex())) {
          this.schedulePolling();
        }
      });
    }, 3000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
