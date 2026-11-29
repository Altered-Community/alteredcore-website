import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { setSiteLocale } from '../i18n/locale.service';
import type { SiteBootstrapPayload, SiteUser } from './site-bootstrap.models';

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
    lang: 'fr',
    uiLang: 'fr',
    user: null,
    csrf: '',
    auth: {
      provider: 'local',
      loginUrl: '/pages/login',
      logoutUrl: '/auth/local-logout',
      allowRegister: true,
    },
    services: {
      cards: 'https://cards.alteredcore.org',
      cdn: 'https://cdn.alteredcore.org',
      uniques: 'https://search.altered.re',
      decks: 'https://decks.alteredcore.org',
      ownership: '',
    },
    uniquesFrontierFormat: 'frontier',
    flags: {
      collectionMode: false,
      ownershipActive: false,
      showNewsletter: false,
      cardScanPages: [],
      hiddenFeatureSlugs: [],
      maintenanceEnabled: false,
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

let activePayload: SiteBootstrapPayload | null = null;

/** Hydrates the runtime configuration snapshot from `#ac-bootstrap` before Angular bootstraps. */
export function initRuntimeBootstrap(doc: Document | null = typeof document !== 'undefined' ? document : null): SiteBootstrapPayload {
  activePayload = readBootstrapPayload(doc);
  return activePayload;
}

/** Current runtime configuration snapshot for non-DI pure modules (`card-art`, `card-filters`, `search-url`, `deck-image`). */
export function runtimeConfig(): Readonly<SiteBootstrapPayload> {
  return (activePayload ??= readBootstrapPayload());
}

/** Overrides active runtime configuration in unit tests without mutating global `environment`. */
export function setRuntimeConfigForTests(patch: RuntimeConfigPatch): SiteBootstrapPayload {
  activePayload = mergeBootstrapPayload(patch, defaultBootstrapPayload());
  return activePayload;
}

export function resetRuntimeConfigForTests(): void {
  activePayload = null;
}

export function stripBaseUrl(url: string, baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return base && url.startsWith(base) ? url.slice(base.length) : url;
}

@Service()
export class SiteBootstrapService {
  private readonly doc = inject(DOCUMENT);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly state = signal<SiteBootstrapPayload>(activePayload ?? readBootstrapPayload(this.doc));

  readonly payload = this.state.asReadonly();
  readonly baseUrl = computed(() => this.state().baseUrl);
  readonly siteName = computed(() => this.state().siteName);
  readonly logoPath = computed(() => this.state().logoPath);
  readonly lang = computed(() => this.state().lang);
  readonly uiLang = computed(() => this.state().uiLang);
  readonly user = computed(() => this.state().user);
  readonly isAdmin = computed(() => !!this.state().user?.isAdmin);
  readonly csrf = computed(() => this.state().csrf);
  readonly auth = computed(() => this.state().auth);
  readonly services = computed(() => this.state().services);
  readonly uniquesFrontierFormat = computed(() => this.state().uniquesFrontierFormat);
  readonly flags = computed(() => this.state().flags);
  readonly nav = computed(() => this.state().nav);
  readonly sidebar = computed(() => this.state().sidebar);
  readonly userMenu = computed(() => this.state().userMenu);
  readonly footer = computed(() => this.state().footer);
  readonly cookieConsent = computed(() => this.state().cookieConsent);
  readonly flash = computed(() => this.state().flash);

  readonly cardsApiUrl = computed(() => this.state().services.cards.replace(/\/+$/, ''));
  readonly uniquesApiUrl = computed(() => this.state().services.uniques.replace(/\/+$/, ''));
  readonly decksApiUrl = computed(() => (this.state().services.decks ?? '').replace(/\/+$/, ''));
  readonly cdnUrl = computed(() => this.state().services.cdn.replace(/\/+$/, ''));
  readonly ownershipApiUrl = computed(() => (this.state().services.ownership ?? '').replace(/\/+$/, ''));

  /** Build a same-site URL prefixed with baseUrl. */
  siteUrl(path: string): string {
    const base = this.state().baseUrl.replace(/\/+$/, '');
    const clean = path.startsWith('/') ? path : `/${path}`;
    return `${base}${clean}`;
  }

  /** Build a `/api/rebuilder/*` feature URL prefixed with baseUrl. */
  rebuilderApiUrl(path: string): string {
    const clean = path.replace(/^\/+/, '');
    return this.siteUrl(`/api/rebuilder/${clean}`);
  }

  private static readonly FEATURE_ALIAS_GROUPS: readonly (readonly string[])[] = [
    ['ownership-history', 'history'],
    ['ownership-alt-arts', 'alt-arts'],
    ['equinox-deck-import', 'equinox-import'],
    ['deck-vote', 'vote'],
    ['boosters', 'ownership-boosters'],
    ['rebuilder', 'decks', 'deck', 'deckbuilder'],
  ];

  stripBaseUrl(url: string): string {
    return stripBaseUrl(url, this.state().baseUrl);
  }

  /** Whether a feature slug (or any of its aliases) is hidden for the current user. */
  isFeatureHidden(slug: string): boolean {
    if (this.isAdmin()) {
      return false;
    }
    const rawHidden = this.flags().hiddenFeatureSlugs;
    if (rawHidden.length === 0) {
      return false;
    }
    const hidden = new Set(rawHidden);
    if (hidden.has(slug)) {
      return true;
    }
    return SiteBootstrapService.FEATURE_ALIAS_GROUPS.some(
      (group) => group.includes(slug) && group.some((alias) => hidden.has(alias)),
    );
  }

  /** Update user + optional fresh CSRF token after login/logout/expiry. */
  setAuthState(user: SiteUser | null, csrf?: string): void {
    const nextCsrf = csrf ?? this.state().csrf;
    this.state.update((prev) => {
      const next = {
        ...prev,
        user,
        csrf: nextCsrf,
      };
      activePayload = next;
      return next;
    });
  }

  clearFlash(): void {
    this.state.update((prev) => {
      const next = { ...prev, flash: null };
      activePayload = next;
      return next;
    });
  }

  dismissCookieConsent(): void {
    this.state.update((prev) => {
      const next = {
        ...prev,
        cookieConsent: { ...prev.cookieConsent, needed: false },
      };
      activePayload = next;
      return next;
    });
  }

  async refresh(): Promise<void> {
    if (!this.http) return;
    try {
      const next = await firstValueFrom(
        this.http.get<RuntimeConfigPatch>(this.siteUrl('/api/v1/site/bootstrap')),
      );
      if (next && typeof next === 'object') {
        const merged = mergeBootstrapPayload(next);
        activePayload = merged;
        setSiteLocale(merged.lang);
        this.state.set(merged);
      }
    } catch {
      // Keep current bootstrap snapshot when offline or unreachable.
    }
  }
}
