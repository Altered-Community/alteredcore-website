import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { SiteBootstrapService } from '../../../../core/bootstrap/site-bootstrap.service';
import { extractApiError } from '../../../../core/http/api-error';
import { uiLocale } from '../../../../core/i18n/locale-state';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminGroupSchemaResponse, AdminGroupWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminIconPicker, AdminPageHeader } from '../../ui';

const DEFAULT_GROUP_COLOR = '#6b7280';
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

@Component({
  selector: 'app-admin-group-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader, AdminIconPicker],
  templateUrl: './group-edit.page.html',
  styleUrl: './group-edit.page.scss',
})
export class AdminGroupEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly bootstrap = inject(SiteBootstrapService, { optional: true });
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());

  private loadSeq = 0;
  private readonly savedSnapshot = signal<string | null>(null);

  protected readonly id = signal<number | null>(null);
  protected readonly isEdit = computed(() => this.id() !== null);

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly errors = signal<string[]>([]);

  protected readonly schema = signal<AdminGroupSchemaResponse | null>(null);
  protected readonly isOwnGroup = signal(false);
  protected readonly slug = signal<string | null>(null);

  protected readonly name = signal('');
  protected readonly color = signal(DEFAULT_GROUP_COLOR);
  protected readonly colorText = signal(DEFAULT_GROUP_COLOR);
  protected readonly icon = signal('');

  protected readonly canAccessAdmin = signal(false);
  protected readonly canCreate = signal(false);
  protected readonly canEdit = signal(false);
  protected readonly canPublish = signal(false);
  protected readonly canDelete = signal(false);
  protected readonly canReadonlyAll = signal(false);
  protected readonly canPreview = signal(false);
  protected readonly selectedSections = signal<ReadonlySet<string>>(new Set());

  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('groups') : this.session.canCreate('groups'),
  );
  protected readonly isFrench = computed(() => (this.bootstrap?.uiLang() ?? uiLocale()) === 'fr');

  private readonly currentSnapshot = computed(() =>
    JSON.stringify({
      name: this.name(),
      color: this.color(),
      colorText: this.colorText(),
      icon: this.icon(),
      canAccessAdmin: this.canAccessAdmin(),
      canCreate: this.canCreate(),
      canEdit: this.canEdit(),
      canPublish: this.canPublish(),
      canDelete: this.canDelete(),
      canReadonlyAll: this.canReadonlyAll(),
      canPreview: this.canPreview(),
      sections: Array.from(this.selectedSections()).sort(),
    }),
  );
  protected readonly isDirty = computed(() => {
    if (this.loading() || !this.canSave()) return false;
    const saved = this.savedSnapshot();
    return saved !== null && this.currentSnapshot() !== saved;
  });

  protected readonly pageTitle = computed(() => {
    if (!this.isEdit()) {
      return $localize`:@@admin.groups.createTitle:Nouveau groupe`;
    }
    const groupName = this.name().trim();
    if (!groupName) {
      return $localize`:@@admin.groups.editTitleGeneric:Modifier le groupe`;
    }
    return $localize`:@@admin.groups.editTitle:Modifier le groupe — ${groupName}:name:`;
  });

  protected readonly namePlaceholder = $localize`:@@admin.groups.namePlaceholder:ex. Rédacteurs`;
  protected readonly colorPickerAria = $localize`:@@admin.groups.colorPickerAria:Sélecteur visuel de couleur du badge`;
  protected readonly colorHexAria = $localize`:@@admin.groups.colorHexAria:Code couleur hexadécimal`;
  protected readonly iconPlaceholder = $localize`:@@admin.groups.iconPlaceholder:ex. crown, shield-user`;
  protected readonly previewFallback = $localize`:@@admin.groups.previewFallback:Aperçu`;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const rawId = params.get('id');
      const parsedId = rawId ? Number(rawId) : NaN;
      this.id.set(Number.isFinite(parsedId) && parsedId > 0 ? Math.floor(parsedId) : null);
      void this.init();
    });
  }

  canDeactivate(): Promise<boolean> {
    return this.unsaved.canDeactivate();
  }

  protected async init(): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.loadError.set(null);
    this.errors.set([]);
    this.savedSnapshot.set(null);
    this.resetFormFields();

    const editId = this.id();
    try {
      if (editId !== null) {
        const [schemaRes, detailRes] = await Promise.all([
          this.api.getGroupSchema(),
          this.api.getGroup(editId),
        ]);
        if (seq !== this.loadSeq) return;
        this.schema.set(schemaRes);
        const item = detailRes.item;
        this.isOwnGroup.set(detailRes.isOwnGroup);
        this.slug.set(item.slug);
        this.name.set(item.name);
        const validColor = HEX_COLOR_PATTERN.test(item.color) ? item.color : DEFAULT_GROUP_COLOR;
        this.color.set(validColor);
        this.colorText.set(item.color || DEFAULT_GROUP_COLOR);
        this.icon.set(item.icon ?? '');
        this.canAccessAdmin.set(item.canAccessAdmin);
        this.canCreate.set(item.canCreate);
        this.canEdit.set(item.canEdit);
        this.canPublish.set(item.canPublish);
        this.canDelete.set(item.canDelete);
        this.canReadonlyAll.set(item.canReadonlyAll);
        this.canPreview.set(item.canPreview);
        this.selectedSections.set(new Set(item.sections));
      } else {
        const schemaRes = await this.api.getGroupSchema();
        if (seq !== this.loadSeq) return;
        this.schema.set(schemaRes);
      }
      this.savedSnapshot.set(this.currentSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.loadError.set(
        extractApiError(err, $localize`:@@admin.groups.loadDetailError:Impossible de charger le groupe.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  private resetFormFields(): void {
    this.schema.set(null);
    this.isOwnGroup.set(false);
    this.slug.set(null);
    this.name.set('');
    this.color.set(DEFAULT_GROUP_COLOR);
    this.colorText.set(DEFAULT_GROUP_COLOR);
    this.icon.set('');
    this.canAccessAdmin.set(false);
    this.canCreate.set(false);
    this.canEdit.set(false);
    this.canPublish.set(false);
    this.canDelete.set(false);
    this.canReadonlyAll.set(false);
    this.canPreview.set(false);
    this.selectedSections.set(new Set());
  }

  protected isCapabilityGrantable(
    cap: keyof AdminGroupSchemaResponse['grantableCapabilities'],
  ): boolean {
    return this.schema()?.grantableCapabilities[cap] ?? false;
  }

  protected isSectionSelected(key: string): boolean {
    return this.selectedSections().has(key);
  }

  protected featureSectionLabel(sec: { key: string; labelEn: string; labelFr: string }): string {
    return this.isFrench() ? sec.labelFr || sec.labelEn || sec.key : sec.labelEn || sec.labelFr || sec.key;
  }

  protected hasGrantableCoreSections(): boolean {
    return (this.schema()?.coreSections ?? []).some((s) => s.grantable);
  }

  protected hasGrantableFeatureSections(featureId: string): boolean {
    const fg = this.schema()?.featureGroups.find((g) => g.featureId === featureId);
    return fg ? fg.sections.some((s) => s.grantable) : false;
  }

  protected onNameInput(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  protected onColorPickerInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value.trim().toLowerCase();
    if (HEX_COLOR_PATTERN.test(val)) {
      this.color.set(val);
      this.colorText.set(val);
    }
  }

  protected onColorTextInput(event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.colorText.set(val);
    const trimmed = val.trim();
    if (HEX_COLOR_PATTERN.test(trimmed)) {
      this.color.set(trimmed.toLowerCase());
    }
  }

  protected onCapabilityChange(
    cap: keyof AdminGroupSchemaResponse['grantableCapabilities'],
    event: Event,
  ): void {
    if (!this.canSave() || !this.isCapabilityGrantable(cap)) return;
    const checked = (event.target as HTMLInputElement).checked;
    switch (cap) {
      case 'canAccessAdmin':
        this.canAccessAdmin.set(checked);
        break;
      case 'canCreate':
        this.canCreate.set(checked);
        break;
      case 'canEdit':
        this.canEdit.set(checked);
        break;
      case 'canPublish':
        this.canPublish.set(checked);
        break;
      case 'canDelete':
        this.canDelete.set(checked);
        break;
      case 'canReadonlyAll':
        this.canReadonlyAll.set(checked);
        break;
      case 'canPreview':
        this.canPreview.set(checked);
        break;
    }
  }

  protected toggleSection(key: string, grantable: boolean, event: Event): void {
    if (!this.canSave() || !grantable) return;
    const checked = (event.target as HTMLInputElement).checked;
    this.selectedSections.update((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  protected selectAllCore(): void {
    if (!this.canSave()) return;
    const core = this.schema()?.coreSections ?? [];
    this.selectedSections.update((prev) => {
      const next = new Set(prev);
      for (const sec of core) {
        if (sec.grantable) next.add(sec.key);
      }
      return next;
    });
  }

  protected clearAllCore(): void {
    if (!this.canSave()) return;
    const core = this.schema()?.coreSections ?? [];
    this.selectedSections.update((prev) => {
      const next = new Set(prev);
      for (const sec of core) {
        if (sec.grantable) next.delete(sec.key);
      }
      return next;
    });
  }

  protected selectAllFeature(featureId: string): void {
    if (!this.canSave()) return;
    const fg = this.schema()?.featureGroups.find((g) => g.featureId === featureId);
    if (!fg) return;
    this.selectedSections.update((prev) => {
      const next = new Set(prev);
      for (const sec of fg.sections) {
        if (sec.grantable) next.add(sec.key);
      }
      return next;
    });
  }

  protected clearAllFeature(featureId: string): void {
    if (!this.canSave()) return;
    const fg = this.schema()?.featureGroups.find((g) => g.featureId === featureId);
    if (!fg) return;
    this.selectedSections.update((prev) => {
      const next = new Set(prev);
      for (const sec of fg.sections) {
        if (sec.grantable) next.delete(sec.key);
      }
      return next;
    });
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const trimmedName = this.name().trim();
    const trimmedColor = this.colorText().trim();
    const validationErrors: string[] = [];

    if (trimmedName === '') {
      validationErrors.push($localize`:@@admin.groups.errNameRequired:Le nom du groupe est obligatoire.`);
    }
    if (!HEX_COLOR_PATTERN.test(trimmedColor)) {
      validationErrors.push(
        $localize`:@@admin.groups.errColorInvalid:La couleur doit être un code hexadécimal valide (#rrggbb).`,
      );
    }

    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      return;
    }

    const accessAdmin = this.canAccessAdmin();
    const payload: AdminGroupWritePayload = accessAdmin
      ? {
          name: trimmedName,
          color: trimmedColor.toLowerCase(),
          icon: this.icon().trim(),
          canAccessAdmin: true,
          canCreate: this.canCreate(),
          canEdit: this.canEdit(),
          canPublish: this.canPublish(),
          canDelete: this.canDelete(),
          canReadonlyAll: this.canReadonlyAll(),
          canPreview: this.canPreview(),
          sections: Array.from(this.selectedSections()),
        }
      : {
          name: trimmedName,
          color: trimmedColor.toLowerCase(),
          icon: this.icon().trim(),
          canAccessAdmin: false,
          canCreate: false,
          canEdit: false,
          canPublish: false,
          canDelete: false,
          canReadonlyAll: false,
          canPreview: false,
          sections: [],
        };

    this.errors.set([]);
    this.saving.set(true);
    try {
      const editId = this.id();
      if (editId !== null) {
        await this.api.updateGroup(editId, payload);
        this.session.notify($localize`:@@admin.groups.updateSuccess:Groupe mis à jour.`);
      } else {
        await this.api.createGroup(payload);
        this.session.notify($localize`:@@admin.groups.createSuccess:Groupe créé.`);
      }
      this.savedSnapshot.set(this.currentSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigateByUrl('/admin/groups'));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(err, $localize`:@@admin.groups.saveError:Impossible d’enregistrer le groupe.`),
      ]);
    } finally {
      this.saving.set(false);
    }
  }
}
