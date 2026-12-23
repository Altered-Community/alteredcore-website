import { cardLocale, siteLocale } from '../../../core/i18n/locale.service';
import { factionOfReference, isOutOfFactionReference, setOfReference } from './card-art';
import type { AbilityRef } from './card-filters';
import { ICONS, richText } from './card-text';
import { printKeywordCodes } from './card-vocabulary';
import type { Card, CardCollection, Faction, HeroGroup, Localized } from './models';
import { localizedText, rarityFromReference } from './models';

/** CardV2 of `/api/v2/search` and `/api/v2/card/{reference}`: locale maps keyed `fr_FR`, `en_US`… */
export interface CardV2 {
  kind?: 'unique' | 'nonunique';
  reference: string;
  name?: Localized;
  artist?: string;
  set?: { reference: string; name?: string; code?: string };
  cardType?: { reference?: string; name?: Localized };
  rarity?: { reference?: string; name?: string };
  cardSubTypes?: { reference?: string; name?: Localized }[];
  mainCost?: number | null;
  recallCost?: number | null;
  forestPower?: number | null;
  mountainPower?: number | null;
  oceanPower?: number | null;
  faction?: { code: string; name: string };
  mainEffect?: Localized;
  echoEffect?: Localized;
  collectorNumber?: string;
  product?: string;
  isSerialized?: boolean;
  isBanned?: boolean;
  isErrated?: boolean;
  isSuspended?: boolean;
  hasCommunityImages?: boolean;
  imageVersion?: number;
  permanent?: number | null;
  reserve?: number | null;
  legalFormats?: string[];
}

export interface SearchResponse {
  iter?: { total?: number; cursor?: number | null; page?: number | null };
  cards?: CardV2[];
}

export interface AbilityV2 {
  idGd: number;
  text?: Localized;
  isMain?: boolean;
  isEcho?: boolean;
  spellOnly?: boolean;
  cardTypes?: string[];
}

export interface EffectsResponse {
  triggers?: AbilityV2[];
  conditions?: AbilityV2[];
  output?: AbilityV2[];
}

export interface RawCardGroup {
  slug: string;
  name?: Localized | string;
  faction?: Faction;
  cards?: { reference: string; variation?: string }[];
}

export interface CardGroupRuling {
  id?: string;
  question?: Record<string, string> | string;
  answer?: Record<string, string> | string;
  rulingDate?: string;
  createdAt?: string;
}

export interface CardGroupLoreElement {
  type: 'FLAVOR_TEXT' | 'STORY' | 'NARRATOR' | 'DATE' | (string & {});
  text: string;
}

export interface CardGroupLore {
  id?: string;
  flavorText?: string;
  story?: string;
  narrator?: string;
  date?: string;
  elements?: CardGroupLoreElement[];
  title?: Record<string, string> | string;
  body?: Record<string, string> | string;
}

export interface CardGroupPrint {
  reference: string;
  cardSet?: { reference?: string; name?: string; names?: Localized };
  set?: { reference?: string; name?: string; names?: Localized };
  rarity?: { reference?: string };
  variation?: string;
  collectorNumberFormatedId?: string;
  hasCommunityImages?: boolean;
  imageVersion?: number;
}

export interface CardGroupDetails {
  rulings: CardGroupRuling[];
  lore: CardGroupLore[];
  prints: CardGroupPrint[];
}

export interface FrontierSeason {
  code?: string;
  label?: string;
  current?: boolean;
}

export interface RawLoreElement {
  type?: string;
  text?: string;
}

export interface RawLoreEntry {
  id?: string;
  title?: Record<string, string> | string;
  body?: Record<string, string> | string;
  elements?: RawLoreElement[];
}

export interface RawSiblingCardGroup {
  name?: Localized | string;
  rarity?: { reference?: string };
  cards?: CardGroupPrint[];
}

export interface CardGroupsDetailsResponse {
  member?: {
    cardRulings?: CardGroupRuling[] | Record<string, CardGroupRuling[]>;
    loreEntries?: RawLoreEntry[] | Record<string, RawLoreEntry[]>;
    cards?: CardGroupPrint[];
  }[];
}

// ── Group / lore / print normalizers ─────────────────────────────────────────

export function unwrapLangArray<T>(raw: T[] | Record<string, T[]> | null | undefined, lang: string): T[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw !== 'object') return [];
  const byLang = raw[lang];
  if (Array.isArray(byLang) && byLang.length > 0) return byLang;
  const en = raw['en'];
  if (Array.isArray(en)) return en;
  return Array.isArray(byLang) ? byLang : [];
}

function isValidLoreText(text: string | undefined): text is string {
  if (!text) return false;
  const trimmed = text.trim();
  return trimmed !== '' && trimmed !== '#N/A' && trimmed !== 'N/A';
}

export function normalizeLoreEntries(rawEntries: readonly RawLoreEntry[]): CardGroupLore[] {
  const parsed: CardGroupLore[] = [];
  for (const entry of rawEntries) {
    const validElements: CardGroupLoreElement[] = (entry.elements ?? [])
      .filter((el): el is { type: string; text: string } => typeof el?.type === 'string' && isValidLoreText(el.text))
      .map((el) => ({ type: el.type, text: el.text.trim() }));

    const flavorParts = validElements.filter((el) => el.type === 'FLAVOR_TEXT').map((el) => el.text);
    const storyParts = validElements.filter((el) => el.type === 'STORY').map((el) => el.text);
    const narrator = validElements.find((el) => el.type === 'NARRATOR')?.text;
    const date = validElements.find((el) => el.type === 'DATE')?.text;

    const flavorText = flavorParts.length ? flavorParts.join('\n\n') : undefined;
    const story = storyParts.length ? storyParts.join('\n\n') : undefined;

    if (!flavorText && !story && !entry.title && !entry.body) continue;

    parsed.push({
      ...(entry.id !== undefined ? { id: entry.id } : {}),
      ...(flavorText !== undefined ? { flavorText } : {}),
      ...(story !== undefined ? { story } : {}),
      ...(narrator !== undefined ? { narrator } : {}),
      ...(date !== undefined ? { date } : {}),
      ...(validElements.length ? { elements: validElements } : {}),
      ...(entry.title !== undefined ? { title: entry.title } : {}),
      ...(entry.body !== undefined ? { body: entry.body } : {}),
    });
  }

  // Deduplicate duplicate API entries sharing the same flavorText+story, keeping the one with narrator/date populated.
  const out: CardGroupLore[] = [];
  const byContent = new Map<string, number>();
  const completeness = (e: CardGroupLore) => (e.narrator ? 1 : 0) + (e.date ? 1 : 0);
  for (const item of parsed) {
    if (item.flavorText !== undefined || item.story !== undefined) {
      const key = `${item.flavorText ?? ''}\u0000${item.story ?? ''}`;
      const existingIdx = byContent.get(key);
      if (existingIdx !== undefined) {
        if (completeness(item) > completeness(out[existingIdx])) {
          out[existingIdx] = item;
        }
        continue;
      }
      byContent.set(key, out.length);
    }
    out.push(item);
  }
  return out;
}

function inferPrintVariation(reference: string): string {
  const parts = reference.toUpperCase().split('_');
  if (parts[2] === 'P') return 'promo';
  if (parts[2] === 'A') return 'alt-art';
  if (parts[1] === 'COREKS') return 'kickstarter';
  return 'standard';
}

export function normalizeSiblingPrint(c: CardGroupPrint, groupRarity?: { reference?: string }): CardGroupPrint {
  const setFromRef = setOfReference(c.reference);
  const setObj = c.cardSet ?? c.set ?? (setFromRef ? { reference: setFromRef } : undefined);
  const rarity = c.rarity ?? groupRarity ?? { reference: rarityFromReference(c.reference) };
  return {
    reference: c.reference,
    ...(setObj ? { cardSet: setObj, set: setObj } : {}),
    rarity,
    variation: c.variation || inferPrintVariation(c.reference),
    ...(c.collectorNumberFormatedId ? { collectorNumberFormatedId: c.collectorNumberFormatedId } : {}),
    ...(typeof c.hasCommunityImages === 'boolean' ? { hasCommunityImages: c.hasCommunityImages } : {}),
    ...(c.imageVersion && c.imageVersion > 0 ? { imageVersion: c.imageVersion } : {}),
  };
}

export function normalizeCollection(body: CardCollection | Card[]): CardCollection {
  if (Array.isArray(body)) {
    return { member: body, totalItems: body.length, currentPage: 1, itemsPerPage: body.length, lastPage: 1 };
  }
  const member = body.member ?? [];
  const totalItems = body.totalItems ?? member.length;
  const itemsPerPage = body.itemsPerPage ?? 24;
  const lastPage = body.lastPage ?? Math.max(1, Math.ceil(totalItems / Math.max(1, itemsPerPage)));
  return { member, totalItems, currentPage: body.currentPage ?? 1, itemsPerPage, lastPage };
}

export function toHeroGroup(g: RawCardGroup): HeroGroup | null {
  const faction = g.faction?.code;
  const standard = (g.cards ?? []).filter((c) => c.variation === 'standard' && /_B_/.test(c.reference));
  const reference = standard[0]?.reference ?? g.cards?.[0]?.reference;
  if (!faction || !reference) return null;
  const prints = (g.cards ?? []).map((c) => ({ reference: c.reference, variation: c.variation ?? '' }));
  return { slug: g.slug, name: localizedText(g.name, cardLocale()) || reference, faction, reference, prints };
}

// ── CardV2 & AbilityV2 adaptation ────────────────────────────────────────────

function fromV2Locales(value: Localized | undefined): Localized | undefined {
  if (!value) return undefined;
  const out: Localized = {};
  for (const [key, text] of Object.entries(value)) if (text) out[key.slice(0, 2)] = text;
  return Object.keys(out).length ? out : undefined;
}

export function fromV2Text(value: Localized | undefined): Localized | undefined {
  const out = fromV2Locales(value);
  if (out) for (const [key, text] of Object.entries(out)) if (text) out[key] = printKeywordCodes(text, key);
  return out;
}

const CHARACTER = {
  reference: 'CHARACTER',
  name: { fr: 'Personnage', en: 'Character', de: 'Charakter', es: 'Personaje', it: 'Personaggio' },
};

function heroVariation(c: CardV2): string {
  if (c.isSerialized) return 'serialized';
  if (c.product === 'P') return 'promo';
  if (c.product === 'A') return 'alt-art';
  if (c.set?.reference === 'COREKS' || setOfReference(c.reference) === 'COREKS') return 'kickstarter';
  return 'standard';
}

export function groupHeroesFromV2(cards: readonly CardV2[]): HeroGroup[] {
  const byKey = new Map<string, { faction: string; name: string; prints: { reference: string; variation: string }[] }>();
  for (const c of cards) {
    const faction = c.faction?.code;
    if (!faction || !c.reference) continue;
    const names = fromV2Locales(c.name);
    const keyName = (c.name?.['en_US'] || c.name?.['en'] || Object.values(names ?? {})[0] || c.reference).toLowerCase();
    const key = `${faction}:${keyName}`;
    let entry = byKey.get(key);
    if (!entry) {
      entry = { faction, name: localizedText(names, cardLocale()) || c.reference, prints: [] };
      byKey.set(key, entry);
    }
    entry.prints.push({ reference: c.reference, variation: heroVariation(c) });
  }
  const groups: HeroGroup[] = [];
  for (const [slug, entry] of byKey) {
    const standard = entry.prints.filter((p) => p.variation === 'standard' && /_B_/.test(p.reference));
    const reference = standard[0]?.reference ?? entry.prints[0]?.reference;
    if (reference) groups.push({ slug, name: entry.name, faction: entry.faction, reference, prints: entry.prints });
  }
  return groups;
}

function isOutOfFactionV2(c: CardV2): boolean {
  if (isOutOfFactionReference(c.reference)) return true;
  const factionCode = c.faction?.code?.trim().toUpperCase();
  const refFaction = factionOfReference(c.reference.trim().toUpperCase()).toUpperCase();
  return !!(factionCode && refFaction && factionCode !== refFaction);
}

/** CardV2 → the app's Card (preserves rich non-unique metadata; defaults missing fields to Character/Unique). */
export function toCard(c: CardV2): Card {
  const cardType = c.cardType?.reference
    ? { reference: c.cardType.reference, name: fromV2Locales(c.cardType.name) }
    : CHARACTER;
  const transfuge = isOutOfFactionV2(c);
  return {
    reference: c.reference,
    name: fromV2Locales(c.name),
    rarity: { reference: c.rarity?.reference ?? 'UNIQUE', ...(c.rarity?.name ? { name: c.rarity.name } : {}) },
    faction: c.faction,
    cardType,
    cardSubTypes: (c.cardSubTypes ?? []).map((s) => ({ reference: s.reference, name: fromV2Locales(s.name) })),
    mainCost: c.mainCost,
    recallCost: c.recallCost,
    forestPower: c.forestPower,
    mountainPower: c.mountainPower,
    oceanPower: c.oceanPower,
    mainEffect: fromV2Text(c.mainEffect) ?? null,
    echoEffect: fromV2Text(c.echoEffect) ?? null,
    ...(c.collectorNumber ? { collectorNumberFormatedId: c.collectorNumber } : {}),
    ...(transfuge ? { transfuge: true } : {}),
    ...(c.reserve !== undefined ? { reserve: c.reserve } : {}),
    ...(c.permanent !== undefined ? { permanent: c.permanent } : {}),
    artists: c.artist ? [{ name: c.artist }] : [],
    set: c.set ? { reference: c.set.reference, name: c.set.name, code: c.set.code, englishOnly: true } : undefined,
    isBanned: c.isBanned,
    isErrated: c.isErrated,
    isSuspended: c.isSuspended,
    ...(typeof c.hasCommunityImages === 'boolean' ? { hasCommunityImages: c.hasCommunityImages } : {}),
    ...(c.imageVersion && c.imageVersion > 0 ? { imageVersion: c.imageVersion } : {}),
    gameplayFormat: c.legalFormats?.map((f) => f.toUpperCase()),
  };
}

/** Label of the conditions' `[]` row: the API matches it on abilities printed without a condition. */
export const NO_CONDITION = $localize`:@@rules.ability.noCondition:Sans condition`;

const PLAY_TRIGGERS = ['H', 'R', 'J'];

/**
 * Ordering tier for effect dropdown items (shared rule with `card-search-effects.js`):
 *   0 = present on at least one Character (including Uniques)
 *   1 = present on at least one Spell (and not on Characters)
 *   2 = rest (Permanents, Heroes, Tokens…)
 * Falls back to `spellOnly` when `cardTypes` is absent (older API responses).
 */
export function effectTypeRank(row: { cardTypes?: readonly string[]; spellOnly?: boolean }): 0 | 1 | 2 {
  const types = row.cardTypes;
  if (types && types.length) {
    if (types.includes('CHARACTER')) return 0;
    if (types.includes('SPELL')) return 1;
    return 2;
  }
  return row.spellOnly ? 1 : 0;
}

function mergeExtraId(target: AbilityRef, id: number): void {
  if (id !== target.id && !target.extraIds?.includes(id)) {
    target.extraIds = [...(target.extraIds ?? []), id];
  }
}

function mergeAbilityRef(existing: AbilityRef, id: number, spellOnly: boolean | undefined, rank: 0 | 1 | 2): void {
  mergeExtraId(existing, id);
  if (!spellOnly) delete existing.spellOnly;
  const merged = Math.min(existing.typeRank ?? 0, rank) as 0 | 1 | 2;
  if (merged === 0) delete existing.typeRank;
  else existing.typeRank = merged;
}

/**
 * Labels in the content language, sorted (Character → Spell → rest, then alphabetical), duplicates
 * merged via `extraIds` and placeholders dropped. With `emptyLabel`, the `[]` row stays first.
 */
export function toAbilityRefs(
  rows: { alteredId: number; text: Localized; spellOnly?: boolean; cardTypes?: readonly string[] }[],
  emptyLabel?: string,
): AbilityRef[] {
  const seen = new Map<string, AbilityRef>();
  const out: AbilityRef[] = [];
  let empty: AbilityRef | undefined;
  const loc = siteLocale();
  for (const row of rows) {
    const raw = localizedText(row.text, loc).trim();
    if (raw === '[]') {
      if (emptyLabel) {
        if (!empty) empty = { id: row.alteredId, text: emptyLabel };
        else mergeExtraId(empty, row.alteredId);
      }
      continue;
    }
    const rank = effectTypeRank(row);
    const code = /^\{([A-Z])\}[\s\u00a0]*:?$/.exec(raw)?.[1];
    if (code && (PLAY_TRIGGERS.includes(code) || code === 'T' || code === 'D' || code === 'I')) {
      const icon = ICONS[code];
      const existingIcon = seen.get(icon.title);
      if (existingIcon) {
        mergeAbilityRef(existingIcon, row.alteredId, row.spellOnly, rank);
      } else {
        const ref: AbilityRef = { id: row.alteredId, text: icon.title, glyph: icon.glyph };
        if (row.spellOnly) ref.spellOnly = true;
        if (rank > 0) ref.typeRank = rank;
        out.push(ref);
        seen.set(icon.title, ref);
      }
      continue;
    }
    const cleaned = cleanAbilityText(raw);
    if (!cleaned || cleaned === '•' || /^\{[A-Z]\}$/.test(cleaned)) continue;
    const { rich, plain: text } = richText(cleaned);
    if (!text) continue;
    const existing = seen.get(text);
    if (existing) {
      mergeAbilityRef(existing, row.alteredId, row.spellOnly, rank);
      continue;
    }
    const ref: AbilityRef = rich ? { id: row.alteredId, text, rich } : { id: row.alteredId, text };
    if (row.spellOnly) ref.spellOnly = true;
    if (rank > 0) ref.typeRank = rank;
    seen.set(text, ref);
    out.push(ref);
  }
  out.sort((a, b) => (a.typeRank ?? (a.spellOnly ? 1 : 0)) - (b.typeRank ?? (b.spellOnly ? 1 : 0)) || a.text.localeCompare(b.text, loc));
  return empty ? [empty, ...out] : out;
}

function cleanAbilityText(text: string): string {
  return text
    .replace(/^\{I\}[\s\u00a0]*/, '')
    .replace(/[\s\u00a0:\u2014\u2013]+$/g, '')
    .replace(/[\s\u00a0]+/g, ' ')
    .trim();
}
