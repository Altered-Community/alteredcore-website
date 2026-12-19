import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { BodyScrollLockService } from '../../core/ui/body-scroll-lock.service';
import { AcButton } from '../../ui/buttons/button/button';

@Component({
  selector: 'ac-cookie-consent',
  imports: [CdkTrapFocus, RouterLink, AcButton],
  templateUrl: './cookie-consent.html',
  styleUrl: './cookie-consent.scss',
})
export class AcCookieConsent {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly scrollLock = inject(BodyScrollLockService);
  private readonly router = inject(Router);
  private readonly scrollLockToken = Symbol('cookie-consent');
  private readonly currentUrl = signal(
    this.router.navigated
      ? this.router.url
      : this.bootstrap.stripBaseUrl?.(this.doc.defaultView?.location?.pathname || '/') || this.router.url,
  );
  protected readonly consent = this.bootstrap.cookieConsent;
  protected readonly onPrivacyPage = computed(() => {
    const path = (this.currentUrl() || '/').split(/[?#]/, 1)[0].replace(/\/+$/, '');
    return path === '/pages/privacy';
  });
  protected readonly visible = computed(() => this.consent().needed && !this.onPrivacyPage());

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((ev) => {
      if (ev instanceof NavigationEnd) {
        this.currentUrl.set(ev.urlAfterRedirects);
      }
    });

    effect((onCleanup) => {
      if (!this.visible()) return;
      this.scrollLock.acquire(this.scrollLockToken);
      onCleanup(() => {
        this.scrollLock.release(this.scrollLockToken);
      });
    });
  }

  protected accept(): void {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 1);
    const secure = this.doc.defaultView?.location?.protocol === 'https:' ? ';Secure' : '';
    this.doc.cookie = `alteredcore_consent=1;expires=${d.toUTCString()};path=/;SameSite=Lax${secure}`;
    this.bootstrap.dismissCookieConsent();
  }
}
