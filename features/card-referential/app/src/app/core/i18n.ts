import { loadTranslations } from '@angular/localize';

export type UiLocale = 'en' | 'fr';

let current: UiLocale = 'fr';

export function uiLocale(): UiLocale {
  return current;
}

export async function setUiLocale(locale: UiLocale): Promise<void> {
  current = locale;
  if (locale === 'en') {
    const { translations } = await import('../../locale/messages.en.json');
    loadTranslations(translations);
  }
}
