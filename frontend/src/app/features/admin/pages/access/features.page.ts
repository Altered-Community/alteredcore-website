import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { uiLocale } from '../../../../core/i18n/locale-state';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { resolveFeatureAdminRoute } from '../../core/admin-sections';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminFeatureListItem, AdminFeaturesListResponse } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';

interface AccessibleAdminLink {
  section: string;
  label: string;
  icon: string;
  route: string;
}

@Component({
  selector: 'app-admin-features-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader],
  templateUrl: './features.page.html',
  styleUrl: './features.page.scss',
})
export class AdminFeaturesPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService, { optional: true });
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly data = signal<AdminFeaturesListResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);

  protected readonly query = signal('');
  protected readonly statusFilter = signal('');

  protected readonly items = computed<AdminFeatureListItem[]>(() => this.data()?.items ?? []);
  protected readonly activeCount = computed(() => this.data()?.activeCount ?? 0);
  protected readonly totalCount = computed(() => this.data()?.totalCount ?? 0);
  protected readonly canEdit = computed(() => this.session.canEdit('features'));
  protected readonly canOpenPages = computed(() => this.session.hasSection('pages'));
  protected readonly hasFilters = computed(() => this.query().trim() !== '' || this.statusFilter() !== '');
  protected readonly isFrench = computed(() => (this.bootstrap?.uiLang() ?? uiLocale()) === 'fr');

  protected readonly activeSummary = computed(() => {
    const active = this.activeCount();
    const total = this.totalCount();
    return $localize`:@@admin.features.activeCount:${active}:active: / ${total}:total: actives`;
  });

  protected readonly pageTitle = $localize`:@@admin.features.title:Fonctionnalités`;
  protected readonly searchPlaceholder = $localize`:@@admin.features.searchPlaceholder:Fonctionnalité, description, slug…`;
  protected readonly pageAdminTitle = $localize`:@@admin.features.pageAdminTitle:Page réservée aux administrateurs`;
  protected readonly pageDisabledTitle = $localize`:@@admin.features.pageDisabledTitle:Désactivée avec la fonctionnalité`;

  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((qp) => {
      const rawQ = qp.get('q') ?? '';
      const q = rawQ.trim();
      const status = qp.get('status') ?? '';
      const key = JSON.stringify([q, status]);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.query.set(rawQ);
      this.statusFilter.set(status);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listFeatures({
        q: this.query().trim() || undefined,
        status: this.statusFilter() || undefined,
      });
      if (seq !== this.loadSeq) return;
      this.data.set(res);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.features.loadError:Impossible de charger les fonctionnalités.`),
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
    this.statusFilter.set((event.target as HTMLSelectElement).value);
    this.syncQueryParams();
    void this.load();
  }

  protected onSearch(event: Event): void {
    event.preventDefault();
    this.syncQueryParams();
    void this.load();
  }

  protected resetFilters(): void {
    this.query.set('');
    this.statusFilter.set('');
    this.syncQueryParams();
    void this.load();
  }

  protected featureDescription(feature: AdminFeatureListItem): string {
    return this.isFrench()
      ? feature.descriptionFr || feature.descriptionEn
      : feature.descriptionEn || feature.descriptionFr;
  }

  protected pageUrl(slug: string): string {
    const path = `/pages/${slug}`;
    return this.bootstrap ? this.bootstrap.siteUrl(path) : path;
  }

  protected pageAdminLabel(slug: string): string {
    return $localize`:@@admin.features.pageAdminSuffix:/${slug}:slug: · admin`;
  }

  protected pageHiddenLabel(slug: string): string {
    return $localize`:@@admin.features.pageHiddenSuffix:/${slug}:slug: · masqué`;
  }

  protected pageLinkTitle(page: { slug: string; hidden: boolean }): string {
    if (!page.hidden) return `/${page.slug}`;
    const slug = page.slug;
    return $localize`:@@admin.features.pageHiddenTitle:${slug}:slug: (masquée dans Pages)`;
  }

  protected apiCountLabel(count: number): string {
    if (count === 1) {
      return $localize`:@@admin.features.apiSingle:1 API`;
    }
    return $localize`:@@admin.features.apiPlural:${count}:count: APIs`;
  }

  protected accessibleAdminLinks(feature: AdminFeatureListItem): AccessibleAdminLink[] {
    const fr = this.isFrench();
    const out: AccessibleAdminLink[] = [];
    for (const sec of feature.adminSections) {
      if (!sec.accessible) continue;
      const route = resolveFeatureAdminRoute(sec.section);
      if (!route) continue;
      out.push({
        section: sec.section,
        label: fr ? sec.labelFr || sec.labelEn || sec.section : sec.labelEn || sec.labelFr || sec.section,
        icon: sec.icon || 'settings',
        route,
      });
    }
    return out;
  }

  protected async toggleFeature(feature: AdminFeatureListItem): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    const nextActive = !feature.active;
    const name = feature.name;

    if (!nextActive && feature.core) {
      const confirmed = await firstValueFrom(
        openConfirm(this.overlay, {
          title: $localize`:@@admin.features.deactivateCoreTitle:Désactiver une fonctionnalité noyau`,
          message: $localize`:@@admin.features.deactivateCoreMessage:Désactiver la fonctionnalité noyau « ${name}:name: » ? Ses routes publiques et endpoints API seront coupés sur tout le site.`,
          confirmLabel: $localize`:@@admin.features.deactivateCoreConfirm:Désactiver`,
          icon: 'triangle-alert',
          danger: true,
        }),
      );
      if (!confirmed) return;
    }

    this.busyId.set(feature.id);
    try {
      await this.api.setFeatureActive(feature.id, nextActive);
      await this.session.ensureLoaded(true);
      this.session.notify(
        nextActive
          ? $localize`:@@admin.features.activatedToast:Fonctionnalité « ${name}:name: » activée.`
          : $localize`:@@admin.features.deactivatedToast:Fonctionnalité « ${name}:name: » désactivée.`,
      );
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(
          err,
          $localize`:@@admin.features.toggleError:Impossible de modifier le statut de la fonctionnalité.`,
        ),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  private syncQueryParams(): void {
    const q = this.query().trim();
    const status = this.statusFilter();
    this.lastQueryKey = JSON.stringify([q, status]);
    const queryParams: Record<string, string | null> = {
      q: q || null,
      status: status || null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
