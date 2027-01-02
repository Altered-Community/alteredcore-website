import { DOCUMENT } from '@angular/common';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { clearTranslations } from '@angular/localize';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { siteCsrfInterceptor } from '../http/site-csrf.interceptor';
import { LocaleService, SITE_LANG_OPTIONS, cardLocale, setSiteLocale, setUiLocale, siteLocale } from './locale.service';

describe('LocaleService & cardLocale', () => {
  afterEach(() => {
    setSiteLocale('fr');
    try { localStorage.removeItem('acUiLang'); } catch { /* ignore */ }
    resetRuntimeConfigForTests();
  });

  it('narrows 5 site languages to 2 card locales via cardLocale()', () => {
    setSiteLocale('fr');
    expect(siteLocale()).toBe('fr');
    expect(cardLocale()).toBe('fr');

    for (const lang of ['en', 'es', 'it', 'de'] as const) {
      setSiteLocale(lang);
      expect(siteLocale()).toBe(lang);
      expect(cardLocale()).toBe('en');
    }
    expect(SITE_LANG_OPTIONS.map((o) => o.value)).toEqual(['en', 'fr', 'es', 'it', 'de']);
  });

  it('switchLanguage reloads even when uiLang stays en (en -> es) and updates html lang', async () => {
    let reloaded = false;
    const fakeDoc = {
      documentElement: { lang: 'en' },
      getElementById: () => null,
      defaultView: { location: { pathname: '/pages/cards', search: '', hash: '', reload: () => { reloaded = true; }, replace: () => undefined } },
    };
    setRuntimeConfigForTests({ lang: 'en', uiLang: 'en' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    const p = locale.switchLanguage('es');
    const langReq = http.expectOne('/api/v1/site/lang');
    expect(langReq.request.body).toEqual({ lang: 'es' });
    langReq.flush({ ok: true, lang: 'es', uiLang: 'en' });
    await p;

    expect(reloaded).toBe(true);
    expect(siteLocale()).toBe('es');
    expect(fakeDoc.documentElement.lang).toBe('es');
    expect(localStorage.getItem('acUiLang')).toBe('en');
    http.verify();
  });

  it('setUiLocale persists acUiLang in localStorage for offline.php', async () => {
    try {
      await setUiLocale('fr');
      expect(localStorage.getItem('acUiLang')).toBe('fr');
      await setUiLocale('en');
      expect(localStorage.getItem('acUiLang')).toBe('en');
    } finally {
      clearTranslations();
      await setUiLocale('fr');
    }
  });

  it('switchLanguage strips ?lang= from URL before reloading so initLang does not revert it', async () => {
    let replacedWith: string | null = null;
    let reloaded = false;
    const fakeDoc = {
      documentElement: { lang: 'fr' },
      getElementById: () => null,
      defaultView: {
        location: {
          pathname: '/pages/news',
          search: '?lang=fr&cat=2',
          hash: '#top',
          reload: () => { reloaded = true; },
          replace: (url: string) => { replacedWith = url; },
        },
      },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    const p = locale.switchLanguage('en');
    http.expectOne('/api/v1/site/lang').flush({ ok: true, lang: 'en', uiLang: 'en' });
    await p;

    expect(reloaded).toBe(false);
    expect(replacedWith).toBe('/pages/news?cat=2#top');
    http.verify();
  });

  it('normalizes leading double slashes and rejects backslashes when stripping ?lang= (NCS-003)', async () => {
    const replaced: string[] = [];
    const fakeDoc = {
      documentElement: { lang: 'fr' },
      getElementById: () => null,
      defaultView: {
        location: {
          pathname: '//evil.com',
          search: '?lang=fr&x=1',
          hash: '',
          reload: () => undefined,
          replace: (url: string) => replaced.push(url),
        },
      },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    const p1 = locale.switchLanguage('en');
    http.expectOne('/api/v1/site/lang').flush({ ok: true, lang: 'en', uiLang: 'en' });
    await p1;
    expect(replaced[0]).toBe('/evil.com?x=1');

    fakeDoc.defaultView.location.pathname = '/\\evil.com';
    const p2 = locale.switchLanguage('de');
    http.expectOne('/api/v1/site/lang').flush({ ok: true, lang: 'de', uiLang: 'en' });
    await p2;
    expect(replaced[1]).toBe('/');
    http.verify();
  });

  it('switchLanguage refreshes CSRF and retries once after HTTP 403', async () => {
    let reloaded = false;
    const fakeDoc = {
      documentElement: { lang: 'fr' },
      getElementById: () => null,
      defaultView: { location: { pathname: '/', search: '', hash: '', reload: () => { reloaded = true; }, replace: () => undefined } },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr', csrf: 'stale' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    const p = locale.switchLanguage('en');
    http.expectOne('/api/v1/site/lang').flush({ error: 'csrf' }, { status: 403, statusText: 'Forbidden' });
    await new Promise((r) => setTimeout(r, 0));
    http.expectOne('/api/v1/site/bootstrap').flush({ lang: 'fr', uiLang: 'fr', csrf: 'fresh' });
    await new Promise((r) => setTimeout(r, 0));
    http.expectOne('/api/v1/site/lang').flush({ ok: true, lang: 'en', uiLang: 'en' });
    await p;

    expect(reloaded).toBe(true);
    http.verify();
  });

  it('selectLanguage falls back to ?lang= navigation when POST /api/v1/site/lang fails while online', async () => {
    const replaced: string[] = [];
    const fakeDoc = {
      documentElement: { lang: 'fr' },
      getElementById: () => null,
      defaultView: {
        navigator: { onLine: true },
        location: {
          pathname: '/pages/cards',
          search: '?lang=fr&faction=LY',
          hash: '#top',
          reload: () => undefined,
          replace: (url: string) => replaced.push(url),
        },
      },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr', csrf: 'stale' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    // Persistent 403 even after CSRF refresh retry (e.g. blocked session cookie)
    const first = locale.selectLanguage('en');
    http.expectOne('/api/v1/site/lang').flush({ error: 'csrf' }, { status: 403, statusText: 'Forbidden' });
    await new Promise((r) => setTimeout(r, 0));
    http.expectOne('/api/v1/site/bootstrap').flush({ lang: 'fr', uiLang: 'fr', csrf: 'fresh' });
    await new Promise((r) => setTimeout(r, 0));
    http.expectOne('/api/v1/site/lang').flush({ error: 'csrf' }, { status: 403, statusText: 'Forbidden' });

    expect(await first).toBe(true);
    expect(replaced).toEqual(['/pages/cards?lang=en&faction=LY#top']);
    expect(siteLocale()).toBe('en');
    expect(fakeDoc.documentElement.lang).toBe('en');
    expect(localStorage.getItem('acUiLang')).toBe('en');

    // Server 500 while online also falls back safely (normalizing malicious paths)
    fakeDoc.defaultView.location.pathname = '//evil.com';
    fakeDoc.defaultView.location.search = '';
    fakeDoc.defaultView.location.hash = '';
    const second = locale.selectLanguage('de');
    http.expectOne('/api/v1/site/lang').flush({ error: 'server' }, { status: 500, statusText: 'Server Error' });
    expect(await second).toBe(true);
    expect(replaced[1]).toBe('/evil.com?lang=de');
    http.verify();
  });

  it('selectLanguage rolls back selection cleanly when offline or on concurrent switch', async () => {
    let replaced = false;
    const fakeDoc = {
      documentElement: { lang: 'fr' },
      getElementById: () => null,
      defaultView: {
        navigator: { onLine: false },
        location: {
          pathname: '/',
          search: '',
          hash: '',
          reload: () => undefined,
          replace: () => { replaced = true; },
        },
      },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    expect(locale.selection()).toBe('fr');

    // Start first switch: selection optimistically moves to 'en'
    const first = locale.selectLanguage('en');
    expect(locale.selection()).toBe('en');

    // Concurrent second switch while first is in flight returns false and rolls selection back to 'fr'
    const concurrent = await locale.selectLanguage('de');
    expect(concurrent).toBe(false);
    expect(locale.selection()).toBe('fr');

    // Offline network failure (status 0 + navigator.onLine === false) does not navigate away and rolls back
    http.expectOne('/api/v1/site/lang').error(new ProgressEvent('error'), { status: 0, statusText: 'Unknown Error' });
    expect(await first).toBe(false);
    expect(replaced).toBe(false);
    expect(locale.selection()).toBe('fr');
    http.verify();
  });

  it('saveAccountPreference retries once on HTTP 403 and reloads when language changes', async () => {
    let reloaded = false;
    const fakeDoc = {
      documentElement: { lang: 'fr' },
      getElementById: () => null,
      defaultView: { location: { pathname: '/pages/account', search: '', hash: '', reload: () => { reloaded = true; }, replace: () => undefined } },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr', csrf: 'stale' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([siteCsrfInterceptor])), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    const p = locale.saveAccountPreference('en');
    http.expectOne('/api/v1/site/account').flush({ error: 'csrf' }, { status: 403, statusText: 'Forbidden' });
    await new Promise((r) => setTimeout(r, 0));
    http.expectOne('/api/v1/site/bootstrap').flush({ lang: 'fr', uiLang: 'fr', csrf: 'fresh' });
    await new Promise((r) => setTimeout(r, 0));
    const retry = http.expectOne('/api/v1/site/account');
    expect(retry.request.body).toEqual({ action: 'save_preferences', lang_pref: 'en' });
    retry.flush({ ok: true, langPref: 'en', lang: 'en', uiLang: 'en' });
    await p;

    expect(reloaded).toBe(true);
    expect(siteLocale()).toBe('en');
    expect(fakeDoc.documentElement.lang).toBe('en');
    http.verify();
  });

  it('selectLanguage rejects invalid language codes without issuing HTTP requests', async () => {
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    expect(await locale.selectLanguage('xx')).toBe(false);
    expect(locale.selection()).toBe('fr');
    http.expectNone('/api/v1/site/lang');
    http.verify();
  });
});
