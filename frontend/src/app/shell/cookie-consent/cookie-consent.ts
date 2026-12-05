import { DOCUMENT } from '@angular/common';
import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../ui/buttons';

@Component({
  selector: 'ac-cookie-consent',
  imports: [RouterLink, AcButton],
  templateUrl: './cookie-consent.html',
  styleUrl: './cookie-consent.scss',
})
export class AcCookieConsent {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly consent = this.bootstrap.cookieConsent;
  protected readonly visible = computed(() => this.consent().needed);

  protected accept(): void {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    this.doc.cookie = `alteredcore_consent=1;expires=${d.toUTCString()};path=/;SameSite=Lax`;
    this.bootstrap.dismissCookieConsent();
  }
}
