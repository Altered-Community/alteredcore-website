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
import type { AdminCommunityBuilderWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminFeatureInactiveBanner, AdminMediaPicker, AdminPageHeader } from '../../ui';

@Component({
  selector: 'app-admin-community-builder-edit-page',
  imports: [
    RouterLink,
    AcButton,
    AcIcon,
    AcTextValue,
    AdminFeatureInactiveBanner,
    AdminMediaPicker,
    AdminPageHeader,
  ],
  templateUrl: './community-builder-edit.page.html',
  styleUrl: './community-builder-edit.page.scss',
})
export class AdminCommunityBuilderEditPage implements CanComponentDeactivate {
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

  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly errors = signal<string[]>([]);

  protected readonly title = signal('');
  protected readonly descEn = signal('');
  protected readonly descFr = signal('');
  protected readonly url = signal('');
  protected readonly image = signal('');
  protected readonly originalImage = signal('');
  protected readonly deckbuilderUrl = signal('');
  protected readonly deckbuilderLogo = signal('');
  protected readonly originalLogo = signal('');
  protected readonly deckbuilderEnabled = signal(false);
  protected readonly isVisible = signal(true);
  protected readonly originallyVisible = signal(false);
  protected readonly sortOrder = signal(0);

  protected readonly featureActive = computed(() => this.session.isFeatureActive('rebuilder'));
  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('community-builders') : this.session.canCreate('community-builders'),
  );
  protected readonly canPublish = computed(() => this.session.canPublish('community-builders'));
  protected readonly canDelete = computed(() => this.session.canDelete('community-builders'));
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() =>
    this.isEdit()
      ? $localize`:@@admin.communityBuilders.editTitle:Modifier le builder communautaire`
      : $localize`:@@admin.communityBuilders.createTitle:Ajouter un builder communautaire`,
  );

  protected readonly urlPlaceholder = 'https://…';
  /** Interpolated: Angular reads literal braces in an i18n message as an ICU expression and throws NG0702. */
  protected readonly deckIdToken = '{deck_id}';
  protected readonly deckbuilderUrlPlaceholder = 'https://example.com/deckbuilder?deck={deck_id}';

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
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  private formSnapshot(): string {
    return JSON.stringify([
      this.title(),
      this.descEn(),
      this.descFr(),
      this.url(),
      this.image(),
      this.deckbuilderUrl(),
      this.deckbuilderLogo(),
      this.deckbuilderEnabled(),
      this.isVisible(),
      this.sortOrder(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.errors.set([]);
    this.title.set('');
    this.descEn.set('');
    this.descFr.set('');
    this.url.set('');
    this.image.set('');
    this.originalImage.set('');
    this.deckbuilderUrl.set('');
    this.deckbuilderLogo.set('');
    this.originalLogo.set('');
    this.deckbuilderEnabled.set(false);
    this.isVisible.set(true);
    this.originallyVisible.set(false);
    this.sortOrder.set(0);
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async load(entryId: number): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.errors.set([]);
    try {
      const res = await this.api.getCommunityBuilder(entryId);
      if (seq !== this.loadSeq) return;
      const item = res.item;
      this.title.set(item.title);
      this.descEn.set(item.descEn ?? '');
      this.descFr.set(item.descFr ?? '');
      this.url.set(item.url);
      this.image.set(item.image ?? '');
      this.originalImage.set(item.image ?? '');
      this.deckbuilderUrl.set(item.deckbuilderUrl ?? '');
      this.deckbuilderLogo.set(item.deckbuilderLogo ?? '');
      this.originalLogo.set(item.deckbuilderLogo ?? '');
      this.deckbuilderEnabled.set(Boolean(item.deckbuilderEnabled));
      this.isVisible.set(this.canPublish() ? item.isVisible : false);
      this.originallyVisible.set(item.isVisible);
      this.sortOrder.set(item.sortOrder);
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.errors.set([
        extractApiError(
          err,
          $localize`:@@admin.communityBuilders.detailLoadError:Impossible de charger le builder communautaire.`,
        ),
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

  protected onCheckboxChange(target: { set(v: boolean): void }, event: Event): void {
    target.set((event.target as HTMLInputElement).checked);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const validationErrors: string[] = [];
    const title = this.title().trim();
    const url = this.url().trim();
    const deckUrl = this.deckbuilderUrl().trim();

    if (!title) validationErrors.push($localize`:@@admin.communityBuilders.errTitle:Le titre est requis.`);
    if (!url || !safeHttpUrl(url)) {
      validationErrors.push($localize`:@@admin.communityBuilders.errUrl:Une URL http(s) valide est requise.`);
    }
    if (deckUrl) {
      const probe = deckUrl.replaceAll('{deck_id}', '00000000-0000-0000-0000-000000000000');
      if (!safeHttpUrl(probe)) {
        validationErrors.push(
          $localize`:@@admin.communityBuilders.errDeckUrl:L’URL de l’éditeur de deck doit être une adresse http(s) valide.`,
        );
      }
    }

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      return;
    }

    const payload: AdminCommunityBuilderWritePayload = {
      title,
      descEn: this.descEn().trim() || null,
      descFr: this.descFr().trim() || null,
      url,
      image: this.image().trim() || null,
      deckbuilderUrl: deckUrl || null,
      deckbuilderLogo: this.deckbuilderLogo().trim() || null,
      deckbuilderEnabled: this.deckbuilderEnabled(),
      isVisible: this.canPublish() ? this.isVisible() : false,
      sortOrder: Math.max(-32768, Math.min(32767, Math.trunc(this.sortOrder() || 0))),
    };

    this.saving.set(true);
    this.errors.set([]);
    try {
      const editId = this.id();
      if (editId !== null) {
        await this.api.updateCommunityBuilder(editId, payload);
        this.session.notify($localize`:@@admin.communityBuilders.updated:Builder mis à jour.`);
      } else {
        await this.api.createCommunityBuilder(payload);
        this.session.notify($localize`:@@admin.communityBuilders.created:Builder créé.`);
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigate(['/admin/community-builders']));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(
          err,
          $localize`:@@admin.communityBuilders.saveError:Impossible d’enregistrer le builder communautaire.`,
        ),
      ]);
    } finally {
      this.saving.set(false);
    }
  }
}
