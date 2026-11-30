import { DOCUMENT } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, NavigationStart, Router, RouterOutlet, type Route } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { PwaService } from '../../core/pwa/pwa.service';
import { AcButton, AcIconButton, AcNavigationHistory } from '../../ui';
import { CardScanFab } from '../../features/card-scan/card-scan-fab/card-scan-fab';
import { MaintenancePage } from '../../features/content/maintenance-page/maintenance.page';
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
    MaintenancePage,
  ],
  templateUrl: './site-shell.html',
  styleUrl: './site-shell.scss',
})
export class AcSiteShell {
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  protected readonly pwa = inject(PwaService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly sidebarOpen = signal(false);
  protected readonly flash = this.bootstrap.flash;
  protected readonly logoIconUrl = this.bootstrap.siteUrl('/assets/favicon/favicon-96x96.png');
  protected readonly closeLabel = $localize`:@@shell.close:Fermer`;
  private readonly currentUrl = signal(this.router.url);

  protected readonly showMaintenance = computed(() => {
    if (!this.bootstrap.flags().maintenanceEnabled || this.bootstrap.isAdmin()) return false;
    const path = this.currentUrl().split(/[?#]/, 1)[0];
    return !/^\/(?:pages\/)?(?:login|register|forgot-password|reset-password)(?:\/|$)/.test(path);
  });

  protected readonly showCardScanFab = computed(
    () => !this.showMaintenance() && this.features.isActive('card-scan') && this.features.isPageVisible('qrscan'),
  );
  protected readonly showHiddenCreatures = computed(
    () => !this.showMaintenance() && this.features.isActive('hidden-creatures'),
  );

  constructor() {
    inject(AcNavigationHistory);
    this.pwa.init();

    let page: { component: Route['loadComponent']; id: unknown } | null = null;
    let popstate = false;
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationStart) popstate = e.navigationTrigger === 'popstate';
      if (!(e instanceof NavigationEnd)) return;
      this.currentUrl.set(e.urlAfterRedirects);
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
