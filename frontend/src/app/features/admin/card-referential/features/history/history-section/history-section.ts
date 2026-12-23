import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type HistoryNavFilters } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import { entityLabel } from '../../../core/entity-labels';
import type {
  BatchDetailResponse,
  ChangeDetailResponse,
  HistoryActionGroupDto,
  HistoryLifecycleFilter,
  HistoryRevertStateFilter,
  HistorySourceFilter,
  RevertOutcomeDto,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ReleaseStatusService } from '../../../core/release-status.service';
import { checkboxChecked, errorMessage, inputValue, selectValue } from '../../../core/utils';
import { ActionGroupCard } from '../../../ui/action-group-card/action-group-card';
import { AcIcon } from '@ac/ui/icon';
import { AdminPagination } from '../../../../ui/admin-pagination/admin-pagination';
import { ReferentialHeaderActions } from '../../../ui/referential-header-actions/referential-header-actions';
import { ToastService } from '../../../ui/toast/toast.service';
import { ChangeDetail } from '../change-detail/change-detail';
import { HISTORY_CATEGORIES, categoryLabel, domainLabel, levelLabel } from '../history-labels';

@Component({
  selector: 'ac-history-section',
  imports: [AcIcon, ActionGroupCard, AdminPagination, ChangeDetail, ReferentialHeaderActions],
  templateUrl: './history-section.html',
  styleUrl: './history-section.scss',
})
export class HistorySection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  protected readonly releaseStatus = inject(ReleaseStatusService);
  private readonly toast = inject(ToastService);

  protected readonly categories = HISTORY_CATEGORIES;
  protected readonly inputValue = inputValue;
  protected readonly selectValue = selectValue;
  protected readonly checkboxChecked = checkboxChecked;
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<HistoryActionGroupDto[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(30);
  protected readonly draftCount = signal(0);

  protected readonly expandedActionId = signal<string | null>(null);
  protected readonly searchInput = signal('');
  private readonly defaultPageSize = 30;

  // Shareable detail mode (?change=ID or ?batch=UUID)
  protected readonly detailLoading = signal(false);
  protected readonly detailError = signal<string | null>(null);
  protected readonly changeDetail = signal<ChangeDetailResponse | null>(null);
  protected readonly batchDetail = signal<BatchDetailResponse | null>(null);

  private listSeq = 0;
  private detailSeq = 0;
  private listAbort: AbortController | null = null;
  private detailAbort: AbortController | null = null;

  protected readonly filters = computed<HistoryNavFilters>(() => this.nav.state().history);
  protected readonly isDetailMode = computed(() => !!(this.filters().changeId || this.filters().batchId));
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));
  protected readonly publishedReleases = this.releaseStatus.publishedReleases;
  protected readonly showCardLevels = computed(() => {
    const f = this.filters();
    return f.domain === 'cards' || f.familyId !== null || f.printRef !== null;
  });

  protected readonly hasActiveFilters = computed(() => {
    const f = this.filters();
    const hasActorFilter = f.mine && !!this.store.context()?.actorId;
    return !!(
      f.domain ||
      f.level ||
      f.familyId ||
      f.printRef ||
      f.entityType ||
      f.entityKey ||
      f.status ||
      f.revertState ||
      f.releaseVersion ||
      f.category ||
      hasActorFilter ||
      f.source ||
      f.q
    );
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.listAbort?.abort();
      this.detailAbort?.abort();
    });
    void this.releaseStatus.refresh();
    effect(() => {
      const f = this.filters();
      this.searchInput.set(f.q);
      if (f.changeId) {
        this.listSeq++;
        this.listAbort?.abort();
        this.loading.set(false);
        this.expandedActionId.set(null);
        void this.loadChangeDetail(f.changeId);
      } else if (f.batchId) {
        this.listSeq++;
        this.listAbort?.abort();
        this.loading.set(false);
        this.expandedActionId.set(null);
        void this.loadBatchDetail(f.batchId);
      } else {
        // Only track store.context() when filtering by "mine" so unrelated context updates do not refetch.
        const actorId = f.mine ? (this.store.context()?.actorId || null) : null;
        this.detailSeq++;
        this.detailAbort?.abort();
        this.detailLoading.set(false);
        this.detailError.set(null);
        this.changeDetail.set(null);
        this.batchDetail.set(null);
        this.expandedActionId.set(null);
        void this.loadList(f, actorId);
      }
    });
  }

  private async loadList(f: HistoryNavFilters, actorId: string | null): Promise<void> {
    const seq = ++this.listSeq;
    this.listAbort?.abort();
    const controller = new AbortController();
    this.listAbort = controller;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getHistory(
        {
          domain: f.domain || null,
          level: f.level,
          familyId: f.familyId,
          printReference: f.printRef,
          entityType: f.entityType || null,
          entityKey: f.entityKey || null,
          status: f.status || null,
          revertState: f.revertState || null,
          releaseVersion: f.releaseVersion,
          category: f.category || null,
          actorId,
          source: f.source || null,
          q: f.q.trim() || null,
          page: f.page,
          pageSize: this.defaultPageSize,
        },
        controller.signal,
      );
      if (seq !== this.listSeq || controller.signal.aborted) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? this.defaultPageSize);
      this.draftCount.set(res.draftCount ?? 0);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq === this.listSeq && !controller.signal.aborted) {
        this.error.set(errorMessage(err));
      }
    } finally {
      if (seq === this.listSeq) this.loading.set(false);
    }
  }

  private async loadChangeDetail(id: number): Promise<void> {
    const seq = ++this.detailSeq;
    this.detailAbort?.abort();
    const controller = new AbortController();
    this.detailAbort = controller;
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.batchDetail.set(null);
    try {
      const res = await this.api.getHistoryChange(id, controller.signal);
      if (seq !== this.detailSeq || controller.signal.aborted) return;
      this.changeDetail.set(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq === this.detailSeq && !controller.signal.aborted) {
        this.changeDetail.set(null);
        this.detailError.set(errorMessage(err));
      }
    } finally {
      if (seq === this.detailSeq) this.detailLoading.set(false);
    }
  }

  private async loadBatchDetail(batchId: string): Promise<void> {
    const seq = ++this.detailSeq;
    this.detailAbort?.abort();
    const controller = new AbortController();
    this.detailAbort = controller;
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.changeDetail.set(null);
    try {
      const res = await this.api.getHistoryBatch(batchId, controller.signal);
      if (seq !== this.detailSeq || controller.signal.aborted) return;
      this.batchDetail.set(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq === this.detailSeq && !controller.signal.aborted) {
        this.batchDetail.set(null);
        this.detailError.set(errorMessage(err));
      }
    } finally {
      if (seq === this.detailSeq) this.detailLoading.set(false);
    }
  }

  protected setDomain(domain: string): void {
    this.nav.openHistory({
      domain,
      level: domain === 'cards' ? this.filters().level : null,
      familyId: domain === 'cards' || domain === '' ? this.filters().familyId : null,
      printRef: domain === 'cards' || domain === '' ? this.filters().printRef : null,
      entityType: '',
      entityKey: '',
      page: 1,
      changeId: null,
      batchId: null,
    });
  }

  protected setLevel(level: 1 | 2 | 3 | null): void {
    this.nav.openHistory({ domain: 'cards', level, page: 1 });
  }

  protected setStatus(status: string): void {
    const s = (status === 'draft' || status === 'published' ? status : '') as HistoryLifecycleFilter;
    this.nav.openHistory({
      status: s,
      releaseVersion: s === 'draft' ? null : this.filters().releaseVersion,
      page: 1,
    });
  }

  protected setRevertState(raw: string): void {
    const r = (raw === 'active' || raw === 'reverted' || raw === 'revert_action' ? raw : '') as HistoryRevertStateFilter;
    this.nav.openHistory({ revertState: r, page: 1 });
  }

  protected setRelease(raw: string): void {
    const ver = raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
    this.nav.openHistory({
      releaseVersion: ver,
      status: ver ? 'published' : '',
      page: 1,
    });
  }

  protected setCategory(category: string): void {
    this.nav.openHistory({ category, page: 1 });
  }

  protected setSource(source: string): void {
    const s = (source === 'admin' || source === 'import' ? source : '') as HistorySourceFilter;
    this.nav.openHistory({ source: s, page: 1 });
  }

  protected setMine(mine: boolean): void {
    this.nav.openHistory({ mine, page: 1 });
  }

  protected submitSearch(event: Event): void {
    event.preventDefault();
    this.nav.openHistory({ q: this.searchInput().trim(), page: 1 }, true);
  }

  protected clearCardScope(): void {
    this.nav.openHistory({ familyId: null, printRef: null, level: null, entityType: '', entityKey: '', page: 1 });
  }

  protected goToPage(page: number): void {
    this.nav.openHistory({ page: Math.max(1, page) }, true);
  }

  protected toggleExpand(actionId: string): void {
    this.expandedActionId.update((cur) => (cur === actionId ? null : actionId));
  }

  protected openItemDetail(item: HistoryActionGroupDto): void {
    if (item.batchId && item.changeCount > 1) {
      this.nav.openHistoryBatch(item.batchId);
    } else {
      this.nav.openHistoryChange(item.primaryChangeId);
    }
  }

  protected async copyCurrentUrl(): Promise<void> {
    const url = window.location.href;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        this.toast.show($localize`:@@cardref.history.linkCopied:Lien copié dans le presse-papiers.`);
        return;
      }
      if (this.fallbackCopyText(url)) {
        this.toast.show($localize`:@@cardref.history.linkCopied:Lien copié dans le presse-papiers.`);
        return;
      }
      throw new Error('Clipboard API unavailable');
    } catch {
      this.toast.show($localize`:@@cardref.history.linkCopyFailed:Impossible de copier le lien.`, 'danger');
    }
  }

  private fallbackCopyText(text: string): boolean {
    if (typeof document.execCommand !== 'function') return false;
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    try {
      area.select();
      return document.execCommand('copy');
    } finally {
      area.remove();
    }
  }

  protected onDetailReverted(outcome: RevertOutcomeDto): void {
    void this.releaseStatus.refresh();
    const createdIds = outcome.createdChangeIds ?? [];
    if (outcome.mode === 'discard_draft') {
      this.nav.closeHistoryDetail();
    } else if (outcome.createdBatchId && createdIds.length > 1) {
      this.nav.openHistoryBatch(outcome.createdBatchId);
    } else if (createdIds.length > 0) {
      this.nav.openHistoryChange(createdIds[0]);
    } else {
      const f = this.filters();
      if (f.changeId) void this.loadChangeDetail(f.changeId);
      else if (f.batchId) void this.loadBatchDetail(f.batchId);
    }
  }

  protected onListReverted(): void {
    this.expandedActionId.set(null);
    void this.releaseStatus.refresh();
    const f = this.filters();
    const actorId = f.mine ? this.store.context()?.actorId || null : null;
    void this.loadList(f, actorId);
  }

  protected readonly domainLabel = domainLabel;
  protected readonly levelLabel = levelLabel;
  protected readonly categoryLabel = categoryLabel;
  protected readonly entityLabel = entityLabel;
}
