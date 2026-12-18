import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type HistoryNavFilters } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type {
  BatchDetailResponse,
  ChangeCategory,
  ChangeDetailResponse,
  HistoryActionGroupDto,
  HistoryLifecycleFilter,
  HistoryRevertStateFilter,
  HistorySourceFilter,
  ReleaseSummary,
  RevertOutcomeDto,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { ConfirmService } from '../../../ui/confirm-dialog/confirm.service';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { ChangeDetail } from '../change-detail/change-detail';
import { categoryLabel, domainLabel, levelLabel } from '../history-labels';

@Component({
  selector: 'ac-history-section',
  imports: [AcIcon, ChangeDetail, DatePipe],
  templateUrl: './history-section.html',
  styleUrl: './history-section.scss',
})
export class HistorySection {
  private readonly api = inject(CardApiService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly toast = inject(ToastService);
  private readonly confirm = inject(ConfirmService);

  protected readonly bulkBusy = signal(false);
  protected readonly selectedDraftIds = signal<number[]>([]);
  protected readonly reclassifyCategory = signal<ChangeCategory>('correction');

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<HistoryActionGroupDto[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(30);
  protected readonly draftCount = signal(0);
  protected readonly releases = signal<ReleaseSummary[]>([]);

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

  protected readonly filters = computed<HistoryNavFilters>(() => this.nav.state().history);
  protected readonly isDetailMode = computed(() => !!(this.filters().changeId || this.filters().batchId));
  protected readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / Math.max(1, this.pageSize()))));
  protected readonly publishedReleases = computed(() =>
    this.releases()
      .filter((r) => r.status === 'Published')
      .sort((a, b) => b.version - a.version),
  );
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
    this.destroyRef.onDestroy(() => this.listAbort?.abort());
    void this.loadReleases();
    effect(() => {
      const f = this.filters();
      const actorId = this.store.context()?.actorId || null;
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
        this.detailSeq++;
        this.detailLoading.set(false);
        this.detailError.set(null);
        this.changeDetail.set(null);
        this.batchDetail.set(null);
        this.expandedActionId.set(null);
        void this.loadList(f, f.mine ? actorId : null);
      }
    });
  }

  private async loadReleases(): Promise<void> {
    try {
      const res = await this.api.getReleases();
      this.releases.set(res.releases ?? []);
    } catch {
      // Optional dropdown enrichment
    }
  }

  private async loadList(f: HistoryNavFilters, actorId: string | null): Promise<void> {
    const seq = ++this.listSeq;
    this.listAbort?.abort();
    const controller = new AbortController();
    this.listAbort = controller;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getHistory({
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
      }, controller.signal);
      if (seq !== this.listSeq) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? this.defaultPageSize);
      this.draftCount.set(res.draftCount ?? 0);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq === this.listSeq) {
        this.error.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.listSeq) this.loading.set(false);
    }
  }

  private async loadChangeDetail(id: number): Promise<void> {
    const seq = ++this.detailSeq;
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.batchDetail.set(null);
    try {
      const res = await this.api.getHistoryChange(id);
      if (seq !== this.detailSeq) return;
      this.changeDetail.set(res);
    } catch (err) {
      if (seq === this.detailSeq) {
        this.changeDetail.set(null);
        this.detailError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === this.detailSeq) this.detailLoading.set(false);
    }
  }

  private async loadBatchDetail(batchId: string): Promise<void> {
    const seq = ++this.detailSeq;
    this.detailLoading.set(true);
    this.detailError.set(null);
    this.changeDetail.set(null);
    try {
      const res = await this.api.getHistoryBatch(batchId);
      if (seq !== this.detailSeq) return;
      this.batchDetail.set(res);
    } catch (err) {
      if (seq === this.detailSeq) {
        this.batchDetail.set(null);
        this.detailError.set(err instanceof Error ? err.message : String(err));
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
      status: ver ? 'published' : this.filters().status,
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
    try {
      await navigator.clipboard.writeText(window.location.href);
      this.toast.show($localize`:@@history.linkCopied:Lien copié dans le presse-papiers.`);
    } catch {
      this.toast.show($localize`:@@history.linkCopyFailed:Impossible de copier le lien.`, 'danger');
    }
  }

  protected onDetailReverted(outcome: RevertOutcomeDto): void {
    if (outcome.mode === 'discard_draft') {
      // Discarded draft no longer exists -> return to list view!
      this.nav.closeHistoryDetail();
    } else if (outcome.createdBatchId && outcome.createdChangeIds.length > 1) {
      this.nav.openHistoryBatch(outcome.createdBatchId);
    } else if (outcome.createdChangeIds.length > 0) {
      this.nav.openHistoryChange(outcome.createdChangeIds[0]);
    } else {
      const f = this.filters();
      if (f.changeId) void this.loadChangeDetail(f.changeId);
      else if (f.batchId) void this.loadBatchDetail(f.batchId);
    }
  }

  protected onListReverted(): void {
    this.expandedActionId.set(null);
    this.selectedDraftIds.set([]);
    const f = this.filters();
    const actorId = f.mine ? this.store.context()?.actorId || null : null;
    void this.loadList(f, actorId);
  }

  protected toggleDraftSelection(changeId: number, checked: boolean): void {
    this.selectedDraftIds.update((ids) =>
      checked ? (ids.includes(changeId) ? ids : [...ids, changeId]) : ids.filter((id) => id !== changeId),
    );
  }

  protected async discardAllDrafts(): Promise<void> {
    if (this.bulkBusy()) return;
    const ok = await this.confirm.ask({
      title: $localize`:@@history.discardAllTitle:Supprimer tous les brouillons ?`,
      message: $localize`:@@history.discardAllMessage:Toutes les modifications en brouillon (${this.draftCount()}:count:) seront annulées et leurs données restaurées.`,
      confirmLabel: $localize`:@@history.discardAllConfirm:Tout annuler`,
      danger: true,
    });
    if (!ok) return;
    this.bulkBusy.set(true);
    try {
      const outcome = await this.api.discardAllDrafts(false, 'Bulk discard all drafts');
      if (!outcome.ok) {
        this.toast.show(outcome.conflict?.message ?? outcome.error ?? $localize`:@@history.discardAllFailed:Impossible de supprimer tous les brouillons.`, 'danger');
        return;
      }
      this.toast.show($localize`:@@history.discardAllSuccess:Tous les brouillons (${outcome.revertedChangeIds.length}:count:) ont été annulés.`);
      this.onListReverted();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.bulkBusy.set(false);
    }
  }

  protected async reclassifySelectedDrafts(): Promise<void> {
    const ids = this.selectedDraftIds();
    if (ids.length === 0 || this.bulkBusy()) return;
    this.bulkBusy.set(true);
    try {
      const res = await this.api.reclassifyDrafts(ids, this.reclassifyCategory());
      this.toast.show($localize`:@@history.reclassifySuccess:${res.updated}:count: brouillon(s) reclassifié(s).`);
      this.onListReverted();
    } catch (err) {
      this.toast.show(err instanceof Error ? err.message : String(err), 'danger');
    } finally {
      this.bulkBusy.set(false);
    }
  }

  protected readonly domainLabel = domainLabel;
  protected readonly levelLabel = levelLabel;
  protected readonly categoryLabel = categoryLabel;
}
