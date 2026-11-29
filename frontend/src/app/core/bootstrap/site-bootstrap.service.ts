import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Service, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment';
import { setContentLocale } from '../locale';
import type { SiteBootstrapPayload, SiteUser } from './site-bootstrap.models';

function mergeBootstrapPayload(parsed: Partial<SiteBootstrapPayload>): SiteBootstrapPayload {
  const fallback = defaultBootstrapPayload();
  return {
    ...fallback,
    ...parsed,
    auth: { ...fallback.auth, ...parsed.auth },
    services: { ...fallback.services, ...parsed.services },
    flags: { ...fallback.flags, ...parsed.flags },
    footer: { ...fallback.footer, ...parsed.footer },
    cookieConsent: { ...fallback.cookieConsent, ...parsed.cookieConsent },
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
    const parsed = JSON.parse(el.textContent) as Partial<SiteBootstrapPayload>;
    return mergeBootstrapPayload(parsed);
  } catch {
    return defaultBootstrapPayload();
  }
}

@Service()
export class SiteBootstrapService {
  private readonly doc = inject(DOCUMENT);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly state = signal<SiteBootstrapPayload>(readBootstrapPayload(this.doc));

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

  /** Build a same-site URL prefixed with baseUrl. */
  siteUrl(path: string): string {
    const base = this.state().baseUrl.replace(/\/+$/, '');
    const clean = path.startsWith('/') ? path : `/${path}`;
    return `${base}${clean}`;
  }

  /** Update user + optional fresh CSRF token after login/logout/expiry. */
  setAuthState(user: SiteUser | null, csrf?: string): void {
    const nextCsrf = csrf ?? this.state().csrf;
    (environment as { siteCsrf: string }).siteCsrf = nextCsrf;
    this.state.update((prev) => ({
      ...prev,
      user,
      csrf: nextCsrf,
    }));
  }

  clearFlash(): void {
    this.state.update((prev) => ({ ...prev, flash: null }));
  }

  dismissCookieConsent(): void {
    this.state.update((prev) => ({
      ...prev,
      cookieConsent: { ...prev.cookieConsent, needed: false },
    }));
  }

  async refresh(): Promise<void> {
    if (!this.http) return;
    try {
      const next = await firstValueFrom(
        this.http.get<Partial<SiteBootstrapPayload>>(this.siteUrl('/api/v1/site/bootstrap')),
      );
      if (next && typeof next === 'object') {
        const merged = mergeBootstrapPayload(next);
        (environment as { siteCsrf: string }).siteCsrf = merged.csrf;
        setContentLocale(merged.lang);
        this.state.set(merged);
      }
    } catch {
      // Keep current bootstrap snapshot when offline or unreachable.
    }
  }
}
