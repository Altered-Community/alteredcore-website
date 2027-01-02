import { Component, DestroyRef, ElementRef, afterRenderEffect, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { safeHttpUrl } from '../../../../core/http/safe-url';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AcOverlayService } from '../../../../ui/overlay';
import { openConfirm } from '../../../shared/confirm/confirm.overlay';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminCategoryItem, AdminNewsWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminMediaPicker, AdminPageHeader, AdminTinymceEditor } from '../../ui';

function toLocalDateTimeInput(raw?: string | null): string {
  if (raw && raw.trim()) {
    const cleaned = raw.trim().replace(' ', 'T');
    const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(cleaned);
    if (m) return m[1];
  }
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
}

@Component({
  selector: 'app-admin-news-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader, AdminMediaPicker, AdminTinymceEditor],
  templateUrl: './news-edit.page.html',
  styleUrl: './news-edit.page.scss',
})
export class AdminNewsEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly overlay = inject(AcOverlayService);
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

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly translating = signal<'en-fr' | 'fr-en' | null>(null);
  protected readonly errors = signal<string[]>([]);
  protected readonly categories = signal<AdminCategoryItem[]>([]);

  protected readonly titleEn = signal('');
  protected readonly titleFr = signal('');
  protected readonly excerptEn = signal('');
  protected readonly excerptFr = signal('');
  protected readonly contentEn = signal('');
  protected readonly contentFr = signal('');
  protected readonly categoryId = signal<number | null>(null);
  protected readonly youtubeUrl = signal('');
  protected readonly image = signal('');
  protected readonly originalImage = signal('');
  protected readonly publishedAt = signal(toLocalDateTimeInput());
  protected readonly authors = signal('');
  protected readonly translators = signal('');
  protected readonly isPublished = signal(false);
  protected readonly originallyPublished = signal(false);

  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('news') : this.session.canCreate('news'),
  );
  protected readonly canPublish = computed(() => this.session.canPublish('news'));
  protected readonly canDelete = computed(() => this.session.canDelete('news'));
  protected readonly translateEnabled = computed(() => this.session.flags()?.translateEnabled ?? false);
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() =>
    this.isEdit()
      ? $localize`:@@admin.news.editTitle:Modifier l’actualité`
      : $localize`:@@admin.news.createTitle:Ajouter une actualité`,
  );

  protected readonly contentEnAria = $localize`:@@admin.news.contentEnAria:Contenu anglais`;
  protected readonly contentFrAria = $localize`:@@admin.news.contentFrAria:Contenu français`;
  protected readonly youtubePlaceholder = 'https://www.youtube.com/watch?v=...';
  protected readonly authorsPlaceholder = $localize`:@@admin.news.authorsPlaceholder:Alice, Bob`;
  protected readonly translatorsPlaceholder = $localize`:@@admin.news.translatorsPlaceholder:Carol, Dave`;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      const rawId = pm.get('id');
      const parsedId = rawId ? Number(rawId) : NaN;
      const editId = Number.isFinite(parsedId) && parsedId > 0 ? Math.floor(parsedId) : null;
      this.id.set(editId);
      this.resetForm();
      void this.init(editId);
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
      this.titleEn(),
      this.titleFr(),
      this.excerptEn(),
      this.excerptFr(),
      this.contentEn(),
      this.contentFr(),
      this.categoryId(),
      this.youtubeUrl(),
      this.image(),
      this.publishedAt(),
      this.authors(),
      this.translators(),
      this.isPublished(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.translating.set(null);
    this.errors.set([]);
    this.titleEn.set('');
    this.titleFr.set('');
    this.excerptEn.set('');
    this.excerptFr.set('');
    this.contentEn.set('');
    this.contentFr.set('');
    this.categoryId.set(null);
    this.youtubeUrl.set('');
    this.image.set('');
    this.originalImage.set('');
    this.publishedAt.set(toLocalDateTimeInput());
    this.authors.set('');
    this.translators.set('');
    this.isPublished.set(false);
    this.originallyPublished.set(false);
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async init(editId: number | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.errors.set([]);
    try {
      const catPromise = this.api.listCategories().catch(() => ({ items: [] as AdminCategoryItem[] }));
      if (editId !== null) {
        const [cats, detail] = await Promise.all([catPromise, this.api.getNews(editId)]);
        if (seq !== this.loadSeq) return;
        this.categories.set(cats.items);
        const item = detail.item;
        this.titleEn.set(item.titleEn);
        this.titleFr.set(item.titleFr);
        this.excerptEn.set(item.excerptEn ?? '');
        this.excerptFr.set(item.excerptFr ?? '');
        this.contentEn.set(item.contentEn);
        this.contentFr.set(item.contentFr);
        this.categoryId.set(item.categoryId);
        this.youtubeUrl.set(item.youtubeUrl ?? '');
        this.image.set(item.image ?? '');
        this.originalImage.set(item.image ?? '');
        this.publishedAt.set(toLocalDateTimeInput(item.publishedAt));
        this.authors.set(item.authors ?? '');
        this.translators.set(item.translators ?? '');
        this.isPublished.set(this.canPublish() ? item.isPublished : false);
        this.originallyPublished.set(item.isPublished);
      } else {
        const cats = await catPromise;
        if (seq !== this.loadSeq) return;
        this.categories.set(cats.items);
        this.publishedAt.set(toLocalDateTimeInput());
        this.isPublished.set(false);
      }
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.errors.set([
        extractApiError(err, $localize`:@@admin.news.detailLoadError:Impossible de charger l’actualité.`),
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

  protected onCategoryChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    this.categoryId.set(raw ? Number(raw) : null);
  }

  protected onPublishedChange(event: Event): void {
    this.isPublished.set((event.target as HTMLInputElement).checked);
  }

  protected async translate(source: 'en' | 'fr', target: 'en' | 'fr'): Promise<void> {
    if (!this.canSave() || this.translating() !== null) return;
    const sourceContent = (source === 'en' ? this.contentEn() : this.contentFr()).trim();
    if (!sourceContent) {
      this.session.notify($localize`:@@admin.news.translateEmpty:Le contenu source est vide.`, 'warning');
      return;
    }

    const targetLabel =
      target === 'fr'
        ? $localize`:@@admin.news.langFr:français`
        : $localize`:@@admin.news.langEn:anglais`;
    const confirmed = await firstValueFrom(
      openConfirm(this.overlay, {
        title: $localize`:@@admin.news.translateTitle:Traduire le contenu`,
        message: $localize`:@@admin.news.translateConfirm:Le contenu ${targetLabel}:lang: sera remplacé par une traduction automatique. Continuer ?`,
        confirmLabel: $localize`:@@admin.news.translateAction:Traduire`,
        icon: 'languages',
      }),
    );
    if (!confirmed) return;

    this.translating.set(`${source}-${target}` as 'en-fr' | 'fr-en');
    try {
      const res = await this.api.translateHtml(sourceContent, source, target);
      if (target === 'fr') {
        this.contentFr.set(res.translated);
      } else {
        this.contentEn.set(res.translated);
      }
      this.session.notify($localize`:@@admin.news.translateSuccess:Traduction appliquée.`);
    } catch (err: unknown) {
      this.session.notify(
        extractApiError(err, $localize`:@@admin.news.translateError:Échec de la traduction automatique.`),
        'danger',
      );
    } finally {
      this.translating.set(null);
    }
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const validationErrors: string[] = [];
    const titleEn = this.titleEn().trim();
    const titleFr = this.titleFr().trim();
    const excerptEn = this.excerptEn().trim();
    const excerptFr = this.excerptFr().trim();
    const contentEn = this.contentEn().trim();
    const contentFr = this.contentFr().trim();
    const youtube = this.youtubeUrl().trim();

    if (!titleEn) validationErrors.push($localize`:@@admin.news.errTitleEn:Le titre anglais est requis.`);
    else if (titleEn.length > 255) validationErrors.push($localize`:@@admin.news.errTitleEnMax:Le titre anglais ne peut pas dépasser 255 caractères.`);
    if (!titleFr) validationErrors.push($localize`:@@admin.news.errTitleFr:Le titre français est requis.`);
    else if (titleFr.length > 255) validationErrors.push($localize`:@@admin.news.errTitleFrMax:Le titre français ne peut pas dépasser 255 caractères.`);
    if (excerptEn.length > 500) validationErrors.push($localize`:@@admin.news.errExcerptEnMax:L’extrait anglais ne peut pas dépasser 500 caractères.`);
    if (excerptFr.length > 500) validationErrors.push($localize`:@@admin.news.errExcerptFrMax:L’extrait français ne peut pas dépasser 500 caractères.`);
    if (!contentEn) validationErrors.push($localize`:@@admin.news.errContentEn:Le contenu anglais est requis.`);
    if (!contentFr) validationErrors.push($localize`:@@admin.news.errContentFr:Le contenu français est requis.`);
    if (youtube && !safeHttpUrl(youtube)) {
      validationErrors.push($localize`:@@admin.news.errYoutube:L’URL YouTube doit être une adresse http(s) valide.`);
    } else if (youtube.length > 500) {
      validationErrors.push($localize`:@@admin.news.errYoutubeMax:L’URL YouTube ne peut pas dépasser 500 caractères.`);
    }

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      this.errorScrollTick.update((n) => n + 1);
      return;
    }

    const payload: AdminNewsWritePayload = {
      categoryId: this.categoryId(),
      titleEn,
      titleFr,
      excerptEn: excerptEn || null,
      excerptFr: excerptFr || null,
      contentEn,
      contentFr,
      image: this.image().trim() || null,
      youtubeUrl: youtube || null,
      authors: this.authors().trim() || null,
      translators: this.translators().trim() || null,
      publishedAt: this.publishedAt().trim(),
      isPublished: this.canPublish() ? this.isPublished() : false,
    };

    this.saving.set(true);
    this.errors.set([]);
    try {
      const editId = this.id();
      const res =
        editId !== null ? await this.api.updateNews(editId, payload) : await this.api.createNews(payload);

      if (res.failedImages > 0) {
        const count = res.failedImages;
        this.session.notify(
          $localize`:@@admin.news.savedWithFailedImages:Actualité enregistrée, mais ${count}:count: image(s) externe(s) n’ont pas pu être copiées localement.`,
          'warning',
        );
      } else {
        this.session.notify(
          editId !== null
            ? $localize`:@@admin.news.updated:Actualité mise à jour.`
            : $localize`:@@admin.news.created:Actualité créée.`,
        );
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigate(['/admin/news']));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(err, $localize`:@@admin.news.saveError:Impossible d’enregistrer l’actualité.`),
      ]);
      this.errorScrollTick.update((n) => n + 1);
    } finally {
      this.saving.set(false);
    }
  }
}
