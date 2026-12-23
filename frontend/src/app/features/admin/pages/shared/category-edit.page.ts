import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { combineLatest } from 'rxjs';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { slugify } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader } from '../../ui';
import { ADMIN_CATEGORY_META, type AdminCategoryKind, resolveCategoryKind } from './category-config';

interface CategoryEditCopy {
  editTitle: string;
  createTitle: string;
  slugPlaceholder: string;
  loadingDetail: string;
  fieldNameEn: string;
  fieldNameFr: string;
  fieldSlug: string;
  fieldHidden: string;
  detailLoadError: string;
  errNameEn: string;
  errNameFr: string;
  errSlug: string;
  updatedMessage: string;
  createdMessage: string;
  saveError: string;
}

function buildCategoryEditCopy(kind: AdminCategoryKind): CategoryEditCopy {
  if (kind === 'project') {
    return {
      editTitle: $localize`:@@admin.projectCategories.editTitle:Modifier la catégorie de projet`,
      createTitle: $localize`:@@admin.projectCategories.createTitle:Ajouter une catégorie de projet`,
      slugPlaceholder: $localize`:@@admin.projectCategories.slugPlaceholder:ex. tools`,
      loadingDetail: $localize`:@@admin.projectCategories.loadingDetail:Chargement de la catégorie…`,
      fieldNameEn: $localize`:@@admin.projectCategories.colNameEn:Nom (EN)`,
      fieldNameFr: $localize`:@@admin.projectCategories.colNameFr:Nom (FR)`,
      fieldSlug: $localize`:@@admin.projectCategories.fieldSlug:Slug (généré automatiquement si vide)`,
      fieldHidden: $localize`:@@admin.projectCategories.fieldHidden:Masquer cette catégorie de la barre de filtres publique`,
      detailLoadError: $localize`:@@admin.projectCategories.detailLoadError:Impossible de charger la catégorie de projet.`,
      errNameEn: $localize`:@@admin.projectCategories.errNameEn:Le nom anglais est requis.`,
      errNameFr: $localize`:@@admin.projectCategories.errNameFr:Le nom français est requis.`,
      errSlug: $localize`:@@admin.projectCategories.errSlug:Le slug est requis.`,
      updatedMessage: $localize`:@@admin.projectCategories.updated:Catégorie de projet mise à jour.`,
      createdMessage: $localize`:@@admin.projectCategories.created:Catégorie de projet créée.`,
      saveError: $localize`:@@admin.projectCategories.saveError:Impossible d’enregistrer la catégorie de projet.`,
    };
  }
  return {
    editTitle: $localize`:@@admin.categories.editTitle:Modifier la catégorie`,
    createTitle: $localize`:@@admin.categories.createTitle:Ajouter une catégorie`,
    slugPlaceholder: $localize`:@@admin.categories.slugPlaceholder:ex. game-updates`,
    loadingDetail: $localize`:@@admin.categories.loadingDetail:Chargement de la catégorie…`,
    fieldNameEn: $localize`:@@admin.categories.fieldNameEn:Nom (EN)`,
    fieldNameFr: $localize`:@@admin.categories.fieldNameFr:Nom (FR)`,
    fieldSlug: $localize`:@@admin.categories.fieldSlug:Slug (généré automatiquement si vide)`,
    fieldHidden: $localize`:@@admin.categories.fieldHidden:Masquer cette catégorie (et ses articles) du site public`,
    detailLoadError: $localize`:@@admin.categories.detailLoadError:Impossible de charger la catégorie.`,
    errNameEn: $localize`:@@admin.categories.errNameEn:Le nom anglais est requis.`,
    errNameFr: $localize`:@@admin.categories.errNameFr:Le nom français est requis.`,
    errSlug: $localize`:@@admin.categories.errSlug:Le slug est requis.`,
    updatedMessage: $localize`:@@admin.categories.updated:Catégorie mise à jour.`,
    createdMessage: $localize`:@@admin.categories.created:Catégorie créée.`,
    saveError: $localize`:@@admin.categories.saveError:Impossible d’enregistrer la catégorie.`,
  };
}

@Component({
  selector: 'app-admin-category-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader],
  templateUrl: './category-edit.page.html',
  styleUrl: './category-edit.page.scss',
})
export class AdminCategoryEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private loadSeq = 0;
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly kind = signal<AdminCategoryKind>('news');
  protected readonly meta = computed(() => ADMIN_CATEGORY_META[this.kind()]);
  protected readonly copy = computed(() => buildCategoryEditCopy(this.kind()));

  protected readonly id = signal<number | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly errors = signal<string[]>([]);

  protected readonly nameEn = signal('');
  protected readonly nameFr = signal('');
  protected readonly slug = signal('');
  protected readonly slugAuto = signal(true);
  protected readonly isHidden = signal(false);

  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit(this.meta().section) : this.session.canCreate(this.meta().section),
  );
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() => (this.isEdit() ? this.copy().editTitle : this.copy().createTitle));
  protected readonly nameEnId = computed(() => `${this.meta().idPrefix}-name-en`);
  protected readonly nameFrId = computed(() => `${this.meta().idPrefix}-name-fr`);
  protected readonly slugId = computed(() => `${this.meta().idPrefix}-slug`);
  protected readonly hiddenId = computed(() => `${this.meta().idPrefix}-is-hidden`);

  constructor() {
    combineLatest([this.route.data, this.route.paramMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([data, pm]) => {
        const nextKind = resolveCategoryKind(data['categoryKind']);
        const rawId = Number(pm.get('id') ?? 0);
        const editId = Number.isFinite(rawId) && rawId > 0 ? Math.floor(rawId) : null;
        this.kind.set(nextKind);
        this.id.set(editId);
        this.resetForm(editId !== null);
        if (editId !== null) {
          void this.load(editId, nextKind);
        } else {
          this.loadSeq++;
          this.loading.set(false);
        }
      });
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([this.nameEn(), this.nameFr(), this.slug(), this.isHidden()]);
  }

  private resetForm(isEdit: boolean): void {
    this.saving.set(false);
    this.errors.set([]);
    this.nameEn.set('');
    this.nameFr.set('');
    this.slug.set('');
    this.slugAuto.set(!isEdit);
    this.isHidden.set(false);
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async load(catId: number, kind: AdminCategoryKind): Promise<void> {
    const seq = ++this.loadSeq;
    const copy = buildCategoryEditCopy(kind);
    this.loading.set(true);
    this.errors.set([]);
    try {
      const res = kind === 'project' ? await this.api.getProjectCategory(catId) : await this.api.getCategory(catId);
      if (seq !== this.loadSeq) return;
      this.nameEn.set(res.item.nameEn);
      this.nameFr.set(res.item.nameFr);
      this.slug.set(res.item.slug);
      this.slugAuto.set(!res.item.slug);
      this.isHidden.set(res.item.isHidden);
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.errors.set([extractApiError(err, copy.detailLoadError)]);
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onNameEnInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.nameEn.set(val);
    if (this.slugAuto() || this.slug().trim() === '') {
      this.slug.set(slugify(val));
      this.slugAuto.set(true);
    }
  }

  protected onNameFrInput(event: Event): void {
    this.nameFr.set((event.target as HTMLInputElement).value);
  }

  protected onSlugInput(event: Event): void {
    this.slug.set((event.target as HTMLInputElement).value);
    this.slugAuto.set(false);
  }

  protected onHiddenChange(event: Event): void {
    this.isHidden.set((event.target as HTMLInputElement).checked);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const currentKind = this.kind();
    const meta = this.meta();
    const copy = this.copy();
    const nameEn = this.nameEn().trim();
    const nameFr = this.nameFr().trim();
    const finalSlug = slugify(this.slug().trim() || nameEn);

    const validationErrors: string[] = [];
    if (!nameEn) validationErrors.push(copy.errNameEn);
    if (!nameFr) validationErrors.push(copy.errNameFr);
    if (!finalSlug) validationErrors.push(copy.errSlug);

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      return;
    }

    this.saving.set(true);
    this.errors.set([]);
    try {
      const payload = { nameEn, nameFr, slug: finalSlug, isHidden: this.isHidden() };
      const editId = this.id();
      if (editId !== null) {
        if (currentKind === 'project') {
          await this.api.updateProjectCategory(editId, payload);
        } else {
          await this.api.updateCategory(editId, payload);
        }
        this.session.notify(copy.updatedMessage);
      } else {
        if (currentKind === 'project') {
          await this.api.createProjectCategory(payload);
        } else {
          await this.api.createCategory(payload);
        }
        this.session.notify(copy.createdMessage);
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigate([meta.basePath]));
    } catch (err: unknown) {
      this.errors.set([extractApiError(err, copy.saveError)]);
    } finally {
      this.saving.set(false);
    }
  }
}
