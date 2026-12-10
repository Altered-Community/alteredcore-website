import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService, safeInternalReturnPath } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,50}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Matches PHP `PASSWORD_BCRYPT` 72-byte UTF-8 input cap to prevent silent password truncation. */
const MAX_PASSWORD_BYTES = 72;
const UTF8_ENCODER = new TextEncoder();

@Component({
  selector: 'app-register-page',
  imports: [RouterLink, AcButton, AcIcon, AcTextValue],
  templateUrl: './register.page.html',
  styleUrl: './register.page.scss',
})
export class RegisterPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly allowRegister = this.bootstrap.auth().allowRegister;
  protected readonly username = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly passwordConfirm = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly loginQueryParams = signal<Record<string, string> | null>(null);

  private returnTo = '/';

  ngOnInit(): void {
    const raw =
      this.route.snapshot.queryParamMap.get('redirect') ??
      this.route.snapshot.queryParamMap.get('return');
    const safeRaw = safeInternalReturnPath(raw, this.bootstrap.baseUrl());
    if (safeRaw !== null) {
      this.returnTo = safeRaw;
      this.loginQueryParams.set({ redirect: safeRaw });
    }
    if (this.bootstrap.auth().provider === 'keycloak') {
      void this.router.navigate(['/pages/login'], { queryParams: this.loginQueryParams() ?? undefined });
      return;
    }
    if (this.auth.isLoggedIn()) {
      this.navigateAfterRegister(this.returnTo);
    }
  }

  private navigateAfterRegister(target: string): void {
    const safe = safeInternalReturnPath(target, this.bootstrap.baseUrl()) ?? '/';
    if (/(?:^|\/)admin(?:\/|[?#]|$)/.test(safe) || /\.php(?:[?#]|$)/i.test(safe)) {
      this.doc.defaultView?.location.assign(this.bootstrap.siteUrl(safe));
      return;
    }
    void this.router.navigateByUrl(safe);
  }

  protected update(target: typeof this.username, event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) target.set(el.value);
  }

  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || !this.allowRegister) return;
    const u = this.username().trim();
    const em = this.email().trim();
    const pw = this.password();
    const cf = this.passwordConfirm();
    if (!u || !em || !pw) {
      this.error.set($localize`:@@register.error.empty:Tous les champs sont requis.`);
      return;
    }
    if (!USERNAME_RE.test(u)) {
      this.error.set(
        $localize`:@@register.error.username:Le pseudo doit contenir entre 3 et 50 caractères (lettres, chiffres, _, . ou -).`,
      );
      return;
    }
    if (!EMAIL_RE.test(em)) {
      this.error.set($localize`:@@register.error.email:Veuillez saisir une adresse e-mail valide.`);
      return;
    }
    if (pw.length < 8) {
      this.error.set($localize`:@@register.error.short:Le mot de passe doit contenir au moins 8 caractères.`);
      return;
    }
    if (UTF8_ENCODER.encode(pw).length > MAX_PASSWORD_BYTES) {
      this.error.set($localize`:@@register.error.tooLong:Le mot de passe ne doit pas dépasser 72 octets.`);
      return;
    }
    if (pw !== cf) {
      this.error.set($localize`:@@register.error.mismatch:Les mots de passe ne correspondent pas.`);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.auth.localRegister(u, em, pw, cf);
      if (this.destroyRef.destroyed) return;
      if (res.ok) {
        this.navigateAfterRegister(this.returnTo);
      } else {
        this.error.set(res.error ?? $localize`:@@register.error.failed:Impossible de créer le compte.`);
      }
    } finally {
      if (!this.destroyRef.destroyed) this.busy.set(false);
    }
  }
}
