import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, output, signal, viewChild } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import type { SiteLang, SiteNavItem } from '../../core/bootstrap/site-bootstrap.models';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import { LocaleService } from '../../core/i18n/locale.service';
import { ThemeService } from '../../core/theme/theme.service';
import { AcButton, AcIcon, AcIconButton, AcSegmented, type AcSegment } from '../../ui';
import { resolveSiteRoute } from '../site-route';

interface NavColumn {
  title: string;
  items: SiteNavItem[];
}

const LANG_OPTIONS: AcSegment<SiteLang>[] = [
  { value: 'en', label: 'EN' },
  { value: 'fr', label: 'FR' },
  { value: 'es', label: 'ES' },
  { value: 'it', label: 'IT' },
  { value: 'de', label: 'DE' },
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
  imports: [RouterLink, RouterLinkActive, AcButton, AcIcon, AcIconButton, AcSegmented],
  host: {
    '(document:keydown.escape)': 'closePanels()',
    '(document:click)': 'onDocumentClick($event)',
  },
  templateUrl: './site-header.html',
  styleUrl: './site-header.scss',
})
export class AcSiteHeader {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly auth = inject(AuthService);
  private readonly theme = inject(ThemeService);
  private readonly locale = inject(LocaleService);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);
  private readonly headerEl = viewChild<ElementRef<HTMLElement>>('header');

  readonly openSidebar = output<void>();

  protected readonly mobileMenuOpen = signal(false);
  protected readonly accountOpen = signal(false);
  protected readonly openMegaId = signal<number | null>(null);
  protected readonly openMegaItem = computed(
    () => this.navItems().find((n) => n.id === this.openMegaId() && n.children?.length) ?? null,
  );

  protected readonly siteName = this.bootstrap.siteName;
  protected readonly logoPath = this.bootstrap.logoPath;
  protected readonly baseUrl = this.bootstrap.baseUrl;
  protected readonly user = this.auth.user;
  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly isAdmin = this.auth.isAdmin;
  protected readonly userMenu = this.bootstrap.userMenu;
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
  protected readonly lang = this.locale.lang;
  protected readonly langOptions = LANG_OPTIONS;

  protected readonly labels = {
    account: $localize`:@@shell.header.account:Compte et réglages`,
    accountBtn: $localize`:@@shell.header.accountBtn:Compte`,
    menu: $localize`:@@shell.header.menu:Menu`,
    closeMenu: $localize`:@@shell.header.closeMenu:Fermer le menu`,
    theme: $localize`:@@shell.theme.label:Thème`,
    language: $localize`:@@shell.lang.label:Langue`,
    myAccount: $localize`:@@shell.header.myAccount:Mon compte`,
    admin: 'Admin',
  };

  constructor() {
    afterNextRender(() => {
      const el = this.headerEl()?.nativeElement;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const sync = () => {
        const h = Math.round(el.getBoundingClientRect().height);
        this.doc.documentElement.style.setProperty('--ac-header-height', `${h}px`);
      };
      sync();
      const observer = new ResizeObserver(sync);
      observer.observe(el);
      this.destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected routeOf(item: SiteNavItem): string | null {
    return item.isBlank ? null : resolveSiteRoute(item.url, this.baseUrl());
  }

  protected routeOfUrl(url: string): string | null {
    return resolveSiteRoute(url, this.baseUrl());
  }

  protected columnsOf(item: SiteNavItem): NavColumn[] {
    return splitColumns(item.children);
  }

  protected isExternal(url: string, isBlank: boolean): boolean {
    return isBlank || /^https?:\/\//i.test(url);
  }

  protected toggleMega(id: number): void {
    this.mobileMenuOpen.set(false);
    this.accountOpen.set(false);
    this.openMegaId.update((curr) => (curr === id ? null : id));
  }

  protected onDocumentClick(event: Event): void {
    if (this.openMegaId() === null) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (!this.headerEl()?.nativeElement.contains(target)) {
      this.openMegaId.set(null);
    }
  }

  protected toggleMobileMenu(): void {
    this.openMegaId.set(null);
    this.accountOpen.set(false);
    this.mobileMenuOpen.update((v) => !v);
  }

  protected toggleAccountMenu(): void {
    this.openMegaId.set(null);
    this.mobileMenuOpen.set(false);
    this.accountOpen.update((v) => !v);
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
    if (next) void this.locale.switchLanguage(next as SiteLang);
  }

  protected signIn(): void {
    this.closePanels();
    this.auth.login();
  }

  protected signOut(): void {
    this.closePanels();
    void this.auth.logout();
  }

  protected navigateAndClose(route: string): void {
    this.closePanels();
    void this.router.navigateByUrl(route);
  }
}
