import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  extractPageSlug as extractFeaturePageSlug,
  isBootstrapSlugHidden,
  stripBaseUrlFromPath,
  type FeatureId,
} from '../features/feature-manifest';
import { sanitizeSafeBaseUrl } from '../http/safe-url';
import { DEFAULT_HOST_CONFIG, setHostConfig, type HostConfig } from '../host/host-config';
import { setSiteLocale } from '../i18n/locale-state';
import type { SiteBootstrapPayload, SiteFooterColumn, SiteNavItem, SiteUser, SiteUserMenuItem } from './site-bootstrap.models';

export interface RuntimeConfigPatch extends Partial<Omit<SiteBootstrapPayload, 'auth' | 'services' | 'flags' | 'footer' | 'cookieConsent'>> {
  auth?: Partial<SiteBootstrapPayload['auth']>;
  services?: Partial<SiteBootstrapPayload['services']>;
  flags?: Partial<SiteBootstrapPayload['flags']>;
  footer?: Partial<SiteBootstrapPayload['footer']>;
  cookieConsent?: Partial<SiteBootstrapPayload['cookieConsent']>;
}

function mergeBootstrapPayload(parsed: RuntimeConfigPatch, base: SiteBootstrapPayload = defaultBootstrapPayload()): SiteBootstrapPayload {
  return {
    ...base,
    ...parsed,
    auth: { ...base.auth, ...parsed.auth },
    services: { ...base.services, ...parsed.services },
    flags: { ...base.flags, ...parsed.flags },
    footer: { ...base.footer, ...parsed.footer },
    cookieConsent: { ...base.cookieConsent, ...parsed.cookieConsent },
  };
}

function defaultBootstrapPayload(): SiteBootstrapPayload {
  return {
    version: 2,
    baseUrl: '',
    siteName: 'AlteredCore',
    logoPath: '',
    logoWidth: null,
    logoHeight: null,
    lang: 'fr',
    uiLang: 'fr',
    user: null,
    csrf: '',
    auth: {
      provider: 'local',
      loginUrl: '/pages/login',
      logoutUrl: '/auth/local-logout',
      allowRegister: false,
    },
    services: {
      cards: 'https://cards.alteredcore.org',
      cdn: 'https://cdn.alteredcore.org',
      uniques: 'https://search.altered.re',
      decks: '',
      ownership: '',
    },
    uniquesFrontierFormat: 'frontier',
    flags: {
      isAdmin: false,
      collectionMode: false,
      ownershipActive: false,
      showNewsletter: false,
      cardScanPages: [],
      hiddenFeatureSlugs: [],
      disabledFeatures: [],
      disabledFeatureSlugs: [],
      codePageSlugs: [],
      maintenanceEnabled: false,
      maintenanceTitle: '',
      maintenanceText: '',
    },
    nav: [],
    sidebar: [],
    userMenu: [],
    footer: {
      columns: [
        { title: '', content: '', links: [] },
        { title: '', content: '', links: [] },
        { title: '', content: '', links: [] },
        { title: '', content: '', links: [] },
      ],
      rights: '',
    },
    cookieConsent: {
      needed: false,
      message: '',
    },
    flash: null,
  };
}

export function readBootstrapPayload(doc: Document | null = typeof document !== 'undefined' ? document : null): SiteBootstrapPayload {
  const el = doc?.getElementById('ac-bootstrap');
  if (!el?.textContent) return defaultBootstrapPayload();
  try {
    const parsed = JSON.parse(el.textContent) as RuntimeConfigPatch;
    return mergeBootstrapPayload(parsed);
  } catch {
    return defaultBootstrapPayload();
  }
}

/** What the deck builder and the cards read of the site's startup data. */
export function hostConfigOf(payload: SiteBootstrapPayload): HostConfig {
  const { services, flags } = payload;
  const url = (value: string | undefined) => (value ?? '').replace(/\/+$/, '');
  const sprite = `${sanitizeSafeBaseUrl(payload.baseUrl)}/design-system/icons/sprite.svg`;
  const active = (feature: FeatureId) => !(flags.disabledFeatures ?? []).includes(feature);
  return {
    baseUrl: payload.baseUrl,
    siteName: payload.siteName,
    csrf: payload.csrf,
    iconsUrl: payload.spriteVersion ? `${sprite}?v=${encodeURIComponent(payload.spriteVersion)}` : sprite,
    cardAssetsUrl: `${url(payload.baseUrl)}/assets/card-renderer`,
    uniquesFrontierFormat: payload.uniquesFrontierFormat,
    services: {
      cards: url(services.cards),
      cardApi: url(services.cardApi || services.cards),
      cdn: url(services.cdn),
      communityCdn: url(services.communityCdn || services.cdn),
      uniques: url(services.uniques),
      decks: url(services.decks),
      collection: flags.collectionMode ? url(services.collection) : '',
      ownership: url(services.ownership),
    },
    features: {
      siteApi: true,
      cards: active('cards'),
      ownership: active('ownership'),
      equinoxImport: active('equinox-import'),
      cardPage: isBootstrapSlugHidden(payload, 'card') ? null : 'route',
      altArtsPage: !isBootstrapSlugHidden(payload, 'ownership-alt-arts'),
      renderedCards: true,
    },
    scroller: null,
    localArt: null,
    guestCopy: null,
    deckUrl: null,
  };
}

let activePayload: SiteBootstrapPayload | null = null;

function activate(payload: SiteBootstrapPayload): SiteBootstrapPayload {
  activePayload = payload;
  setHostConfig(hostConfigOf(payload));
  return payload;
}

/** Hydrates the runtime configuration snapshot from `#ac-bootstrap` before Angular bootstraps. */
export function initRuntimeBootstrap(doc: Document | null = typeof document !== 'undefined' ? document : null): SiteBootstrapPayload {
  return activate(readBootstrapPayload(doc));
}

/** Current runtime configuration snapshot for the site's non-DI modules; the deck builder's read `hostConfig()`. */
export function runtimeConfig(): Readonly<SiteBootstrapPayload> {
  return (activePayload ??= readBootstrapPayload());
}

/** Overrides active runtime configuration in unit tests without mutating global `environment`. */
export function setRuntimeConfigForTests(patch: RuntimeConfigPatch): SiteBootstrapPayload {
  return activate(mergeBootstrapPayload(patch, defaultBootstrapPayload()));
}

export function resetRuntimeConfigForTests(): void {
  activePayload = null;
  setHostConfig(DEFAULT_HOST_CONFIG);
  setSiteLocale('fr');
}

export function stripBaseUrl(url: string, baseUrl: string): string {
  return stripBaseUrlFromPath(url, baseUrl);
}

/** Drop leading, trailing, and consecutive separators from a user-menu item list. */
export function pruneUserMenuSeparators(items: readonly SiteUserMenuItem[]): SiteUserMenuItem[] {
  const out: SiteUserMenuItem[] = [];
  for (const item of items) {
    if (item.type === 'separator' && (out.length === 0 || out[out.length - 1].type === 'separator')) {
      continue;
    }
    out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].type === 'separator') out.pop();
  return out;
}

/** Drop empty section headers and leading/trailing/consecutive separators after link filtering. */
export function pruneOrphanStructuralItems<T extends { isSectionHeader?: boolean; isSeparator?: boolean }>(items: readonly T[]): T[] {
  const pass1: T[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.isSectionHeader) {
      let hasContent = false;
      for (let j = i + 1; j < items.length; j++) {
        if (items[j].isSectionHeader || items[j].isSeparator) break;
        hasContent = true;
        break;
      }
      if (!hasContent) continue;
    }
    pass1.push(item);
  }
  const out: T[] = [];
  for (const item of pass1) {
    if (item.isSeparator && (out.length === 0 || out[out.length - 1].isSeparator)) continue;
    out.push(item);
  }
  while (out.length > 0 && out[out.length - 1].isSeparator) out.pop();
  return out;
}

/** Recursively remove nav items pointing to blocked features and prune emptied dropdowns/sections. */
export function filterNavItemsByUrl(items: readonly SiteNavItem[], isBlocked: (url: string) => boolean): SiteNavItem[] {
  const out: SiteNavItem[] = [];
  for (const item of items) {
    const hadChildren = !!item.children?.length;
    const children = hadChildren ? filterNavItemsByUrl(item.children!, isBlocked) : [];
    const structural = item.isSectionHeader || item.isSeparator || item.isSidebarToggle;
    const urlBlocked = !structural && isBlocked(item.url);

    let url = item.url;
    if (hadChildren) {
      if (children.length === 0) {
        if (urlBlocked || !url || url === '#') continue;
      } else if (urlBlocked) {
        url = '#';
      }
    } else if (urlBlocked) {
      continue;
    }

    const next: SiteNavItem = { ...item, url };
    if (children.length > 0) next.children = children;
    else delete next.children;
    out.push(next);
  }
  return pruneOrphanStructuralItems(out);
}

@Service()
export class SiteBootstrapService {
  private readonly doc = inject(DOCUMENT);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly state = signal<SiteBootstrapPayload>(activePayload ?? readBootstrapPayload(this.doc));
  private refreshSeq = 0;
  private inFlightRefresh: Promise<void> | null = null;

  constructor() {
    if (!activePayload) setHostConfig(hostConfigOf(this.state()));
  }

  readonly payload = this.state.asReadonly();
  readonly baseUrl = computed(() => this.state().baseUrl);
  readonly siteName = computed(() => this.state().siteName);
  readonly logoPath = computed(() => this.state().logoPath);
  readonly logoWidth = computed(() => this.state().logoWidth ?? null);
  readonly logoHeight = computed(() => this.state().logoHeight ?? null);
  readonly lang = computed(() => this.state().lang);
  readonly uiLang = computed(() => this.state().uiLang);
  readonly user = computed(() => this.state().user);
  readonly isAdmin = computed(() => Boolean(this.state().flags.isAdmin || this.state().user?.isAdmin));
  readonly maintenanceTitle = computed(() => this.state().flags.maintenanceTitle ?? '');
  readonly maintenanceText = computed(() => this.state().flags.maintenanceText ?? '');
  readonly codePageSlugs = computed(() => this.state().flags.codePageSlugs ?? []);
  readonly csrf = computed(() => this.state().csrf);
  readonly auth = computed(() => this.state().auth);
  readonly services = computed(() => this.state().services);
  readonly flags = computed(() => this.state().flags);
  readonly nav = computed(() => filterNavItemsByUrl(this.state().nav, (url) => this.isUrlHidden(url)));
  readonly sidebar = computed(() =>
    pruneOrphanStructuralItems(
      this.state().sidebar.filter((item) => item.isSectionHeader || item.isSeparator || !this.isUrlHidden(item.url)),
    ),
  );
  readonly userMenu = computed(() =>
    pruneUserMenuSeparators(
      this.state().userMenu.filter((item) => item.type !== 'link' || !this.isUrlHidden(item.url)),
    ),
  );
  readonly footer = computed(() => ({
    ...this.state().footer,
    columns: this.state().footer.columns.map((col) => ({
      ...col,
      links: col.links.filter((link) => !this.isUrlHidden(link.url)),
    })) as [SiteFooterColumn, SiteFooterColumn, SiteFooterColumn, SiteFooterColumn],
  }));
  readonly cookieConsent = computed(() => this.state().cookieConsent);
  readonly flash = computed(() => this.state().flash);

  readonly cdnUrl = computed(() => this.state().services.cdn.replace(/\/+$/, ''));
  readonly ownershipWebUrl = computed(() => this.state().ownershipWebUrl ?? '');

  /** Build a same-site URL prefixed with baseUrl. */
  siteUrl(path: string): string {
    const base = this.state().baseUrl.replace(/\/+$/, '');
    const clean = path.startsWith('/') ? path : `/${path}`;
    return `${base}${clean}`;
  }

  stripBaseUrl(url: string): string {
    return stripBaseUrl(url, this.state().baseUrl);
  }

  /** Whether a feature module is currently active site-wide. */
  isFeatureActive(featureId: string): boolean {
    const disabled = this.flags().disabledFeatures ?? [];
    return !disabled.includes(featureId);
  }

  /**
   * Whether a feature slug (or any of its manifest/server-expanded aliases) is unavailable.
   * Deactivated features are blocked for everyone; per-page hidden slugs remain previewable by admins.
   */
  isFeatureHidden(slug: string): boolean {
    return isBootstrapSlugHidden(this.state(), slug);
  }

  /** Whether a same-site URL points to a disabled feature or hidden feature page. */
  isUrlHidden(url: string): boolean {
    const origin = this.doc?.defaultView?.location?.origin;
    const slug = extractFeaturePageSlug(url, this.state().baseUrl, origin);
    return slug !== null && this.isFeatureHidden(slug);
  }

  /** Update user + optional fresh CSRF token after login/logout/expiry. */
  setAuthState(user: SiteUser | null, csrf?: string): void {
    this.refreshSeq++;
    this.inFlightRefresh = null;
    const nextCsrf = csrf ?? this.state().csrf;
    this.state.update((prev) => {
      const clearAdminFlag = user === null && Boolean(prev.user?.isAdmin);
      const next: SiteBootstrapPayload = {
        ...prev,
        user,
        csrf: nextCsrf,
        flags: clearAdminFlag ? { ...prev.flags, isAdmin: false } : prev.flags,
      };
      activate(next);
      return next;
    });
  }

  clearFlash(): void {
    this.state.update((prev) => {
      const next = { ...prev, flash: null };
      activate(next);
      return next;
    });
  }

  dismissCookieConsent(): void {
    this.state.update((prev) => {
      const next = {
        ...prev,
        cookieConsent: { ...prev.cookieConsent, needed: false },
      };
      activate(next);
      return next;
    });
  }

  refresh(): Promise<void> {
    if (!this.http) return Promise.resolve();
    if (this.inFlightRefresh) return this.inFlightRefresh;
    const seq = ++this.refreshSeq;
    const req = firstValueFrom(
      this.http.get<RuntimeConfigPatch>(this.siteUrl('/api/v1/site/bootstrap')),
    )
      .then((next) => {
        if (seq !== this.refreshSeq) return;
        if (next && typeof next === 'object') {
          const merged = mergeBootstrapPayload(next, this.state());
          activate(merged);
          setSiteLocale(merged.lang);
          this.state.set(merged);
        }
      })
      .catch(() => {
        // Keep current bootstrap snapshot when offline or unreachable.
      })
      .finally(() => {
        if (this.inFlightRefresh === req) this.inFlightRefresh = null;
      });
    this.inFlightRefresh = req;
    return req;
  }
}
