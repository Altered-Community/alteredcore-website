import { Component } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { initRuntimeBootstrap, resetRuntimeConfigForTests } from '../../core/bootstrap/site-bootstrap.service';
import { AcSiteHeader } from './site-header';

@Component({ template: '' })
class DummyRoute {}

describe('AcSiteHeader navigation links', () => {
  afterEach(() => {
    document.body.style.overflow = '';
    vi.restoreAllMocks();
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
      providers: [
        provideRouter([
          { path: '', component: DummyRoute },
          { path: 'pages/cards', component: DummyRoute },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
      ],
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

  it('exposes the Admin SPA link for Super Admin (user: null, flags.isAdmin: true)', () => {
    const el = mountNav([], {
      baseUrl: '/sub/',
      user: null,
      flags: { isAdmin: true },
    });
    const accountBtn = el.querySelector<HTMLButtonElement>('.az-account-btn');
    accountBtn?.click();
    TestBed.flushEffects();
    const adminLink = el.querySelector<HTMLAnchorElement>('.az-account-menu a[href="/admin"]');
    expect(adminLink).not.toBeNull();
    expect(el.querySelector('#ac-account-menu button.az-am-close[cdkFocusInitial]')).not.toBeNull();
  });

  it('closes the mobile menu and unlocks body scroll on resize to >= 768px and on outside click (NCS-001)', () => {
    let isDesktop = false;
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: isDesktop,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    });
    try {
      const script = document.createElement('script');
      script.id = 'ac-bootstrap';
      script.type = 'application/json';
      script.textContent = JSON.stringify({ baseUrl: '', nav: [] });
      document.body.appendChild(script);
      initRuntimeBootstrap(document);

      TestBed.configureTestingModule({
        imports: [AcSiteHeader],
        providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), { provide: DOCUMENT, useValue: document }],
      });

      const fixture = TestBed.createComponent(AcSiteHeader);
      fixture.detectChanges();
      const el = fixture.nativeElement as HTMLElement;
      document.body.appendChild(el);
      try {
        const burger = el.querySelector<HTMLButtonElement>('.az-burger')!;
        burger.click();
        fixture.detectChanges();
        expect(el.querySelector('#ac-mobile-menu')).not.toBeNull();
        expect(document.body.style.overflow).toBe('hidden');

        // Transition viewport to >= 768px
        isDesktop = true;
        window.dispatchEvent(new Event('resize'));
        fixture.detectChanges();
        expect(el.querySelector('#ac-mobile-menu')).toBeNull();
        expect(document.body.style.overflow).toBe('');

        // Re-open on mobile and click outside
        isDesktop = false;
        burger.click();
        fixture.detectChanges();
        expect(el.querySelector('#ac-mobile-menu')).not.toBeNull();

        const outside = document.createElement('div');
        document.body.appendChild(outside);
        try {
          outside.click();
          fixture.detectChanges();
          expect(el.querySelector('#ac-mobile-menu')).toBeNull();
          expect(document.body.style.overflow).toBe('');
        } finally {
          outside.remove();
        }
      } finally {
        fixture.destroy();
        el.remove();
      }
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
    }
  });

  it('renders accessible cdkFocusInitial close buttons inside mobile and account dialogs and restores focus (NCS-002, NCS-009)', () => {
    const script = document.createElement('script');
    script.id = 'ac-bootstrap';
    script.type = 'application/json';
    script.textContent = JSON.stringify({
      baseUrl: '',
      nav: [],
      user: { id: 1, username: 'alice', email: 'alice@example.test', sub: 's1', isAdmin: false },
    });
    document.body.appendChild(script);
    initRuntimeBootstrap(document);

    TestBed.configureTestingModule({
      imports: [AcSiteHeader],
      providers: [
        provideRouter([
          { path: '', component: DummyRoute },
          { path: 'pages/cards', component: DummyRoute },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DOCUMENT, useValue: document },
      ],
    });

    const fixture = TestBed.createComponent(AcSiteHeader);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    try {
      const burger = el.querySelector<HTMLButtonElement>('.az-burger')!;
      const burgerFocusSpy = vi.spyOn(burger, 'focus');
      burger.click();
      fixture.detectChanges();

      const mmClose = el.querySelector<HTMLButtonElement>('#ac-mobile-menu button.az-mm-close[cdkFocusInitial]');
      expect(mmClose).not.toBeNull();
      expect(mmClose?.getAttribute('type')).toBe('button');
      expect(mmClose?.getAttribute('aria-label')).toBeTruthy();
      mmClose!.click();
      fixture.detectChanges();
      expect(el.querySelector('#ac-mobile-menu')).toBeNull();
      expect(burgerFocusSpy).toHaveBeenCalledTimes(1);

      const accountBtn = el.querySelector<HTMLButtonElement>('.az-account-btn')!;
      const accountFocusSpy = vi.spyOn(accountBtn, 'focus');
      accountBtn.click();
      fixture.detectChanges();

      const amClose = el.querySelector<HTMLButtonElement>('#ac-account-menu button.az-am-close[cdkFocusInitial]');
      const maskedEmail = el.querySelector<HTMLElement>('#ac-account-menu .ac-masked');
      expect(amClose).not.toBeNull();
      expect(amClose?.getAttribute('type')).toBe('button');
      expect(amClose?.getAttribute('aria-label')).toBeTruthy();
      expect(maskedEmail).not.toBeNull();
      expect(document.activeElement).not.toBe(maskedEmail);

      amClose!.click();
      fixture.detectChanges();
      expect(el.querySelector('#ac-account-menu')).toBeNull();
      expect(accountFocusSpy).toHaveBeenCalledTimes(1);
    } finally {
      fixture.destroy();
      el.remove();
    }
  });

  it('respects admin userMenu order, separators, admin_only visibility, and system items (theme, language, admin, logout)', () => {
    const user = { id: 1, username: 'alice', email: 'alice@example.test', sub: 's1', isAdmin: false };
    const adminUser = { id: 2, username: 'boss', email: 'boss@example.test', sub: 's2', isAdmin: true };

    // 1. Default schema order for a non-admin: email in head, admin omitted, separators preserved around theme/language and before logout
    const fullSchemaMenu = [
      { type: 'system', systemKey: 'email_display', label: '', url: '#', icon: '' },
      { type: 'system', systemKey: 'account', label: 'Mon compte', url: '#', icon: 'circle-user' },
      { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
      { type: 'system', systemKey: 'admin', label: 'Admin', url: '#', icon: 'gauge', adminOnly: true },
      { type: 'link', systemKey: null, label: 'Moderation', url: '/pages/news', icon: 'shield', adminOnly: true },
      { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
      { type: 'system', systemKey: 'theme', label: 'Thème', url: '#', icon: 'contrast' },
      { type: 'system', systemKey: 'language', label: 'Langue', url: '#', icon: 'globe' },
      { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
      { type: 'system', systemKey: 'logout', label: 'Déconnexion', url: '#', icon: 'log-out' },
    ];

    const elRegular = mountNav([], { user, userMenu: fullSchemaMenu });
    elRegular.querySelector<HTMLButtonElement>('.az-account-btn')!.click();
    TestBed.flushEffects();
    expect(elRegular.querySelector('.az-am-head .ac-masked')).not.toBeNull();
    expect(elRegular.querySelector('.az-am-links a[href="/admin"]')).toBeNull();
    expect(elRegular.querySelector('.az-am-links a[href="/pages/news"]')).toBeNull();
    // Consecutive separators around omitted admin block collapse into a single separator
    const regularClasses = Array.from(elRegular.querySelectorAll('.az-am-links > *')).map((node) => node.className);
    expect(regularClasses).toEqual([
      'az-am-link',
      'az-am-sep',
      'az-am-section',
      'az-am-section',
      'az-am-sep',
      'az-am-signout',
    ]);

    // 2. Same menu for an admin: separator before admin, admin + adminOnly link, separator before theme/language, separator before logout
    TestBed.resetTestingModule();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();

    const elAdmin = mountNav([], { user: adminUser, userMenu: fullSchemaMenu });
    elAdmin.querySelector<HTMLButtonElement>('.az-account-btn')!.click();
    TestBed.flushEffects();
    expect(elAdmin.querySelector('.az-am-links a[href="/admin"]')).not.toBeNull();
    expect(elAdmin.querySelector('.az-am-links a[href="/pages/news"]')?.textContent).toContain('Moderation');
    const adminClasses = Array.from(elAdmin.querySelectorAll('.az-am-links > *')).map((node) => node.className);
    expect(adminClasses).toEqual([
      'az-am-link',
      'az-am-sep',
      'az-am-link',
      'az-am-link',
      'az-am-sep',
      'az-am-section',
      'az-am-section',
      'az-am-sep',
      'az-am-signout',
    ]);

    // 3. Reordered admin menu: logout -> sep -> theme -> sep -> account -> sep -> email_display (no language, no admin)
    TestBed.resetTestingModule();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();

    const elCustom = mountNav([], {
      user,
      userMenu: [
        { type: 'system', systemKey: 'logout', label: 'Déconnexion', url: '#', icon: '' },
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
        { type: 'system', systemKey: 'theme', label: 'Thème', url: '#', icon: '' },
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
        { type: 'system', systemKey: 'account', label: 'Mon compte', url: '#', icon: '' },
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
        { type: 'system', systemKey: 'email_display', label: '', url: '#', icon: '' },
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
      ],
    });
    elCustom.querySelector<HTMLButtonElement>('.az-account-btn')!.click();
    TestBed.flushEffects();
    expect(elCustom.querySelector('.az-am-head .ac-masked')).toBeNull();
    expect(elCustom.querySelectorAll('.az-am-section').length).toBe(1);
    const children = Array.from(elCustom.querySelectorAll('.az-am-links > *')).map((node) => node.className);
    expect(children).toEqual([
      'az-am-signout',
      'az-am-sep',
      'az-am-section',
      'az-am-sep',
      'az-am-link',
      'az-am-sep',
      'az-am-email-row',
    ]);
    expect(elCustom.querySelector('.az-am-email-row .ac-masked')?.textContent).toContain('a•••@example.test');

    // 4. Hidden email_display, theme, language, and logout: none render, separator between account and link stays
    TestBed.resetTestingModule();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();

    const elHidden = mountNav([], {
      user,
      userMenu: [
        { type: 'system', systemKey: 'account', label: 'Mon compte', url: '#', icon: '' },
        { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
        { type: 'link', systemKey: null, label: 'Mes decks', url: '/pages/decks', icon: 'layers' },
      ],
    });
    elHidden.querySelector<HTMLButtonElement>('.az-account-btn')!.click();
    TestBed.flushEffects();
    expect(elHidden.querySelector('.ac-masked')).toBeNull();
    expect(elHidden.querySelector('.az-am-signout')).toBeNull();
    expect(elHidden.querySelectorAll('.az-am-section').length).toBe(0);
    expect(elHidden.querySelectorAll('.az-am-links .az-am-sep').length).toBe(1);
    expect(elHidden.querySelector('.az-am-links a[href="/pages/decks"]')?.textContent).toContain('Mes decks');

    // 5. Guest sees only theme and language (or hidden when omitted) with no orphan separators
    TestBed.resetTestingModule();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();

    const elGuest = mountNav([], { user: null, userMenu: fullSchemaMenu });
    elGuest.querySelector<HTMLButtonElement>('.az-account-btn')!.click();
    TestBed.flushEffects();
    const guestClasses = Array.from(elGuest.querySelectorAll('.az-am-links > *')).map((node) => node.className);
    expect(guestClasses).toEqual(['az-am-section', 'az-am-section']);
  });

  it('submits desktop header card search to /pages/cards with trimmed q (or empty queryParams) and clears input', () => {
    const el = mountNav([]);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const form = el.querySelector<HTMLFormElement>('header form.az-search');
    const input = form?.querySelector<HTMLInputElement>('input[name="q"]');
    expect(form).not.toBeNull();
    expect(input).not.toBeNull();
    expect(input?.getAttribute('type')).toBe('search');

    input!.value = '  sierra  ';
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(navSpy).toHaveBeenCalledWith(['/pages/cards'], { queryParams: { q: 'sierra' } });
    expect(input!.value).toBe('');

    input!.value = '   ';
    form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(navSpy).toHaveBeenCalledWith(['/pages/cards'], { queryParams: {} });
    expect(input!.value).toBe('');
  });

  it('renders mobile card search at the top of the burger menu, navigates, closes menu, and restores body overflow', () => {
    const el = mountNav([]);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    el.querySelector<HTMLButtonElement>('.az-burger')!.click();
    TestBed.flushEffects();

    const mmNav = el.querySelector('#ac-mobile-menu .az-mm-nav');
    const firstChild = mmNav?.firstElementChild as HTMLFormElement | null;
    expect(firstChild?.tagName).toBe('FORM');
    expect(firstChild?.classList.contains('az-mm-search')).toBe(true);
    expect(document.body.style.overflow).toBe('hidden');

    const input = firstChild!.querySelector<HTMLInputElement>('input[name="q"]')!;
    input.value = 'kélon';
    firstChild!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    TestBed.flushEffects();

    expect(navSpy).toHaveBeenCalledWith(['/pages/cards'], { queryParams: { q: 'kélon' } });
    expect(el.querySelector('#ac-mobile-menu')).toBeNull();
    expect(document.body.style.overflow).toBe('');
  });

  it('hides desktop and mobile card search when cards is disabled or hidden for non-admins', () => {
    const elDisabled = mountNav([], { flags: { disabledFeatures: ['cards'] } });
    expect(elDisabled.querySelector('form.az-search')).toBeNull();
    elDisabled.querySelector<HTMLButtonElement>('.az-burger')!.click();
    TestBed.flushEffects();
    expect(elDisabled.querySelector('#ac-mobile-menu form.az-mm-search')).toBeNull();

    TestBed.resetTestingModule();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();

    const elHidden = mountNav([], { flags: { hiddenFeatureSlugs: ['cards'] }, user: null });
    expect(elHidden.querySelector('form.az-search')).toBeNull();
    elHidden.querySelector<HTMLButtonElement>('.az-burger')!.click();
    TestBed.flushEffects();
    expect(elHidden.querySelector('#ac-mobile-menu form.az-mm-search')).toBeNull();
  });

  it('measures desktop header overflow against .az-search when visible', () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    });
    try {
      const el = mountNav([]);
      const header = el.querySelector<HTMLElement>('header.az-site-header')!;
      const nav = el.querySelector<HTMLElement>('nav.az-nav-list')!;
      const search = el.querySelector<HTMLElement>('form.az-search')!;
      const account = el.querySelector<HTMLElement>('button.az-account-btn')!;

      const rect = (left: number, right: number): DOMRect => ({
        x: left,
        y: 0,
        width: right - left,
        height: 40,
        top: 0,
        right,
        bottom: 40,
        left,
        toJSON: () => ({}),
      });

      // nav.right (600) overlaps desktopSearch.left - 16 (584), while still clear of accountBtn.left - 16 (884).
      vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue(rect(100, 600));
      vi.spyOn(search, 'getBoundingClientRect').mockReturnValue(rect(600, 860));
      vi.spyOn(account, 'getBoundingClientRect').mockReturnValue(rect(900, 1020));

      window.dispatchEvent(new Event('resize'));
      expect(header.classList.contains('az-nav-tight')).toBe(true);
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
    }
  });

  it('keeps card search visible for admins when cards is only hidden by slug, and hides it when disabled', () => {
    const elAdminHidden = mountNav([], {
      flags: { hiddenFeatureSlugs: ['cards'] },
      user: { id: 2, username: 'boss', email: 'boss@example.test', sub: 's2', isAdmin: true },
    });
    expect(elAdminHidden.querySelector('form.az-search')).not.toBeNull();
    elAdminHidden.querySelector<HTMLButtonElement>('.az-burger')!.click();
    TestBed.flushEffects();
    expect(elAdminHidden.querySelector('#ac-mobile-menu form.az-mm-search')).not.toBeNull();

    TestBed.resetTestingModule();
    resetRuntimeConfigForTests();
    document.getElementById('ac-bootstrap')?.remove();

    const elAdminDisabled = mountNav([], {
      flags: { disabledFeatures: ['cards'] },
      user: { id: 2, username: 'boss', email: 'boss@example.test', sub: 's2', isAdmin: true },
    });
    expect(elAdminDisabled.querySelector('form.az-search')).toBeNull();
  });

  it('closes open account/mega panels, blurs input, and preserves special characters on submit', () => {
    const el = mountNav([
      {
        id: 10,
        label: 'Cartes',
        description: '',
        url: '/pages/cards',
        icon: 'layers',
        hideLabel: false,
        isBlank: false,
        isIframe: false,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
        children: [
          { id: 12, label: 'Rechercher', description: '', url: '/pages/cards', icon: 'search', hideLabel: false, isBlank: false, isIframe: false, isFullwidth: false, isSidebarToggle: false, isSectionHeader: false, isSeparator: false },
        ],
      },
    ]);
    const router = TestBed.inject(Router);
    const navSpy = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    el.querySelector<HTMLButtonElement>('.az-nav-list button.az-dropdown-toggle')!.click();
    TestBed.flushEffects();
    expect(el.querySelector('.az-mega')).not.toBeNull();

    const form = el.querySelector<HTMLFormElement>('header form.az-search')!;
    const input = form.querySelector<HTMLInputElement>('input[name="q"]')!;
    const blurSpy = vi.spyOn(input, 'blur');
    input.value = '  Gretel & Rust  ';
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    TestBed.flushEffects();

    expect(navSpy).toHaveBeenCalledWith(['/pages/cards'], { queryParams: { q: 'Gretel & Rust' } });
    expect(el.querySelector('.az-mega')).toBeNull();
    expect(input.value).toBe('');
    expect(blurSpy).toHaveBeenCalledTimes(1);
  });

  it('falls back to .az-account-btn in fitHeader when card search is disabled', () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      })),
    });
    try {
      const el = mountNav([], { flags: { disabledFeatures: ['cards'] } });
      const header = el.querySelector<HTMLElement>('header.az-site-header')!;
      const nav = el.querySelector<HTMLElement>('nav.az-nav-list')!;
      const account = el.querySelector<HTMLElement>('button.az-account-btn')!;

      const rect = (left: number, right: number): DOMRect => ({
        x: left,
        y: 0,
        width: right - left,
        height: 40,
        top: 0,
        right,
        bottom: 40,
        left,
        toJSON: () => ({}),
      });

      vi.spyOn(nav, 'getBoundingClientRect').mockReturnValue(rect(100, 600));
      vi.spyOn(account, 'getBoundingClientRect').mockReturnValue(rect(900, 1020));
      window.dispatchEvent(new Event('resize'));
      expect(header.classList.contains('az-nav-tight')).toBe(false);

      vi.spyOn(account, 'getBoundingClientRect').mockReturnValue(rect(600, 720));
      window.dispatchEvent(new Event('resize'));
      expect(header.classList.contains('az-nav-tight')).toBe(true);
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
    }
  });

  it('keeps #ac-mobile-menu open when initial NavigationEnd settles on the same path, then closes on subsequent navigation', async () => {
    const el = mountNav([]);
    const router = TestBed.inject(Router);
    expect(router.navigated).toBe(false);

    // User clicks burger before initial lazy route navigation completes.
    el.querySelector<HTMLButtonElement>('.az-burger')!.click();
    TestBed.flushEffects();
    expect(el.querySelector('#ac-mobile-menu')).not.toBeNull();

    // Initial navigation settles on '/': menu must stay open.
    await router.navigateByUrl('/?lang=fr');
    TestBed.flushEffects();
    expect(el.querySelector('#ac-mobile-menu')).not.toBeNull();

    // Subsequent navigation to another page must still close the menu.
    await router.navigateByUrl('/pages/cards');
    TestBed.flushEffects();
    expect(el.querySelector('#ac-mobile-menu')).toBeNull();
  });

  it('inserts word-break opportunities (<wbr>) in camelCase mobile menu tile labels without altering textContent', () => {
    const el = mountNav([
      {
        id: 70,
        label: 'Communauté',
        url: '#',
        icon: 'users',
        hideLabel: false,
        isBlank: false,
        isIframe: false,
        isFullwidth: false,
        isSidebarToggle: false,
        isSectionHeader: false,
        isSeparator: false,
        children: [
          {
            id: 71,
            label: 'GuessTheAlteredCard',
            url: 'https://guessthealteredcard.example',
            icon: 'scan',
            hideLabel: false,
            isBlank: true,
            isIframe: false,
            isFullwidth: false,
            isSidebarToggle: false,
            isSectionHeader: false,
            isSeparator: false,
          },
          {
            id: 72,
            label: 'QuickRules',
            url: '/pages/rules',
            icon: 'book-open',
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
    ]);

    el.querySelector<HTMLButtonElement>('.az-burger')!.click();
    TestBed.flushEffects();

    const tiles = Array.from(el.querySelectorAll<HTMLAnchorElement>('.az-mm-tile'));
    expect(tiles).toHaveLength(2);
    expect(tiles[0].querySelector('span')?.textContent).toBe('GuessTheAlteredCard');
    expect(tiles[0].querySelectorAll('span wbr')).toHaveLength(3);
    expect(tiles[1].querySelector('span')?.textContent).toBe('QuickRules');
    expect(tiles[1].querySelectorAll('span wbr')).toHaveLength(1);
  });
});
