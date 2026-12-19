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
import { AuthService, AuthSession } from './core/auth/auth.service';
import { SiteBootstrapService } from './core/bootstrap/site-bootstrap.service';
import { authExpiryInterceptor } from './core/http/auth-expiry.interceptor';
import { prefetchInterceptor } from './core/http/prefetch.interceptor';
import { siteCsrfInterceptor } from './core/http/site-csrf.interceptor';
import { AcTitleStrategy } from './core/router/ac-title.strategy';
import { DecksListReuseStrategy } from './core/router/list-reuse.strategy';
import { SiteUrlSerializer } from './core/router/site-url.serializer';
import { cardsSetFallbackInterceptor } from './features/cards/cards-set-fallback.interceptor';
import { ALT_ART_PICKER_OPENER, type AltArtPickerOpener } from './features/shared/domain/alt-art-picker.token';
import { DeckCreateFailurePrompt, type DeckCreateFailureChoice } from './features/shared/domain/deck-create-failure';
import { RICH_CARD_LOADER } from './ui/rich-content/rich-card-loader';
import { AcOverlayService } from './ui/overlay';

const CHUNK_RELOAD_KEY_PREFIX = 'acChunkReload:';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk \S+ failed|ChunkLoadError/i.test(
    msg,
  );
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      appRoutes,
      withComponentInputBinding(),
      withInMemoryScrolling({ anchorScrolling: 'enabled' }),
      withNavigationErrorHandler((event) => {
        if (!isChunkLoadError(event.error) || typeof location === 'undefined') return;
        const target = event.url || location.pathname + location.search;
        const key = `${CHUNK_RELOAD_KEY_PREFIX}${target}`;
        try {
          if (sessionStorage.getItem(key) === '1') return;
          sessionStorage.setItem(key, '1');
        } catch {
          return;
        }
        location.assign(target);
      }),
    ),
    { provide: APP_BASE_HREF, useFactory: () => inject(SiteBootstrapService).baseUrl() || '/' },
    { provide: UrlSerializer, useValue: new SiteUrlSerializer() },
    { provide: RouteReuseStrategy, useClass: DecksListReuseStrategy },
    { provide: TitleStrategy, useClass: AcTitleStrategy },
    { provide: AuthSession, useExisting: AuthService },
    {
      provide: DeckCreateFailurePrompt,
      useFactory: () => {
        const overlay = inject(AcOverlayService);
        return {
          ask: (message: string) =>
            defer(() =>
              from(import('./features/shared/create-deck-failed/create-deck-failed.overlay')).pipe(
                switchMap((m) =>
                  m.openCreateDeckFailed(overlay, message).afterClosed.pipe(
                    switchMap((choice) => [choice ?? ('cancel' as DeckCreateFailureChoice)]),
                  ),
                ),
              ),
            ),
        } satisfies DeckCreateFailurePrompt;
      },
    },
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
    {
      provide: ALT_ART_PICKER_OPENER,
      useValue: ((overlay, name, data) => {
        void import('./features/editor/alt-art-picker/alt-art-picker.overlay')
          .then((m) => m.openAltArtPicker(overlay, name, data))
          .catch(() => undefined);
      }) satisfies AltArtPickerOpener,
    },
    provideHttpClient(
      withFetch(),
      withInterceptors([siteCsrfInterceptor, authExpiryInterceptor, cardsSetFallbackInterceptor, prefetchInterceptor]),
    ),
  ],
};
