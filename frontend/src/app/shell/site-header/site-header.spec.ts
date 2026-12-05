import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { AcSiteHeader } from './site-header';

describe('AcSiteHeader navigation links', () => {
  afterEach(() => {
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();
  });

  function mountNav(nav: unknown[], extra: Record<string, unknown> = {}): HTMLElement {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({ baseUrl: '', nav, ...extra });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      imports: [AcSiteHeader],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
    });

    const fixture = TestBed.createComponent(AcSiteHeader);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('routes isIframe nav items internally to /pages/iframe?nav=<id> without target="_blank"', () => {
    const el = mountNav([
      {
        id: 42,
        label: 'External Tool',
        url: 'https://tool.example.com/en',
        icon: 'globe',
        hideLabel: false,
        isBlank: false,
        isIframe: true,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
      },
      {
        id: 43,
        label: 'Iframe Rewritten',
        url: '/pages/iframe?nav=43',
        icon: 'globe',
        hideLabel: false,
        isBlank: false,
        isIframe: true,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
      },
    ]);

    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.az-nav-list a.az-nav-link'));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toBe('/pages/iframe?nav=42');
    expect(links[0].getAttribute('target')).toBeNull();
    expect(links[1].getAttribute('href')).toBe('/pages/iframe?nav=43');
    expect(links[1].getAttribute('target')).toBeNull();
  });

  it('renders mega-menu columns with section headers and descriptions matching prod layout', () => {
    const el = mountNav([
      {
        id: 10,
        label: 'Cartes',
        description: '',
        url: '/pages/cards',
        icon: 'fak fa-collection',
        hideLabel: false,
        isBlank: false,
        isIframe: false,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
        children: [
          { id: 11, label: 'Base de cartes', description: '', url: '#', icon: '', hideLabel: false, isBlank: false, isIframe: false, isFullwidth: false, isSidebarToggle: false, isSectionHeader: true, isSeparator: false },
          { id: 12, label: 'Rechercher', description: 'Toutes les cartes, avec filtres', url: '/pages/cards', icon: 'search', hideLabel: false, isBlank: false, isIframe: false, isFullwidth: false, isSidebarToggle: false, isSectionHeader: false, isSeparator: false },
          { id: 13, label: 'Ma collection', description: '', url: '#', icon: '', hideLabel: false, isBlank: false, isIframe: false, isFullwidth: false, isSidebarToggle: false, isSectionHeader: true, isSeparator: false },
          { id: 14, label: 'Propriété numérique', description: 'Tes cartes numériques', url: '/pages/ownership', icon: 'key', hideLabel: false, isBlank: false, isIframe: false, isFullwidth: false, isSidebarToggle: false, isSectionHeader: false, isSeparator: false },
        ],
      },
    ]);

    const toggle = el.querySelector<HTMLButtonElement>('.az-nav-list button.az-dropdown-toggle');
    expect(toggle).not.toBeNull();
    toggle!.click();
    TestBed.flushEffects();

    const cols = Array.from(el.querySelectorAll('.az-mega-col'));
    expect(cols.length).toBe(2);
    expect(cols[0].querySelector('.az-mega-title')?.textContent?.trim()).toBe('Base de cartes');
    expect(cols[0].querySelector('.az-mega-desc')?.textContent?.trim()).toBe('Toutes les cartes, avec filtres');
    expect(cols[1].querySelector('.az-mega-title')?.textContent?.trim()).toBe('Ma collection');
  });

  it('sets aria-label on icon-only nav items and leaves admin PHP code pages as native links', () => {
    const el = mountNav(
      [
        {
          id: 50,
          label: 'Sidebar',
          url: '#',
          icon: 'menu',
          hideLabel: true,
          isBlank: false,
          isIframe: false,
          isFullwidth: false,
          isSidebarToggle: true,
          isSectionHeader: false,
          isSeparator: false,
        },
        {
          id: 51,
          label: 'Home Icon',
          url: '/',
          icon: 'house',
          hideLabel: true,
          isBlank: false,
          isIframe: false,
          isFullwidth: false,
          isSidebarToggle: false,
          isSectionHeader: false,
          isSeparator: false,
        },
        {
          id: 52,
          label: 'PHP Tool',
          url: '/pages/custom-tool',
          icon: 'wrench',
          hideLabel: true,
          isBlank: false,
          isIframe: false,
          isFullwidth: false,
          isSidebarToggle: false,
          isSectionHeader: false,
          isSeparator: false,
        },
      ],
      { flags: { codePageSlugs: ['custom-tool'] } },
    );

    const sidebarBtn = el.querySelector<HTMLButtonElement>('.az-nav-list button.az-nav-link');
    expect(sidebarBtn?.getAttribute('aria-label')).toBe('Sidebar');

    const links = Array.from(el.querySelectorAll<HTMLAnchorElement>('.az-nav-list a.az-nav-link'));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('aria-label')).toBe('Home Icon');
    expect(links[1].getAttribute('aria-label')).toBe('PHP Tool');
    expect(links[1].getAttribute('href')).toBe('/pages/custom-tool');
    // Native anchor (not Angular routerLink): no ng-reflect-router-link and clicking won't intercept as SPA route
    expect(links[1].hasAttribute('ng-reflect-router-link')).toBe(false);
    // Mobile topbar exposes a sidebar toggle button when a nav item has isSidebarToggle
    expect(el.querySelector('button.az-sidebar-btn')?.getAttribute('aria-label')).toBe('Sidebar');
  });

  it('exposes the Admin link for Super Admin (user: null, flags.isAdmin: true) without double slashes', () => {
    const el = mountNav([], {
      baseUrl: '/sub/',
      user: null,
      flags: { isAdmin: true },
    });
    const accountBtn = el.querySelector<HTMLButtonElement>('.az-account-btn');
    accountBtn?.click();
    TestBed.flushEffects();
    const adminLink = el.querySelector<HTMLAnchorElement>('.az-account-menu a[href$="/admin/"]');
    expect(adminLink?.getAttribute('href')).toBe('/sub/admin/');
  });
});
