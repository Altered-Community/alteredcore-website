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
import type { AdminCategoryItem, AdminRssFeedWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader } from '../../ui';

const XML_FIELD_RE = /^[a-zA-Z0-9_:-]{0,64}$/;

@Component({
  selector: 'app-admin-rss-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader],
  templateUrl: './rss-edit.page.html',
  styleUrl: './rss-edit.page.scss',
})
export class AdminRssEditPage implements CanComponentDeactivate {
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

  protected readonly name = signal('');
  protected readonly url = signal('');
  protected readonly urlFr = signal('');
  protected readonly categoryId = signal<number | null>(null);
  protected readonly refreshMinutes = signal(60);
  protected readonly sortOrder = signal(0);
  protected readonly mapTitle = signal('title');
  protected readonly mapLink = signal('link');
  protected readonly mapDescription = signal('description');
  protected readonly mapImage = signal('');
  protected readonly mapDate = signal('pubDate');
  protected readonly isVisible = signal(true);

  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('rss') : this.session.canCreate('rss'),
  );
  protected readonly canPublish = computed(() => this.session.canPublish('rss'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() =>
    this.isEdit()
      ? $localize`:@@admin.rss.editTitle:Modifier le flux RSS`
      : $localize`:@@admin.rss.createTitle:Ajouter un flux RSS`,
  );

  protected readonly urlPlaceholder = 'https://example.com/feed.xml';
  protected readonly urlFrPlaceholder = 'https://example.com/feed-fr.xml';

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
      this.name(),
      this.url(),
      this.urlFr(),
      this.categoryId(),
      this.refreshMinutes(),
      this.sortOrder(),
      this.mapTitle(),
      this.mapLink(),
      this.mapDescription(),
      this.mapImage(),
      this.mapDate(),
      this.isVisible(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.errors.set([]);
    this.name.set('');
    this.url.set('');
    this.urlFr.set('');
    this.categoryId.set(null);
    this.refreshMinutes.set(60);
    this.sortOrder.set(0);
    this.mapTitle.set('title');
    this.mapLink.set('link');
    this.mapDescription.set('description');
    this.mapImage.set('');
    this.mapDate.set('pubDate');
    this.isVisible.set(true);
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async init(editId: number | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.errors.set([]);
    try {
      const catPromise = this.api.listCategories().catch(() => ({ items: [] as AdminCategoryItem[] }));
      if (editId !== null) {
        const [cats, detail] = await Promise.all([catPromise, this.api.getRssFeed(editId)]);
        if (seq !== this.loadSeq) return;
        this.categories.set(cats.items);
        const item = detail.item;
        this.name.set(item.name);
        this.url.set(item.url);
        this.urlFr.set(item.urlFr ?? '');
        this.categoryId.set(item.categoryId);
        this.refreshMinutes.set(item.refreshMinutes);
        this.sortOrder.set(item.sortOrder);
        this.mapTitle.set(item.mapTitle || 'title');
        this.mapLink.set(item.mapLink || 'link');
        this.mapDescription.set(item.mapDescription || 'description');
        this.mapImage.set(item.mapImage || '');
        this.mapDate.set(item.mapDate || 'pubDate');
        this.isVisible.set(this.canPublish() ? item.isVisible : false);
      } else {
        const cats = await catPromise;
        if (seq !== this.loadSeq) return;
        this.categories.set(cats.items);
        this.isVisible.set(this.canPublish());
      }
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.errors.set([
        extractApiError(err, $localize`:@@admin.rss.detailLoadError:Impossible de charger le flux RSS.`),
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

  protected onNumberInput(target: { set(v: number): void }, event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    target.set(Number.isFinite(val) ? Math.trunc(val) : 0);
  }

  protected onCategoryChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    this.categoryId.set(raw ? Number(raw) : null);
  }

  protected onVisibleChange(event: Event): void {
    this.isVisible.set((event.target as HTMLInputElement).checked);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const validationErrors: string[] = [];
    const name = this.name().trim();
    const url = this.url().trim();
    const urlFr = this.urlFr().trim();
    const mapTitle = this.mapTitle().trim() || 'title';
    const mapLink = this.mapLink().trim() || 'link';
    const mapDescription = this.mapDescription().trim() || 'description';
    const mapImage = this.mapImage().trim();
    const mapDate = this.mapDate().trim() || 'pubDate';

    if (!name) validationErrors.push($localize`:@@admin.rss.errName:Le nom du flux est requis.`);
    if (!url || !safeHttpUrl(url)) {
      validationErrors.push($localize`:@@admin.rss.errUrl:Une URL http(s) valide est requise.`);
    }
    if (urlFr && !safeHttpUrl(urlFr)) {
      validationErrors.push($localize`:@@admin.rss.errUrlFr:L’URL du flux français doit être une URL http(s) valide.`);
    }

    const xmlChecks: [string, string][] = [
      [mapTitle, $localize`:@@admin.rss.fieldMapTitle:Champ titre`],
      [mapLink, $localize`:@@admin.rss.fieldMapLink:Champ lien`],
      [mapDescription, $localize`:@@admin.rss.fieldMapDesc:Champ description`],
      [mapImage, $localize`:@@admin.rss.fieldMapImageShort:Champ image`],
      [mapDate, $localize`:@@admin.rss.fieldMapDate:Champ date`],
    ];
    for (const [val, fieldLabel] of xmlChecks) {
      if (!XML_FIELD_RE.test(val)) {
        validationErrors.push(
          $localize`:@@admin.rss.errMapField:${fieldLabel}:field: contient des caractères non autorisés (lettres, chiffres, _, :, -, max 64).`,
        );
      }
    }

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      return;
    }

    const clampedRefresh = Math.max(5, Math.min(1440, Math.trunc(this.refreshMinutes() || 60)));
    const payload: AdminRssFeedWritePayload = {
      name,
      url,
      urlFr: urlFr || null,
      categoryId: this.categoryId(),
      refreshMinutes: clampedRefresh,
      mapTitle,
      mapLink,
      mapDescription,
      mapImage,
      mapDate,
      isVisible: this.canPublish() ? this.isVisible() : false,
      sortOrder: Math.max(-32768, Math.min(32767, Math.trunc(this.sortOrder() || 0))),
    };

    this.saving.set(true);
    this.errors.set([]);
    try {
      const editId = this.id();
      if (editId !== null) {
        await this.api.updateRssFeed(editId, payload);
        this.session.notify($localize`:@@admin.rss.updated:Flux RSS mis à jour.`);
      } else {
        await this.api.createRssFeed(payload);
        this.session.notify(
          $localize`:@@admin.rss.created:Flux RSS créé. Utilisez « Actualiser maintenant » dans la liste pour importer immédiatement.`,
        );
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigate(['/admin/rss']));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(err, $localize`:@@admin.rss.saveError:Impossible d’enregistrer le flux RSS.`),
      ]);
    } finally {
      this.saving.set(false);
    }
  }
}
