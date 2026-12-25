import type { SiteLang, UiLang } from '../i18n/locale-state';

export type { SiteLang, UiLang };

export interface SiteUser {
  id: number;
  username: string;
  email: string | null;
  sub: string | null;
  isAdmin: boolean;
}

export interface SiteNavItem {
  id: number;
  label: string;
  description?: string;
  url: string;
  icon: string;
  hideLabel: boolean;
  isBlank: boolean;
  isIframe: boolean;
  isFullwidth: boolean;
  isSidebarToggle: boolean;
  isSectionHeader: boolean;
  isSeparator: boolean;
  children?: SiteNavItem[];
}

export interface SiteSidebarItem {
  id: number;
  label: string;
  url: string;
  icon: string;
  isBlank: boolean;
  isSectionHeader: boolean;
  isSeparator: boolean;
}

export interface SiteUserMenuItem {
  type: 'system' | 'link' | 'separator';
  systemKey?: string | null;
  label: string;
  url: string;
  icon: string;
  adminOnly?: boolean;
}

export interface SiteFooterLink {
  id: number;
  column: 1 | 2 | 3 | 4;
  label: string;
  url: string;
  icon: string;
}

export interface SiteFooterColumn {
  title: string;
  content: string;
  links: SiteFooterLink[];
}

export interface SiteFlash {
  type: 'success' | 'error' | 'info' | 'warning';
  msg: string;
}

export interface SiteBootstrapPayload {
  version: number;
  baseUrl: string;
  siteName: string;
  logoPath: string;
  logoWidth?: number | null;
  logoHeight?: number | null;
  spriteVersion?: string;
  lang: SiteLang;
  uiLang: UiLang;
  user: SiteUser | null;
  csrf: string;
  auth: {
    provider: 'local' | 'keycloak';
    loginUrl: string;
    logoutUrl: string;
    allowRegister: boolean;
    keycloakOrigin?: string;
  };
  services: {
    cards: string;
    cardApi?: string;
    cdn: string;
    communityCdn?: string;
    uniques: string;
    decks?: string;
    collection?: string;
    ownership?: string;
  };
  uniquesFrontierFormat: string;
  ownershipWebUrl?: string;
  flags: {
    isAdmin?: boolean;
    collectionMode: boolean;
    ownershipActive: boolean;
    showNewsletter: boolean;
    cardScanPages: string[];
    cardScanApiUrl?: string;
    hiddenFeatureSlugs: string[];
    disabledFeatures?: string[];
    disabledFeatureSlugs?: string[];
    codePageSlugs?: string[];
    maintenanceEnabled: boolean;
    maintenanceTitle?: string;
    maintenanceText?: string;
  };
  nav: SiteNavItem[];
  sidebar: SiteSidebarItem[];
  userMenu: SiteUserMenuItem[];
  footer: {
    columns: [SiteFooterColumn, SiteFooterColumn, SiteFooterColumn, SiteFooterColumn];
    rights: string;
  };
  cookieConsent: {
    needed: boolean;
    message: string;
  };
  flash: SiteFlash | null;
}
