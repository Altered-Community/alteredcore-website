import { DatePipe } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { AdminNavService, type HistoryNavFilters } from '../../../core/admin-nav.service';
import { CardApiService } from '../../../core/card-api.service';
import type {
  BatchDetailResponse,
  ChangeDetailResponse,
  HistoryActionGroupDto,
  HistorySourceFilter,
  HistoryStatusFilter,
  ReleaseSummary,
  RevertOutcomeDto,
} from '../../../core/models';
import { ReferentialStore } from '../../../core/referential.store';
import { AcIcon } from '../../../ui/icon/icon';
import { ToastService } from '../../../ui/toast/toast.service';
import { ChangeDetail } from '../change-detail/change-detail';

@Component({
  selector: 'ac-history-section',
  imports: [AcIcon, ChangeDetail, DatePipe],
  templateUrl: './history-section.html',
  styleUrl: './history-section.scss',
})
export class HistorySection {
  private readonly api = inject(CardApiService);
  protected readonly store = inject(ReferentialStore);
  protected readonly nav = inject(AdminNavService);
  private readonly toast = inject(ToastService);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly items = signal<HistoryActionGroupDto[]>([]);
  protected readonly total = signal(0);
  protected readonly pageSize = signal(30);
  protected readonly draftCount = signal(0);
  protected readonly releases = signal<ReleaseSummary[]>([]);

  protected readonly expandedActionId = signal<string | null>(null);
  protected readonly searchInput = signal('');

  // Shareable detail mode (?change=ID or ?batch=UUID)
  protected readonly detailLoading = signal(false);
  protected readonly detailError = signal<string | null>(null);
  protected readonly changeDetail = signal<ChangeDetailResponse | null>(null);
  protected readonly batchDetail = signal<BatchDetailResponse | null>(null);

  private listSeq = 0;
  private detailSeq = 0;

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
    return !!(
      f.domain ||
      f.level ||
      f.familyId ||
      f.printRef ||
      f.entityType ||
      f.entityKey ||
      f.status ||
      f.releaseVersion ||
      f.category ||
      f.mine ||
      f.source ||
      f.q
    );
  });

  constructor() {
    void this.loadReleases();
    effect(() => {
      const f = this.filters();
      this.searchInput.set(f.q);
      if (f.changeId) {
        void this.loadChangeDetail(f.changeId);
      } else if (f.batchId) {
        void this.loadBatchDetail(f.batchId);
      } else {
        this.changeDetail.set(null);
        this.batchDetail.set(null);
        void this.loadList(f);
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

  private async loadList(f: HistoryNavFilters): Promise<void> {
    const seq = ++this.listSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const actorId = f.mine ? this.store.context()?.actorId || null : null;
      const res = await this.api.getHistory({
        domain: f.domain || null,
        level: f.level,
        familyId: f.familyId,
        printReference: f.printRef,
        entityType: f.entityType || null,
        entityKey: f.entityKey || null,
        status: f.status || null,
        releaseVersion: f.releaseVersion,
        category: f.category || null,
        actorId,
        source: f.source || null,
        q: f.q.trim() || null,
        page: f.page,
        pageSize: 30,
      });
      if (seq !== this.listSeq) return;
      this.items.set(res.items ?? []);
      this.total.set(res.total ?? 0);
      this.pageSize.set(res.pageSize ?? 30);
      this.draftCount.set(res.draftCount ?? 0);
    } catch (err) {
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
    const s = (status === 'draft' || status === 'published' || status === 'reverted' ? status : '') as HistoryStatusFilter;
    this.nav.openHistory({
      status: s,
      releaseVersion: s === 'draft' ? null : this.filters().releaseVersion,
      page: 1,
    });
  }

  protected setRelease(raw: string): void {
    const ver = raw && /^\d+$/.test(raw) ? Number(raw) : null;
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
    this.nav.openHistory({ q: this.searchInput().trim(), page: 1 });
  }

  protected clearCardScope(): void {
    this.nav.openHistory({ familyId: null, printRef: null, level: null, entityType: '', entityKey: '', page: 1 });
  }

  protected goToPage(page: number): void {
    this.nav.openHistory({ page: Math.max(1, page) });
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
    void this.loadList(this.filters());
  }

  protected domainLabel(domain: string): string {
    switch (domain) {
      case 'cards':
        return $localize`:@@history.domainCards:Cartes`;
      case 'effects':
        return $localize`:@@history.domainEffects:Effets & Rappels`;
      case 'catalog':
        return $localize`:@@history.domainCatalog:Catalogue`;
      case 'lore_rulings':
        return $localize`:@@history.domainLoreRulings:Lore & Q&R`;
      case 'formats_banlists':
        return $localize`:@@history.domainFormatsBanlists:Formats & Banlists`;
      default:
        return domain;
    }
  }

  protected levelLabel(level: 1 | 2 | 3 | null): string {
    switch (level) {
      case 1:
        return $localize`:@@history.level1Short:Niv. 1 · Famille`;
      case 2:
        return $localize`:@@history.level2Short:Niv. 2 · Variante`;
      case 3:
        return $localize`:@@history.level3Short:Niv. 3 · Édition`;
      default:
        return '';
    }
  }

  protected categoryLabel(cat: string | null): string {
    switch (cat) {
      case 'form':
        return $localize`:@@category.form:Forme`;
      case 'rewording':
        return $localize`:@@category.rewording:Reformulation`;
      case 'correction':
        return $localize`:@@category.correction:Correction`;
      case 'balancing':
        return $localize`:@@category.balancing:Équilibrage`;
      default:
        return '';
    }
  }
}
