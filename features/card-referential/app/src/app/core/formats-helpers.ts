import type {
  AllowlistEntry,
  BanlistView,
  DeckApiNotifyResult,
  FormatEntry,
  FormatsDocument,
  FormatsPublishResult,
  SeasonActivateResult,
} from './models';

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

export function buildBanlists(doc: FormatsDocument): BanlistView[] {
  const formats = (doc.formats ?? []).filter((f) => !!f.code);
  const labels = new Map<string, string>();
  for (const f of formats) {
    labels.set(f.code, f.label || f.code);
  }

  const out: BanlistView[] = [];
  for (const g of doc.banlistGroups ?? []) {
    if (!g.code) continue;
    out.push({
      key: `group:${g.code}`,
      tab: `group:${g.code}`,
      route: `/api/admin/banlist-groups/${encodeURIComponent(g.code)}/banlist`,
      season: null,
      group: g.code,
      label: g.label || g.code,
      formatLabel: null,
      members: (g.formats ?? []).map((m) => labels.get(m) ?? m),
      banned: [...(g.banned ?? [])],
      suspended: [...(g.suspended ?? [])],
      kinds: ['Banned', 'Suspended'],
      allowBanned: false,
      allowSuspended: false,
    });
  }

  for (const f of formats) {
    const allowBanned = !!f.allowBanned;
    const allowSuspended = !!f.allowSuspended;
    const kinds: ('Banned' | 'Suspended')[] = [];
    if (!allowBanned) kinds.push('Banned');
    if (!allowSuspended) kinds.push('Suspended');
    if (kinds.length === 0) continue;

    const label = labels.get(f.code) ?? f.code;
    const base = {
      tab: f.code,
      route: `/api/admin/formats/${encodeURIComponent(f.code)}/banlist`,
      formatLabel: label,
      group: f.banlistGroup ?? null,
      members: [] as string[],
      kinds,
      allowBanned,
      allowSuspended,
    };

    out.push({
      key: f.code,
      season: null,
      label,
      banned: [...(f.banned ?? [])],
      suspended: [...(f.suspended ?? [])],
      ...base,
    });

    for (const s of f.seasons ?? []) {
      if (!s.code) continue;
      out.push({
        key: `${f.code}:${s.code}`,
        season: s.code,
        label: s.label || s.code,
        banned: [...(s.banned ?? [])],
        suspended: [...(s.suspended ?? [])],
        ...base,
      });
    }
  }

  return out;
}

export function banlistGroupLabel(lists: readonly BanlistView[], code: string | null): string {
  if (!code) return '';
  return lists.find((l) => l.key === `group:${code}`)?.label ?? code;
}

export function parseBanEntries(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.trim().toUpperCase().split(/[\s,;]+/)) {
    if (!part || seen.has(part)) continue;
    seen.add(part);
    out.push(part);
  }
  return out;
}

export function banEntryKind(entry: string): 'unique' | 'print' | 'familyRarity' | 'family' {
  if (entry.startsWith('ALT_') || entry.startsWith('FAN_')) {
    return /_U_\d+$/.test(entry) ? 'unique' : 'print';
  }
  return /^[A-Z]{2}_\d+_[A-Z0-9]+$/.test(entry) ? 'familyRarity' : 'family';
}

export function unpublishedPools(formats: readonly FormatEntry[], allowlists: readonly AllowlistEntry[]): string[] {
  const published = new Map<string, boolean>();
  for (const a of allowlists) {
    published.set(a.id, a.publishedVersion != null);
  }
  const out: string[] = [];
  for (const f of formats) {
    for (const s of f.seasons ?? []) {
      const id = s.allowlistId ?? '';
      if (id && published.has(id) && !published.get(id)) {
        out.push(`${id} (${f.code} ${s.code})`);
      }
    }
  }
  return out;
}

export interface SeasonOption {
  code: string;
  label: string;
  pool: string;
  published: boolean;
  current: boolean;
}

export function seasonOptions(format: FormatEntry, allowlists: readonly AllowlistEntry[]): SeasonOption[] {
  const published = new Map<string, boolean>();
  for (const a of allowlists) {
    published.set(a.id, a.publishedVersion != null);
  }
  const current = format.currentSeason ?? '';
  return (format.seasons ?? []).map((s) => {
    const pool = s.allowlistId ?? '';
    return {
      code: s.code,
      label: s.label || s.code,
      pool,
      published: !!pool && !!published.get(pool),
      current: s.code === current,
    };
  });
}

function formatDeckApiFailure(deckApi: DeckApiNotifyResult | undefined): string {
  const raw = (deckApi?.message ?? '').trim();
  const clipped = raw.length > 300 ? `${raw.slice(0, 299)}…` : raw;
  const why = clipped.replace(/\.+$/, '');
  const status = deckApi?.status ?? 0;
  return status > 0 ? `HTTP ${status}${why ? ` — ${why}` : ''}` : why;
}

export function formatsPublishOutcome(data: FormatsPublishResult): { tone: 'neutral' | 'success' | 'warning'; text: string } {
  const version = data.version ?? 0;
  if (!data.changed) {
    return {
      tone: 'neutral',
      text: $localize`:@@formats.unchanged:Aucun changement depuis la version ${version}:version: : rien n'a été écrit, DeckApi n'a pas été prévenue.`,
    };
  }
  const deckApi = data.deckApi;
  const status = deckApi?.status ?? 0;
  if (deckApi?.sent && status >= 200 && status < 300) {
    return {
      tone: 'success',
      text: $localize`:@@formats.publishedReloaded:Formats publiés (version ${version}:version:) : DeckApi les a rechargés.`,
    };
  }
  const why = formatDeckApiFailure(deckApi);
  return {
    tone: 'warning',
    text: $localize`:@@formats.publishedNotReloaded:Formats publiés (version ${version}:version:), mais DeckApi ne les a pas rechargés : ${why}:why:. Elle relira le fichier au prochain redémarrage si son Formats:ConfigUrl est défini.`,
  };
}

export function seasonActivationOutcome(data: SeasonActivateResult): { tone: 'success' | 'warning'; text: string } {
  const season = data.season ?? '';
  const pool = data.allowlistId ?? '';
  const deckApi = data.deckApi;
  const status = deckApi?.status ?? 0;
  if (deckApi?.sent && status >= 200 && status < 300) {
    return {
      tone: 'success',
      text: $localize`:@@formats.seasonActivated:Saison ${season}:season: active (pool ${pool}:pool:) : DeckApi a basculé.`,
    };
  }
  const why = formatDeckApiFailure(deckApi);
  return {
    tone: 'warning',
    text: $localize`:@@formats.seasonActivatedNotDeckApi:Saison ${season}:season: active (pool ${pool}:pool:), mais DeckApi n'a pas basculé : ${why}:why:.`,
  };
}

export function releaseConfirmTexts(pending: number, staleCount: number, next: number): { visuals: string; skip: string } {
  if (pending === 0 && staleCount > 0) {
    return {
      visuals: $localize`:@@releases.confirmVisualsOnly:Aucune modification de données en attente : ${staleCount}:stale: visuel(s) communautaire(s) seront régénérés (5 langues) et les nouvelles images exportées dans CardsData (tag v${next}:next:), puis l'index de recherche sera mis à jour automatiquement. C'est définitif.`,
      skip: $localize`:@@releases.confirmStaleSkip:Aucune modification de données en attente et les ${staleCount}:stale: visuel(s) à régénérer sont conservés tels quels (ils restent signalés) : la release v${next}:next: est taguée dans CardsData sans nouvelle modification. C'est définitif.`,
    };
  }
  return {
    visuals: $localize`:@@releases.confirmVisuals:${staleCount}:stale: visuel(s) communautaire(s) seront régénérés (5 langues), les ${pending}:pending: modifications en attente seront exportées dans CardsData (tag v${next}:next:), puis l'index de recherche sera mis à jour automatiquement. C'est définitif.`,
    skip: $localize`:@@releases.confirmDefault:Les ${pending}:pending: modifications en attente seront exportées dans le dépôt CardsData (tag v${next}:next:), puis l'index de recherche sera mis à jour automatiquement. C'est définitif : une correction ultérieure demandera une nouvelle release.`,
  };
}
