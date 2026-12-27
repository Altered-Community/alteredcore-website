import type { Params } from '@angular/router';
import { hostConfig } from '../../../core/host/host-config';
import {
  ALL_CARDS_SETS,
  FACTION_OPTIONS,
  ORDER_OPTIONS,
  sourceOfDefaultFilters,
  typeOptionOf,
  type AltArtsMode,
  type CardSource,
  type CostRelation,
  type SearchFilters,
} from './card-filters';
import { PROMO_SETS, SUBTYPES } from './card-vocabulary';
import type { CardOrder } from './models';

/**
 * The card browser's filters in its URL (`/pages/cards?…`), so a reload or a shared link finds the same search. The names
 * are the site's former card search's (`faction[]`, `type[]`, `set[]`, `subtype[]`, `forest`, `hasNoEffect`…): its links
 * still open the same search. Only what differs from the tab's default filters is written. The Uniques' effect blocks
 * are not (their abilities need the effects vocabulary to be shown again).
 */

/** `?tab=` of the site's former card search → the tab of the search (`unique` maps onto `all` + UNIQUE rarity). */
const LEGACY_TABS: Record<string, CardSource> = { unique: 'all', collection: 'collection', ownership: 'owned', favoris: 'favorites' };

const SOURCES: readonly CardSource[] = ['all', 'favorites', 'collection', 'owned'];

const ALLOWED_FACTIONS = new Set<string>([...FACTION_OPTIONS.map((f) => f.code), 'NE']);
const ALLOWED_SETS = new Set<string>(ALL_CARDS_SETS);
const ALLOWED_SUBTYPES = new Set<string>(SUBTYPES.map((s) => s.code));
const ALLOWED_PROMO_SETS = new Set<string>(PROMO_SETS.map((p) => p.code));
const RARITY_ALIASES: Record<string, string> = {
  C: 'COMMON',
  COMMON: 'COMMON',
  F: 'RARE',
  R: 'RARE',
  R1: 'RARE',
  R2: 'RARE',
  RARE: 'RARE',
  E: 'EXALTED',
  EXALTED: 'EXALTED',
  U: 'UNIQUE',
  UNIQUE: 'UNIQUE',
};

function normalizeRarity(raw: string): string | undefined {
  const code = raw.trim().toUpperCase();
  return Object.hasOwn(RARITY_ALIASES, code) ? RARITY_ALIASES[code] : undefined;
}

function allowlisted(values: readonly string[], allowed: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const code = raw.trim().toUpperCase();
    if (allowed.has(code) && !seen.has(code)) {
      seen.add(code);
      out.push(code);
    }
  }
  return out;
}

/** The tab in the URL: `?source=`, else the former search's `?tab=`, else « Toutes les cartes ». */
export function sourceFromParams(get: (key: string) => string | null): CardSource {
  const source = get('source');
  if (source && (SOURCES as readonly string[]).includes(source)) return source as CardSource;
  const tab = get('tab') ?? '';
  return Object.hasOwn(LEGACY_TABS, tab) ? LEGACY_TABS[tab] : 'all';
}

/** Lists: the key, `[]` added (`set[]`), as PHP and the site's search read them. */
const LISTS = {
  factions: 'faction[]',
  types: 'type[]',
  rarities: 'rarity[]',
  sets: 'set[]',
  subtypes: 'subtype[]',
  artists: 'artist[]',
  promoSets: 'promoSet[]',
} as const satisfies Partial<Record<keyof SearchFilters, string>>;

/** Texts and number expressions. */
const TEXTS = {
  q: 'q',
  text: 'text',
  mainCost: 'mainCost',
  recallCost: 'recallCost',
  forestPower: 'forest',
  mountainPower: 'mountain',
  oceanPower: 'ocean',
} as const satisfies Partial<Record<keyof SearchFilters, string>>;

const BARE_LIST_KEYS: readonly string[] = Object.values(LISTS).map((k) => k.slice(0, -2));

/** Every key the browser writes (plus legacy/bare keys cleared on normalization/reset), set to `null` when absent. */
export const SEARCH_URL_KEYS: readonly string[] = [
  ...Object.values(LISTS),
  ...BARE_LIST_KEYS,
  ...Object.values(TEXTS),
  'hasNoEffect',
  'hasZeroPower',
  'isErrated',
  'costRelation',
  'prints',
  'outOfFaction',
  'env',
  'sort',
  'tab',
  'format',
  'variation[]',
  'promo',
  'source',
];

function sameList(a: readonly string[], b: readonly string[]): boolean {
  const setA = new Set(a);
  const setB = new Set(b);
  return setA.size === setB.size && [...setA].every((v) => setB.has(v));
}

function inferSourceFromBase(base: SearchFilters): CardSource {
  const tagged = sourceOfDefaultFilters(base);
  if (tagged) return tagged;
  if (!base.rarities.includes('UNIQUE')) return 'all';
  if (base.sets.length === 0) return 'favorites';
  return 'collection';
}

function parseCostRelationParam(raw: string | null): CostRelation {
  switch (raw) {
    case 'eq':
    case 'equal':
      return 'eq';
    case 'main_gt':
    case 'mainHigher':
      return 'main_gt';
    case 'recall_gt':
    case 'recallHigher':
      return 'recall_gt';
    default:
      return '';
  }
}

/** The query parameters of `filters` against the tab's defaults (`base`); the others `null`. */
export function filtersToParams(filters: SearchFilters, base: SearchFilters, source?: CardSource): Params {
  const params: Params = Object.fromEntries(SEARCH_URL_KEYS.map((k) => [k, null]));
  const activeSource = source ?? inferSourceFromBase(base);
  if (activeSource !== 'all') params['source'] = activeSource;
  for (const [field, key] of Object.entries(LISTS) as [keyof typeof LISTS, string][]) {
    // A list emptied where the default has values: `set[]=` (an empty value), so that the reload does not bring them back.
    if (!sameList(filters[field], base[field])) params[key] = filters[field].length ? [...filters[field]] : [''];
  }
  for (const [field, key] of Object.entries(TEXTS) as [keyof typeof TEXTS, string][]) {
    const value = filters[field].trim();
    if (value) params[key] = value;
  }
  if (filters.noEffect) params['hasNoEffect'] = 'true';
  if (filters.zeroPower) params['hasZeroPower'] = 'true';
  if (filters.isErrated) params['isErrated'] = 'true';
  if (filters.costRelation) params['costRelation'] = filters.costRelation;
  if (filters.altArts !== base.altArts) params['prints'] = filters.altArts;
  if (filters.outOfFaction === 'yes' || filters.outOfFaction === 'no') params['outOfFaction'] = filters.outOfFaction;
  if (filters.environment !== base.environment) params['env'] = filters.environment;
  if (filters.order !== base.order) params['sort'] = filters.order;
  return params;
}

/** The filters of the URL over the tab's defaults (`base`); a value it does not know is left out. */
export function filtersFromParams(base: SearchFilters, getAll: (key: string) => string[], get: (key: string) => string | null): SearchFilters {
  const f: SearchFilters = { ...base };
  const has = (key: string) => getAll(key).length > 0 || get(key) !== null;
  const listKeyPresent = (key: string) => {
    const bare = key.endsWith('[]') ? key.slice(0, -2) : null;
    return has(key) || (bare !== null && has(bare));
  };
  const listRawValues = (key: string): string[] => {
    if (has(key)) return getAll(key).filter(Boolean);
    const bare = key.endsWith('[]') ? key.slice(0, -2) : null;
    return bare && has(bare) ? getAll(bare).filter(Boolean) : [];
  };
  for (const [field, key] of Object.entries(LISTS) as [keyof typeof LISTS, string][]) {
    if (!listKeyPresent(key)) continue;
    let values = listRawValues(key);
    switch (field) {
      case 'factions':
        values = allowlisted(values, ALLOWED_FACTIONS);
        break;
      case 'types':
        values = [...new Set(values.map(typeOptionOf).filter((t): t is string => !!t))];
        break;
      case 'rarities':
        values = [...new Set(values.map(normalizeRarity).filter((r): r is string => !!r))];
        break;
      case 'sets':
        values = allowlisted(values, ALLOWED_SETS);
        break;
      case 'subtypes':
        values = allowlisted(values, ALLOWED_SUBTYPES);
        break;
      case 'promoSets':
        values = allowlisted(values, ALLOWED_PROMO_SETS);
        break;
      case 'artists':
        values = [...new Set(values)];
        break;
    }
    f[field] = values;
  }
  const rawSource = get('source');
  const legacyUnique = (rawSource === null || rawSource === 'uniques') && (get('tab') === 'unique' || rawSource === 'uniques');
  if (legacyUnique) {
    if (!listKeyPresent('rarity[]')) f.rarities = ['UNIQUE'];
    if (!listKeyPresent('set[]') && !f.sets.includes('COREKS')) f.sets = [...f.sets, 'COREKS'];
  } else if (!listKeyPresent('set[]') && f.rarities.includes('UNIQUE') && f.sets.includes('CORE') && !f.sets.includes('COREKS')) {
    f.sets = [...f.sets, 'COREKS'];
  }
  for (const [field, key] of Object.entries(TEXTS) as [keyof typeof TEXTS, string][]) {
    const value = get(key);
    if (value !== null) f[field] = value;
  }
  if (get('hasNoEffect') === 'true') f.noEffect = true;
  if (get('hasZeroPower') === 'true') f.zeroPower = true;
  if (get('isErrated') === 'true') f.isErrated = true;
  const costRel = parseCostRelationParam(get('costRelation'));
  if (costRel) f.costRelation = costRel;
  const prints = get('prints');
  if (prints === 'off' || prints === 'with' || prints === 'only') f.altArts = prints;
  else f.altArts = legacyPrints(getAll('variation[]'), get('promo')) ?? f.altArts;
  const outOfFaction = get('outOfFaction');
  if (outOfFaction === 'yes' || outOfFaction === 'no') f.outOfFaction = outOfFaction;
  const env = get('env') ?? get('format');
  if (env === 'all') f.environment = 'all';
  else if (env && (/^frontier(?:_[a-z0-9._-]+)?$/i.test(env) || env === hostConfig().uniquesFrontierFormat)) {
    f.environment = 'frontier';
  }
  const sort = get('sort');
  if (sort && ORDER_OPTIONS.some((o) => o.value === sort)) f.order = sort as CardOrder;
  return f;
}

/** The former search's `variation[]` / `promo=true`: alt arts only, or every print. */
function legacyPrints(variations: string[], promo: string | null): AltArtsMode | undefined {
  const alt = variations.some((v) => v === 'alt-art' || v === 'promo');
  if (alt) return variations.includes('standard') ? 'with' : 'only';
  return promo === 'true' ? 'with' : undefined;
}
