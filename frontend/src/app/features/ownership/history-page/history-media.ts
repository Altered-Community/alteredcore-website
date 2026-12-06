import { cardLocale } from '../../../core/i18n/locale.service';
import { cardImageUrl } from '../../shared/domain/card-art';

const SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;
const SAFE_BOOSTER_FILE_RE = /^[A-Za-z0-9._-]+$/;

/** Resolves a card thumbnail URL, preferring the localized CDN path for canonical `ALT_*` references and rejecting unsafe/external `imagePath` values. */
export function resolveHistoryCardThumbUrl(reference: string, imagePath?: string | null): string {
  if (/^ALT_/i.test(reference)) {
    return cardImageUrl(reference, cardLocale());
  }
  const raw = imagePath?.trim() ?? '';
  if (raw && raw.startsWith('/') && !raw.startsWith('//') && !raw.includes('\\') && !raw.includes('..')) {
    return raw;
  }
  return cardImageUrl(reference, cardLocale());
}

/**
 * Resolves a safe local booster thumbnail URL aligned with `OwnershipApiService.mapBoosterImage()`:
 * rejects external/schemed URLs and traversal segments (`.` / `..`).
 */
export function resolveHistoryBoosterThumbUrl(
  imagePath: string | null | undefined,
  siteUrl: (path: string) => string,
): string | null {
  const raw = imagePath?.trim();
  if (!raw || SCHEME_RE.test(raw) || raw.startsWith('//') || raw.includes('\\')) return null;
  const clean = raw.split('?')[0]?.split('#')[0] ?? '';
  if (clean.split('/').some((seg) => seg === '..')) return null;
  const file = clean.split('/').pop()?.trim() ?? '';
  if (!file || file === '.' || file === '..' || file.includes('..') || !SAFE_BOOSTER_FILE_RE.test(file)) {
    return null;
  }
  return siteUrl(`/features/ownership/assets/boosters/${file}`);
}
