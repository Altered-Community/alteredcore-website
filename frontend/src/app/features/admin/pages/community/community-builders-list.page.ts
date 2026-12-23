import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { hasControlOrBackslash, isSafeRelativePath, safeHttpUrl } from '../../../../core/http/safe-url';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { formatShortDate } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminCommunityBuilderItem, AdminMoveDirection } from '../../core/admin.models';
import { AdminFeatureInactiveBanner, AdminPageHeader, AdminPagination } from '../../ui';

@Component({
  selector: 'app-admin-community-builders-list-page',
  imports: [
    RouterLink,
    AcButton,
    AcIconButton,
    AcIcon,
    AcTextValue,
    AdminFeatureInactiveBanner,
    AdminPageHeader,
    AdminPagination,
  ],
  templateUrl: './community-builders-list.page.html',
  styleUrl: './community-builders-list.page.scss',
})
export class AdminCommunityBuildersListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  protected readonly items = signal<AdminCommunityBuilderItem[]>([]);
  protected readonly featureActive = signal(true);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected readonly query = signal('');
  protected readonly page = signal(1);
  protected readonly total = signal(0);
  protected readonly totalPages = signal(1);

  protected readonly canCreate = computed(() => this.session.canCreate('community-builders'));
  protected readonly canEdit = computed(() => this.session.canEdit('community-builders'));
  protected readonly canPublish = computed(() => this.session.canPublish('community-builders'));
  protected readonly canDelete = computed(() => this.session.canDelete('community-builders'));
  protected readonly hasFilters = computed(() => this.query().trim() !== '');

  protected readonly pageTitle = $localize`:@@admin.communityBuilders.listTitle:Builders communautaires`;
  protected readonly searchPlaceholder = $localize`:@@admin.communityBuilders.searchPlaceholder:Titre ou URL…`;
  protected readonly showLabel = $localize`:@@admin.common.show:Afficher`;
  protected readonly hideLabel = $localize`:@@admin.common.hide:Masquer`;
  protected readonly moveUpLabel = $localize`:@@admin.common.moveUp:Monter`;
  protected readonly moveDownLabel = $localize`:@@admin.common.moveDown:Descendre`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const q = qp.get('q') ?? '';
      const p = Number(qp.get('page') ?? 1);
      const page = Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1;
      const key = this.buildQueryKey(q, page);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.query.set(q);
      this.page.set(page);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listCommunityBuilders({
        q: this.query().trim() || undefined,
        page: this.page(),
        pageSize: 20,
      });
      if (seq !== this.loadSeq) return;
      this.items.set(res.items);
      this.total.set(res.total);
      this.page.set(res.page);
      this.totalPages.set(Math.max(1, res.totalPages));
      this.featureActive.set(res.featureActive);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(
          err,
          $localize`:@@admin.communityBuilders.loadError:Impossible de charger les builders communautaires.`,
        ),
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

  protected onSearch(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected resetFilters(): void {
    this.query.set('');
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.syncQueryParams();
    void this.load();
  }

  protected imageUrl(raw: string | null): string | null {
    const trimmed = raw?.trim() ?? '';
    if (!trimmed || hasControlOrBackslash(trimmed) || trimmed.startsWith('//')) return null;
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return safeHttpUrl(trimmed);
    const candidate = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return isSafeRelativePath(candidate) ? this.bootstrap.siteUrl(candidate) : null;
  }

  protected safeUrl(raw: string): string | null {
    return safeHttpUrl(raw);
  }

  protected fmtDate(raw?: string | null): string {
    return formatShortDate(raw);
  }

  protected async toggleVisible(row: AdminCommunityBuilderItem): Promise<void> {
    if (!this.canPublish() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      const res = await this.api.toggleCommunityBuilderVisible(row.id);
      this.items.update((list) =>
        list.map((it) => (it.id === row.id ? { ...it, isVisible: res.isVisible } : it)),
      );
      this.session.notify($localize`:@@admin.communityBuilders.visibilityUpdated:Visibilité mise à jour.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.communityBuilders.toggleError:Impossible de modifier la visibilité.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async move(row: AdminCommunityBuilderItem, direction: AdminMoveDirection): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    this.busyId.set(row.id);
    try {
      await this.api.moveCommunityBuilder(row.id, direction);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.communityBuilders.moveError:Impossible de réordonner les entrées.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async deleteItem(row: AdminCommunityBuilderItem): Promise<void> {
    if (!this.canDelete() || this.busyId() !== null) return;
    const title = row.title;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.communityBuilders.deleteTitle:Supprimer l’entrée`,
        message: $localize`:@@admin.communityBuilders.deleteMessage:Supprimer définitivement « ${title}:title: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(row.id);
    try {
      await this.api.deleteCommunityBuilder(row.id);
      this.session.notify($localize`:@@admin.communityBuilders.deleted:Entrée supprimée.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.communityBuilders.deleteError:Impossible de supprimer l’entrée.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  private buildQueryKey(q: string, page: number): string {
    return JSON.stringify([q, page]);
  }

  private syncQueryParams(): void {
    const q = this.query().trim();
    const page = this.page() > 1 ? this.page() : 1;
    this.lastQueryKey = this.buildQueryKey(q, page);
    const queryParams: Record<string, string | number | null> = {
      q: q || null,
      page: page > 1 ? page : null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
