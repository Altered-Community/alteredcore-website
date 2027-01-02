import { UpperCasePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { formatShortDate } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminUserListItem, AdminUsersListResponse } from '../../core/admin.models';
import { AdminPageHeader, AdminPagination } from '../../ui';

const PAGE_SIZE = 25;

@Component({
  selector: 'app-admin-users-list-page',
  imports: [RouterLink, UpperCasePipe, AcButton, AcIconButton, AcIcon, AcTextValue, AdminPageHeader, AdminPagination],
  templateUrl: './users-list.page.html',
  styleUrl: './users-list.page.scss',
})
export class AdminUsersListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly data = signal<AdminUsersListResponse | null>(null);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);
  protected readonly forcingLogout = signal(false);

  protected readonly query = signal('');
  protected readonly groupFilter = signal('');
  protected readonly page = signal(1);

  protected readonly items = computed<AdminUserListItem[]>(() => this.data()?.items ?? []);
  protected readonly groups = computed(() => this.data()?.groups ?? []);
  protected readonly assignableGroups = computed(() => this.data()?.assignableGroups ?? []);
  protected readonly total = computed(() => this.data()?.total ?? 0);
  protected readonly totalPages = computed(() => Math.max(1, this.data()?.totalPages ?? 1));
  protected readonly isTrueSuperAdmin = computed(
    () => this.data()?.isTrueSuperAdmin ?? this.session.isTrueSuperAdmin(),
  );
  protected readonly canCreate = computed(() => this.session.canCreate('users'));
  protected readonly hasFilters = computed(() => this.query().trim() !== '' || this.groupFilter() !== '');

  protected readonly pageTitle = $localize`:@@admin.users.listTitle:Utilisateurs`;
  protected readonly searchPlaceholder = $localize`:@@admin.users.searchPlaceholder:E-mail, nom d’utilisateur ou sub KC…`;
  protected readonly kcLinkedLabel = $localize`:@@admin.users.kcLinked:Compte lié à Keycloak`;
  protected readonly langAutoLabel = $localize`:@@admin.users.langAuto:auto`;
  protected readonly editLabel = $localize`:@@admin.users.editAction:Modifier l’utilisateur`;
  protected readonly deleteLabel = $localize`:@@admin.users.deleteAction:Supprimer l’utilisateur`;

  private loadSeq = 0;
  private lastQueryKey: string | null = null;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((qp) => {
      const rawQ = qp.get('q') ?? '';
      const q = rawQ.trim();
      const group = qp.get('group') ?? '';
      const rawPage = Number(qp.get('page') ?? 1);
      const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
      const key = JSON.stringify([q, group, page]);
      if (key === this.lastQueryKey) return;
      this.lastQueryKey = key;
      this.query.set(rawQ);
      this.groupFilter.set(group);
      this.page.set(page);
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.listUsers({
        q: this.query().trim() || undefined,
        group: this.groupFilter() || undefined,
        page: this.page(),
        pageSize: PAGE_SIZE,
      });
      if (seq !== this.loadSeq) return;
      this.data.set(res);
      this.page.set(res.page);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.users.loadError:Impossible de charger les utilisateurs.`),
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

  protected onGroupFilterChange(event: Event): void {
    this.groupFilter.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected onSearch(event: Event): void {
    event.preventDefault();
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected resetFilters(): void {
    this.query.set('');
    this.groupFilter.set('');
    this.page.set(1);
    this.syncQueryParams();
    void this.load();
  }

  protected onPageChange(nextPage: number): void {
    this.page.set(nextPage);
    this.syncQueryParams();
    void this.load();
  }

  protected fmtDate(raw: string | null): string {
    return formatShortDate(raw);
  }

  protected userLabel(u: AdminUserListItem): string {
    if (u.username && u.username.trim() !== '') return u.username;
    if (u.kcSub) return `KC:${u.kcSub.slice(0, 8)}…`;
    if (u.email) return u.email;
    return `#${u.id}`;
  }

  protected changeGroupAria(u: AdminUserListItem): string {
    const label = this.userLabel(u);
    return $localize`:@@admin.users.changeGroupAria:Changer le groupe de ${label}:label:`;
  }

  protected async onInlineGroupChange(u: AdminUserListItem, event: Event): Promise<void> {
    if (!u.canSetGroup || this.busyId() !== null) return;
    const select = event.target as HTMLSelectElement;
    const raw = select.value.trim();
    const nextGroupId = raw !== '' ? Number(raw) : null;
    if (nextGroupId !== null && !Number.isFinite(nextGroupId)) return;
    if (nextGroupId === u.groupId) return;

    this.busyId.set(u.id);
    try {
      await this.api.setUserGroup(u.id, nextGroupId);
      this.session.notify($localize`:@@admin.users.groupUpdated:Groupe mis à jour.`);
      await this.load();
    } catch (err: unknown) {
      select.value = u.groupId !== null ? String(u.groupId) : '';
      this.session.notify(
        extractApiError(err, $localize`:@@admin.users.groupUpdateError:Impossible de mettre à jour le groupe.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async deleteUser(u: AdminUserListItem): Promise<void> {
    if (!u.canDelete || this.busyId() !== null) return;
    const label = this.userLabel(u);
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.users.deleteTitle:Supprimer l’utilisateur`,
        message: $localize`:@@admin.users.deleteMessage:Supprimer définitivement le compte « ${label}:label: » ?`,
        confirmLabel: $localize`:@@admin.common.delete:Supprimer`,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(u.id);
    try {
      await this.api.deleteUser(u.id);
      this.session.notify($localize`:@@admin.users.deleteSuccess:Utilisateur supprimé.`);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.users.deleteError:Impossible de supprimer l’utilisateur.`),
        'danger',
      );
    } finally {
      this.busyId.set(null);
    }
  }

  protected async forceLogoutAll(): Promise<void> {
    if (!this.isTrueSuperAdmin() || this.forcingLogout()) return;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.users.forceLogoutTitle:Déconnecter tous les utilisateurs`,
        message: $localize`:@@admin.users.forceLogoutMessage:Toutes les sessions actives seront immédiatement invalidées et les jetons de rafraîchissement effacés. Les comptes ne seront pas supprimés.`,
        confirmLabel: $localize`:@@admin.users.forceLogoutConfirm:Oui, tout déconnecter`,
        icon: 'power',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.forcingLogout.set(true);
    try {
      await this.api.forceLogoutAllUsers();
      this.session.notify($localize`:@@admin.users.forceLogoutSuccess:Toutes les sessions utilisateur ont été invalidées.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.users.forceLogoutError:Impossible d’invalider les sessions utilisateur.`),
        'danger',
      );
    } finally {
      this.forcingLogout.set(false);
    }
  }

  private syncQueryParams(): void {
    const q = this.query().trim();
    const group = this.groupFilter();
    const page = this.page();
    this.lastQueryKey = JSON.stringify([q, group, page]);
    const queryParams: Record<string, string | number | null> = {
      q: q || null,
      group: group || null,
      page: page > 1 ? page : null,
    };
    void this.router.navigate([], { relativeTo: this.route, queryParams, replaceUrl: true });
  }
}
