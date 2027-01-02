import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminAnnouncementColor } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminIconPicker, AdminPageHeader } from '../../ui';

interface ColorOption {
  value: AdminAnnouncementColor;
  label: string;
}

@Component({
  selector: 'app-admin-announcement-edit-page',
  imports: [RouterLink, AdminPageHeader, AdminIconPicker, AcButton, AcIcon, AcTextValue],
  templateUrl: './announcement-edit.page.html',
  styleUrl: './announcement-edit.page.scss',
})
export class AdminAnnouncementEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private loadSeq = 0;
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly editingId = signal<number | null>(null);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly titleEn = signal('');
  protected readonly titleFr = signal('');
  protected readonly textEn = signal('');
  protected readonly textFr = signal('');
  protected readonly color = signal<AdminAnnouncementColor>('info');
  protected readonly icon = signal('info');
  protected readonly sortOrder = signal(0);
  protected readonly linkUrl = signal('');
  protected readonly linkTarget = signal<'_self' | '_blank'>('_self');
  protected readonly linkLabelEn = signal('');
  protected readonly linkLabelFr = signal('');

  protected readonly isNew = computed(() => this.editingId() === null);
  protected readonly canSave = computed(() =>
    this.isNew() ? this.session.canCreate('announcement') : this.session.canEdit('announcement'),
  );
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() =>
    this.isNew()
      ? $localize`:@@admin.announcements.newTitle:Ajouter une annonce`
      : $localize`:@@admin.announcements.editTitle:Modifier l’annonce`,
  );

  protected readonly previewNoticeClass = computed(() => {
    switch (this.color()) {
      case 'success':
        return 'ac-notice ac-notice--success';
      case 'warning':
        return 'ac-notice ac-notice--warning';
      case 'danger':
        return 'ac-notice ac-notice--danger';
      case 'secondary':
      case 'light':
        return 'ac-notice ac-notice--neutral';
      case 'dark':
        return 'ac-notice ann-preview-dark';
      case 'primary':
      case 'info':
      default:
        return 'ac-notice';
    }
  });

  protected readonly previewTitle = computed(() => this.titleFr().trim() || this.titleEn().trim());
  protected readonly previewText = computed(
    () =>
      this.textFr().trim() ||
      this.textEn().trim() ||
      $localize`:@@admin.announcements.previewPlaceholder:Aperçu du message de l’annonce.`,
  );
  protected readonly previewLinkLabel = computed(() => this.linkLabelFr().trim() || this.linkLabelEn().trim());

  protected readonly colorOptions: ColorOption[] = [
    { value: 'primary', label: $localize`:@@admin.announcements.colorPrimary:Principal (bleu)` },
    { value: 'info', label: $localize`:@@admin.announcements.colorInfo:Information (bleu clair)` },
    { value: 'success', label: $localize`:@@admin.announcements.colorSuccess:Succès (vert)` },
    { value: 'warning', label: $localize`:@@admin.announcements.colorWarning:Avertissement (orange)` },
    { value: 'danger', label: $localize`:@@admin.announcements.colorDanger:Danger (rouge)` },
    { value: 'secondary', label: $localize`:@@admin.announcements.colorSecondary:Secondaire (neutre)` },
    { value: 'light', label: $localize`:@@admin.announcements.colorLight:Clair` },
    { value: 'dark', label: $localize`:@@admin.announcements.colorDark:Sombre` },
  ];

  protected readonly urlPlaceholder = 'https://…';
  protected readonly linkLabelEnPlaceholder = 'Click here';
  protected readonly linkLabelFrPlaceholder = $localize`:@@admin.announcements.linkLabelFrPlaceholder:Cliquez ici`;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      const rawId = pm.get('id');
      const parsed = rawId ? Number(rawId) : NaN;
      const editId = Number.isInteger(parsed) && parsed > 0 ? parsed : null;
      const seq = ++this.loadSeq;
      this.editingId.set(editId);
      this.resetForm();
      if (editId !== null) {
        void this.load(editId, seq);
      } else {
        this.loading.set(false);
        void this.loadDefaultOrder(seq);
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
      this.textEn(),
      this.textFr(),
      this.color(),
      this.icon(),
      this.sortOrder(),
      this.linkUrl(),
      this.linkTarget(),
      this.linkLabelEn(),
      this.linkLabelFr(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.error.set(null);
    this.titleEn.set('');
    this.titleFr.set('');
    this.textEn.set('');
    this.textFr.set('');
    this.color.set('info');
    this.icon.set('info');
    this.sortOrder.set(0);
    this.linkUrl.set('');
    this.linkTarget.set('_self');
    this.linkLabelEn.set('');
    this.linkLabelFr.set('');
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async loadDefaultOrder(seq: number): Promise<void> {
    const before = this.formSnapshot();
    try {
      const res = await this.api.listAnnouncements();
      if (seq !== this.loadSeq) return;
      const maxOrder = (res.items ?? []).reduce((max, row) => Math.max(max, row.sortOrder), 0);
      if (this.formSnapshot() === before) {
        this.sortOrder.set(maxOrder + 1);
        this.initialSnapshot.set(this.formSnapshot());
      }
    } catch {
      // Non-blocking: default sortOrder 0 remains usable.
    }
  }

  private async load(id: number, seq: number): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getAnnouncement(id);
      if (seq !== this.loadSeq) return;
      const item = res.item;
      this.titleEn.set(item.titleEn ?? '');
      this.titleFr.set(item.titleFr ?? '');
      this.textEn.set(item.textEn ?? '');
      this.textFr.set(item.textFr ?? '');
      this.color.set(item.color || 'info');
      this.icon.set(item.icon ?? '');
      this.sortOrder.set(item.sortOrder ?? 0);
      this.linkUrl.set(item.linkUrl ?? '');
      this.linkTarget.set(item.linkTarget === '_blank' ? '_blank' : '_self');
      this.linkLabelEn.set(item.linkLabelEn ?? '');
      this.linkLabelFr.set(item.linkLabelFr ?? '');
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.announcements.loadOneError:Impossible de charger cette annonce.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  protected onTextInput(target: ReturnType<typeof signal<string>>, event: Event): void {
    target.set((event.target as HTMLInputElement | HTMLTextAreaElement).value);
  }

  protected onColorChange(event: Event): void {
    this.color.set((event.target as HTMLSelectElement).value as AdminAnnouncementColor);
  }

  protected onTargetChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.linkTarget.set(val === '_blank' ? '_blank' : '_self');
  }

  protected onOrderInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.sortOrder.set(Number.isFinite(val) ? Math.trunc(val) : 0);
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const titleEn = this.titleEn().trim();
    const titleFr = this.titleFr().trim();
    const textEn = this.textEn().trim();
    const textFr = this.textFr().trim();

    if (!titleEn && !titleFr && !textEn && !textFr) {
      this.error.set(
        $localize`:@@admin.announcements.contentRequired:Au moins un titre ou un message doit être renseigné.`,
      );
      return;
    }

    this.saving.set(true);
    this.error.set(null);
    const payload = {
      titleEn,
      titleFr,
      textEn,
      textFr,
      color: this.color(),
      icon: this.icon().trim(),
      sortOrder: this.sortOrder(),
      linkUrl: this.linkUrl().trim() || null,
      linkTarget: this.linkTarget(),
      linkLabelEn: this.linkLabelEn().trim() || null,
      linkLabelFr: this.linkLabelFr().trim() || null,
    };

    try {
      const id = this.editingId();
      if (id !== null) {
        await this.api.updateAnnouncement(id, payload);
        this.session.notify($localize`:@@admin.announcements.updated:Annonce mise à jour.`);
      } else {
        await this.api.createAnnouncement(payload);
        this.session.notify($localize`:@@admin.announcements.created:Annonce créée.`);
      }
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigateByUrl('/admin/announcements'));
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.announcements.saveError:Impossible d’enregistrer l’annonce.`),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
