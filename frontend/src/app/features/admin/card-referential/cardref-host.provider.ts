import { type EnvironmentProviders, inject, makeEnvironmentProviders } from '@angular/core';
import { SiteBootstrapService } from '@ac/core/bootstrap/site-bootstrap.service';
import { PageTitle } from '@ac/core/router/ac-title.strategy';
import { ThemeService } from '@ac/core/theme/theme.service';
import { AdminNavService } from './core/admin-nav.service';
import { CardApiService } from './core/card-api.service';
import { CardRendererService } from './core/card-renderer.service';
import { CardVisualExportService } from './core/card-visual-export.service';
import { ALTERED_CORE, type AlteredCoreHost } from './core/cardref-host.token';
import { EntityDeletionService } from './core/entity-deletion.service';
import { ReferentialStore } from './core/referential.store';
import { ReleaseStatusService } from './core/release-status.service';
import { ConfirmService } from './ui/confirm-dialog/confirm.service';
import { ToastService } from './ui/toast/toast.service';

export { ALTERED_CORE, type AlteredCoreHost } from './core/cardref-host.token';

function createCardReferentialHost(): AlteredCoreHost {
  const bootstrap = inject(SiteBootstrapService);
  const themeService = inject(ThemeService);
  const pageTitle = inject(PageTitle);

  const page: AlteredCoreHost['page'] = {
    slug: 'cardref-cards',
    get basePath() {
      return bootstrap.siteUrl('/admin/cardref');
    },
    get assetsUrl() {
      return bootstrap.siteUrl('/assets/card-renderer');
    },
    get apiUrl() {
      return bootstrap.siteUrl('/api/card-referential/');
    },
  };

  return {
    get baseUrl() {
      return bootstrap.baseUrl().replace(/\/+$/, '');
    },
    get siteName() {
      return bootstrap.siteName() || 'AlteredCore';
    },
    get lang() {
      const ui = bootstrap.uiLang();
      if (ui === 'en' || ui === 'fr') return ui;
      return bootstrap.lang() === 'en' ? 'en' : 'fr';
    },
    get theme() {
      return themeService.theme();
    },
    get csrf() {
      return bootstrap.csrf();
    },
    get services() {
      const svc = bootstrap.services();
      return {
        cards: svc.cards,
        cdn: svc.cdn,
        communityCdn: svc.communityCdn,
        uniques: svc.uniques,
      };
    },
    page,
    setTitle(title: string): void {
      pageTitle.set(title);
    },
  };
}

/**
 * Provides the native Angular `ALTERED_CORE` host adapter and route-scoped Card Referential
 * services (API client, navigation state, referential store, card renderer/export, toasts, confirm).
 */
export function provideCardReferentialHost(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: ALTERED_CORE, useFactory: createCardReferentialHost },
    CardApiService,
    AdminNavService,
    ReferentialStore,
    CardRendererService,
    CardVisualExportService,
    ReleaseStatusService,
    ConfirmService,
    EntityDeletionService,
    ToastService,
  ]);
}
