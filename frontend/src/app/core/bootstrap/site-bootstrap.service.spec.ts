import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  SiteBootstrapService,
  initRuntimeBootstrap,
  resetRuntimeConfigForTests,
  runtimeConfig,
  stripBaseUrl,
} from './site-bootstrap.service';

describe('SiteBootstrapService', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  function mountBootstrapScript(payload: Record<string, unknown>): void {
    const el = document.createElement('script');
    el.id = 'ac-bootstrap';
    el.type = 'application/json';
    el.textContent = JSON.stringify(payload);
    document.body.appendChild(el);
  }

  it('hydrates from #ac-bootstrap, prefixes site/rebuilder URLs, and strips baseUrl', () => {
    mountBootstrapScript({
      baseUrl: '/altered/',
      csrf: 'tok-1',
      services: { uniques: 'https://u.test/', cards: 'https://c.test/' },
      uniquesFrontierFormat: 'frontier_s06',
    });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);

    expect(bootstrap.baseUrl()).toBe('/altered/');
    expect(bootstrap.uniquesApiUrl()).toBe('https://u.test');
    expect(bootstrap.cardsApiUrl()).toBe('https://c.test');
    expect(bootstrap.uniquesFrontierFormat()).toBe('frontier_s06');
    expect(bootstrap.siteUrl('/api/v1/site/home')).toBe('/altered/api/v1/site/home');
    expect(bootstrap.siteUrl('/api/rebuilder/my-deck-ids')).toBe('/altered/api/rebuilder/my-deck-ids');
    expect(bootstrap.stripBaseUrl('/altered/pages/decks')).toBe('/pages/decks');
    expect(stripBaseUrl('/pages/decks', '')).toBe('/pages/decks');
    expect(runtimeConfig().csrf).toBe('tok-1');
  });

  it('keeps state and runtimeConfig() synchronized across setAuthState and refresh', async () => {
    mountBootstrapScript({ baseUrl: '', csrf: 'old-csrf', lang: 'fr' });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);
    const http = TestBed.inject(HttpTestingController);

    bootstrap.setAuthState({ id: 7, username: 'Alice', email: null, sub: null, isAdmin: false }, 'new-csrf');
    expect(bootstrap.user()?.username).toBe('Alice');
    expect(bootstrap.csrf()).toBe('new-csrf');
    expect(runtimeConfig().csrf).toBe('new-csrf');

    const refreshPromise = bootstrap.refresh();
    http.expectOne('/api/v1/site/bootstrap').flush({
      csrf: 'refreshed-csrf',
      lang: 'es',
      uniquesFrontierFormat: 'frontier_s07',
    });
    await refreshPromise;

    expect(bootstrap.csrf()).toBe('refreshed-csrf');
    expect(bootstrap.lang()).toBe('es');
    expect(runtimeConfig().uniquesFrontierFormat).toBe('frontier_s07');
    http.verify();
  });

  it('enforces server-expanded hiddenFeatureSlugs for non-admins and bypasses for admins', () => {
    mountBootstrapScript({
      baseUrl: '',
      flags: { hiddenFeatureSlugs: ['ownership-history', 'history', 'rebuilder', 'decks'] },
      user: null,
    });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);

    expect(bootstrap.isFeatureHidden('ownership-history')).toBe(true);
    expect(bootstrap.isFeatureHidden('history')).toBe(true);
    expect(bootstrap.isFeatureHidden('decks')).toBe(true);
    expect(bootstrap.isFeatureHidden('rebuilder')).toBe(true);
    expect(bootstrap.isFeatureHidden('cards')).toBe(false);

    bootstrap.setAuthState({ id: 1, username: 'Admin', email: null, sub: null, isAdmin: true });
    expect(bootstrap.isFeatureHidden('history')).toBe(false);
    expect(bootstrap.isFeatureHidden('decks')).toBe(false);
  });

  it('blocks deactivated features and their slugs even for admins', () => {
    mountBootstrapScript({
      baseUrl: '',
      flags: {
        disabledFeatures: ['hidden-creatures', 'ownership'],
        disabledFeatureSlugs: ['ownership', 'boosters', 'history'],
      },
      user: { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true },
    });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);

    expect(bootstrap.isFeatureActive('hidden-creatures')).toBe(false);
    expect(bootstrap.isFeatureActive('ownership')).toBe(false);
    expect(bootstrap.isFeatureActive('cards')).toBe(true);
    expect(bootstrap.isFeatureHidden('boosters')).toBe(true);
    expect(bootstrap.isFeatureHidden('history')).toBe(true);
    expect(bootstrap.isFeatureHidden('cards')).toBe(false);
  });
});
