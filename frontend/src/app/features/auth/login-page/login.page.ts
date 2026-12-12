import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, type ParamMap } from '@angular/router';
import { AuthService, safeInternalReturnPath } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcCheckbox, AcTextValue } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';

/** Maps an allowlisted OAuth2/OIDC error code to a safe localized message (never echoes arbitrary URL text). */
export function mapKeycloakError(raw: string): string {
  switch (raw.trim().toLowerCase()) {
    case 'access_denied':
      return $localize`:@@login.kcError.accessDenied:Connexion annulée ou accès refusé.`;
    case 'session_expired':
    case 'login_required':
    case 'interaction_required':
    case 'consent_required':
      return $localize`:@@login.kcError.sessionExpired:Votre session a expiré. Veuillez vous reconnecter.`;
    case 'account_disabled':
      return $localize`:@@login.kcError.accountDisabled:Ce compte est temporairement désactivé.`;
    case 'temporarily_unavailable':
    case 'server_error':
      return $localize`:@@login.kcError.unavailable:Le service d’authentification est momentanément indisponible. Réessayez plus tard.`;
    case 'invalid_request':
    case 'invalid_scope':
    case 'unauthorized_client':
    case 'invalid_state':
    case 'token_exchange_failed':
    case 'userinfo_failed':
    case 'auth_failed':
    default:
      return $localize`:@@login.kcError.generic:La connexion a échoué. Veuillez réessayer.`;
  }
}

@Component({
  selector: 'app-login-page',
  imports: [RouterLink, AcButton, AcCheckbox, AcIcon, AcTextValue],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly doc = inject(DOCUMENT);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly isKeycloak = this.bootstrap.auth().provider === 'keycloak';
  protected readonly allowRegister = this.bootstrap.auth().allowRegister;
  protected readonly siteName = this.bootstrap.siteName;
  protected readonly identifier = signal('');
  protected readonly password = signal('');
  protected readonly rememberMe = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rememberLabel = $localize`:@@login.remember:Rester connecté`;

  protected readonly registerQueryParams = signal<Record<string, string> | null>(null);

  private returnTo = '/';
  private hasExplicitRedirect = false;

  ngOnInit(): void {
    if (this.route.queryParamMap) {
      this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((qp) => {
        this.applyQueryParams(qp);
      });
    } else {
      this.applyQueryParams(this.route.snapshot.queryParamMap);
    }
  }

  private applyQueryParams(qp: ParamMap): void {
    const kcError = qp.get('kc_error')?.trim();
    this.error.set(kcError ? mapKeycloakError(kcError) : null);
    const raw = qp.get('redirect') ?? qp.get('return');
    const safeRaw = safeInternalReturnPath(raw, this.bootstrap.baseUrl());
    if (safeRaw !== null) {
      this.returnTo = safeRaw;
      this.hasExplicitRedirect = true;
      this.registerQueryParams.set({ redirect: safeRaw });
    } else {
      this.returnTo = '/';
      this.hasExplicitRedirect = false;
      this.registerQueryParams.set(null);
    }
    if (this.auth.isLoggedIn()) {
      this.navigateAfterLogin(this.returnTo);
    }
  }

  private navigateAfterLogin(target: string): void {
    const safe = safeInternalReturnPath(target, this.bootstrap.baseUrl()) ?? '/';
    if (/(?:^|\/)admin(?:\/|[?#]|$)/.test(safe) || /\.php(?:[?#]|$)/i.test(safe)) {
      this.doc.defaultView?.location.assign(this.bootstrap.siteUrl(safe));
      return;
    }
    void this.router.navigateByUrl(safe);
  }

  protected signInKeycloak(): void {
    this.auth.login(this.returnTo);
  }

  protected registerKeycloak(): void {
    this.auth.login(this.returnTo, 'register');
  }

  protected onIdentifier(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.identifier.set(el.value);
  }

  protected onPassword(event: Event): void {
    const el = event.target;
    if (el instanceof HTMLInputElement) this.password.set(el.value);
  }

  protected async submitLocal(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) return;
    const id = this.identifier().trim();
    const pw = this.password();
    if (!id || !pw) {
      this.error.set($localize`:@@login.error.empty:Veuillez remplir tous les champs.`);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const res = await this.auth.localLogin(id, pw, this.rememberMe());
      if (res.ok) {
        const target = this.hasExplicitRedirect ? this.returnTo : (res.returnUrl || this.returnTo);
        this.navigateAfterLogin(target);
      } else {
        this.error.set(res.error ?? $localize`:@@login.error.invalid:Identifiants incorrects.`);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
