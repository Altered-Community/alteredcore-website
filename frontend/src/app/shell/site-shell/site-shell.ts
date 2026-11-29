import { DOCUMENT } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, NavigationStart, Router, RouterOutlet, type Route } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { PwaService } from '../../core/pwa/pwa.service';
import { AcButton, AcIconButton, AcNavigationHistory } from '../../ui';
import { CardScanFab } from '../../features/card-scan/card-scan-fab/card-scan-fab';
import { HiddenCreaturesOverlay } from '../../features/hidden-creatures/hidden-creatures-overlay/hidden-creatures-overlay';
import { AcCookieConsent } from '../cookie-consent/cookie-consent';
import { AcSiteFooter } from '../site-footer/site-footer';
import { AcSiteHeader } from '../site-header/site-header';
import { AcSiteSidebar } from '../site-sidebar/site-sidebar';

@Component({
  selector: 'ac-site-shell',
  imports: [
    RouterOutlet,
    AcSiteHeader,
    AcSiteSidebar,
    AcSiteFooter,
    AcCookieConsent,
    AcButton,
    AcIconButton,
    CardScanFab,
    HiddenCreaturesOverlay,
  ],
  templateUrl: './site-shell.html',
  styleUrl: './site-shell.scss',
})
export class AcSiteShell {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  protected readonly pwa = inject(PwaService);
  private readonly route = inject(ActivatedRoute);

  protected readonly sidebarOpen = signal(false);
  protected readonly flash = this.bootstrap.flash;
  protected readonly logoIconUrl = this.bootstrap.siteUrl('/assets/favicon/favicon-96x96.png');
  protected readonly closeLabel = $localize`:@@shell.close:Fermer`;

  constructor() {
    inject(AcNavigationHistory);
    this.pwa.init();

    let page: { component: Route['loadComponent']; id: unknown } | null = null;
    let popstate = false;
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((e) => {
        if (e instanceof NavigationStart) popstate = e.navigationTrigger === 'popstate';
        if (!(e instanceof NavigationEnd)) return;
        let r = this.route.snapshot;
        while (r.firstChild) r = r.firstChild;
        const next = { component: r.routeConfig?.loadComponent, id: r.params['id'] };
        if (page && (next.component !== page.component || next.id !== page.id) && !popstate) {
          this.doc.defaultView?.scrollTo({ top: 0, behavior: 'instant' });
        }
        page = next;
      });
  }

  protected dismissFlash(): void {
    this.bootstrap.clearFlash();
  }
}
