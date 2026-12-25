import { APP_BASE_HREF } from '@angular/common';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, Injector, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import {
  RouteReuseStrategy,
  TitleStrategy,
  UrlSerializer,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withNavigationErrorHandler,
} from '@angular/router';
import { defer, from, switchMap } from 'rxjs';
import { appRoutes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { SiteBootstrapService } from './core/bootstrap/site-bootstrap.service';
import { AuthSession } from './core/host/auth-session';
import { authExpiryInterceptor } from './core/http/auth-expiry.interceptor';
import { prefetchInterceptor } from './core/http/prefetch.interceptor';
import { siteCsrfInterceptor } from './core/http/site-csrf.interceptor';
import { AcTitleStrategy } from './core/router/ac-title.strategy';
import { handleStaleChunkNavigationError } from './core/router/chunk-error.handler';
import { DecksListReuseStrategy } from './core/router/list-reuse.strategy';
import { SiteUrlSerializer } from './core/router/site-url.serializer';
import { cardsSetFallbackInterceptor } from './features/cards/cards-set-fallback.interceptor';
import { provideDeckBuilder } from './features/decks/deck-builder.providers';
import { RICH_CARD_LOADER } from './ui/rich-content/rich-card-loader';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      appRoutes,
      withComponentInputBinding(),
      withInMemoryScrolling({ anchorScrolling: 'enabled' }),
      withNavigationErrorHandler(handleStaleChunkNavigationError),
    ),
    { provide: APP_BASE_HREF, useFactory: () => inject(SiteBootstrapService).baseUrl() || '/' },
    { provide: UrlSerializer, useValue: new SiteUrlSerializer() },
    { provide: RouteReuseStrategy, useClass: DecksListReuseStrategy },
    { provide: TitleStrategy, useClass: AcTitleStrategy },
    { provide: AuthSession, useExisting: AuthService },
    provideDeckBuilder(),
    {
      provide: RICH_CARD_LOADER,
      useFactory: () => {
        const injector = inject(Injector);
        return (reference: string, lang: string) =>
          defer(() =>
            from(import('./features/shared/domain/card-catalog.service')).pipe(
              switchMap((m) => injector.get(m.CardCatalogService).byReference(reference, lang)),
            ),
          );
      },
    },
    provideHttpClient(
      withFetch(),
      withInterceptors([siteCsrfInterceptor, authExpiryInterceptor, cardsSetFallbackInterceptor, prefetchInterceptor]),
    ),
  ],
};
