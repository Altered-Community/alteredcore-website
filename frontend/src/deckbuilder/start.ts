import { LocationStrategy, PlatformLocation } from '@angular/common';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { APP_ID, CSP_NONCE, Component, inject, ɵSHARED_STYLES_HOST as SHARED_STYLES_HOST } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { OverlayContainer } from '@angular/cdk/overlay';
import { createApplication } from '@angular/platform-browser';
import {
  ActivatedRoute,
  NavigationEnd,
  NavigationStart,
  RouteReuseStrategy,
  Router,
  RouterOutlet,
  TitleStrategy,
  UrlHandlingStrategy,
  UrlSerializer,
  provideRouter,
  withComponentInputBinding,
  type Route,
  type RouterStateSnapshot,
} from '@angular/router';
import { ADOBE_RGB_FILTER_ID, CARD_RENDERER_STYLES, createAdobeRgbFilterSvg } from '@ac/card-renderer/dom';
import { AuthSession } from '../app/core/host/auth-session';
import { DocumentPageTitle, PageTitle } from '../app/core/host/page-title';
import { scrollPageTo } from '../app/core/host/scroller';
import { DecksListReuseStrategy } from '../app/core/router/list-reuse.strategy';
import { SiteUrlSerializer } from '../app/core/router/site-url.serializer';
import { provideDeckBuilder } from '../app/features/decks/deck-builder.providers';
import { deckBuilderRoutes } from '../app/features/decks/deck-builder.routes';
import { AC_DENSITY_ROOT } from '../app/ui/layout.services';
import { AcNavigationHistory } from '../app/ui/nav/navigation-history';
import { PageAccountSession, decksTokenInterceptor } from './account';
import type { DeckbuilderAccount } from './options';
import { ShadowOverlayContainer, ShadowStylesHost } from './shadow';
import { DeckUrls, PagesLocationStrategy } from './urls';

class RouteTitle extends TitleStrategy {
  private readonly page = inject(DocumentPageTitle);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot);
    if (title !== undefined) this.page.applyRouteTitle(title, snapshot.url);
  }
}

@Component({ selector: 'app-deck-builder', imports: [RouterOutlet], templateUrl: './start.html' })
export class DeckBuilderApp {
  constructor() {
    inject(AcNavigationHistory);
    const route = inject(ActivatedRoute);
    let page: { component: Route['loadComponent']; id: unknown } | null = null;
    let popstate = false;
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart) popstate = event.navigationTrigger === 'popstate';
        if (!(event instanceof NavigationEnd)) return;
        let shown = route.snapshot;
        while (shown.firstChild) shown = shown.firstChild;
        // A deck's tabs share one component: the scroll stays from one to the other, and on Back.
        const next = { component: shown.routeConfig?.loadComponent, id: shown.params['id'] };
        if (page && (next.component !== page.component || next.id !== page.id) && !popstate) scrollPageTo(0);
        page = next;
      });
  }
}

export interface DeckBuilderMount {
  shadow: ShadowRoot;
  container: HTMLElement;
  basePath: string;
  account: DeckbuilderAccount;
}

export async function startDeckbuilder({ shadow, container, basePath, account }: DeckBuilderMount) {
  // The renderer adds these to the document, for the pages without a shadow root.
  const cardStyles = document.createElement('style');
  cardStyles.textContent = CARD_RENDERER_STYLES;
  shadow.append(cardStyles, createAdobeRgbFilterSvg(document, ADOBE_RGB_FILTER_ID));

  const session = new PageAccountSession(account);
  const app = await createApplication({
    providers: [
      provideRouter(deckBuilderRoutes, withComponentInputBinding()),
      {
        provide: LocationStrategy,
        useFactory: () => new PagesLocationStrategy(inject(PlatformLocation), `${basePath.replace(/\/+$/, '')}/`),
      },
      { provide: UrlHandlingStrategy, useClass: DeckUrls },
      { provide: UrlSerializer, useValue: new SiteUrlSerializer() },
      { provide: RouteReuseStrategy, useClass: DecksListReuseStrategy },
      { provide: DocumentPageTitle, useFactory: () => new DocumentPageTitle() },
      { provide: PageTitle, useExisting: DocumentPageTitle },
      { provide: TitleStrategy, useFactory: () => new RouteTitle() },
      { provide: AuthSession, useValue: session },
      provideHttpClient(withFetch(), withInterceptors([decksTokenInterceptor(account)])),
      provideDeckBuilder(),
      { provide: AC_DENSITY_ROOT, useValue: shadow.host as HTMLElement },
      { provide: OverlayContainer, useFactory: () => new ShadowOverlayContainer(container) },
      {
        provide: SHARED_STYLES_HOST,
        useFactory: () => new ShadowStylesHost(document, shadow, inject(APP_ID), inject(CSP_NONCE, { optional: true })),
      },
    ],
  });
  try {
    const root = document.createElement('app-deck-builder');
    container.appendChild(root);
    app.bootstrap(DeckBuilderApp, root);
  } catch (error) {
    app.destroy();
    throw error;
  }
  return { setUser: (user: DeckbuilderAccount['user']) => session.user.set(user), destroy: () => app.destroy() };
}
