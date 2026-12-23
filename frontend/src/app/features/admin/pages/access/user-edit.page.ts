import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { CanComponentDeactivate } from '../../../../app.routes';
import { extractApiError } from '../../../../core/http/api-error';
import { AcButton } from '../../../../ui/buttons';
import { AcTextValue } from '../../../../ui/fields';
import { AcIcon } from '../../../../ui/icon';
import { AdminApiService } from '../../core/admin-api.service';
import { utf8ByteLength } from '../../core/admin-format';
import { AdminSessionService } from '../../core/admin-session.service';
import type { AdminUserWritePayload } from '../../core/admin.models';
import { useUnsavedChangesGuard } from '../../core/unsaved-changes';
import { AdminPageHeader } from '../../ui';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_BYTES = 8;
const MAX_PASSWORD_BYTES = 72;

@Component({
  selector: 'app-admin-user-edit-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue, AdminPageHeader],
  templateUrl: './user-edit.page.html',
  styleUrl: './user-edit.page.scss',
})
export class AdminUserEditPage implements CanComponentDeactivate {
  private readonly api = inject(AdminApiService);
  private readonly session = inject(AdminSessionService);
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

  protected readonly username = signal('');
  protected readonly email = signal('');
  protected readonly langPref = signal('');
  protected readonly isAdmin = signal(true);
  protected readonly originalIsAdmin = signal(false);
  protected readonly groupId = signal<number | null>(null);
  protected readonly kcSub = signal<string | null>(null);
  protected readonly adminUsername = signal('');
  protected readonly password = signal('');
  protected readonly confirmPassword = signal('');

  protected readonly kcDataLocked = signal(false);
  protected readonly showAdminCreds = signal(false);
  protected readonly isSelf = signal(false);
  protected readonly assignableGroups = signal<{ id: number; name: string; color: string }[]>([]);

  protected readonly isTrueSuperAdmin = computed(() => this.session.isTrueSuperAdmin());
  protected readonly canCreateLocalAdmin = computed(
    () => this.session.isTrueSuperAdmin() && this.session.canCreate('users'),
  );
  protected readonly canSave = computed(() =>
    this.isEdit() ? this.session.canEdit('users') : this.canCreateLocalAdmin(),
  );
  protected readonly isAdminDisabled = computed(
    () => !this.canSave() || (this.isSelf() && this.originalIsAdmin()),
  );
  protected readonly isGroupDisabled = computed(
    () => !this.canSave() || (!this.isTrueSuperAdmin() && this.isSelf()),
  );

  private readonly currentSnapshot = computed(() =>
    JSON.stringify({
      username: this.username(),
      email: this.email(),
      langPref: this.langPref(),
      isAdmin: this.isAdmin(),
      groupId: this.groupId(),
      adminUsername: this.adminUsername(),
      password: this.password(),
      confirmPassword: this.confirmPassword(),
    }),
  );
  protected readonly isDirty = computed(() => {
    if (this.loading() || !this.canSave()) return false;
    const saved = this.savedSnapshot();
    return saved !== null && this.currentSnapshot() !== saved;
  });

  protected readonly passwordBytes = computed(() => utf8ByteLength(this.password()));
  protected readonly passwordBytesLabel = computed(() => {
    const bytes = this.passwordBytes();
    return $localize`:@@admin.users.passwordBytesCount:${bytes}:bytes: / 72 octets UTF-8`;
  });

  protected readonly pageTitle = computed(() => {
    if (!this.isEdit()) {
      return $localize`:@@admin.users.createTitle:Créer un compte administrateur`;
    }
    const u = this.username().trim();
    const sub = this.kcSub();
    const uid = this.id();
    const label = u || (sub ? `KC:${sub.slice(0, 8)}…` : uid !== null ? `#${uid}` : '');
    if (!label) {
      return $localize`:@@admin.users.editTitleGeneric:Modifier l’utilisateur`;
    }
    return $localize`:@@admin.users.editTitle:Modifier l’utilisateur — ${label}:label:`;
  });

  protected readonly adminUsernamePlaceholder = $localize`:@@admin.users.adminUsernamePlaceholder:Laisser vide pour conserver l’actuel`;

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
    if (editId !== null) {
      try {
        const res = await this.api.getUser(editId);
        if (seq !== this.loadSeq) return;
        this.username.set(res.item.username ?? '');
        this.email.set(res.item.email ?? '');
        this.langPref.set(res.item.langPref ?? '');
        this.isAdmin.set(res.item.isAdmin);
        this.originalIsAdmin.set(res.item.isAdmin);
        this.groupId.set(res.item.groupId);
        this.kcSub.set(res.item.kcSub);
        this.adminUsername.set(res.item.adminUsername ?? '');
        this.kcDataLocked.set(res.kcDataLocked);
        this.showAdminCreds.set(res.showAdminCreds);
        this.isSelf.set(res.isSelf);
        this.assignableGroups.set(res.assignableGroups);
        this.savedSnapshot.set(this.currentSnapshot());
      } catch (err: unknown) {
        if (seq !== this.loadSeq) return;
        this.loadError.set(
          extractApiError(err, $localize`:@@admin.users.loadDetailError:Impossible de charger l’utilisateur.`),
        );
      } finally {
        if (seq === this.loadSeq) {
          this.loading.set(false);
        }
      }
      return;
    }

    this.isAdmin.set(true);
    this.originalIsAdmin.set(false);
    this.kcDataLocked.set(false);
    this.showAdminCreds.set(true);
    this.isSelf.set(false);

    if (!this.canCreateLocalAdmin()) {
      this.savedSnapshot.set(this.currentSnapshot());
      this.loading.set(false);
      return;
    }

    try {
      const res = await this.api.listUsers({ page: 1, pageSize: 1 });
      if (seq !== this.loadSeq) return;
      this.assignableGroups.set(res.assignableGroups);
      this.savedSnapshot.set(this.currentSnapshot());
    } catch (err: unknown) {
      if (seq !== this.loadSeq) return;
      this.loadError.set(
        extractApiError(err, $localize`:@@admin.users.loadDetailError:Impossible de charger l’utilisateur.`),
      );
    } finally {
      if (seq === this.loadSeq) {
        this.loading.set(false);
      }
    }
  }

  private resetFormFields(): void {
    this.username.set('');
    this.email.set('');
    this.langPref.set('');
    this.isAdmin.set(true);
    this.originalIsAdmin.set(false);
    this.groupId.set(null);
    this.kcSub.set(null);
    this.adminUsername.set('');
    this.password.set('');
    this.confirmPassword.set('');
    this.kcDataLocked.set(false);
    this.showAdminCreds.set(false);
    this.isSelf.set(false);
    this.assignableGroups.set([]);
  }

  protected onUsernameInput(event: Event): void {
    this.username.set((event.target as HTMLInputElement).value);
  }

  protected onEmailInput(event: Event): void {
    this.email.set((event.target as HTMLInputElement).value);
  }

  protected onLangChange(event: Event): void {
    this.langPref.set((event.target as HTMLSelectElement).value);
  }

  protected onIsAdminChange(event: Event): void {
    if (this.isAdminDisabled()) return;
    this.isAdmin.set((event.target as HTMLInputElement).checked);
  }

  protected onGroupChange(event: Event): void {
    if (this.isGroupDisabled()) return;
    const raw = (event.target as HTMLSelectElement).value.trim();
    const parsed = raw !== '' ? Number(raw) : null;
    this.groupId.set(parsed !== null && Number.isFinite(parsed) ? parsed : null);
  }

  protected onAdminUsernameInput(event: Event): void {
    this.adminUsername.set((event.target as HTMLInputElement).value);
  }

  protected onPasswordInput(event: Event): void {
    this.password.set((event.target as HTMLInputElement).value);
  }

  protected onConfirmPasswordInput(event: Event): void {
    this.confirmPassword.set((event.target as HTMLInputElement).value);
  }

  protected async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave() || this.saving()) return;

    const validationErrors = this.validate();
    if (validationErrors.length > 0) {
      this.errors.set(validationErrors);
      return;
    }

    this.errors.set([]);
    this.saving.set(true);

    const payload = this.buildPayload();
    try {
      const editId = this.id();
      if (editId !== null) {
        await this.api.updateUser(editId, payload);
        this.session.notify($localize`:@@admin.users.updateSuccess:Utilisateur mis à jour.`);
      } else {
        await this.api.createUser(payload);
        this.session.notify($localize`:@@admin.users.createSuccess:Compte administrateur créé.`);
      }
      this.savedSnapshot.set(this.currentSnapshot());
      await this.unsaved.runWithoutPrompt(() => this.router.navigateByUrl('/admin/users'));
    } catch (err: unknown) {
      this.errors.set([
        extractApiError(err, $localize`:@@admin.users.saveError:Impossible d’enregistrer l’utilisateur.`),
      ]);
    } finally {
      this.saving.set(false);
    }
  }

  private validate(): string[] {
    const out: string[] = [];

    if (!this.kcDataLocked()) {
      const u = this.username().trim();
      const e = this.email().trim();
      if (u === '') {
        out.push($localize`:@@admin.users.errUsernameRequired:Le nom d’utilisateur est obligatoire.`);
      }
      if (e === '') {
        out.push($localize`:@@admin.users.errEmailRequired:L’adresse e-mail est obligatoire.`);
      } else if (!EMAIL_PATTERN.test(e)) {
        out.push($localize`:@@admin.users.errEmailInvalid:Veuillez saisir une adresse e-mail valide.`);
      }
    }

    const adminU = this.adminUsername().trim();
    const pw = this.password();
    const confirm = this.confirmPassword();

    if (!this.isEdit()) {
      if (adminU === '') {
        out.push(
          $localize`:@@admin.users.errAdminUsernameRequired:L’identifiant administrateur est obligatoire pour un nouveau compte.`,
        );
      } else if (adminU.length < 3 || adminU.length > 50) {
        out.push(
          $localize`:@@admin.users.errAdminUsernameLength:L’identifiant administrateur doit contenir entre 3 et 50 caractères.`,
        );
      }

      if (pw === '') {
        out.push($localize`:@@admin.users.errPasswordRequired:Le mot de passe est obligatoire pour un nouveau compte.`);
      } else {
        const bytes = utf8ByteLength(pw);
        if (bytes < MIN_PASSWORD_BYTES) {
          out.push(
            $localize`:@@admin.users.errPasswordTooShort:Le mot de passe doit contenir au moins 8 octets UTF-8.`,
          );
        } else if (bytes > MAX_PASSWORD_BYTES) {
          out.push(
            $localize`:@@admin.users.errPasswordTooLong:Le mot de passe ne doit pas dépasser 72 octets UTF-8.`,
          );
        }
        if (pw !== confirm) {
          out.push($localize`:@@admin.users.errPasswordMismatch:Les mots de passe ne correspondent pas.`);
        }
      }
    } else if (this.showAdminCreds()) {
      if (adminU !== '' && (adminU.length < 3 || adminU.length > 50)) {
        out.push(
          $localize`:@@admin.users.errAdminUsernameLength:L’identifiant administrateur doit contenir entre 3 et 50 caractères.`,
        );
      }
      if (pw !== '') {
        const bytes = utf8ByteLength(pw);
        if (bytes < MIN_PASSWORD_BYTES) {
          out.push(
            $localize`:@@admin.users.errPasswordTooShort:Le mot de passe doit contenir au moins 8 octets UTF-8.`,
          );
        } else if (bytes > MAX_PASSWORD_BYTES) {
          out.push(
            $localize`:@@admin.users.errPasswordTooLong:Le mot de passe ne doit pas dépasser 72 octets UTF-8.`,
          );
        }
        if (pw !== confirm) {
          out.push($localize`:@@admin.users.errPasswordMismatch:Les mots de passe ne correspondent pas.`);
        }
      }
    }

    return out;
  }

  private buildPayload(): AdminUserWritePayload {
    const payload: AdminUserWritePayload = {
      langPref: this.langPref(),
      groupId: this.groupId(),
    };

    if (!this.kcDataLocked()) {
      payload.username = this.username().trim();
      payload.email = this.email().trim();
    }

    if (this.isTrueSuperAdmin()) {
      payload.isAdmin = this.isSelf() && this.originalIsAdmin() ? true : this.isAdmin();
    }

    if (this.showAdminCreds() || !this.isEdit()) {
      payload.adminUsername = this.adminUsername().trim();
      if (this.password() !== '') {
        payload.password = this.password();
        payload.confirmPassword = this.confirmPassword();
      }
    }

    return payload;
  }
}
