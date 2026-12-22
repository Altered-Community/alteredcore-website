export const CR_RELEASE_ENTITY_TYPES = [
  'cardFamily',
  'print',
  'uniquePrint',
  'printEffects',
  'effectFragment',
  'keyword',
  'reminder',
  'fragmentReminder',
  'effectDecomposition',
  'organization',
  'set',
  'artist',
  'loreStory',
  'ruling',
  'format',
  'banlist',
  'banlistGroup',
  'formatSeason',
  'uniqueAllowlist',
  'erratum',
] as const;

export type BadgeTone = 'green' | 'orange' | 'red' | 'blue' | 'neutral';

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function parseNum(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export function normalizeText(s: string | null | undefined): string {
  return (s ?? '').replace(/\r\n/g, '\n').trim();
}

export function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function cleanDict(dict: Readonly<Record<string, string>> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!dict) return out;
  for (const [k, v] of Object.entries(dict)) {
    const clean = normalizeText(v);
    if (clean) out[k] = clean;
  }
  return out;
}

/**
 * Computes normalized key-by-key diff between two locale dictionaries.
 * Removed keys are included with `''`. Returns `null` when nothing changed.
 */
export function diffLocaleMap(
  prev: Readonly<Record<string, string>> | null | undefined,
  next: Readonly<Record<string, string>> | null | undefined,
): Record<string, string> | null {
  const keys = new Set<string>([...Object.keys(prev ?? {}), ...Object.keys(next ?? {})]);
  const patch: Record<string, string> = {};
  let changed = false;
  for (const k of keys) {
    const a = normalizeText(prev?.[k]);
    const b = normalizeText(next?.[k]);
    if (a !== b) {
      patch[k] = b;
      changed = true;
    }
  }
  return changed ? patch : null;
}

export function safeHttpUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed || /[\s"'<>]/.test(trimmed)) return null;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f) return null;
  }
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.hostname ? trimmed : null;
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let value = bytes;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return i === 0 ? `${bytes} ${units[0]}` : `${value.toFixed(1)} ${units[i]}`;
}

export function formatDuration(from: string | null | undefined, to: string | null | undefined): string {
  if (!from || !to) return '';
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (Number.isNaN(start) || Number.isNaN(end)) return '';
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  if (seconds >= 60) {
    const mins = Math.floor(seconds / 60);
    const secs = String(seconds % 60).padStart(2, '0');
    return `${mins} min ${secs} s`;
  }
  return `${seconds} s`;
}

export function formatDate(
  iso: string | null | undefined,
  lang: 'en' | 'fr' = 'fr',
  opts: { withTime?: boolean } = {},
): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const withTime = opts.withTime !== false;
  const formatter = new Intl.DateTimeFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
  return formatter.format(new Date(ms));
}

export function statusBadgeTone(status: string | null | undefined): BadgeTone {
  switch (status) {
    case 'Published':
      return 'green';
    case 'Failed':
      return 'red';
    case 'Queued':
      return 'orange';
    case 'Publishing':
    case 'Building':
      return 'blue';
    default:
      return 'neutral';
  }
}

export function statusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'Published':
      return $localize`:@@status.published:Publiée`;
    case 'Failed':
      return $localize`:@@status.failed:Échec`;
    case 'Queued':
      return $localize`:@@status.queued:En file`;
    case 'Publishing':
      return $localize`:@@status.publishing:Publication…`;
    case 'Building':
      return $localize`:@@status.building:Construction…`;
    default:
      return status ?? '';
  }
}

export function publicationBadge(
  pub: { published?: boolean; publishedAt?: string | null; upToDate?: boolean } | null | undefined,
): { tone: 'green' | 'orange' | 'neutral'; label: string } {
  const isPublished = pub?.published === true || !!pub?.publishedAt;
  if (!isPublished) {
    return {
      tone: 'neutral',
      label: $localize`:@@formats.pubNever:Jamais publiés`,
    };
  }
  if (pub?.upToDate === false) {
    return {
      tone: 'orange',
      label: $localize`:@@formats.pubPending:Modifications non publiées`,
    };
  }
  return {
    tone: 'green',
    label: $localize`:@@formats.pubUpToDate:À jour`,
  };
}

export function fullIndexConfirmOptions(
  releaseVersion: number | string | null | undefined,
): { title: string; message: string; confirmLabel: string } {
  const version = releaseVersion !== null && releaseVersion !== undefined ? String(releaseVersion).trim() : '';
  return {
    title: $localize`:@@index.confirmFullTitle:Lancer une reconstruction complète ?`,
    message: version
      ? $localize`:@@index.confirmFullTextVersion:La reconstruction complète depuis la release v${version}:version: réindexe aussi toutes les Uniques et peut prendre plusieurs minutes.`
      : $localize`:@@index.confirmFullText:La reconstruction complète réindexe aussi toutes les Uniques et peut prendre plusieurs minutes.`,
    confirmLabel: $localize`:@@index.buildFull:Reconstruction complète`,
  };
}

export function releaseConfirmTexts(pending: number, staleCount: number, next: number): { visuals: string; skip: string } {
  if (pending === 0 && staleCount > 0) {
    return {
      visuals: $localize`:@@releases.confirmVisualsOnly:Aucune modification de données en attente : ${staleCount}:stale: visuel(s) communautaire(s) seront régénérés (5 langues) et les nouvelles images exportées dans CardsData (tag v${next}:next:), puis une reconstruction complète de l'index de recherche (Uniques incluses, plusieurs minutes) sera lancée automatiquement. C'est définitif.`,
      skip: $localize`:@@releases.confirmStaleSkip:Aucune modification de données en attente et les ${staleCount}:stale: visuel(s) à régénérer sont conservés tels quels (ils restent signalés) : la release v${next}:next: est taguée dans CardsData sans nouvelle modification, puis l'index complet (Uniques incluses) sera reconstruit automatiquement. C'est définitif.`,
    };
  }
  return {
    visuals: $localize`:@@releases.confirmVisuals:${staleCount}:stale: visuel(s) communautaire(s) seront régénérés (5 langues), les ${pending}:pending: modifications en attente seront exportées dans CardsData (tag v${next}:next:), puis une reconstruction complète de l'index de recherche (Uniques incluses, plusieurs minutes) sera lancée automatiquement. C'est définitif.`,
    skip: $localize`:@@releases.confirmDefault:Les ${pending}:pending: modifications en attente seront exportées dans le dépôt CardsData (tag v${next}:next:), puis une reconstruction complète de l'index de recherche (Uniques incluses, plusieurs minutes) sera lancée automatiquement. C'est définitif : une correction ultérieure demandera une nouvelle release.`,
  };
}
