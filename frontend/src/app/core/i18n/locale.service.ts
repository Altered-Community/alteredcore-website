import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Service, computed, inject } from '@angular/core';
import { loadTranslations } from '@angular/localize';
import { firstValueFrom } from 'rxjs';
import type { SiteLang, UiLang } from '../bootstrap/site-bootstrap.models';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import type { Locale } from '../models';

export const SITE_LANG_OPTIONS: { value: SiteLang; label: string }[] = [
  { value: 'en', label: 'EN' },
  { value: 'fr', label: 'FR' },
  { value: 'es', label: 'ES' },
  { value: 'it', label: 'IT' },
  { value: 'de', label: 'DE' },
];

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

/**
 * Loads English UI translations before Angular bootstraps so module-level `$localize` constants
 * evaluate in the active language.
 */
export async function setUiLocale(locale: UiLang): Promise<void> {
  currentUi = locale;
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

  readonly lang = computed<SiteLang>(() => this.bootstrap.lang());
  readonly uiLang = computed<UiLang>(() => this.bootstrap.uiLang());

  async switchLanguage(next: SiteLang): Promise<void> {
    if (next === this.lang()) return;
    const prevUi = this.uiLang();
    if (this.http) {
      await firstValueFrom(
        this.http.post(this.bootstrap.siteUrl('/api/v1/site/lang'), { lang: next }),
      );
    }
    const nextUi: UiLang = next === 'fr' ? 'fr' : 'en';
    if (nextUi !== prevUi) {
      // Reload so @angular/localize compiled templates + $localize module constants match the new UI locale.
      this.doc.defaultView?.location.reload();
      return;
    }
    setSiteLocale(next);
    await this.bootstrap.refresh();
  }

  async saveAccountPreference(langPref: string): Promise<void> {
    if (!this.http) return;
    const prevUi = this.uiLang();
    const res = await firstValueFrom(
      this.http.post<{ ok: boolean; langPref: string; lang: SiteLang; uiLang: UiLang }>(
        this.bootstrap.siteUrl('/api/v1/site/account'),
        { action: 'save_preferences', lang_pref: langPref },
      ),
    );
    if (res.uiLang !== prevUi) {
      this.doc.defaultView?.location.reload();
      return;
    }
    setSiteLocale(res.lang);
    await this.bootstrap.refresh();
  }
}
