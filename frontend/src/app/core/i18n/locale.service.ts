import { DOCUMENT } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Service, computed, inject, linkedSignal } from '@angular/core';
import { loadTranslations } from '@angular/localize';
import { firstValueFrom } from 'rxjs';
import type { SiteLang, UiLang } from '../bootstrap/site-bootstrap.models';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { normalizeSameOriginPath } from '../http/safe-url';

export type Locale = UiLang;

export const SITE_LANG_OPTIONS: { value: SiteLang; label: string }[] = [
  { value: 'en', label: 'EN' },
  { value: 'fr', label: 'FR' },
  { value: 'es', label: 'ES' },
  { value: 'it', label: 'IT' },
  { value: 'de', label: 'DE' },
];

const VALID_SITE_LANGS = new Set<string>(SITE_LANG_OPTIONS.map((o) => o.value));

function isSiteLang(value: string): value is SiteLang {
  return VALID_SITE_LANGS.has(value);
}

let currentUi: UiLang = 'fr';
let currentSite: SiteLang = 'fr';

export function uiLocale(): UiLang {
  return currentUi;
}

export function siteLocale(): SiteLang {
  return currentSite;
}

export function cardLocale(): Locale {
  return currentSite === 'fr' ? 'fr' : 'en';
}

export function setSiteLocale(locale: SiteLang): void {
  currentSite = locale;
}

function persistOfflineUiLang(locale: UiLang): void {
  try {
    globalThis.localStorage?.setItem('acUiLang', locale);
  } catch {
    // Storage unavailable (SSR, private mode, or tests).
  }
}

/**
 * Loads English UI translations before Angular bootstraps so module-level `$localize` constants
 * evaluate in the active language.
 */
export async function setUiLocale(locale: UiLang): Promise<void> {
  currentUi = locale;
  persistOfflineUiLang(locale);
  if (locale === 'en') {
    const { translations } = await import('../../../locale/messages.en.json');
    loadTranslations(translations);
  }
}

@Service()
export class LocaleService {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly doc = inject(DOCUMENT);
  private switching = false;

  readonly lang = computed<SiteLang>(() => this.bootstrap.lang());
  readonly uiLang = computed<UiLang>(() => this.bootstrap.uiLang());
  /** UI selection signal bound to header/footer segmented controls; rolls back cleanly on error or concurrent guard. */
  readonly selection = linkedSignal<SiteLang>(() => this.lang());

  async selectLanguage(next: string | undefined): Promise<boolean> {
    if (!next || !isSiteLang(next) || next === this.lang()) {
      this.selection.set(this.lang());
      return false;
    }
    this.selection.set(next);
    try {
      const changed = await this.switchLanguage(next);
      if (!changed) {
        this.selection.set(this.lang());
      }
      return changed;
    } catch {
      this.selection.set(this.lang());
      return false;
    }
  }

  async switchLanguage(next: SiteLang): Promise<boolean> {
    if (next === this.lang() || this.switching) return false;
    this.switching = true;
    try {
      if (this.http) {
        try {
          await this.postWithCsrfRetry('/api/v1/site/lang', { lang: next });
        } catch (err) {
          if (this.fallbackToLangQueryNavigation(next, err)) {
            return true;
          }
          throw err;
        }
      }
      this.commitLocaleAndReload(next);
      return true;
    } finally {
      this.switching = false;
    }
  }

  async saveAccountPreference(langPref: string): Promise<void> {
    if (!this.http) return;
    const prevLang = this.lang();
    const prevUi = this.uiLang();
    const res = await this.postWithCsrfRetry<{ ok: boolean; langPref: string; lang: SiteLang; uiLang: UiLang }>(
      '/api/v1/site/account',
      { action: 'save_preferences', lang_pref: langPref },
    );
    if (res.uiLang !== prevUi || res.lang !== prevLang) {
      this.commitLocaleAndReload(res.lang);
      return;
    }
    setSiteLocale(res.lang);
    await this.bootstrap.refresh();
  }

  private async postWithCsrfRetry<T = unknown>(path: string, body: unknown): Promise<T> {
    if (!this.http) return undefined as T;
    const url = this.bootstrap.siteUrl(path);
    try {
      return await firstValueFrom(this.http.post<T>(url, body));
    } catch (err) {
      // Refresh CSRF token once if the session token rotated since initial page load.
      if (err instanceof HttpErrorResponse && err.status === 403) {
        await this.bootstrap.refresh();
        return await firstValueFrom(this.http.post<T>(url, body));
      }
      throw err;
    }
  }

  private commitLocaleAndReload(lang: SiteLang): void {
    setSiteLocale(lang);
    persistOfflineUiLang(lang === 'fr' ? 'fr' : 'en');
    if (this.doc.documentElement) {
      this.doc.documentElement.lang = lang;
    }
    // Always reload cleanly (stripping any ?lang= param that would override the session)
    // so $localize templates, bootstrap payload, card/content API calls, and html[lang] all stay in sync.
    this.reloadWithoutLangParam();
  }

  private fallbackToLangQueryNavigation(lang: SiteLang, err: unknown): boolean {
    const win = this.doc.defaultView;
    const loc = win?.location;
    if (!loc || typeof loc.replace !== 'function') return false;
    // Stay on the current page when offline instead of navigating to the SW offline page.
    if (err instanceof HttpErrorResponse && err.status === 0 && win?.navigator?.onLine === false) {
      return false;
    }
    setSiteLocale(lang);
    persistOfflineUiLang(lang === 'fr' ? 'fr' : 'en');
    if (this.doc.documentElement) {
      this.doc.documentElement.lang = lang;
    }
    const params = new URLSearchParams(loc.search || '');
    params.set('lang', lang);
    const qs = params.toString();
    const nextUrl = normalizeSameOriginPath(loc.pathname, qs ? `?${qs}` : '', loc.hash ?? '');
    const currentUrl = normalizeSameOriginPath(loc.pathname, loc.search ?? '', loc.hash ?? '');
    if (nextUrl === currentUrl && typeof loc.reload === 'function') {
      loc.reload();
    } else {
      loc.replace(nextUrl);
    }
    return true;
  }

  private reloadWithoutLangParam(): void {
    const loc = this.doc.defaultView?.location;
    if (!loc) return;
    if (loc.search) {
      const params = new URLSearchParams(loc.search);
      if (params.has('lang')) {
        params.delete('lang');
        const qs = params.toString();
        const nextUrl = normalizeSameOriginPath(loc.pathname, qs ? `?${qs}` : '', loc.hash ?? '');
        loc.replace(nextUrl);
        return;
      }
    }
    loc.reload();
  }
}
