import { HttpParams } from '@angular/common/http';
import type { SiteLang } from '../../../core/bootstrap/site-bootstrap.models';
import { siteLocale } from '../../../core/i18n/locale.service';
import { looksLikeCollectorNumber } from './card-suggestions';
import type { Card, CardOrder, CardSearchParams, EffectFilterBlock } from './models';
import { encodeLegacyStat, encodeUnifiedStat } from './numeric-filter';

export type AbilityKind = 'triggers' | 'conditions' | 'effects';

/** Where an effect block is matched: a main-effect slot (its index in `effects`) or the support line. */
export type EffectSlot = number | 'support';

/** Enforces active faction and card-type constraints (including locked editor faction and HERO/TOKEN exclusions) on exact-reference lookups. */
export function matchesExactRefConstraints(card: Card, params: CardSearchParams): boolean {
  if (params.factions?.length) {
    const code = card.faction?.code?.toUpperCase();
    if (!code || !params.factions.some((f) => f.toUpperCase() === code)) return false;
  }
  if (params.types?.length) {
    const cardType = card.cardType?.reference?.toUpperCase();
    if (!cardType || !params.types.some((t) => t.toUpperCase() === cardType)) return false;
  }
  return true;
}

// ── Unified query builders ───────────────────────────────────────────────────

const V2_LOCALE: Record<SiteLang, string> = {
  en: 'en_US',
  fr: 'fr_FR',
  de: 'de_DE',
  es: 'es_ES',
  it: 'it_IT',
};

const SORT_PARAM: Record<Exclude<CardOrder, 'random' | 'name-asc' | 'name-desc'>, string> = {
  'setDate-desc': 'setDate:desc',
  'setDate-asc': 'setDate:asc',
  'number-asc': 'reference:asc',
  'number-desc': 'reference:desc',
  'collector-asc': 'collector:asc',
  'collector-desc': 'collector:desc',
  'mainCost-asc': 'mainCost:asc',
  'mainCost-desc': 'mainCost:desc',
  'recallCost-asc': 'recallCost:asc',
  'recallCost-desc': 'recallCost:desc',
  'forestPower-asc': 'forestPower:asc',
  'forestPower-desc': 'forestPower:desc',
  'mountainPower-asc': 'mountainPower:asc',
  'mountainPower-desc': 'mountainPower:desc',
  'oceanPower-asc': 'oceanPower:asc',
  'oceanPower-desc': 'oceanPower:desc',
};

function sortParam(order: CardOrder | undefined, locale: SiteLang = siteLocale()): string | null {
  if (!order || order === 'random') return null;
  const v2 = V2_LOCALE[locale] ?? 'en_US';
  if (order === 'name-asc') return `name:${v2}:asc`;
  if (order === 'name-desc') return `name:${v2}:desc`;
  return SORT_PARAM[order];
}

function normalizeCostRelationParam(value: CardSearchParams['costRelation']): string | null {
  switch (value) {
    case 'eq':
    case 'equal':
      return 'equal';
    case 'main_gt':
    case 'mainHigher':
      return 'mainHigher';
    case 'recall_gt':
    case 'recallHigher':
      return 'recallHigher';
    default:
      return null;
  }
}

function appendUnifiedCriteria(hp: HttpParams, params: CardSearchParams): HttpParams {
  const q = params.q?.trim();
  if (q && looksLikeCollectorNumber(q)) {
    // Collector number lookup bypasses rarity/set/variation/stat defaults (mirroring exact ALT_
    // reference lookups and classic card-search.js), while preserving faction, cardType, and format.
    hp = hp.append('collectorNumber[]', q.toUpperCase());
    for (const f of params.factions ?? []) hp = hp.append('faction[]', f);
    for (const t of params.types ?? []) hp = hp.append('cardType[]', t);
    if (params.format) hp = hp.set('format', params.format);
    return hp;
  }
  if (q) hp = hp.set('q', q);
  const effectText = params.effectText?.trim();
  if (effectText) hp = hp.set('effectText', effectText);
  for (const f of params.factions ?? []) hp = hp.append('faction[]', f);
  for (const t of params.types ?? []) hp = hp.append('cardType[]', t);
  for (const r of params.rarities ?? []) hp = hp.append('rarity[]', r);
  for (const s of params.sets ?? []) hp = hp.append('set[]', s);
  for (const v of params.variations ?? []) if (v !== 'kickstarter') hp = hp.append('variation[]', v);
  for (const st of params.subtypes ?? []) hp = hp.append('subTypes[]', st);
  const costRel = normalizeCostRelationParam(params.costRelation);
  if (costRel) hp = hp.set('costRelation', costRel);
  if (params.hasNoEffect) hp = hp.set('hasNoEffect', 'true');
  if (params.hasZeroPower) hp = hp.set('hasZeroPower', 'true');
  if (params.outOfFaction !== undefined) hp = hp.set('outOfFaction', String(params.outOfFaction));
  if (params.isErrated !== undefined) hp = hp.set('isErrated', String(params.isErrated));
  for (const a of params.artists ?? []) hp = hp.append('artist[]', a);
  if (params.format) hp = hp.set('format', params.format);
  hp = encodeUnifiedStat(hp, 'mainCost', params.mainCosts);
  hp = encodeUnifiedStat(hp, 'recallCost', params.recallCosts);
  hp = encodeUnifiedStat(hp, 'forestPower', params.forestPowers);
  hp = encodeUnifiedStat(hp, 'mountainPower', params.mountainPowers);
  hp = encodeUnifiedStat(hp, 'oceanPower', params.oceanPowers);
  return hp;
}

/** Query string of `GET /api/v2/search` for unified card search (both uniques and non-uniques). */
export function buildUnifiedSearchParams(params: CardSearchParams): HttpParams {
  let hp = new HttpParams()
    .set('page', String(params.page ?? 1))
    .set('limit', String(params.itemsPerPage ?? 36));
  const sort = sortParam(params.order, params.locale ?? siteLocale());
  if (sort) hp = hp.set('sort', sort);
  hp = appendUnifiedCriteria(hp, params);
  const q = params.q?.trim();
  if (q && looksLikeCollectorNumber(q)) return hp;
  const effects = (params.effects ?? []).filter(hasCriteria);
  return appendSupport(appendEffects(hp, effects, effectMatchCounts(effects)), params.support);
}

const EDITING_PART: Record<AbilityKind, string> = { triggers: 'trigger', conditions: 'condition', effects: 'output' };

/**
 * Query string of `GET /api/v2/effects/filtered` using unified `CardSearchParams`:
 * keeps rarities, cardTypes, format, effectText, and all other active filters in sync.
 */
export function buildEffectsFilteredParams(
  params: CardSearchParams,
  slot: EffectSlot,
  block: EffectFilterBlock,
  kind: AbilityKind,
): HttpParams {
  let hp = appendUnifiedCriteria(new HttpParams(), params);
  const allEffects = params.effects ?? [];
  if (slot === 'support') {
    const effects = allEffects.filter(hasCriteria);
    hp = appendSupport(appendEffects(hp, effects, effectMatchCounts(effects)), block, true);
    return hp.set('editing', `${EDITING_PART[kind]}:support`);
  }
  const others = allEffects.filter((e, i) => i !== slot && hasCriteria(e));
  // Co-constraints currently fixed on the edited block (excluding the criterion being narrowed).
  const fixedBlock: EffectFilterBlock = {
    triggers: kind === 'triggers' ? [] : block.triggers,
    conditions: kind === 'conditions' ? [] : block.conditions,
    effects: kind === 'effects' ? [] : block.effects,
  };
  const othersCounts = hasCriteria(fixedBlock)
    ? effectMatchCounts([...others, fixedBlock]).slice(0, others.length)
    : effectMatchCounts(others);
  hp = appendEffects(hp, [...others, block], [...othersCounts, 1]);
  hp = appendSupport(hp, params.support);
  return hp.set('editing', `${EDITING_PART[kind]}:${others.length}`);
}

function appendSupport(hp: HttpParams, support: EffectFilterBlock | undefined, always = false): HttpParams {
  if (!support || (!always && !hasCriteria(support))) return hp;
  if (support.triggers.length) hp = hp.set('support[t]', support.triggers.join(','));
  if (support.conditions.length) hp = hp.set('support[c]', support.conditions.join(','));
  if (support.effects.length) hp = hp.set('support[o]', support.effects.join(','));
  return hp;
}

function hasCriteria(e: EffectFilterBlock): boolean {
  return e.triggers.length > 0 || e.conditions.length > 0 || e.effects.length > 0;
}

function appendEffects(hp: HttpParams, effects: EffectFilterBlock[], counts: number[]): HttpParams {
  effects.forEach((e, i) => {
    if (e.triggers.length) hp = hp.set(`effect[${i}][t]`, e.triggers.join(','));
    if (e.conditions.length) hp = hp.set(`effect[${i}][c]`, e.conditions.join(','));
    if (e.effects.length) hp = hp.set(`effect[${i}][o]`, e.effects.join(','));
    if (counts[i] > 1) hp = hp.set(`effect[${i}][matchCount]`, String(counts[i]));
  });
  if (effects.length > 1) hp = hp.set('effectMode', 'and');
  return hp;
}

const MAX_MATCH_COUNT = 4;

function covers(a: EffectFilterBlock, b: EffectFilterBlock): boolean {
  const part = (x: number[], y: number[]) => !x.length || (y.length > 0 && y.every((id) => x.includes(id)));
  return part(a.triggers, b.triggers) && part(a.conditions, b.conditions) && part(a.effects, b.effects);
}

/** `matchCount` of each effect block when nested/identical blocks require distinct matching abilities. */
export function effectMatchCounts(effects: readonly EffectFilterBlock[]): number[] {
  return effects.map((e, i) => Math.min(MAX_MATCH_COUNT, 1 + effects.filter((o, j) => j !== i && covers(e, o)).length));
}

// ── Legacy `/api/cards` fallback query builder ───────────────────────────────

const LEGACY_TIE_BREAK: [string, string][] = [['order[setDate]', 'desc'], ['order[collectorNumberFormatedId]', 'asc']];

const LEGACY_ORDER_PARAM: Record<string, [string, string][]> = {
  'setDate-desc': [['order[setDate]', 'desc'], ['order[cardNumber]', 'asc'], ['order[collectorNumberFormatedId]', 'asc']],
  'setDate-asc': [['order[setDate]', 'asc'], ['order[cardNumber]', 'asc'], ['order[collectorNumberFormatedId]', 'asc']],
  'name-asc': [['order[name]', 'asc'], ...LEGACY_TIE_BREAK],
  'name-desc': [['order[name]', 'desc'], ...LEGACY_TIE_BREAK],
  'number-asc': [['order[cardNumber]', 'asc'], ['order[collectorNumberFormatedId]', 'asc']],
  'number-desc': [['order[cardNumber]', 'desc'], ['order[collectorNumberFormatedId]', 'asc']],
  'collector-asc': [['order[collectorNumberFormatedId]', 'asc']],
  'collector-desc': [['order[collectorNumberFormatedId]', 'desc']],
  ...Object.fromEntries(
    ['mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower'].flatMap((field) =>
      (['asc', 'desc'] as const).map((dir) => [`${field}-${dir}`, [[`order[${field}]`, dir], ...LEGACY_TIE_BREAK]]),
    ),
  ),
};

export function buildLegacyCardsSearchParams(params: CardSearchParams): HttpParams {
  let hp = new HttpParams()
    .set('page', String(params.page ?? 1))
    .set('itemsPerPage', String(params.itemsPerPage ?? 24));

  if (params.locale) hp = hp.set('locale', params.locale);

  const q = params.q?.trim();
  if (q) {
    hp = /^(?:ALT|FAN)_[A-Z0-9_]+$/i.test(q) ? hp.set('reference', q.toUpperCase()) : hp.set('name', q);
  }

  const factions = params.factions ?? [];
  if (factions.length === 1) hp = hp.set('faction.code', factions[0]);
  else for (const code of factions) hp = hp.append('faction.code[]', code);

  for (const t of params.types ?? []) hp = hp.append('cardType[]', t);
  for (const r of params.rarities ?? []) hp = hp.append('rarity[]', r);
  for (const s of params.sets ?? []) hp = hp.append('set.reference[]', s);
  for (const v of params.variations ?? ['standard']) hp = hp.append('variation[]', v);
  hp = encodeLegacyStat(hp, 'mainCost', params.mainCosts);
  hp = encodeLegacyStat(hp, 'recallCost', params.recallCosts);
  hp = encodeLegacyStat(hp, 'forestPower', params.forestPowers);
  hp = encodeLegacyStat(hp, 'mountainPower', params.mountainPowers);
  hp = encodeLegacyStat(hp, 'oceanPower', params.oceanPowers);
  for (const t of params.subtypes ?? []) hp = hp.append('subTypes[]', t);
  const costRel = normalizeCostRelationParam(params.costRelation);
  if (costRel) hp = hp.set('costRelation', costRel);
  if (params.hasNoEffect) hp = hp.set('hasNoEffect', 'true');
  if (params.isErrated !== undefined) hp = hp.set('isErrated', String(params.isErrated));

  const order = params.order;
  if (order === 'random') {
    hp = hp.set('random', 'true');
  } else if (order) {
    for (const [key, dir] of LEGACY_ORDER_PARAM[order] ?? []) hp = hp.set(key, dir);
  }
  return hp;
}
