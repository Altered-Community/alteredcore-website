import { Service } from '@angular/core';
import { runtimeConfig } from '../../core/bootstrap/site-bootstrap.service';
import {
  ORDER_OPTIONS,
  defaultEnvironment,
  defaultFilters,
  emptySupport,
  newEffectId,
  type AbilityRef,
  type AltArtsMode,
  type CardSource,
  type CostRelation,
  type EffectBlock,
  type OutOfFactionMode,
  type SearchFilters,
} from '../shared/domain/card-filters';
import type { CardOrder, DeckFormat } from '../shared/domain/models';

/** The editor's search of one deck: the last tab, and the filters of each tab. */
interface RememberedSearch {
  source: CardSource;
  tabs: Partial<Record<CardSource, { filters: SearchFilters; format: DeckFormat | null }>>;
}

const KEY_PREFIX = 'rebuilder.search.';
const VALID_SOURCES: ReadonlySet<string> = new Set<CardSource>(['all', 'collection', 'owned', 'favorites']);
const VALID_ALT_ARTS: ReadonlySet<string> = new Set<AltArtsMode>(['off', 'with', 'only']);
const VALID_OUT_OF_FACTION: ReadonlySet<string> = new Set<OutOfFactionMode>(['all', 'yes', 'no']);
const VALID_ENVIRONMENTS: ReadonlySet<string> = new Set(['all', 'frontier']);
const VALID_COST_RELATIONS: ReadonlySet<string> = new Set<CostRelation>(['', 'eq', 'main_gt', 'recall_gt']);
const VALID_ORDERS: ReadonlySet<string> = new Set<string>(ORDER_OPTIONS.map((o) => o.value));

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeSource(raw: unknown): CardSource | null {
  if (raw === 'uniques') return 'all';
  return typeof raw === 'string' && VALID_SOURCES.has(raw) ? (raw as CardSource) : null;
}

function stringArray(raw: unknown, fallback: string[]): string[] {
  return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : fallback;
}

function abilityArray(raw: unknown): AbilityRef[] {
  if (!Array.isArray(raw)) return [];
  const out: AbilityRef[] = [];
  for (const v of raw) {
    if (!isPlainRecord(v) || typeof v['id'] !== 'number' || !Number.isFinite(v['id']) || typeof v['text'] !== 'string') continue;
    const item: AbilityRef = { id: v['id'], text: v['text'] };
    if (Array.isArray(v['extraIds'])) {
      const cleanExtra = v['extraIds'].filter((x): x is number => typeof x === 'number' && Number.isInteger(x));
      if (cleanExtra.length) item.extraIds = cleanExtra;
    }
    if (typeof v['glyph'] === 'string' && v['glyph']) item.glyph = v['glyph'];
    if (typeof v['spellOnly'] === 'boolean') item.spellOnly = v['spellOnly'];
    if (v['typeRank'] === 0 || v['typeRank'] === 1 || v['typeRank'] === 2) item.typeRank = v['typeRank'];
    out.push(item);
  }
  return out;
}

function sanitizeEffectBlock(raw: unknown, fallbackId: () => string): EffectBlock | null {
  if (!isPlainRecord(raw)) return null;
  return {
    id: typeof raw['id'] === 'string' && raw['id'] ? raw['id'] : fallbackId(),
    triggers: abilityArray(raw['triggers']),
    conditions: abilityArray(raw['conditions']),
    effects: abilityArray(raw['effects']),
  };
}

function mergeFilters(raw: unknown, source: CardSource, format: DeckFormat | null): SearchFilters | undefined {
  if (!isPlainRecord(raw)) return undefined;
  const base = defaultFilters(source, format);
  const str = (k: keyof SearchFilters, fb: string) => (typeof raw[k] === 'string' ? (raw[k] as string) : fb);
  const bool = (k: keyof SearchFilters, fb: boolean) => (typeof raw[k] === 'boolean' ? (raw[k] as boolean) : fb);
  const effects = Array.isArray(raw['effects'])
    ? raw['effects'].map((b) => sanitizeEffectBlock(b, newEffectId)).filter((b): b is EffectBlock => b !== null)
    : base.effects;
  const support = sanitizeEffectBlock(raw['support'], () => emptySupport().id) ?? base.support;
  const altArts = typeof raw['altArts'] === 'string' && VALID_ALT_ARTS.has(raw['altArts']) ? (raw['altArts'] as AltArtsMode) : base.altArts;
  const outOfFaction =
    typeof raw['outOfFaction'] === 'string' && VALID_OUT_OF_FACTION.has(raw['outOfFaction'])
      ? (raw['outOfFaction'] as OutOfFactionMode)
      : base.outOfFaction;
  const environment =
    typeof raw['environment'] === 'string' && VALID_ENVIRONMENTS.has(raw['environment'])
      ? (raw['environment'] as SearchFilters['environment'])
      : base.environment;
  const costRelation =
    typeof raw['costRelation'] === 'string' && VALID_COST_RELATIONS.has(raw['costRelation'])
      ? (raw['costRelation'] as CostRelation)
      : base.costRelation;
  const rawOrder = typeof raw['order'] === 'string' && VALID_ORDERS.has(raw['order']) ? (raw['order'] as CardOrder) : base.order;
  const supportsUnified = !!runtimeConfig().services?.uniques;
  const order: CardOrder = source === 'all' && supportsUnified && rawOrder === 'random' ? 'setDate-desc' : rawOrder;
  return {
    ...base,
    q: str('q', base.q),
    text: str('text', base.text),
    mainCost: str('mainCost', base.mainCost),
    recallCost: str('recallCost', base.recallCost),
    forestPower: str('forestPower', base.forestPower),
    mountainPower: str('mountainPower', base.mountainPower),
    oceanPower: str('oceanPower', base.oceanPower),
    factions: stringArray(raw['factions'], base.factions),
    otherFactions: stringArray(raw['otherFactions'], base.otherFactions),
    sets: stringArray(raw['sets'], base.sets),
    promoSets: stringArray(raw['promoSets'], base.promoSets),
    rarities: stringArray(raw['rarities'], base.rarities),
    types: stringArray(raw['types'], base.types),
    subtypes: stringArray(raw['subtypes'], base.subtypes),
    artists: stringArray(raw['artists'], base.artists),
    legalOnly: bool('legalOnly', base.legalOnly),
    zeroPower: bool('zeroPower', base.zeroPower),
    noEffect: bool('noEffect', base.noEffect),
    isErrated: bool('isErrated', base.isErrated),
    costRelation,
    altArts,
    outOfFaction,
    environment,
    order,
    effects,
    support,
  };
}

/**
 * Remembers the editor's card search per deck, so that leaving the search (« Aperçu », « Deck », « Main ») or another
 * tab (Favoris, Toutes les cartes…) and coming back finds the same tab and filters. Kept in `sessionStorage` (this
 * browser tab, survives a reload), in memory when storage is blocked.
 */
@Service()
export class CardSearchMemory {
  private readonly fallback = new Map<string, RememberedSearch>();

  /** The tab last used on this deck, `null` when the deck's search was never used. */
  source(deck: string): CardSource | null {
    return normalizeSource(this.read(deck)?.source);
  }

  /**
   * The filters last used on this tab of this deck. The deck's format changed since: the « Toutes les cartes » tab
   * follows it for Frontier, as `CardSearchStore.configure()` does while the search is open.
   */
  filters(deck: string, source: CardSource, format: DeckFormat | null): SearchFilters | undefined {
    const tab = this.read(deck)?.tabs?.[source];
    if (!isPlainRecord(tab)) return undefined;
    const merged = mergeFilters(tab['filters'], source, format);
    if (!merged) return undefined;
    return tab['format'] !== format && source === 'all' ? { ...merged, environment: defaultEnvironment(source, format) } : merged;
  }

  save(deck: string, source: CardSource, filters: SearchFilters, format: DeckFormat | null): void {
    const prev = this.read(deck);
    const next: RememberedSearch = { source, tabs: { ...prev?.tabs, [source]: { filters, format } } };
    this.fallback.set(deck, next);
    try {
      sessionStorage.setItem(KEY_PREFIX + deck, JSON.stringify(next));
    } catch {
      // Storage full or blocked: remembered in memory for this visit.
    }
  }

  private read(deck: string): RememberedSearch | undefined {
    try {
      const raw = sessionStorage.getItem(KEY_PREFIX + deck);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isPlainRecord(parsed) && isPlainRecord(parsed['tabs'])) {
          return parsed as unknown as RememberedSearch;
        }
        sessionStorage.removeItem(KEY_PREFIX + deck);
      }
    } catch {
      try {
        sessionStorage.removeItem(KEY_PREFIX + deck);
      } catch {
        // Storage blocked.
      }
    }
    return this.fallback.get(deck);
  }
}
