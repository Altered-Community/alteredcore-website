import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { safeHttpUrl } from '../../../../core/http/safe-url';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { formatShortDate } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type {
  AdminCategoryItem,
  AdminMoveDirection,
  AdminProjectItem,
} from '../../core/admin.models';
import { AdminPageHeader, AdminPagination } from '../../ui';

@Component({
  selector: 'app-admin-projects-list-page',
  imports: [RouterLink, AcButton, AcIconButton, AcIcon, AcTextValue, AdminPageHeader, AdminPagination],
  templateUrl: './projects-list.page.html',
  styleUrl: './projects-list.page.scss',
})
export class AdminProjectsListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  protected readonly items = signal<AdminProjectItem[]>([]);
  protected readonly categories = signal<AdminCategoryItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected readonly query = signal('');
  protected readonly source = signal<'' | 'admin' | 'user'>('');
  protected readonly status = signal<'' | 'pending' | 'hidden'>('');
  protected readonly cat = signal('');
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly totalPages = signal(1);
  protected readonly pendingCount = signal(0);

  protected readonly canCreate = computed(() => this.session.canCreate('projects'));
  protected readonly canEdit = computed(() => this.session.canEdit('projects'));
  protected readonly canPublish = computed(() => this.session.canPublish('projects'));
  protected readonly canDelete = computed(() => this.session.canDelete('projects'));
  protected readonly hasFilters = computed(
    () =>
      this.query().trim() !== '' ||
      this.source() !== '' ||
      this.status() !== '' ||
      this.cat() !== '',
  );

  protected readonly pendingBadgeLabel = computed(() => {
    const count = this.pendingCount();
    return $localize`:@@admin.projects.pendingBadge:${count}:count: en attente`;
  });

  protected readonly pageTitle = $localize`:@@admin.projects.listTitle:Projets communautaires`;
  protected readonly searchPlaceholder = $localize`:@@admin.projects.searchPlaceholder:Titre, URL, auteur…`;
  protected readonly approveLabel = $localize`:@@admin.projects.actionApprove:Approuver`;
  protected readonly showLabel = $localize`:@@admin.common.show:Afficher`;
  protected readonly hideLabel = $localize`:@@admin.common.hide:Masquer`;
  protected readonly moveUpLabel = $localize`:@@admin.common.moveUp:Monter`;
  protected readonly moveDownLabel = $localize`:@@admin.common.moveDown:Descendre`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    void this.loadCategories();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const q = qp.get('q') ?? '';
      const src = qp.get('source');
      const source: '' | 'admin' | 'user' = src === 'admin' || src === 'user' ? src : '';
      const st = qp.get('status');
      const status: '' | 'pending' | 'hidden' = st === 'pending' || st === 'hidden' ? st : '';
      const cat = qp.get('cat') ?? '';
      const p = Number(qp.get('page') ?? 1);
      const page = Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
      const key = this.buildQueryKey(q, source, status, cat, page);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.query.set(q);
      this.source.set(source);
      this.status.set(status);
      this.cat.set(cat);
      this.page.set(page);
      void this.load();
    });
  }

  private async loadCategories(): Promise<void> {
    try {
      const res = await this.api.listProjectCategories();
      this.categories.set(res.items);
    } catch {
      // Non-fatal if user lacks project-categories section.
    }
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listProjects({
        q: this.query().trim() || undefined,
        source: this.source() || undefined,
        status: this.status() || undefined,
        cat: this.cat() || undefined,
        page: this.page(),
        pageSize: 20,
      });
      if (seq !== this.loadSeq) return;
      this.items.set(res.items);
      this.total.set(res.total);
      this.page.set(res.page);
      this.totalPages.set(Math.max(1, res.totalPages));
      this.pendingCount.set(res.pendingCount);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.projects.loadError:Impossible de charger les projets.`),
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

  protected onSourceChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.source.set(val === 'admin' || val === 'user' ? val : '');
  }

  protected onStatusChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.status.set(val === 'pending' || val === 'hidden' ? val : '');
  }

  protected onCatChange(event: Event): void {
    this.cat.set((event.target as HTMLSelectElement).value);
  }

  protected onSearch(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected filterPending(): void {
    this.status.set('pending');
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected resetFilters(): void {
    this.query.set('');
    this.source.set('');
    this.status.set('');
    this.cat.set('');
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.syncQueryParams();
    void this.load();
  }

  protected fmtDate(raw?: string | null): string {
    return formatShortDate(raw);
  }

  protected safeUrl(raw: string): string | null {
    return safeHttpUrl(raw);
  }

  protected async approve(row: AdminProjectItem): Promise<void> {
    if (!this.canPublish() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      await this.api.toggleProjectApproved(row.id);
      this.session.notify($localize`:@@admin.projects.approved:Projet approuvé et rendu visible.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.projects.approveError:Impossible d’approuver le projet.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async toggleVisible(row: AdminProjectItem): Promise<void> {
    if (!this.canPublish() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      const res = await this.api.toggleProjectVisible(row.id);
      this.items.update((list) =>
        list.map((it) => (it.id === row.id ? { ...it, isVisible: res.isVisible } : it)),
      );
      this.session.notify($localize`:@@admin.projects.visibilityUpdated:Visibilité du projet mise à jour.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.projects.toggleError:Impossible de modifier la visibilité.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async move(row: AdminProjectItem, direction: AdminMoveDirection): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      await this.api.moveProject(row.id, direction);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.projects.moveError:Impossible de réordonner les projets.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async deleteItem(row: AdminProjectItem): Promise<void> {
    if (!this.canDelete() || this.busyId() !== null) return;
    const title = row.title;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.projects.deleteTitle:Supprimer le projet`,
        message: $localize`:@@admin.projects.deleteMessage:Supprimer définitivement « ${title}:title: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(row.id);
    try {
      await this.api.deleteProject(row.id);
      this.session.notify($localize`:@@admin.projects.deleted:Projet supprimé.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.projects.deleteError:Impossible de supprimer le projet.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  private buildQueryKey(
    q: string,
    source: '' | 'admin' | 'user',
    status: '' | 'pending' | 'hidden',
    cat: string,
    page: number,
  ): string {
    return JSON.stringify([q, source, status, cat, page]);
  }

  private syncQueryParams(): void {
    const q = this.query().trim();
    const source = this.source();
    const status = this.status();
    const cat = this.cat();
    const page = this.page() > 1 ? this.page() : 1;
    this.lastQueryKey = this.buildQueryKey(q, source, status, cat, page);
    const queryParams: Record<string, string | number | null> = {
      q: q || null,
      source: source || null,
      status: status || null,
      cat: cat || null,
      page: page > 1 ? page : null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
