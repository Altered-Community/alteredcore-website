import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { hostConfig } from '../host/host-config';
import {
  SiteBootstrapService,
  initRuntimeBootstrap,
  resetRuntimeConfigForTests,
  runtimeConfig,
  setRuntimeConfigForTests,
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

  it('gives the deck builder its services and rights, then the fresh ones after a sign-in', () => {
    mountBootstrapScript({
      baseUrl: '/re',
      csrf: 'tok-1',
      services: { cards: 'https://c.test/', cdn: 'https://cdn.test/', uniques: 'https://u.test/', decks: '/decks/', collection: '/collection/' },
      uniquesFrontierFormat: 'frontier_s06',
      flags: { collectionMode: false, disabledFeatures: ['equinox-import'], hiddenFeatureSlugs: ['card'] },
    });
    initRuntimeBootstrap(document);

    expect(hostConfig()).toMatchObject({
      baseUrl: '/re',
      csrf: 'tok-1',
      uniquesFrontierFormat: 'frontier_s06',
      services: {
        cards: 'https://c.test',
        cardApi: 'https://c.test',
        cdn: 'https://cdn.test',
        communityCdn: 'https://cdn.test',
        uniques: 'https://u.test',
        decks: '/decks',
        // The physical collection is switched off on the site.
        collection: '',
        ownership: '',
      },
      features: { cards: true, ownership: true, equinoxImport: false, cardPage: null, altArtsPage: true },
    });

    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    TestBed.inject(SiteBootstrapService).setAuthState(null, 'tok-2');
    expect(hostConfig().csrf).toBe('tok-2');
  });

  it('keeps the icon sprite on the site: backslash and protocol-relative baseUrl values are dropped (NUB-002)', () => {
    for (const bad of ['/\\evil.com', '//evil.com', 'javascript:alert(1)']) {
      setRuntimeConfigForTests({ baseUrl: bad });
      expect(hostConfig().iconsUrl).toBe('/design-system/icons/sprite.svg');
    }
    setRuntimeConfigForTests({ baseUrl: '/re', spriteVersion: 'a b' });
    expect(hostConfig().iconsUrl).toBe('/re/design-system/icons/sprite.svg?v=a%20b');
  });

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
    expect(hostConfig().services.uniques).toBe('https://u.test');
    expect(hostConfig().services.cards).toBe('https://c.test');
    expect(hostConfig().uniquesFrontierFormat).toBe('frontier_s06');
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
        disabledFeatures: ['deck-vote', 'ownership'],
        disabledFeatureSlugs: ['ownership', 'boosters', 'history'],
      },
      user: { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true },
    });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);

    expect(bootstrap.isFeatureActive('deck-vote')).toBe(false);
    expect(bootstrap.isFeatureActive('ownership')).toBe(false);
    expect(bootstrap.isFeatureActive('cards')).toBe(true);
    expect(bootstrap.isFeatureHidden('boosters')).toBe(true);
    expect(bootstrap.isFeatureHidden('history')).toBe(true);
    expect(bootstrap.isFeatureHidden('cards')).toBe(false);
    expect(bootstrap.isUrlHidden('/pages/boosters')).toBe(true);
    expect(bootstrap.isUrlHidden('/pages/history?page=2')).toBe(true);
    expect(bootstrap.isUrlHidden('/pages/cards')).toBe(false);
    expect(bootstrap.isUrlHidden('https://example.org/pages/boosters')).toBe(false);
  });

  it('filters nav, sidebar, userMenu, and footer links targeting disabled features and prunes empty sections', () => {
    mountBootstrapScript({
      baseUrl: '',
      flags: {
        disabledFeatures: ['events', 'tournaments'],
        disabledFeatureSlugs: ['events', 're-bga-json-download', 'tournaments', 'tournament'],
      },
      user: { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true },
      nav: [
        {
          id: 1,
          label: 'Événements',
          url: '/pages/events',
          icon: 'calendar',
          hideLabel: false,
          isBlank: false,
          isIframe: false,
          isFullwidth: false,
          isSidebarToggle: false,
          isSectionHeader: false,
          isSeparator: false,
        },
        {
          id: 2,
          label: 'Decks',
          url: '/pages/decks',
          icon: 'layers',
          hideLabel: false,
          isBlank: false,
          isIframe: false,
          isFullwidth: false,
          isSidebarToggle: false,
          isSectionHeader: false,
          isSeparator: false,
          children: [
            {
              id: 21,
              label: 'Decks',
              url: '#',
              icon: '',
              hideLabel: false,
              isBlank: false,
              isIframe: false,
              isFullwidth: false,
              isSidebarToggle: false,
              isSectionHeader: true,
              isSeparator: false,
            },
            {
              id: 22,
              label: 'Decks',
              url: '/pages/decks',
              icon: 'layers',
              hideLabel: false,
              isBlank: false,
              isIframe: false,
              isFullwidth: false,
              isSidebarToggle: false,
              isSectionHeader: false,
              isSeparator: false,
            },
            {
              id: 23,
              label: 'Compétition',
              url: '#',
              icon: '',
              hideLabel: false,
              isBlank: false,
              isIframe: false,
              isFullwidth: false,
              isSidebarToggle: false,
              isSectionHeader: true,
              isSeparator: false,
            },
            {
              id: 24,
              label: 'Listes de tournoi',
              url: '/pages/tournaments',
              icon: 'trophy',
              hideLabel: false,
              isBlank: false,
              isIframe: false,
              isFullwidth: false,
              isSidebarToggle: false,
              isSectionHeader: false,
              isSeparator: false,
            },
          ],
        },
      ],
      sidebar: [
        { id: 1, label: 'Calendrier', url: '#', icon: '', isBlank: false, isSectionHeader: true, isSeparator: false },
        { id: 2, label: 'Événements', url: '/pages/events', icon: '', isBlank: false, isSectionHeader: false, isSeparator: false },
        { id: 3, label: 'Aide', url: '#', icon: '', isBlank: false, isSectionHeader: true, isSeparator: false },
        { id: 4, label: 'FAQ', url: '/pages/faq', icon: '', isBlank: false, isSectionHeader: false, isSeparator: false },
      ],
      userMenu: [
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
        { type: 'system', systemKey: 'account', label: 'Mon compte', url: '#', icon: '' },
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
        { type: 'link', label: 'Tournois', url: '/pages/tournaments', icon: 'trophy' },
      ],
      footer: {
        columns: [
          { title: '', content: '', links: [] },
          {
            title: 'Site',
            content: '',
            links: [
              { id: 1, column: 2, label: 'Événements', url: '/pages/events', icon: '' },
              { id: 2, column: 2, label: 'Actualités', url: '/pages/news', icon: '' },
            ],
          },
          { title: '', content: '', links: [] },
          { title: '', content: '', links: [] },
        ],
        rights: '',
      },
    });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);

    expect(bootstrap.nav().map((n) => n.id)).toEqual([2]);
    expect(bootstrap.nav()[0].children?.map((c) => c.id)).toEqual([21, 22]);
    expect(bootstrap.sidebar().map((s) => s.id)).toEqual([3, 4]);
    expect(bootstrap.userMenu().map((m) => m.label)).toEqual(['Mon compte']);
    expect(bootstrap.footer().columns[1].links.map((l) => l.label)).toEqual(['Actualités']);
  });

  it('defaults decksApiUrl to empty and exposes flags.isAdmin, maintenanceTitle/Text, and codePageSlugs', () => {
    mountBootstrapScript({
      baseUrl: '',
      user: null,
      flags: {
        isAdmin: true,
        hiddenFeatureSlugs: ['decks'],
        maintenanceEnabled: true,
        maintenanceTitle: 'Back soon',
        maintenanceText: 'Upgrading servers',
        codePageSlugs: ['custom-php-tool'],
      },
    });
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);

    expect(hostConfig().services.decks).toBe('');
    expect(hostConfig().services.cardApi).toBe('https://cards.alteredcore.org');
    expect(bootstrap.isAdmin()).toBe(true);
    expect(bootstrap.isFeatureHidden('decks')).toBe(false);
    expect(bootstrap.maintenanceTitle()).toBe('Back soon');
    expect(bootstrap.maintenanceText()).toBe('Upgrading servers');
    expect(bootstrap.codePageSlugs()).toEqual(['custom-php-tool']);
  });

  it('gives the address of a full card, trimmed, when services.cardApi is configured', () => {
    mountBootstrapScript({
      baseUrl: '',
      services: { cards: 'https://cards.test/', cardApi: 'https://cardapi.test/' },
    });
    initRuntimeBootstrap(document);

    expect(hostConfig().services.cardApi).toBe('https://cardapi.test');
  });

  it('clears flags.isAdmin when an admin user logs out, preserves Super Admin, and drops stale refresh()', async () => {
    mountBootstrapScript({
      baseUrl: '/sub',
      user: { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true },
      flags: { isAdmin: true },
      csrf: 'c1',
    });
    initRuntimeBootstrap(document);
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });
    const bootstrap = TestBed.inject(SiteBootstrapService);
    const http = TestBed.inject(HttpTestingController);

    const staleRefresh = bootstrap.refresh();
    const req = http.expectOne('/sub/api/v1/site/bootstrap');

    bootstrap.setAuthState(null, 'c2');
    expect(bootstrap.isAdmin()).toBe(false);
    expect(bootstrap.csrf()).toBe('c2');

    req.flush({ user: { id: 1, username: 'Admin', email: null, sub: null, isAdmin: true }, csrf: 'stale-csrf' });
    await staleRefresh;
    expect(bootstrap.user()).toBeNull();
    expect(bootstrap.csrf()).toBe('c2');
    expect(bootstrap.baseUrl()).toBe('/sub');
    http.verify();
  });
});
