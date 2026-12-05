import { cardLocale } from '../../../core/i18n/locale.service';
import { cardImageUrl } from '../../shared/domain/card-art';

/** Resolves a card thumbnail URL, preferring the localized CDN path for canonical `ALT_*` references. */
export function resolveHistoryCardThumbUrl(reference: string, imagePath?: string | null): string {
  if (/^ALT_/i.test(reference)) {
    return cardImageUrl(reference, cardLocale());
  }
  return imagePath || cardImageUrl(reference, cardLocale());
}

/** Resolves a safe booster thumbnail URL, rejecting relative traversal segments (`.` / `..`). */
export function resolveHistoryBoosterThumbUrl(
  imagePath: string | null | undefined,
  siteUrl: (path: string) => string,
): string | null {
  const raw = imagePath?.trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const file = raw.split('/').pop()?.trim() ?? '';
  if (!file || file === '.' || file === '..' || file.includes('..') || !/^[A-Za-z0-9._-]+$/.test(file)) {
    return null;
  }
  return siteUrl(`/features/ownership/assets/boosters/${file}`);
}
