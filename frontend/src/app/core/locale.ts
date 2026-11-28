import type { SiteLang } from './bootstrap/site-bootstrap.models';
import { contentLocale as _contentLocale, setContentLocale as _setContentLocale } from './i18n/locale.service';
import type { Locale } from './models';

export function contentLocale(): Locale {
  const l = _contentLocale();
  return l === 'fr' ? 'fr' : 'en';
}

export function fullContentLocale(): SiteLang {
  return _contentLocale();
}

export function setContentLocale(locale: SiteLang): void {
  _setContentLocale(locale);
}
