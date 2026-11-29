import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../bootstrap/site-bootstrap.service';
import { LocaleService, SITE_LANG_OPTIONS, cardLocale, setSiteLocale, siteLocale } from './locale.service';

describe('LocaleService & cardLocale', () => {
  afterEach(() => {
    setSiteLocale('fr');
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

  it('switchLanguage refreshes bootstrap without reloading when uiLang stays en (en -> es)', async () => {
    let reloaded = false;
    const fakeDoc = {
      getElementById: () => null,
      defaultView: { location: { reload: () => { reloaded = true; } } },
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
    langReq.flush({ ok: true });

    await Promise.resolve();
    const bootReq = http.expectOne('/api/v1/site/bootstrap');
    bootReq.flush({ lang: 'es', uiLang: 'en' });
    await p;

    expect(reloaded).toBe(false);
    expect(locale.lang()).toBe('es');
    expect(siteLocale()).toBe('es');
    http.verify();
  });

  it('switchLanguage reloads when uiLang flips (fr -> en)', async () => {
    let reloaded = false;
    const fakeDoc = {
      getElementById: () => null,
      defaultView: { location: { reload: () => { reloaded = true; } } },
    };
    setRuntimeConfigForTests({ lang: 'fr', uiLang: 'fr' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: fakeDoc }],
    });
    const locale = TestBed.inject(LocaleService);
    const http = TestBed.inject(HttpTestingController);

    const p = locale.switchLanguage('en');
    http.expectOne('/api/v1/site/lang').flush({ ok: true });
    await p;

    expect(reloaded).toBe(true);
    http.verify();
  });
});
