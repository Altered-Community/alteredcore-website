import { type Locale, uiLocale } from '../../../core/i18n/locale-state';

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function intlTag(lang: Locale): string {
  return lang === 'fr' ? 'fr-FR' : 'en-GB';
}

/** Formats an ISO date (`YYYY-MM-DD`) or timestamp using the active UI locale. Returns `'—'` when empty. */
export function formatShortDate(raw: string | null | undefined, lang: Locale = uiLocale()): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  if (!trimmed) return '—';

  const dateOnly = DATE_ONLY_RE.exec(trimmed);
  let date: Date;
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    date = new Date(Date.UTC(y, m - 1, d));
    if (Number.isNaN(date.getTime())) return trimmed;
    return new Intl.DateTimeFormat(intlTag(lang), {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'UTC',
    }).format(date);
  }

  const ms = Date.parse(trimmed);
  if (Number.isNaN(ms)) return trimmed;
  return new Intl.DateTimeFormat(intlTag(lang), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(ms));
}

/** Formats an ISO timestamp with optional time component using the active UI locale. Returns `''` when empty/invalid. */
export function formatDateTime(
  iso: string | null | undefined,
  lang: Locale = uiLocale(),
  opts: { withTime?: boolean } = {},
): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const withTime = opts.withTime !== false;
  return new Intl.DateTimeFormat(intlTag(lang), {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(new Date(ms));
}

/** Formats a byte count using locale-appropriate units (`o`/`Ko`/`Mo`/`Go` in French, `B`/`KB`/`MB`/`GB` otherwise). */
export function formatByteSize(bytes: number | null | undefined, lang: Locale = uiLocale()): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  const units = lang === 'fr' ? ['o', 'Ko', 'Mo', 'Go'] : ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let value = bytes;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return i === 0 ? `${bytes} ${units[0]}` : `${value.toFixed(1)} ${units[i]}`;
}

/** Converts a label into an ASCII kebab-case slug. */
export function slugify(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Returns the UTF-8 encoded byte length of `value`. */
export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}
