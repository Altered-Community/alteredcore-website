import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { safeHttpUrl } from '../../../../core/http/safe-url';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminCategoryItem, AdminProjectWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminMediaPicker, AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-project-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader, AdminMediaPicker],
  templateUrl: './project-edit.page.html',
  styleUrl: './project-edit.page.scss',
})
export class AdminProjectEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private loadSeq = 0;
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly id = signal<number | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly errors = signal<string[]>([]);
  protected readonly categories = signal<AdminCategoryItem[]>([]);

  protected readonly title = signal('');
  protected readonly description = signal('');
  protected readonly url = signal('');
  protected readonly image = signal('');
  protected readonly originalImage = signal('');
  protected readonly categoryId = signal<number | null>(null);
  protected readonly source = signal<'admin' | 'user'>('admin');
  protected readonly submittedBy = signal('');
  protected readonly isApproved = signal(true);
  protected readonly originallyApproved = signal(false);
  protected readonly isVisible = signal(true);
  protected readonly sortOrder = signal(0);

  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('projects') : this.session.canCreate('projects'),
  );
  protected readonly canPublish = computed(() => this.session.canPublish('projects'));
  protected readonly canDelete = computed(() => this.session.canDelete('projects'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() =>
    this.isEdit()
      ? $localize`:@@admin.projects.editTitle:Modifier le projet`
      : $localize`:@@admin.projects.createTitle:Ajouter un projet`,
  );

  protected readonly urlPlaceholder = 'https://…';

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      const rawId = Number(pm.get('id') ?? 0);
      const editId = Number.isFinite(rawId) && rawId > 0 ? Math.floor(rawId) : null;
      this.id.set(editId);
      this.resetForm();
      void this.init(editId);
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([
      this.title(),
      this.description(),
      this.url(),
      this.image(),
      this.categoryId(),
      this.source(),
      this.submittedBy(),
      this.isApproved(),
      this.isVisible(),
      this.sortOrder(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.errors.set([]);
    this.title.set('');
    this.description.set('');
    this.url.set('');
    this.image.set('');
    this.originalImage.set('');
    this.categoryId.set(null);
    this.source.set('admin');
    this.submittedBy.set('');
    this.isApproved.set(true);
    this.originallyApproved.set(false);
    this.isVisible.set(true);
    this.sortOrder.set(0);
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async init(editId: number | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.errors.set([]);
    try {
      const catPromise = this.api.listProjectCategories().catch(() => ({ items: [] as AdminCategoryItem[] }));
      if (editId !== null) {
        const [cats, detail] = await Promise.all([catPromise, this.api.getProject(editId)]);
        if (seq !== this.loadSeq) return;
        this.categories.set(cats.items);
        const item = detail.item;
        this.title.set(item.title);
        this.description.set(item.description ?? '');
        this.url.set(item.url);
        this.image.set(item.image ?? '');
        this.originalImage.set(item.image ?? '');
        this.categoryId.set(item.categoryId);
        this.source.set(item.source);
        this.submittedBy.set(item.submittedBy ?? '');
        this.isApproved.set(this.canPublish() ? item.isApproved : false);
        this.originallyApproved.set(item.isApproved);
        this.isVisible.set(item.isVisible);
        this.sortOrder.set(item.sortOrder);
      } else {
        const cats = await catPromise;
        if (seq !== this.loadSeq) return;
        this.categories.set(cats.items);
        this.isApproved.set(this.canPublish());
      }
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.errors.set([
        extractApiError(err, $localize`:@@admin.projects.detailLoadError:Impossible de charger le projet.`),
      ]);
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onTextInput(target: { set(v: string): void }, event: Event): void {
    target.set((event.target as HTMLInputElement | HTMLTextAreaElement).value);
  }

  protected onSortOrderInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.sortOrder.set(Number.isFinite(val) ? Math.trunc(val) : 0);
  }

  protected onCategoryChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    this.categoryId.set(raw ? Number(raw) : null);
  }

  protected onSourceChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.source.set(val === 'user' ? 'user' : 'admin');
  }

  protected onApprovedChange(event: Event): void {
    this.isApproved.set((event.target as HTMLInputElement).checked);
  }

  protected onVisibleChange(event: Event): void {
    this.isVisible.set((event.target as HTMLInputElement).checked);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const validationErrors: string[] = [];
    const title = this.title().trim();
    const url = this.url().trim();

    if (!title) validationErrors.push($localize`:@@admin.projects.errTitle:Le titre est requis.`);
    if (!url || !safeHttpUrl(url)) {
      validationErrors.push($localize`:@@admin.projects.errUrl:Une URL http(s) valide est requise.`);
    }

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      return;
    }

    const payload: AdminProjectWritePayload = {
      categoryId: this.categoryId(),
      title,
      description: this.description().trim() || null,
      url,
      image: this.image().trim() || null,
      submittedBy: this.submittedBy().trim() || null,
      source: this.source(),
      isApproved: this.canPublish() ? this.isApproved() : false,
      isVisible: this.isVisible(),
      sortOrder: Math.max(-32768, Math.min(32767, Math.trunc(this.sortOrder() || 0))),
    };

    this.saving.set(true);
    this.errors.set([]);
    try {
      const editId = this.id();
      if (editId !== null) {
        await this.api.updateProject(editId, payload);
        this.session.notify($localize`:@@admin.projects.updated:Projet mis à jour.`);
      } else {
        await this.api.createProject(payload);
        this.session.notify($localize`:@@admin.projects.created:Projet créé.`);
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigate(['/admin/projects']));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(err, $localize`:@@admin.projects.saveError:Impossible d’enregistrer le projet.`),
      ]);
    } finally {
      this.saving.set(false);
    }
  }
}
