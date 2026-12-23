import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { BREAKPOINTS, minWidthQuery } from '../../core/breakpoints';
import type { SiteNavItem, SiteUserMenuItem } from '../../core/bootstrap/site-bootstrap.models';
import { SiteBootstrapService, pruneUserMenuSeparators } from '../../core/bootstrap/site-bootstrap.service';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { LocaleService, SITE_LANG_OPTIONS } from '../../core/i18n/locale.service';
import { ThemeService } from '../../core/theme/theme.service';
import { BodyScrollLockService } from '../../core/ui/body-scroll-lock.service';
import { AcButton } from '../../ui/buttons/button/button';
import { AcIconButton } from '../../ui/buttons/icon-button/icon-button';
import { AcSegmented, type AcSegment } from '../../ui/fields/segmented/segmented';
import { AcIcon } from '../../ui/icon/icon';
import { resolveSiteRouteTarget, type SiteRouteTarget } from '../site-route';

interface NavColumn {
  title: string;
  items: SiteNavItem[];
}

const DEFAULT_USER_MENU: readonly SiteUserMenuItem[] = [
  { type: 'system', systemKey: 'email_display', label: '', url: '#', icon: '' },
  { type: 'system', systemKey: 'account', label: '', url: '#', icon: 'circle-user' },
  { type: 'system', systemKey: 'admin', label: '', url: '#', icon: 'gauge', adminOnly: true },
  { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
  { type: 'system', systemKey: 'theme', label: '', url: '#', icon: 'contrast' },
  { type: 'system', systemKey: 'language', label: '', url: '#', icon: 'globe' },
  { type: 'separator', systemKey: null, label: '', url: '#', icon: '' },
  { type: 'system', systemKey: 'logout', label: '', url: '#', icon: 'log-out' },
];

export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return '•••';
  return `${Array.from(email)[0]}•••${email.slice(at)}`;
}

function splitColumns(children: SiteNavItem[] = []): NavColumn[] {
  const cols: NavColumn[] = [{ title: '', items: [] }];
  for (const c of children) {
    if (c.isSectionHeader || c.isSeparator) {
      const title = c.isSectionHeader ? c.label : '';
      const last = cols[cols.length - 1];
      if (!last.items.length && last.title === '') last.title = title;
      else cols.push({ title, items: [] });
      continue;
    }
    cols[cols.length - 1].items.push(c);
  }
  return cols.filter((col) => col.items.length > 0 || col.title !== '');
}

@Component({
  selector: 'ac-site-header',
  imports: [CdkTrapFocus, RouterLink, RouterLinkActive, AcButton, AcIcon, AcIconButton, AcSegmented],
  host: {
    '(document:keydown.escape)': 'onEscape()',
    '(document:click)': 'onDocumentClick($event)',
  },
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
})
export class AcSiteHeader {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly features = inject(FeatureAccess);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly locale = inject(LocaleService);
  private readonly scrollLock = inject(BodyScrollLockService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly scrollLockToken = Symbol('site-header-mobile-menu');
  private readonly headerEl = viewChild<ElementRef<HTMLElement>>('header');
  private readonly navListEl = viewChild<ElementRef<HTMLElement>>('navList');
  private readonly desktopSearchEl = viewChild<ElementRef<HTMLElement>>('desktopSearch');
  private readonly accountBtnEl = viewChild<ElementRef<HTMLElement>>('accountBtn');
  private readonly accountMenuEl = viewChild<ElementRef<HTMLElement>>('accountMenu');
  private readonly burgerBtnEl = viewChild<AcIconButton, ElementRef<HTMLElement>>('burgerBtn', { read: ElementRef });
  private readonly mobileMenuEl = viewChild<ElementRef<HTMLElement>>('mobileMenu');

  readonly openSidebar = output<void>();

  protected readonly mobileMenuOpen = signal(false);
  protected readonly accountOpen = signal(false);
  protected readonly accountCaretRight = signal<string | null>(null);
  protected readonly openMegaId = signal<number | null>(null);
  protected readonly currentPath = signal(this.normalizePath(this.router.url));
  protected readonly openMegaItem = computed(
    () => this.navItems().find((n) => n.id === this.openMegaId() && n.children?.length) ?? null,
  );
  protected readonly openMegaColumns = computed(() => {
    const item = this.openMegaItem();
    return item ? splitColumns(item.children) : [];
  });
  protected readonly sidebarToggleItem = computed(() => this.navItems().find((n) => n.isSidebarToggle) ?? null);
  protected readonly showCardSearch = computed(() => this.features.isPageVisible('cards'));
  protected readonly accountAriaLabel = computed(() => {
    const name = this.user()?.username;
    return name ? `${name} — ${this.labels.account}` : this.labels.account;
  });

  protected readonly siteName = this.bootstrap.siteName;
  protected readonly logoPath = this.bootstrap.logoPath;
  protected readonly logoWidth = this.bootstrap.logoWidth;
  protected readonly logoHeight = this.bootstrap.logoHeight;
  protected readonly baseUrl = this.bootstrap.baseUrl;
  protected readonly user = this.auth.user;
  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly userMenu = this.bootstrap.userMenu;
  private readonly effectiveUserMenu = computed<readonly SiteUserMenuItem[]>(() => {
    const configured = this.userMenu();
    return configured.length > 0 ? configured : DEFAULT_USER_MENU;
  });

  /**
   * Show masked email in the account header when `email_display` is the first non-separator item.
   * When hidden in `/admin/user-menu`, omit it; when reordered below other items, render it inline.
   */
  protected readonly showEmailInHead = computed(() => {
    if (!this.isLoggedIn()) return false;
    const firstNonSep = this.effectiveUserMenu().find((m) => m.type !== 'separator');
    return firstNonSep?.type === 'system' && firstNonSep.systemKey === 'email_display';
  });

  /** Visible items rendered inside `.az-am-links` in exact admin-configured order, with orphan separators pruned. */
  protected readonly renderedUserMenu = computed<SiteUserMenuItem[]>(() => {
    const loggedIn = this.isLoggedIn();
    const admin = this.isAdmin();
    const emailInHead = this.showEmailInHead();
    const hasEmail = Boolean(this.maskedUserEmail());
    const kept: SiteUserMenuItem[] = [];
    for (const mi of this.effectiveUserMenu()) {
      if (mi.type === 'separator') {
        kept.push(mi);
        continue;
      }
      if (mi.adminOnly && !admin) {
        continue;
      }
      if (mi.type === 'system') {
        switch (mi.systemKey) {
          case 'email_display':
            if (loggedIn && !emailInHead && hasEmail) kept.push(mi);
            break;
          case 'account':
          case 'logout':
            if (loggedIn) kept.push(mi);
            break;
          case 'admin':
            if (admin) kept.push(mi);
            break;
          case 'theme':
          case 'language':
            kept.push(mi);
            break;
          default:
            break;
        }
        continue;
      }
      if (mi.type === 'link' && mi.label && (loggedIn || (mi.adminOnly && admin))) {
        kept.push(mi);
      }
    }
    return pruneUserMenuSeparators(kept);
  });

  protected readonly navItems = this.bootstrap.nav;
  protected readonly mobileLinks = computed(() =>
    this.navItems().filter((n) => !n.isSidebarToggle && !n.children?.length),
  );
  protected readonly mobileSections = computed(() =>
    this.navItems()
      .filter((n) => !n.isSidebarToggle && !!n.children?.length)
      .map((n) => ({
        ...n,
        flatChildren: (n.children ?? []).filter((c) => !c.isSectionHeader && !c.isSeparator),
      })),
  );
  protected readonly userInitial = computed(() => {
    const name = this.user()?.username ?? '';
    return name ? Array.from(name)[0].toUpperCase() : '?';
  });
  protected readonly maskedUserEmail = computed(() => {
    const email = this.user()?.email;
    return email ? maskEmail(email) : null;
  });

  protected readonly isDark = computed(() => this.theme.theme() === 'dark');
  protected readonly themeOptions: AcSegment<'light' | 'dark'>[] = [
    { value: 'light', label: $localize`:@@shell.theme.light:Clair`, icon: 'sun' },
    { value: 'dark', label: $localize`:@@shell.theme.dark:Sombre`, icon: 'moon' },
  ];
  protected readonly langSelection = this.locale.selection;
  protected readonly langOptions = SITE_LANG_OPTIONS;

  protected readonly labels = {
    account: $localize`:@@shell.header.account:Compte et réglages`,
    accountBtn: $localize`:@@shell.header.accountBtn:Compte`,
    searchCards: $localize`:@@shell.header.searchCards:Rechercher une carte`,
    menu: $localize`:@@shell.header.menu:Menu`,
    closeMenu: $localize`:@@shell.header.closeMenu:Fermer le menu`,
    theme: $localize`:@@shell.theme.label:Thème`,
    language: $localize`:@@shell.lang.label:Langue`,
    myAccount: $localize`:@@shell.header.myAccount:Mon compte`,
    admin: $localize`:@@shell.header.admin:Admin`,
    signOut: $localize`:@@shell.header.signOut:Déconnexion`,
  };

  constructor() {
    let initialNavPending = !this.router.navigated;
    this.router.events
      .pipe(
        filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((ev) => {
        const prevPath = this.currentPath();
        const nextPath = this.normalizePath(ev.urlAfterRedirects);
        this.currentPath.set(nextPath);
        if (initialNavPending) {
          initialNavPending = false;
          // Do not slam open a menu the user already clicked while the initial lazy page chunk was loading.
          if (nextPath === prevPath) return;
        }
        this.closePanels();
      });

    effect(() => {
      this.navItems();
      this.siteName();
      this.logoPath();
      this.isLoggedIn();
      this.user();
      this.showCardSearch();
      queueMicrotask(() => this.fitHeader());
    });

    effect((onCleanup) => {
      if (!this.mobileMenuOpen()) return;
      this.scrollLock.acquire(this.scrollLockToken);
      onCleanup(() => {
        this.scrollLock.release(this.scrollLockToken);
      });
    });

    afterNextRender(() => {
      const el = this.headerEl()?.nativeElement;
      if (!el) return;
      const sync = () => {
        const h = Math.round(el.getBoundingClientRect().height);
        this.doc.documentElement.style.setProperty('--ac-header-height', `${h}px`);
        this.fitHeader();
      };
      sync();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(sync);
        observer.observe(el);
        this.destroyRef.onDestroy(() => observer.disconnect());
      }
      const win = this.doc.defaultView;
      if (win) {
        win.addEventListener('resize', sync);
        this.destroyRef.onDestroy(() => win.removeEventListener('resize', sync));
      }
      void this.doc.fonts?.ready.then(() => this.fitHeader());
    });
  }

  private normalizePath(url: string): string {
    const raw = (url || '/').split('?')[0]?.split('#')[0] || '/';
    return raw.length > 1 ? raw.replace(/\/+$/, '') : '/';
  }

  private matchesPath(route: SiteRouteTarget | null): boolean {
    if (!route) return false;
    const current = this.currentPath();
    const target = this.normalizePath(route.path);
    if (target === '/') return current === '/';
    return current === target || current.startsWith(`${target}/`);
  }

  protected isDropdownActive(item: SiteNavItem): boolean {
    for (const child of item.children ?? []) {
      if (child.isSeparator || child.isSectionHeader) continue;
      if (this.matchesPath(this.routeOf(child))) return true;
    }
    return false;
  }

  /**
   * Mirrors themes/azure/nav.php desktop fit script: progressively tightens spacing, hides the site
   * name next to the logo, then collapses trailing nav labels to icon-only so the card search field
   * (when visible) and the account button never overflow offscreen.
   */
  private fitHeader(): void {
    const header = this.headerEl()?.nativeElement;
    const nav = this.navListEl()?.nativeElement;
    const ctrls = this.desktopSearchEl()?.nativeElement ?? this.accountBtnEl()?.nativeElement;
    const win = this.doc.defaultView;
    if (!header || !nav || !ctrls || !win?.matchMedia) return;

    const steps = ['az-nav-tight', 'az-nav-no-name'];
    const items = Array.from(nav.children).reverse();
    for (const cls of steps) header.classList.remove(cls);
    for (const item of items) item.classList.remove('az-nav-item-icon');

    if (!win.matchMedia(minWidthQuery(BREAKPOINTS.medium)).matches) {
      if (this.openMegaId() !== null) this.openMegaId.set(null);
      return;
    }
    if (this.mobileMenuOpen()) this.mobileMenuOpen.set(false);

    const overflows = () =>
      header.scrollWidth > header.clientWidth ||
      nav.getBoundingClientRect().right > ctrls.getBoundingClientRect().left - 16;

    for (const cls of steps) {
      if (!overflows()) break;
      header.classList.add(cls);
    }
    for (const item of items) {
      if (!overflows()) break;
      item.classList.add('az-nav-item-icon');
    }
  }

  protected routeOf(item: SiteNavItem): SiteRouteTarget | null {
    if (item.isIframe && item.id > 0) {
      return { path: '/pages/iframe', queryParams: { nav: String(item.id) } };
    }
    return item.isBlank ? null : resolveSiteRouteTarget(item.url, this.baseUrl(), this.bootstrap.codePageSlugs());
  }

  protected routeOfUrl(url: string): SiteRouteTarget | null {
    return resolveSiteRouteTarget(url, this.baseUrl(), this.bootstrap.codePageSlugs());
  }

  protected isExternal(url: string, isBlank: boolean): boolean {
    return isBlank || /^https?:\/\//i.test(url);
  }

  protected labelBreakParts(label: string): string[] {
    return label.split(/(?<=[a-z])(?=[A-Z])/);
  }

  protected toggleMega(id: number): void {
    this.mobileMenuOpen.set(false);
    this.accountOpen.set(false);
    this.openMegaId.update((curr) => (curr === id ? null : id));
  }

  protected onDocumentClick(event: Event): void {
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (this.openMegaId() !== null && !this.headerEl()?.nativeElement.contains(target)) {
      this.openMegaId.set(null);
    }
    if (this.accountOpen()) {
      const inBtn = this.accountBtnEl()?.nativeElement.contains(target) ?? false;
      const inMenu = this.accountMenuEl()?.nativeElement.contains(target) ?? false;
      if (!inBtn && !inMenu) {
        this.accountOpen.set(false);
      }
    }
    if (this.mobileMenuOpen()) {
      const inBurger = this.burgerBtnEl()?.nativeElement.contains(target) ?? false;
      const inMenu = this.mobileMenuEl()?.nativeElement.contains(target) ?? false;
      if (!inBurger && !inMenu) {
        this.mobileMenuOpen.set(false);
      }
    }
  }

  protected onEscape(): void {
    const restoreAccount = this.accountOpen();
    const restoreBurger = this.mobileMenuOpen();
    const megaId = this.openMegaId();
    if (!restoreAccount && !restoreBurger && megaId === null) return;
    this.closePanels();
    if (restoreAccount) {
      this.accountBtnEl()?.nativeElement.focus();
    } else if (restoreBurger) {
      this.burgerBtnEl()?.nativeElement.focus();
    } else if (megaId !== null) {
      this.navListEl()?.nativeElement.querySelector<HTMLElement>(`[data-mega-id="${megaId}"]`)?.focus();
    }
  }

  protected openSidebarPanel(): void {
    this.closePanels();
    this.openSidebar.emit();
  }

  protected submitCardSearch(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const q = input.value.trim();
    input.value = '';
    input.blur();
    this.closePanels();
    if (!this.features.isPageVisible('cards')) return;
    void this.router.navigate(['/pages/cards'], {
      queryParams: q ? { q } : {},
    });
  }

  protected toggleMobileMenu(): void {
    this.openMegaId.set(null);
    this.accountOpen.set(false);
    this.mobileMenuOpen.update((v) => !v);
  }

  protected toggleAccountMenu(): void {
    this.openMegaId.set(null);
    this.mobileMenuOpen.set(false);
    const opening = !this.accountOpen();
    if (opening) {
      const btn = this.accountBtnEl()?.nativeElement;
      const win = this.doc.defaultView;
      if (btn && win) {
        const rect = btn.getBoundingClientRect();
        const rightOffset = Math.max(16, Math.round(win.innerWidth - rect.right + rect.width / 2 - 18));
        this.accountCaretRight.set(`${rightOffset}px`);
      }
    }
    this.accountOpen.set(opening);
  }

  protected closeMobileMenu(): void {
    this.mobileMenuOpen.set(false);
    this.burgerBtnEl()?.nativeElement.focus();
  }

  protected closeAccountMenu(): void {
    this.accountOpen.set(false);
    this.accountBtnEl()?.nativeElement.focus();
  }

  protected closePanels(): void {
    this.openMegaId.set(null);
    this.mobileMenuOpen.set(false);
    this.accountOpen.set(false);
  }

  protected setTheme(next: string | undefined): void {
    if (next === 'dark' || next === 'light') this.theme.setTheme(next === 'dark');
  }

  protected setLang(next: string | undefined): void {
    void this.locale.selectLanguage(next);
  }

  protected signIn(): void {
    this.closePanels();
    this.auth.login();
  }

  protected signOut(): void {
    this.closePanels();
    void this.auth.logout().catch((err: unknown) => {
      console.error('Logout failed', err);
    });
  }
}
