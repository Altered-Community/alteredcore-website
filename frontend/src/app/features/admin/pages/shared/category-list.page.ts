import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton, AcIconButton } from '../../../../ui/buttons';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminCategoryItem, AdminMoveDirection } from '../../core/admin.models';
import { AdminPageHeader } from '../../ui';
import { ADMIN_CATEGORY_META, type AdminCategoryKind, resolveCategoryKind } from './category-config';

interface CategoryListCopy {
  listTitle: string;
  addLabel: string;
  loadingLabel: string;
  colNameEn: string;
  colNameFr: string;
  colCount: string;
  emptyLabel: string;
  loadError: string;
  shownMessage: string;
  hiddenMessage: string;
  toggleError: string;
  moveError: string;
  deleteTitle: string;
  deleteMessage: (name: string) => string;
  deletedMessage: string;
  deleteError: string;
}

function buildCategoryListCopy(kind: AdminCategoryKind): CategoryListCopy {
  if (kind === 'project') {
    return {
      listTitle: $localize`:@@admin.projectCategories.listTitle:Catégories de projets`,
      addLabel: $localize`:@@admin.projectCategories.add:Ajouter une catégorie`,
      loadingLabel: $localize`:@@admin.projectCategories.loading:Chargement des catégories…`,
      colNameEn: $localize`:@@admin.projectCategories.colNameEn:Nom (EN)`,
      colNameFr: $localize`:@@admin.projectCategories.colNameFr:Nom (FR)`,
      colCount: $localize`:@@admin.projectCategories.colProjects:Projets`,
      emptyLabel: $localize`:@@admin.projectCategories.empty:Aucune catégorie de projet.`,
      loadError: $localize`:@@admin.projectCategories.loadError:Impossible de charger les catégories de projets.`,
      shownMessage: $localize`:@@admin.projectCategories.shown:Catégorie de projet rendue visible.`,
      hiddenMessage: $localize`:@@admin.projectCategories.hidden:Catégorie de projet masquée.`,
      toggleError: $localize`:@@admin.projectCategories.toggleError:Impossible de modifier la visibilité.`,
      moveError: $localize`:@@admin.projectCategories.moveError:Impossible de réordonner les catégories de projets.`,
      deleteTitle: $localize`:@@admin.projectCategories.deleteTitle:Supprimer la catégorie`,
      deleteMessage: (name) =>
        $localize`:@@admin.projectCategories.deleteMessage:Supprimer « ${name}:name: » ? Les projets associés deviendront sans catégorie.`,
      deletedMessage: $localize`:@@admin.projectCategories.deleted:Catégorie de projet supprimée.`,
      deleteError: $localize`:@@admin.projectCategories.deleteError:Impossible de supprimer la catégorie de projet.`,
    };
  }
  return {
    listTitle: $localize`:@@admin.categories.listTitle:Catégories d’actualités`,
    addLabel: $localize`:@@admin.categories.add:Ajouter une catégorie`,
    loadingLabel: $localize`:@@admin.categories.loading:Chargement des catégories…`,
    colNameEn: $localize`:@@admin.categories.colNameEn:Nom (EN)`,
    colNameFr: $localize`:@@admin.categories.colNameFr:Nom (FR)`,
    colCount: $localize`:@@admin.categories.colNews:Actualités`,
    emptyLabel: $localize`:@@admin.categories.empty:Aucune catégorie pour le moment.`,
    loadError: $localize`:@@admin.categories.loadError:Impossible de charger les catégories.`,
    shownMessage: $localize`:@@admin.categories.shown:Catégorie rendue visible.`,
    hiddenMessage: $localize`:@@admin.categories.hidden:Catégorie masquée.`,
    toggleError: $localize`:@@admin.categories.toggleError:Impossible de modifier la visibilité.`,
    moveError: $localize`:@@admin.categories.moveError:Impossible de réordonner les catégories.`,
    deleteTitle: $localize`:@@admin.categories.deleteTitle:Supprimer la catégorie`,
    deleteMessage: (name) =>
      $localize`:@@admin.categories.deleteMessage:Supprimer « ${name}:name: » ? Les actualités associées deviendront sans catégorie.`,
    deletedMessage: $localize`:@@admin.categories.deleted:Catégorie supprimée.`,
    deleteError: $localize`:@@admin.categories.deleteError:Impossible de supprimer la catégorie.`,
  };
}

@Component({
  selector: 'app-admin-category-list-page',
  imports: [RouterLink, AcButton, AcIconButton, AcIcon, AdminPageHeader],
  templateUrl: './category-list.page.html',
  styleUrl: './category-list.page.scss',
})
export class AdminCategoryListPage {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private loadSeq = 0;

  protected readonly kind = signal<AdminCategoryKind>('news');
  protected readonly meta = computed(() => ADMIN_CATEGORY_META[this.kind()]);
  protected readonly copy = computed(() => buildCategoryListCopy(this.kind()));

  protected readonly items = signal<AdminCategoryItem[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly busyId = signal<number | null>(null);

  protected readonly canCreate = computed(() => this.session.canCreate(this.meta().section));
  protected readonly canEdit = computed(() => this.session.canEdit(this.meta().section));
  protected readonly canDelete = computed(() => this.session.canDelete(this.meta().section));
  protected readonly newRoute = computed(() => `${this.meta().basePath}/new`);

  protected readonly moveUpLabel = $localize`:@@admin.common.moveUp:Monter`;
  protected readonly moveDownLabel = $localize`:@@admin.common.moveDown:Descendre`;
  protected readonly showLabel = $localize`:@@admin.common.show:Afficher`;
  protected readonly hideLabel = $localize`:@@admin.common.hide:Masquer`;
  protected readonly editLabel = $localize`:@@admin.common.edit:Modifier`;
  protected readonly deleteLabel = $localize`:@@admin.common.delete:Supprimer`;

  constructor() {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((data) => {
      this.kind.set(resolveCategoryKind(data['categoryKind']));
      void this.load();
    });
  }

  protected countFor(row: AdminCategoryItem): number {
    return this.meta().countOf(row);
  }

  protected editLink(row: AdminCategoryItem): (string | number)[] {
    return [this.meta().basePath, row.id, 'edit'];
  }

  protected async load(): Promise<void> {
    const seq = ++this.loadSeq;
    const currentKind = this.kind();
    const copy = this.copy();
    this.loading.set(true);
    this.error.set(null);
    try {
      const res =
        currentKind === 'project' ? await this.api.listProjectCategories() : await this.api.listCategories();
      if (seq !== this.loadSeq) return;
      this.items.set(res.items);
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(extractApiError(err, copy.loadError));
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected async toggleHidden(row: AdminCategoryItem): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    const currentKind = this.kind();
    const copy = this.copy();
    this.busyId.set(row.id);
    try {
      const payload = {
        nameEn: row.nameEn,
        nameFr: row.nameFr,
        slug: row.slug,
        isHidden: !row.isHidden,
      };
      if (currentKind === 'project') {
        await this.api.updateProjectCategory(row.id, payload);
      } else {
        await this.api.updateCategory(row.id, payload);
      }
      this.session.notify(row.isHidden ? copy.shownMessage : copy.hiddenMessage);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(extractApiError(err, copy.toggleError), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  protected async move(row: AdminCategoryItem, direction: AdminMoveDirection): Promise<void> {
    if (!this.canEdit() || this.busyId() !== null) return;
    const currentKind = this.kind();
    const copy = this.copy();
    this.busyId.set(row.id);
    try {
      if (currentKind === 'project') {
        await this.api.moveProjectCategory(row.id, direction);
      } else {
        await this.api.moveCategory(row.id, direction);
      }
      await this.load();
    } catch (err: unknown) {
      this.session.notify(extractApiError(err, copy.moveError), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  protected async deleteItem(row: AdminCategoryItem): Promise<void> {
    if (!this.canDelete() || this.busyId() !== null) return;
    const currentKind = this.kind();
    const copy = this.copy();
    const name = row.nameFr || row.nameEn;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: copy.deleteTitle,
        message: copy.deleteMessage(name),
        confirmLabel: this.deleteLabel,
        icon: 'trash-2',
        danger: true,
      }),
    );
    if (!confirmed) return;

    this.busyId.set(row.id);
    try {
      if (currentKind === 'project') {
        await this.api.deleteProjectCategory(row.id);
      } else {
        await this.api.deleteCategory(row.id);
      }
      this.session.notify(copy.deletedMessage);
      await this.load();
    } catch (err: unknown) {
      this.session.notify(extractApiError(err, copy.deleteError), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }
}
