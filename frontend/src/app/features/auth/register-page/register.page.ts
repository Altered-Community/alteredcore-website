import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-register-page',
  imports: [RouterLink, AcButton, AcIcon],
  templateUrl: './register.page.html',
  styleUrl: './register.page.scss',
})
export class RegisterPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly router = inject(Router);

  protected readonly allowRegister = this.bootstrap.auth().allowRegister;
  protected readonly username = signal('');
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly passwordConfirm = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  ngOnInit(): void {
    if (this.bootstrap.auth().provider === 'keycloak') {
      void this.router.navigateByUrl('/pages/login');
      return;
    }
    if (this.auth.isLoggedIn()) {
      void this.router.navigateByUrl('/');
    }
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
    if (pw.length < 8) {
      this.error.set($localize`:@@register.error.short:Le mot de passe doit contenir au moins 8 caractères.`);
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
      if (res.ok) {
        void this.router.navigateByUrl('/');
      } else {
        this.error.set(res.error ?? $localize`:@@register.error.failed:Impossible de créer le compte.`);
      }
    } finally {
      this.busy.set(false);
    }
  }
}
