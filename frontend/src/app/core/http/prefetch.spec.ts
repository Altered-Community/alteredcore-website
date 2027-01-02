import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { lastValueFrom } from 'rxjs';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import type { SiteBootstrapPayload } from '../bootstrap/site-bootstrap.models';
import { DecksApiService } from '../../features/shared/domain/decks-api.service';
import { deckApiUrl } from './deck-api-url';
import { clearPrefetched, prefetchInitialRoute } from './prefetch';
import { prefetchInterceptor } from './prefetch.interceptor';

function makeBootstrap(overrides: Partial<SiteBootstrapPayload> = {}): SiteBootstrapPayload {
  return {
    version: 2,
    baseUrl: '',
    siteName: 'AlteredCore',
    logoPath: '',
    lang: 'fr',
    uiLang: 'fr',
    user: null,
    csrf: '',
    auth: { provider: 'local', loginUrl: '/pages/login', logoutUrl: '/auth/local-logout', allowRegister: true },
    services: { cardApi: '', cdn: '', uniques: '', decks: 'https://decks.test' },
    uniquesFrontierFormat: 'frontier',
    flags: { collectionMode: false, ownershipActive: false, showNewsletter: false, cardScanPages: [], hiddenFeatureSlugs: [], maintenanceEnabled: false },
    nav: [],
    sidebar: [],
    userMenu: [],
    footer: { columns: [{ title: '', content: '', links: [] }, { title: '', content: '', links: [] }, { title: '', content: '', links: [] }, { title: '', content: '', links: [] }], rights: '' },
    cookieConsent: { needed: false, message: '' },
    flash: null,
    ...overrides,
  };
}

describe('prefetchInitialRoute & prefetchInterceptor', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    clearPrefetched();
    resetRuntimeConfigForTests();
    globalThis.fetch = origFetch;
  });

  it('prefetches deck JSON for /pages/decks/:id, /pages/deck?id=, /pages/deckbuilder?id=, and /pages/rebuilder/deck?id=', () => {
    const requested: string[] = [];
    globalThis.fetch = ((url: string) => {
      requested.push(url);
      return Promise.resolve(new Response('{"id":"d1"}', { status: 200 }));
    }) as typeof fetch;

    prefetchInitialRoute(makeBootstrap({ baseUrl: '/sub' }), '/sub/pages/decks/d1', '');
    clearPrefetched();
    prefetchInitialRoute(makeBootstrap(), '/pages/deck', '?id=d2');
    clearPrefetched();
    prefetchInitialRoute(makeBootstrap(), '/pages/deckbuilder', '?id=d3&view=main');
    clearPrefetched();
    prefetchInitialRoute(makeBootstrap({ uiLang: 'en' }), '/pages/rebuilder/deck', '?id=d4');
    clearPrefetched();

    prefetchInitialRoute(makeBootstrap(), '/pages/decks/new', '');
    prefetchInitialRoute(makeBootstrap(), '/pages/deck', '?id=guest-1');

    expect(requested).toEqual([
      'https://decks.test/api/decks/d1?locale=fr',
      'https://decks.test/api/decks/d2?locale=fr',
      'https://decks.test/api/decks/d3?locale=fr',
      'https://decks.test/api/decks/d4?locale=en',
    ]);
  });

  it('matches DecksApiService.get() urlWithParams and serves the prefetched payload once via prefetchInterceptor', async () => {
    globalThis.fetch = (() =>
      Promise.resolve(
        new Response(JSON.stringify({ id: 'abc', name: 'Prefetched' }), {
          status: 200,
          statusText: 'OK',
          headers: { 'Content-Type': 'application/json' },
        }),
      )) as unknown as typeof fetch;

    setRuntimeConfigForTests({ services: { decks: 'https://decks.test' }, uiLang: 'fr' });
    prefetchInitialRoute(makeBootstrap(), '/pages/decks/abc', '');

    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([prefetchInterceptor])), provideHttpClientTesting()],
    });
    const api = TestBed.inject(DecksApiService);
    const http = TestBed.inject(HttpTestingController);
    const client = TestBed.inject(HttpClient);
    expect(client).toBeTruthy();

    const first = await lastValueFrom(api.get('abc', 'fr'));
    expect(first.name).toBe('Prefetched');
    http.expectNone(deckApiUrl('https://decks.test', 'abc', 'fr'));

    // Second request hits the network because takePrefetched consumes the single-use entry.
    const secondPromise = lastValueFrom(api.get('abc', 'fr'));
    http.expectOne(deckApiUrl('https://decks.test', 'abc', 'fr')).flush({ id: 'abc', name: 'Fresh' });
    expect((await secondPromise).name).toBe('Fresh');
    http.verify();
  });

  it('ignores malformed percent-encoding without throwing and trims multiple trailing slashes', () => {
    const requested: string[] = [];
    globalThis.fetch = ((url: string) => {
      requested.push(url);
      return Promise.resolve(new Response('{}', { status: 200 }));
    }) as typeof fetch;

    expect(() => prefetchInitialRoute(makeBootstrap(), '/pages/decks/%E0%A4%A', '')).not.toThrow();
    expect(requested).toEqual([]);
    expect(deckApiUrl('https://decks.test///', 'abc', 'fr')).toBe('https://decks.test/api/decks/abc?locale=fr');
  });

  it('replays prefetched 401/403/404 errors once without firing a duplicate GET, while falling back on 5xx', async () => {
    for (const [status, statusText, id] of [
      [401, 'Unauthorized', 'priv-guest'],
      [403, 'Forbidden', 'priv-other'],
      [404, 'Not Found', 'missing-id'],
    ] as const) {
      TestBed.resetTestingModule();
      clearPrefetched();
      globalThis.fetch = (() =>
        Promise.resolve(
          new Response(JSON.stringify({ detail: statusText }), {
            status,
            statusText,
            headers: { 'Content-Type': 'application/json' },
          }),
        )) as unknown as typeof fetch;

      setRuntimeConfigForTests({ services: { decks: 'https://decks.test' }, uiLang: 'en' });
      prefetchInitialRoute(makeBootstrap({ uiLang: 'en' }), `/pages/decks/${id}/edit`, '');

      TestBed.configureTestingModule({
        providers: [provideHttpClient(withInterceptors([prefetchInterceptor])), provideHttpClientTesting()],
      });
      const api = TestBed.inject(DecksApiService);
      const http = TestBed.inject(HttpTestingController);

      let caught: unknown;
      try {
        await lastValueFrom(api.get(id, 'en'));
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(HttpErrorResponse);
      expect((caught as HttpErrorResponse).status).toBe(status);
      http.expectNone(deckApiUrl('https://decks.test', id, 'en'));
      http.verify();
    }

    // Transient 5xx is NOT cached so the real request can retry cleanly.
    TestBed.resetTestingModule();
    clearPrefetched();
    globalThis.fetch = (() =>
      Promise.resolve(new Response('bad gateway', { status: 502, statusText: 'Bad Gateway' }))) as unknown as typeof fetch;
    setRuntimeConfigForTests({ services: { decks: 'https://decks.test' }, uiLang: 'en' });
    prefetchInitialRoute(makeBootstrap({ uiLang: 'en' }), '/pages/decks/flaky-id', '');

    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([prefetchInterceptor])), provideHttpClientTesting()],
    });
    const api = TestBed.inject(DecksApiService);
    const http = TestBed.inject(HttpTestingController);
    const retryPromise = lastValueFrom(api.get('flaky-id', 'en'));
    await new Promise((r) => setTimeout(r, 0));
    http.expectOne(deckApiUrl('https://decks.test', 'flaky-id', 'en')).flush({ id: 'flaky-id', name: 'Recovered' });
    expect((await retryPromise).name).toBe('Recovered');
    http.verify();
  });
});
