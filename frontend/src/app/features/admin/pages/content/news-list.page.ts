import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { formatShortDate } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminNewsListItem } from '../../core/admin.models';
import { AdminPageHeader, AdminPagination } from '../../ui';

@Component({
  selector: 'app-admin-news-list-page',
  imports: [RouterLink, AcButton, AcIconButton, AcIcon, AcTextValue, AdminPageHeader, AdminPagination],
  templateUrl: './news-list.page.html',
  styleUrl: './news-list.page.scss',
})
export class AdminNewsListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  protected readonly items = signal<AdminNewsListItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected readonly query = signal('');
  protected readonly dateFilter = signal('');
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly totalPages = signal(1);

  protected readonly canCreate = computed(() => this.session.canCreate('news'));
  protected readonly canEdit = computed(() => this.session.canEdit('news'));
  protected readonly canPublish = computed(() => this.session.canPublish('news'));
  protected readonly canDelete = computed(() => this.session.canDelete('news'));
  protected readonly hasFilters = computed(() => this.query().trim() !== '' || this.dateFilter().trim() !== '');

  protected readonly pageTitle = $localize`:@@admin.news.listTitle:Actualités`;
  protected readonly searchPlaceholder = $localize`:@@admin.news.searchPlaceholder:Titre EN ou FR…`;
  protected readonly datePlaceholder = $localize`:@@admin.news.datePlaceholder:Date (ex. 2026-12)`;
  protected readonly previewLabel = $localize`:@@admin.news.actionPreview:Prévisualiser`;
  protected readonly newsletterLabel = $localize`:@@admin.news.actionNewsletter:E-mail newsletter`;
  protected readonly pinLabel = $localize`:@@admin.news.actionPin:Épingler`;
  protected readonly unpinLabel = $localize`:@@admin.news.actionUnpin:Désépingler`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const q = qp.get('q') ?? '';
      const date = qp.get('date') ?? '';
      const p = Number(qp.get('page') ?? 1);
      const page = Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
      const key = this.buildQueryKey(q, date, page);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.query.set(q);
      this.dateFilter.set(date);
      this.page.set(page);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listNews({
        q: this.query().trim() || undefined,
        date: this.dateFilter().trim() || undefined,
        page: this.page(),
        pageSize: 20,
      });
      if (seq !== this.loadSeq) return;
      this.items.set(res.items);
      this.total.set(res.total);
      this.page.set(res.page);
      this.totalPages.set(Math.max(1, res.totalPages));
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.news.loadError:Impossible de charger les actualités.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onQueryInput(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  protected onDateInput(event: Event): void {
    this.dateFilter.set((event.target as HTMLInputElement).value);
  }

  protected onSearch(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected resetFilters(): void {
    this.query.set('');
    this.dateFilter.set('');
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.syncQueryParams();
    void this.load();
  }

  protected previewUrl(row: AdminNewsListItem): string {
    return this.bootstrap.siteUrl(`/pages/news-detail?id=${row.id}&preview=1`);
  }

  protected fmtDate(row: AdminNewsListItem): string {
    return formatShortDate(row.publishedAt ?? row.createdAt);
  }

  protected async togglePin(row: AdminNewsListItem): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      const res = await this.api.toggleNewsPin(row.id);
      this.session.notify(
        res.isPinned
          ? $localize`:@@admin.news.pinned:Actualité épinglée.`
          : $localize`:@@admin.news.unpinned:Actualité désépinglée.`,
      );
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.news.pinError:Impossible de modifier l’épinglage.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async deleteItem(row: AdminNewsListItem): Promise<void> {
    if (!this.canDelete() || this.busyId() !== null) return;
    const title = row.titleFr || row.titleEn || `#${row.id}`;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.news.deleteTitle:Supprimer l’actualité`,
        message: $localize`:@@admin.news.deleteMessage:Supprimer définitivement « ${title}:title: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(row.id);
    try {
      await this.api.deleteNews(row.id);
      this.session.notify($localize`:@@admin.news.deleted:Actualité supprimée.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.news.deleteError:Impossible de supprimer l’actualité.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  private buildQueryKey(q: string, date: string, page: number): string {
    return JSON.stringify([q, date, page]);
  }

  private syncQueryParams(): void {
    const q = this.query().trim();
    const date = this.dateFilter().trim();
    const page = this.page() > 1 ? this.page() : 1;
    this.lastQueryKey = this.buildQueryKey(q, date, page);
    const queryParams: Record<string, string | number | null> = {
      q: q || null,
      date: date || null,
      page: page > 1 ? page : null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
