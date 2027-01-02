import { HttpClient, HttpParams } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { map, of, switchMap, type Observable } from 'rxjs';
import { HostService } from '../../../core/host/host.service';
import { CardCatalogService } from './card-catalog.service';
import { FACTION_OPTIONS, apiCostRelation, cardTypeCodes, filterSetsWithPromos, outOfFactionParam, rarityOptionsFor, typeOptionsFor, variationCodes, type SearchFilters } from './card-filters';
import { encodeProxyStat } from './numeric-filter';
import { uniquesForbidden, type FormatRules } from './format-rules';
import { mergeUniqueFace } from './deck-view';
import { siteLocale } from '../../../core/i18n/locale-state';
import type { Card } from './models';

/** The card lists of the site's account tabs, as the site's deck builder: favorites, physical collection, digital ownership. */
export type OwnedSource = 'favorites' | 'collection' | 'owned';

export interface OwnedPage {
  member: Card[];
  totalItems: number;
  lastPage: number;
}

/** A collection line (`cardReference`, `quantity`, `name` in one language) as a card of the grid. */
interface CollectionItem {
  cardReference?: string;
  reference?: string;
  name?: string | Record<string, string>;
  cardSet?: string;
  quantity?: number;
  /** Powers of the ownership API. */
  forest?: number | null;
  mountain?: number | null;
  ocean?: number | null;
}

const ENDPOINT: Record<OwnedSource, string> = {
  favorites: 'favorites-search',
  collection: 'collection-search',
  owned: 'ownership-search',
};

/**
 * Searches the user's own cards through the site's cards endpoints (`/api/cards/…`), which read
 * the favorites table, the collection API and the ownership API with the session's token.
 */
@Service()
export class OwnedCardsService {
  private readonly http = inject(HttpClient);
  private readonly catalog = inject(CardCatalogService);
  private readonly host = inject(HostService);

  /** `rules`: the format the cards must be legal in (« légales »), `null` for every card. */
  search(
    source: OwnedSource,
    filters: SearchFilters,
    factions: string[],
    page: number,
    itemsPerPage: number,
    rules: FormatRules | null = null,
    browse = true,
  ): Observable<OwnedPage> {
    if (!listedRarities(filters, rules).length) return of({ member: [], totalItems: 0, lastPage: 1 });
    const url = this.host.siteUrl(`/api/cards/${ENDPOINT[source]}`);
    return this.http
      .get<{ member?: (Card & CollectionItem)[]; totalItems?: number; lastPage?: number }>(url, {
        params: ownedParams(source, filters, factions, page, itemsPerPage, rules, browse),
      })
      .pipe(
      map((res) => ({
        member: (res.member ?? []).map((c) => (source === 'favorites' ? c : collectionCard(c))).filter((c) => !!c.reference),
        totalItems: res.totalItems ?? 0,
        lastPage: res.lastPage ?? 1,
      })),
      switchMap((page) =>
        this.catalog.uniqueFaces(page.member).pipe(
          map((faces) => ({ ...page, member: page.member.map((c) => (faces.has(c.reference) ? mergeUniqueFace(c, faces.get(c.reference)!) : c)) })),
        ),
      ),
    );
  }
}

/** Rarities a tab lists: the chosen ones (all when none), without the Uniques when the format's `rules` (see legalFormat()) forbid them. */
export function listedRarities(f: SearchFilters, rules: FormatRules | null): string[] {
  const picked = f.rarities.length ? f.rarities : rarityOptionsFor().map((r) => r.value);
  return uniquesForbidden(rules) ? picked.filter((r) => r !== 'UNIQUE') : picked;
}

/** Query of each endpoint (their names differ: `set[]` / `cardSet[]`…). Lists as `key[]`: PHP keeps the last value of a repeated `key=…`. */
export function ownedParams(
  source: OwnedSource,
  f: SearchFilters,
  factions: string[],
  page: number,
  itemsPerPage: number,
  rules: FormatRules | null = null,
  browse = true,
): HttpParams {
  let p = new HttpParams().set('page', page).set('itemsPerPage', itemsPerPage).set('locale', siteLocale());
  const add = (key: string, values: readonly string[]) => values.forEach((v) => (p = p.append(key, v)));
  add('faction[]', factions);
  // Every rarity: no filter, so the cards without a rarity (favorites saved before it was) still show.
  const rarities = listedRarities(f, rules);
  if (rarities.length < rarityOptionsFor().length) add('rarity[]', rarities);
  if (source === 'favorites') {
    add('set[]', f.sets);
    return p;
  }
  const effectiveTypes = !browse && !f.types.length ? typeOptionsFor(false).map((t) => t.value) : f.types;
  add('cardType[]', cardTypeCodes(effectiveTypes));
  add('cardSet[]', source === 'owned' ? filterSetsWithPromos(f) : f.sets);
  add('subTypes[]', f.subtypes);
  // Every variation: no filter, so an owned card whose details are not known yet still shows.
  if (source === 'owned' && f.altArts !== 'with') add('variation[]', variationCodes(f));
  const outOfFaction = outOfFactionParam(f);
  if (outOfFaction !== undefined) p = p.set('outOfFaction', outOfFaction);
  if (f.q.trim()) p = p.set('name', f.q.trim());
  const costRel = apiCostRelation(f.costRelation);
  if (costRel) p = p.set('costRelation', costRel);
  p = encodeProxyStat(p, 'mainCost', f.mainCost);
  p = encodeProxyStat(p, 'recallCost', f.recallCost);
  p = encodeProxyStat(p, 'forestPower', f.forestPower);
  p = encodeProxyStat(p, 'mountainPower', f.mountainPower);
  p = encodeProxyStat(p, 'oceanPower', f.oceanPower);
  return p;
}

function collectionCard(c: Card & CollectionItem): Card {
  const reference = c.cardReference || c.reference || '';
  const powers: Partial<Pick<Card, 'forestPower' | 'mountainPower' | 'oceanPower'>> = {
    ...(c.forest !== undefined ? { forestPower: c.forest } : {}),
    ...(c.mountain !== undefined ? { mountainPower: c.mountain } : {}),
    ...(c.ocean !== undefined ? { oceanPower: c.ocean } : {}),
  };
  return {
    ...c,
    ...powers,
    reference,
    name: c.name ?? reference,
    faction: factionOf(c.faction),
    rarity: rarityOfItem(c.rarity),
    cardType: cardTypeOfItem(c.cardType),
    set: setOfItem(c.set, c.cardSet),
  } as Card;
}

function cardTypeOfItem(cardType: Card['cardType'] | string | undefined): Card['cardType'] {
  if (typeof cardType !== 'string') return cardType;
  const trimmed = cardType.trim();
  return trimmed ? { reference: trimmed } : undefined;
}

function setOfItem(set: Card['set'] | string | undefined, cardSet: string | undefined): Card['set'] {
  if (typeof set === 'object' && set !== null) return set;
  const ref = (typeof set === 'string' && set.trim()) || (typeof cardSet === 'string' && cardSet.trim()) || '';
  return ref ? { reference: ref } : undefined;
}

function rarityOfItem(rarity: Card['rarity'] | string | undefined): Card['rarity'] {
  if (typeof rarity !== 'string') return rarity;
  return rarity ? { reference: rarity } : undefined;
}

/**
 * The collection and ownership APIs give the faction as a code (`"OR"`); a card carries `{ code, name }`. Left as a
 * string, `faction?.code` is undefined and a Unique falls back to the faction of its reference (`ALT_EOLE_B_AX_107_U_297`
 * is an Ordis Unique of an Axiom card): drawn with the Axiom frame.
 */
function factionOf(faction: Card['faction'] | string | undefined): Card['faction'] {
  if (typeof faction !== 'string') return faction;
  return { code: faction, name: FACTION_OPTIONS.find((f) => f.code === faction)?.name ?? faction };
}
