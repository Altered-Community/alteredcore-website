import { formatByteSize, formatDateTime } from '../../core/admin-format';

export { safeHttpUrl } from '@ac/core/http/safe-url';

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

export function inputValue(event: Event): string {
  const target = event.target;
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return target.value;
  }
  return '';
}

export function selectValue(event: Event): string {
  return event.target instanceof HTMLSelectElement ? event.target.value : '';
}

export function checkboxChecked(event: Event): boolean {
  return event.target instanceof HTMLInputElement ? event.target.checked : false;
}

export function detailsOpen(event: Event): boolean {
  return event.target instanceof HTMLDetailsElement ? event.target.open : false;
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

export function formatBytes(bytes: number | null | undefined): string {
  return formatByteSize(bytes, 'en');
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
  return formatDateTime(iso, lang, opts);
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
      return $localize`:@@cardref.status.published:Publiée`;
    case 'Failed':
      return $localize`:@@cardref.status.failed:Échec`;
    case 'Queued':
      return $localize`:@@cardref.status.queued:En file`;
    case 'Publishing':
      return $localize`:@@cardref.status.publishing:Publication…`;
    case 'Building':
      return $localize`:@@cardref.status.building:Construction…`;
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
      label: $localize`:@@cardref.formats.pubNever:Jamais publiés`,
    };
  }
  if (pub?.upToDate === false) {
    return {
      tone: 'orange',
      label: $localize`:@@cardref.formats.pubPending:Modifications non publiées`,
    };
  }
  return {
    tone: 'green',
    label: $localize`:@@cardref.formats.pubUpToDate:À jour`,
  };
}

export function fullIndexConfirmOptions(
  releaseVersion: number | string | null | undefined,
): { title: string; message: string; confirmLabel: string } {
  const version = releaseVersion !== null && releaseVersion !== undefined ? String(releaseVersion).trim() : '';
  return {
    title: $localize`:@@cardref.index.confirmFullTitle:Lancer une reconstruction complète ?`,
    message: version
      ? $localize`:@@cardref.index.confirmFullTextVersion:La reconstruction complète depuis la release v${version}:version: réindexe aussi les ~5,45 M d'Uniques et peut prendre plusieurs minutes. Elle n'est nécessaire qu'en cas d'ajout/suppression d'Uniques, de changement de stats/faction/set/famille ou de liste des fragments d'effets (idGd) d'une Unique.`
      : $localize`:@@cardref.index.confirmFullText:La reconstruction complète réindexe aussi les ~5,45 M d'Uniques et peut prendre plusieurs minutes. Elle n'est nécessaire qu'en cas d'ajout/suppression d'Uniques, de changement de stats/faction/set/famille ou de liste des fragments d'effets (idGd) d'une Unique.`,
    confirmLabel: $localize`:@@cardref.index.buildFull:Reconstruction complète`,
  };
}

export function releaseConfirmTexts(pending: number, staleCount: number, next: number): { visuals: string; skip: string } {
  if (pending === 0 && staleCount > 0) {
    return {
      visuals: $localize`:@@cardref.releases.confirmVisualsOnly:Aucune modification de données en attente : ${staleCount}:stale: visuel(s) communautaire(s) seront régénérés (5 langues) et les nouvelles images exportées dans CardsData (tag v${next}:next:), puis une mise à jour rapide de l'index de recherche (quelques secondes) sera lancée automatiquement. La reconstruction complète (Uniques) reste manuelle si nécessaire. C'est définitif.`,
      skip: $localize`:@@cardref.releases.confirmStaleSkip:Aucune modification de données en attente et les ${staleCount}:stale: visuel(s) à régénérer sont conservés tels quels (ils restent signalés) : la release v${next}:next: est taguée dans CardsData sans nouvelle modification, puis une mise à jour rapide de l'index de recherche (quelques secondes) sera lancée automatiquement. La reconstruction complète (Uniques) reste manuelle si nécessaire. C'est définitif.`,
    };
  }
  return {
    visuals: $localize`:@@cardref.releases.confirmVisuals:${staleCount}:stale: visuel(s) communautaire(s) seront régénérés (5 langues), les ${pending}:pending: modifications en attente seront exportées dans CardsData (tag v${next}:next:), puis une mise à jour rapide de l'index de recherche (quelques secondes) sera lancée automatiquement. La reconstruction complète (Uniques) reste manuelle si nécessaire. C'est définitif.`,
    skip: $localize`:@@cardref.releases.confirmDefault:Les ${pending}:pending: modifications en attente seront exportées dans le dépôt CardsData (tag v${next}:next:), puis une mise à jour rapide de l'index de recherche (quelques secondes) sera lancée automatiquement. La reconstruction complète (Uniques) reste manuelle si nécessaire. C'est définitif : une correction ultérieure demandera une nouvelle release.`,
  };
}
