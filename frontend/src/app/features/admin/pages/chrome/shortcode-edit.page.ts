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
import type { AdminShortcodeParam } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader, AdminShortcodeRegistry } from '../../ui';

const TAG_PATTERN = /^[a-z][a-z0-9_-]{0,39}$/;

@Component({
  selector: 'app-admin-shortcode-edit-page',
  imports: [RouterLink, AdminPageHeader, AcButton, AcIcon, AcTextValue],
  templateUrl: './shortcode-edit.page.html',
  styleUrl: './shortcode-edit.page.scss',
})
export class AdminShortcodeEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
  private readonly registry = inject(AdminShortcodeRegistry);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unsaved = useUnsavedChangesGuard(() => this.isDirty());
  private loadSeq = 0;
  private readonly initialSnapshot = signal<string | null>(null);

  protected readonly editingTag = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly jsonStatus = signal<{ ok: boolean; text: string } | null>(null);

  protected readonly tag = signal('');
  protected readonly buttonId = signal('');
  protected readonly mceIcon = signal('');
  protected readonly label = signal('');
  protected readonly description = signal('');
  protected readonly paramsJson = signal('[]');

  protected readonly isNew = computed(() => this.editingTag() === null);
  protected readonly canSave = computed(() =>
    this.isNew() ? this.session.canCreate('shortcodes') : this.session.canEdit('shortcodes'),
  );
  private readonly isDirty = computed(
    () =>
      !this.loading() &&
      this.canSave() &&
      this.initialSnapshot() !== null &&
      this.formSnapshot() !== this.initialSnapshot(),
  );

  protected readonly pageTitle = computed(() => {
    const existing = this.editingTag();
    return existing
      ? $localize`:@@admin.shortcodes.editTitle:Modifier le shortcode [${existing}:tag:]`
      : $localize`:@@admin.shortcodes.newTitle:Nouveau shortcode`;
  });

  protected readonly tagPlaceholder = 'btn';
  protected readonly buttonIdPlaceholder = 'altered_btn';
  protected readonly mceIconPlaceholder = 'link';
  protected readonly labelPlaceholder = $localize`:@@admin.shortcodes.labelPlaceholder:Bouton / Lien stylisé`;
  protected readonly descPlaceholder = $localize`:@@admin.shortcodes.descPlaceholder:Insérer un lien ou bouton stylisé`;

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((pm) => {
      const rawTag = pm.get('tag');
      this.editingTag.set(rawTag);
      this.resetForm();
      if (rawTag) {
        void this.load(rawTag);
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
    return JSON.stringify([
      this.tag(),
      this.buttonId(),
      this.mceIcon(),
      this.label(),
      this.description(),
      this.paramsJson(),
    ]);
  }

  private resetForm(): void {
    this.saving.set(false);
    this.error.set(null);
    this.jsonStatus.set(null);
    this.tag.set('');
    this.buttonId.set('');
    this.mceIcon.set('');
    this.label.set('');
    this.description.set('');
    this.paramsJson.set('[]');
    this.initialSnapshot.set(this.formSnapshot());
  }

  private async load(tagParam: string): Promise<void> {
    const seq = ++this.loadSeq;
    this.loading.set(true);
    this.error.set(null);
    try {
      const res = await this.api.getShortcode(tagParam);
      if (seq !== this.loadSeq) return;
      const item = res.item;
      this.tag.set(item.tag ?? tagParam);
      this.buttonId.set(item.buttonId ?? '');
      this.mceIcon.set(item.mceIcon ?? '');
      this.label.set(item.label ?? '');
      this.description.set(item.description ?? '');
      this.paramsJson.set(JSON.stringify(item.params ?? [], null, 2));
      this.initialSnapshot.set(this.formSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.error.set(
        extractApiError(err, $localize`:@@admin.shortcodes.loadOneError:Impossible de charger ce shortcode.`),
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

  protected onParamsInput(event: Event): void {
    this.paramsJson.set((event.target as HTMLTextAreaElement).value);
    this.jsonStatus.set(null);
  }

  protected validateJson(): AdminShortcodeParam[] | null {
    const raw = this.paramsJson().trim();
    try {
      const parsed: unknown = JSON.parse(raw || '[]');
      if (!Array.isArray(parsed)) {
        this.jsonStatus.set({
          ok: false,
          text: $localize`:@@admin.shortcodes.paramsMustBeArray:Le JSON doit être un tableau (liste) de paramètres.`,
        });
        return null;
      }
      this.jsonStatus.set({
        ok: true,
        text: $localize`:@@admin.shortcodes.jsonValid:JSON valide (${parsed.length}:count: paramètre(s)).`,
      });
      return parsed as AdminShortcodeParam[];
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      this.jsonStatus.set({
        ok: false,
        text: $localize`:@@admin.shortcodes.jsonInvalid:JSON invalide : ${detail}:detail:`,
      });
      return null;
    }
  }

  protected formatJson(): void {
    const parsed = this.validateJson();
    if (!parsed) return;
    this.paramsJson.set(JSON.stringify(parsed, null, 2));
    this.jsonStatus.set({
      ok: true,
      text: $localize`:@@admin.shortcodes.jsonFormatted:JSON formaté.`,
    });
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const currentTag = this.editingTag() ?? this.tag().trim();
    const label = this.label().trim();
    if (!TAG_PATTERN.test(currentTag)) {
      this.error.set(
        $localize`:@@admin.shortcodes.tagInvalid:La balise doit commencer par une lettre minuscule et ne contenir que lettres minuscules, chiffres, tirets ou underscores (40 caractères max).`,
      );
      return;
    }
    if (!label) {
      this.error.set($localize`:@@admin.shortcodes.labelRequired:Le libellé est obligatoire.`);
      return;
    }

    const params = this.validateJson();
    if (!params) {
      this.error.set(
        this.jsonStatus()?.text ?? $localize`:@@admin.shortcodes.paramsMustBeArray:Le JSON doit être un tableau (liste) de paramètres.`,
      );
      return;
    }

    const payload = {
      tag: currentTag,
      buttonId: this.buttonId().trim() || `altered_${currentTag}`,
      label,
      description: this.description().trim(),
      mceIcon: this.mceIcon().trim(),
      params,
    };

    this.saving.set(true);
    this.error.set(null);
    try {
      const existing = this.editingTag();
      if (existing !== null) {
        await this.api.updateShortcode(existing, payload);
        this.session.notify($localize`:@@admin.shortcodes.updated:Shortcode mis à jour.`);
      } else {
        await this.api.createShortcode(payload);
        this.session.notify($localize`:@@admin.shortcodes.created:Shortcode créé.`);
      }
      this.registry.invalidate();
      this.initialSnapshot.set(this.formSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigateByUrl('/admin/shortcodes'));
    } catch (err: unknown) {
      this.error.set(
        extractApiError(err, $localize`:@@admin.shortcodes.saveError:Impossible d’enregistrer le shortcode.`),
      );
    } finally {
      this.saving.set(false);
    }
  }
}
