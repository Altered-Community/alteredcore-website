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
import { AdminSessionService } from '../../core/admin-session.service';
import type {
  AdminCorePageItem,
  AdminCustomPageItem,
  AdminFeaturePageItem,
} from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-pages-list-page',
  imports: [RouterLink, AcButton, AcIconButton, AcIcon, AcTextValue, AdminPageHeader],
  templateUrl: './pages-list.page.html',
  styleUrl: './pages-list.page.scss',
})
export class AdminPagesListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  private readonly rawCustomPages = signal<AdminCustomPageItem[]>([]);
  protected readonly featurePages = signal<AdminFeaturePageItem[]>([]);
  protected readonly corePages = signal<AdminCorePageItem[]>([]);

  protected readonly customPages = computed(() =>
    this.rawCustomPages().filter((p) => p.type !== 'code'),
  );

  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyKey = signal<string | null>(null);

  protected readonly query = signal('');
  protected readonly status = signal<'' | 'visible' | 'hidden'>('');

  protected readonly canCreate = computed(() => this.session.canCreate('pages'));
  protected readonly canEdit = computed(() => this.session.canEdit('pages'));
  protected readonly canPublish = computed(() => this.session.canPublish('pages'));
  protected readonly canDelete = computed(() => this.session.canDelete('pages'));
  protected readonly isTrueSuperAdmin = computed(() => this.session.isTrueSuperAdmin());
  protected readonly canManageFeatures = computed(() => this.session.hasSection('features'));
  protected readonly hasFilters = computed(() => this.query().trim() !== '' || this.status() !== '');

  protected readonly pageTitle = $localize`:@@admin.pages.listTitle:Pages`;
  protected readonly searchPlaceholder = $localize`:@@admin.pages.searchPlaceholder:Slug, titre…`;
  protected readonly showLabel = $localize`:@@admin.common.show:Afficher`;
  protected readonly hideLabel = $localize`:@@admin.common.hide:Masquer`;
  protected readonly viewPageLabel = $localize`:@@admin.pages.actionView:Voir la page`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;
  protected readonly manageFeaturesLabel = $localize`:@@admin.pages.manageFeatures:Gérer les fonctionnalités`;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
      const q = qp.get('q') ?? '';
      const st = qp.get('status');
      const status: '' | 'visible' | 'hidden' = st === 'visible' || st === 'hidden' ? st : '';
      const key = this.buildQueryKey(q, status);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.query.set(q);
      this.status.set(status);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listPages({
        q: this.query().trim() || undefined,
        status: this.status() || undefined,
      });
      if (seq !== this.loadSeq) return;
      this.rawCustomPages.set(res.customPages);
      this.featurePages.set(res.featurePages);
      this.corePages.set(res.corePages);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.pages.loadError:Impossible de charger les pages.`),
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

  protected onStatusChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.status.set(val === 'visible' || val === 'hidden' ? val : '');
  }

  protected onSearch(event: Event): void {
    event.preventDefault();
    this.syncQueryParams();
    void this.load();
  }

  protected resetFilters(): void {
    this.query.set('');
    this.status.set('');
    this.syncQueryParams();
    void this.load();
  }

  protected publicPageUrl(slug: string): string {
    return this.bootstrap.siteUrl(`/pages/${encodeURIComponent(slug)}`);
  }

  protected async toggleCustomVisible(row: AdminCustomPageItem): Promise<void> {
    if (!this.canPublish() || this.busyKey() !== null) return;
    this.busyKey.set(`custom-${row.id}`);
    try {
      const res = await this.api.togglePageVisible(row.id);
      this.rawCustomPages.update((list) =>
        list.map((p) => (p.id === row.id ? { ...p, isVisible: res.isVisible } : p)),
      );
      this.session.notify($localize`:@@admin.pages.visibilityUpdated:Visibilité mise à jour.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.pages.toggleError:Impossible de modifier la visibilité.`),
        'danger',
      );
    } finally {
      this.busyKey.set(null);
    }
  }

  protected async toggleFeatureVisible(fp: AdminFeaturePageItem): Promise<void> {
    if (!this.canPublish() || fp.adminOnly || !fp.featureActive || this.busyKey() !== null) return;
    this.busyKey.set(`feature-${fp.slug}`);
    try {
      const res = await this.api.toggleFeaturePageVisibility(fp.slug);
      this.featurePages.update((list) =>
        list.map((item) => (item.slug === fp.slug ? { ...item, hidden: res.hidden } : item)),
      );
      this.session.notify($localize`:@@admin.pages.visibilityUpdated:Visibilité mise à jour.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.pages.toggleError:Impossible de modifier la visibilité.`),
        'danger',
      );
    } finally {
      this.busyKey.set(null);
    }
  }

  protected async deleteCustomPage(row: AdminCustomPageItem): Promise<void> {
    if (!this.canDelete() || this.busyKey() !== null) return;
    const slug = row.slug;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.pages.deleteTitle:Supprimer la page`,
        message: $localize`:@@admin.pages.deleteMessage:Supprimer définitivement la page « ${slug}:slug: » ? Cette action est irréversible.`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyKey.set(`custom-${row.id}`);
    try {
      await this.api.deletePage(row.id);
      this.session.notify($localize`:@@admin.pages.deleted:Page supprimée.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.pages.deleteError:Impossible de supprimer la page.`),
        'danger',
      );
    } finally {
      this.busyKey.set(null);
    }
  }

  private buildQueryKey(q: string, status: '' | 'visible' | 'hidden'): string {
    return JSON.stringify([q, status]);
  }

  private syncQueryParams(): void {
    const q = this.query().trim();
    const status = this.status();
    this.lastQueryKey = this.buildQueryKey(q, status);
    const queryParams: Record<string, string | null> = {
      q: q || null,
      status: status || null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
