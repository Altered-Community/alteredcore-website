import { DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, NavigationError, NavigationStart, Router, RouterOutlet, type Route } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { PwaService } from '../../core/pwa/pwa.service';
import { AcButton } from '../../ui/buttons/button/button';
import { AcIconButton } from '../../ui/buttons/icon-button/icon-button';
import { AcNavigationHistory } from '../../ui/nav/navigation-history';
import { CardScanFab } from '../../features/card-scan/card-scan-fab/card-scan-fab';
import { MaintenancePage } from '../../features/content/maintenance-page/maintenance.page';
import { AcCookieConsent } from '../cookie-consent/cookie-consent';
import { AcSiteFooter } from '../site-footer/site-footer';
import { AcSiteHeader } from '../site-header/site-header';
import { AcSiteSidebar } from '../site-sidebar/site-sidebar';

interface ScrollPageKey {
  component: Route['loadComponent'];
  id: unknown;
  slug: unknown;
  ref: unknown;
  nav: unknown;
}

function sameScrollPage(a: ScrollPageKey, b: ScrollPageKey): boolean {
  return a.component === b.component && a.id === b.id && a.slug === b.slug && a.ref === b.ref && a.nav === b.nav;
}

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
    MaintenancePage,
  ],
  host: {
    '(document:keydown.escape)': 'onGlobalEscape()',
  },
  templateUrl: './site-shell.html',
  styleUrl: './site-shell.scss',
})
export class AcSiteShell {
  private readonly doc = inject(DOCUMENT);
  private readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  protected readonly pwa = inject(PwaService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly sidebarOpen = signal(false);
  protected readonly flash = this.bootstrap.flash;
  protected readonly logoIconUrl = computed(() => this.bootstrap.siteUrl('/assets/favicon/favicon-96x96.png'));
  protected readonly closeLabel = $localize`:@@shell.close:Fermer`;
  private readonly currentUrl = signal(
    this.router.navigated
      ? this.router.url
      : this.bootstrap.stripBaseUrl(this.doc.defaultView?.location?.pathname || '/') || '/',
  );

  protected readonly isAdminRoute = computed(() => {
    const path = this.currentUrl().split(/[?#]/, 1)[0];
    return /^\/admin(?:\/|$)/.test(path);
  });

  protected readonly showMaintenance = computed(() => {
    if (this.isAdminRoute() || !this.bootstrap.flags().maintenanceEnabled || this.bootstrap.isAdmin()) return false;
    const path = this.currentUrl().split(/[?#]/, 1)[0];
    return !/^\/pages\/login(?:\/|$)/.test(path);
  });

  /**
   * The footer waits for the first page: while its lazy chunk loads, <main> is empty and the footer would sit at the
   * bottom of the screen, then be pushed out of it when the page mounts (the CLS loading.spec measures on every screen).
   * Later navigations keep the previous page mounted until the next one activates, so the footer never comes back up.
   */
  private readonly firstPageShown = signal(this.router.navigated);
  protected readonly showFooter = computed(() => this.firstPageShown() || this.showMaintenance());

  protected readonly showCardScanFab = computed(
    () => !this.isAdminRoute() && !this.showMaintenance() && this.features.isActive('card-scan') && this.features.isPageVisible('qrscan'),
  );

  constructor() {
    inject(AcNavigationHistory);
    this.pwa.init();

    let wasLoggedIn = this.auth.isLoggedIn();
    effect(() => {
      const loggedIn = this.auth.isLoggedIn();
      if (wasLoggedIn && !loggedIn) {
        untracked(() => {
          let r = this.route.snapshot;
          while (r.firstChild) r = r.firstChild;
          if (r.data['requiresAuth'] === true || this.isAdminRoute()) {
            void this.router.navigate(['/pages/login'], { queryParams: { redirect: this.router.url } });
          }
        });
      }
      wasLoggedIn = loggedIn;
    });

    let page: ScrollPageKey | null = null;
    let popstate = false;
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationStart) popstate = e.navigationTrigger === 'popstate';
      if (e instanceof NavigationError) this.firstPageShown.set(true);
      if (!(e instanceof NavigationEnd)) return;
      this.currentUrl.set(e.urlAfterRedirects);
      this.firstPageShown.set(true);
      let r = this.route.snapshot;
      while (r.firstChild) r = r.firstChild;
      const next: ScrollPageKey = {
        component: r.routeConfig?.loadComponent,
        id: r.params['id'] ?? r.queryParams['id'],
        slug: r.params['slug'] ?? r.queryParams['slug'],
        ref: r.queryParams['ref'],
        nav: r.queryParams['nav'],
      };
      if (page && !sameScrollPage(page, next) && !popstate && !r.fragment) {
        this.doc.defaultView?.scrollTo({ top: 0, behavior: 'instant' });
      }
      page = next;
    });
  }

  protected onGlobalEscape(): void {
    const baseSel = '.ac-tooltip-host:hover, .ac-tooltip-host:focus-visible';
    let hosts: NodeListOf<Element>;
    try {
      hosts = this.doc.querySelectorAll(`${baseSel}, .ac-tooltip-host:has(:focus-visible)`);
    } catch {
      hosts = this.doc.querySelectorAll(baseSel);
    }
    hosts.forEach((host) => {
      if (host.hasAttribute('data-tooltip-dismissed')) return;
      host.setAttribute('data-tooltip-dismissed', '');
      const clear = () => {
        host.removeAttribute('data-tooltip-dismissed');
        host.removeEventListener('pointerleave', clear);
        host.removeEventListener('focusout', clear);
      };
      host.addEventListener('pointerleave', clear);
      host.addEventListener('focusout', clear);
    });
  }

  protected dismissFlash(): void {
    this.bootstrap.clearFlash();
  }

  protected installPwa(): void {
    void this.pwa.promptInstall();
  }
}
