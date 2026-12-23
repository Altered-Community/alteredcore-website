export type SiteLang = 'en' | 'fr' | 'es' | 'it' | 'de';
export type UiLang = 'en' | 'fr';

export type Locale = UiLang;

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

export function setCurrentUiLocale(locale: UiLang): void {
  currentUi = locale;
}
