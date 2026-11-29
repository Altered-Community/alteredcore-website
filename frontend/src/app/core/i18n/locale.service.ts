import { DOCUMENT } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Service, computed, inject } from '@angular/core';
import { loadTranslations } from '@angular/localize';
import { firstValueFrom } from 'rxjs';
import type { SiteLang, UiLang } from '../bootstrap/site-bootstrap.models';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

let currentUi: UiLang = 'fr';
let currentContent: SiteLang = 'fr';

export function uiLocale(): UiLang {
  return currentUi;
}

export function contentLocale(): SiteLang {
  return currentContent;
}

export function setContentLocale(locale: SiteLang): void {
  currentContent = locale;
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
    if (this.http) {
      await firstValueFrom(
        this.http.post(this.bootstrap.siteUrl('/api/v1/site/lang'), { lang: next }),
      );
    }
    // Reload so @angular/localize compiled templates + $localize module constants match the new UI locale.
    this.doc.defaultView?.location.reload();
  }
}
