import { APP_BASE_HREF } from '@angular/common';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideBrowserGlobalErrorListeners } from '@angular/core';
import { RouteReuseStrategy, TitleStrategy, UrlSerializer, provideRouter, withComponentInputBinding, withInMemoryScrolling } from '@angular/router';
import { appRoutes } from './app.routes';
import { AuthService, AuthSession } from './core/auth/auth.service';
import { SiteBootstrapService } from './core/bootstrap/site-bootstrap.service';
import { DeckCreateFailurePrompt } from './features/shared/domain/deck-create-failure';
import { authExpiryInterceptor } from './core/http/auth-expiry.interceptor';
import { prefetchInterceptor } from './core/http/prefetch.interceptor';
import { siteCsrfInterceptor } from './core/http/site-csrf.interceptor';
import { AcTitleStrategy } from './core/router/ac-title.strategy';
import { SiteUrlSerializer } from './core/router/site-url.serializer';
import { cardsSetFallbackInterceptor } from './features/cards/cards-set-fallback.interceptor';
import { DecksListReuseStrategy } from './features/decks/decks-list-reuse';
import { OverlayDeckCreateFailurePrompt } from './features/shared/create-deck-failed/create-deck-failed.overlay';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(appRoutes, withComponentInputBinding(), withInMemoryScrolling({ anchorScrolling: 'enabled' })),
    { provide: APP_BASE_HREF, useFactory: () => inject(SiteBootstrapService).baseUrl() || '/' },
    { provide: UrlSerializer, useValue: new SiteUrlSerializer() },
    { provide: RouteReuseStrategy, useClass: DecksListReuseStrategy },
    { provide: TitleStrategy, useClass: AcTitleStrategy },
    { provide: AuthSession, useExisting: AuthService },
    { provide: DeckCreateFailurePrompt, useClass: OverlayDeckCreateFailurePrompt },
    provideHttpClient(
      withFetch(),
      withInterceptors([siteCsrfInterceptor, authExpiryInterceptor, cardsSetFallbackInterceptor, prefetchInterceptor]),
    ),
  ],
};
