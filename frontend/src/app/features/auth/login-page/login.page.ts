import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcCheckbox } from '../../../ui/fields';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-login-page',
  imports: [RouterLink, AcButton, AcCheckbox, AcIcon],
  templateUrl: './login.page.html',
  styleUrl: './login.page.scss',
})
export class LoginPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly isKeycloak = this.bootstrap.auth().provider === 'keycloak';
  protected readonly allowRegister = this.bootstrap.auth().allowRegister;
  protected readonly siteName = this.bootstrap.siteName;
  protected readonly identifier = signal('');
  protected readonly password = signal('');
  protected readonly rememberMe = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly rememberLabel = $localize`:@@login.remember:Rester connecté`;

  private returnTo = '/';

  ngOnInit(): void {
    const redir = this.route.snapshot.queryParamMap.get('redirect') ?? this.route.snapshot.queryParamMap.get('return') ?? '/';
    this.returnTo = redir.startsWith('/') && !redir.startsWith('//') ? redir : '/';
    if (this.auth.isLoggedIn()) {
      void this.router.navigateByUrl(this.returnTo);
    }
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
        void this.router.navigateByUrl(this.returnTo);
      } else {
        this.error.set(res.error ?? $localize`:@@login.error.invalid:Identifiants incorrects.`);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
