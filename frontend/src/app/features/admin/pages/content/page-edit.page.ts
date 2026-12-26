import { Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminPageWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader, AdminTinymceEditor } from '../../ui';

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

@Component({
  selector: 'app-admin-page-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader, AdminTinymceEditor],
  templateUrl: './page-edit.page.html',
  styleUrl: './page-edit.page.scss',
})
export class AdminPageEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private readonly errorBanner = viewChild<ElementRef<HTMLElement>>('errorBanner');
  private loadSeq = 0;
  private readonly initialSnapshot = signal<string | null>(null);
  private readonly errorScrollTick = signal(0);

  protected readonly id = signal<number | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly errors = signal<string[]>([]);

  protected readonly slug = signal('');
  protected readonly titleEn = signal('');
  protected readonly titleFr = signal('');
  protected readonly contentEn = signal('');
  protected readonly contentFr = signal('');
  protected readonly sortOrder = signal(0);
  protected readonly isVisible = signal(true);
  protected readonly originallyVisible = signal(false);
  protected readonly isCoreSpa = signal(false);

  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('pages') : this.session.canCreate('pages'),
  );
  protected readonly canPublish = computed(() => this.session.canPublish('pages'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() =>
    this.isEdit()
      ? $localize`:@@admin.pages.editTitle:Modifier la page`
      : $localize`:@@admin.pages.createTitle:Nouvelle page de contenu`,
  );

  protected readonly publicUrl = computed(() => {
    const s = this.slug().trim();
    return s ? this.bootstrap.siteUrl(`/pages/${encodeURIComponent(s)}`) : null;
  });

  protected readonly slugPlaceholder = $localize`:@@admin.pages.slugPlaceholder:ma-page`;
  protected readonly contentEnAria = $localize`:@@admin.pages.contentEnAria:Contenu anglais de la page`;
  protected readonly contentFrAria = $localize`:@@admin.pages.contentFrAria:Contenu français de la page`;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      const rawId = Number(pm.get('id') ?? 0);
      const parsedId = Number.isFinite(rawId) && rawId > 0 ? Math.floor(rawId) : null;
      this.id.set(parsedId);
      this.resetForm();
      if (parsedId !== null) {
        void this.load(parsedId);
      } else {
        this.loadSeq++;
        this.loading.set(false);
        this.isVisible.set(this.canPublish());
        this.initialSnapshot.set(this.formSnapshot());
      }
    });

    afterRenderEffect(() => {
      const tick = this.errorScrollTick();
      const banner = this.errorBanner()?.nativeElement;
      if (tick > 0 && banner && this.errors().length > 0 && typeof banner.scrollIntoView === 'function') {
        const reduced = !!banner.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        banner.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([
      this.slug(),
      this.titleEn(),
      this.titleFr(),
      this.contentEn(),
      this.contentFr(),
      this.sortOrder(),
      this.isVisible(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.errors.set([]);
    this.slug.set('');
    this.titleEn.set('');
    this.titleFr.set('');
    this.contentEn.set('');
    this.contentFr.set('');
    this.sortOrder.set(0);
    this.isVisible.set(true);
    this.originallyVisible.set(false);
    this.isCoreSpa.set(false);
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async load(pageId: number): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.errors.set([]);
    try {
      const res = await this.api.getPage(pageId);
      if (seq !== this.loadSeq) return;
      const item = res.item;
      this.slug.set(item.slug);
      this.titleEn.set(item.titleEn);
      this.titleFr.set(item.titleFr);
      this.contentEn.set(item.contentEn ?? '');
      this.contentFr.set(item.contentFr ?? '');
      this.sortOrder.set(item.sortOrder);
      this.isVisible.set(this.canPublish() ? item.isVisible : false);
      this.originallyVisible.set(item.isVisible);
      this.isCoreSpa.set(item.isCoreSpa);
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.errors.set([
        extractApiError(err, $localize`:@@admin.pages.detailLoadError:Impossible de charger la page.`),
      ]);
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onTextInput(target: { set(v: string): void }, event: Event): void {
    target.set((event.target as HTMLInputElement).value);
  }

  protected onSortOrderInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.sortOrder.set(Number.isFinite(val) ? Math.trunc(val) : 0);
  }

  protected onVisibleChange(event: Event): void {
    this.isVisible.set((event.target as HTMLInputElement).checked);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const slug = this.slug().trim().toLowerCase();
    const titleEn = this.titleEn().trim();
    const titleFr = this.titleFr().trim();

    const validationErrors: string[] = [];
    if (!slug || !SLUG_RE.test(slug)) {
      validationErrors.push(
        $localize`:@@admin.pages.errSlug:Le slug doit contenir uniquement des lettres minuscules, chiffres et tirets.`,
      );
    } else if (slug.length > 100) {
      validationErrors.push($localize`:@@admin.pages.errSlugMax:Le slug ne peut pas dépasser 100 caractères.`);
    }
    if (!titleEn) {
      validationErrors.push($localize`:@@admin.pages.errTitleEn:Le titre anglais est requis.`);
    } else if (titleEn.length > 255) {
      validationErrors.push($localize`:@@admin.pages.errTitleEnMax:Le titre anglais ne peut pas dépasser 255 caractères.`);
    }
    if (titleFr.length > 255) {
      validationErrors.push($localize`:@@admin.pages.errTitleFrMax:Le titre français ne peut pas dépasser 255 caractères.`);
    }

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      this.errorScrollTick.update((n) => n + 1);
      return;
    }

    const payload: AdminPageWritePayload = {
      slug,
      titleEn,
      titleFr,
      contentEn: this.isCoreSpa() ? '' : this.contentEn(),
      contentFr: this.isCoreSpa() ? '' : this.contentFr(),
      isVisible: this.canPublish() ? this.isVisible() : false,
      sortOrder: Math.max(-32768, Math.min(32767, Math.trunc(this.sortOrder() || 0))),
    };

    this.saving.set(true);
    this.errors.set([]);
    try {
      const editId = this.id();
      if (editId !== null) {
        await this.api.updatePage(editId, payload);
        this.session.notify($localize`:@@admin.pages.updated:Page enregistrée.`);
      } else {
        await this.api.createPage(payload);
        this.session.notify($localize`:@@admin.pages.created:Page créée.`);
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigate(['/admin/pages']));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(err, $localize`:@@admin.pages.saveError:Impossible d’enregistrer la page.`),
      ]);
      this.errorScrollTick.update((n) => n + 1);
    } finally {
      this.saving.set(false);
    }
  }
}
