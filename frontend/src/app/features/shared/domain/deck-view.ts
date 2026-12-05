import { factionOfReference, isUniqueReference } from './card-art';
import { echoText } from './card-text';
import { rarityCountsFromRefs, rarityOf, typeOf, type RarityCounts } from './deck-rules';
import { formatInfo } from './formats';
import { type DeckLegality, UNKNOWN_LEGALITY, legalityFromApi } from './deck-legality';
import type { Card, Deck, DeckCardLine, DeckFormat, DeckHero, HydratedLine } from './models';
import { deckLines, localizedText } from './models';
import { cardLocale } from '../../../core/i18n/locale.service';

/** Rich line → Card (decks API detail lines and guest lines carry name, type, costs, powers). */
export function lineToCard(line: DeckCardLine): Card {
  return {
    reference: line.cardReference,
    name: typeof line.name === 'string' ? line.name : localizedText(line.name, cardLocale()) || line.cardReference,
    cardType: line.cardTypeReference ? { reference: line.cardTypeReference } : undefined,
    faction: line.factionCode ? { code: line.factionCode, name: line.factionCode } : undefined,
    mainCost: line.mainCost ?? null,
    recallCost: line.recallCost ?? null,
    forestPower: line.forestPower ?? null,
    mountainPower: line.mountainPower ?? null,
    oceanPower: line.oceanPower ?? null,
    mainEffect: line.mainEffect ?? null,
    echoEffect: line.echoEffect ?? null,
    ...(line.isBanned ? { isBanned: true } : {}),
    ...(line.isSuspended ? { isSuspended: true } : {}),
  };
}

/** A unique whose deck line has no printed effect yet (guest reload, or a decks API line). */
export function uniqueNeedsPrintedEffect(card: Card): boolean {
  return isUniqueReference(card.reference) && !localizedText(card.mainEffect, cardLocale()) && !echoText(card.echoEffect);
}

/**
 * Fills the face `ac-unique-card` draws from a cards API payload, without replacing stats or text
 * the deck line already has.
 */
export function mergeUniqueFace(current: Card, full: Card): Card {
  return {
    ...current,
    name: localizedText(current.name, cardLocale()) ? current.name : full.name ?? current.name,
    faction: current.faction ?? full.faction,
    rarity: current.rarity ?? full.rarity,
    cardType: localizedText(current.cardType?.name, cardLocale()) ? current.cardType : full.cardType ?? current.cardType,
    cardSubTypes: current.cardSubTypes?.length ? current.cardSubTypes : full.cardSubTypes,
    mainCost: current.mainCost ?? full.mainCost,
    recallCost: current.recallCost ?? full.recallCost,
    forestPower: current.forestPower ?? full.forestPower,
    mountainPower: current.mountainPower ?? full.mountainPower,
    oceanPower: current.oceanPower ?? full.oceanPower,
    mainEffect: localizedText(current.mainEffect, cardLocale()) ? current.mainEffect : full.mainEffect,
    echoEffect: echoText(current.echoEffect) ? current.echoEffect : full.echoEffect,
    collectorNumberFormatedId: current.collectorNumberFormatedId || full.collectorNumberFormatedId,
    artists: current.artists?.length ? current.artists : full.artists,
    set: current.set ?? full.set,
    transfuge: current.transfuge ?? full.transfuge,
    isBanned: current.isBanned ?? full.isBanned,
    isSuspended: current.isSuspended ?? full.isSuspended,
  };
}

export function cardToLine(card: Card, quantity: number): DeckCardLine {
  return {
    cardReference: card.reference,
    quantity,
    name: localizedText(card.name, cardLocale()) || card.reference,
    factionCode: card.faction?.code ?? null,
    cardTypeReference: card.cardType?.reference ?? null,
    mainCost: card.mainCost ?? null,
    recallCost: card.recallCost ?? null,
    forestPower: card.forestPower ?? null,
    mountainPower: card.mountainPower ?? null,
    oceanPower: card.oceanPower ?? null,
    ...(isUniqueReference(card.reference)
      ? { mainEffect: card.mainEffect ?? null, echoEffect: card.echoEffect ?? null }
      : {}),
    ...(card.isBanned ? { isBanned: true } : {}),
    ...(card.isSuspended ? { isSuspended: true } : {}),
  };
}

export function isHeroLine(line: DeckCardLine, hero?: DeckHero | null): boolean {
  return line.cardTypeReference === 'HERO' || (!!hero && line.cardReference === hero.reference);
}

export function heroOf(deck: Deck): DeckHero | null {
  if (deck.hero) return deck.hero;
  const line = deckLines(deck).find((l) => l.cardTypeReference === 'HERO');
  if (line) {
    return {
      reference: line.cardReference,
      name: typeof line.name === 'string' ? line.name : localizedText(line.name, cardLocale()),
      faction: line.factionCode || factionFromReference(line.cardReference),
    };
  }
  const statsHero = deck.stats?.hero;
  if (statsHero?.reference) {
    return {
      reference: statsHero.reference,
      name: statsHero.name ?? '',
      faction: factionFromReference(statsHero.reference),
    };
  }
  return null;
}

export function factionFromReference(ref: string): string {
  return factionOfReference(ref);
}

export interface DeckListItem {
  id: string;
  name: string;
  hero: DeckHero | null;
  format: DeckFormat;
  formatLabel: string;
  formatTone: 'blue' | 'violet' | 'neutral';
  legal: boolean;
  /** The decks API's verdict and problems (`unknown` for a guest deck), for the « Non légal » badge's window. */
  legality: DeckLegality;
  /** `isDraft` of the decks API: archived (hidden in BGA). */
  draft: boolean;
  isPublic: boolean;
  /** Owner's pseudo (`owner.pseudo` on public decks), else the username when the API exposes it. */
  author: string | null;
  total: number;
  rarity: RarityCounts;
  guest: boolean;
  /** Last modification: see `lastModified`. */
  updatedAt: string;
  /** `createdAt` of the deck, `''` when absent or not a valid date. */
  createdAt: string;
  /** `upvoteCount` / `hasUpvoted` of the decks API. */
  likes: number;
  liked: boolean;
  /** Starter Deck Contest winner (contest tab only). */
  winner?: boolean;
  /** Record over every tournament the deck was played in; `null` when it has none. */
  tournament: TournamentRecord | null;
}

/** A deck's games in tournament, all tournaments together. */
export interface TournamentRecord {
  wins: number;
  losses: number;
  /** Share of the games won, 0 to 100, rounded; `null` without a won or lost game. */
  winRate: number | null;
  /** Names of the tournaments, most recent first. */
  tournaments: string[];
}

/** Sums the decks API's `tournaments`; `null` when the deck was never played in one. */
export function tournamentRecordOf(deck: Pick<Deck, 'tournaments'>): TournamentRecord | null {
  const list = (deck.tournaments ?? []).filter((t) => !!t);
  if (!list.length) return null;
  const count = (n: number | undefined) => (Number.isFinite(n) && (n ?? 0) > 0 ? (n as number) : 0);
  const wins = list.reduce((n, t) => n + count(t.wins), 0);
  const losses = list.reduce((n, t) => n + count(t.losses), 0);
  const played = wins + losses;
  const time = (d: string | null | undefined) => (d ? Date.parse(d) || 0 : 0);
  const tournaments = [...list]
    .sort((a, b) => time(b.lastPlayedAt) - time(a.lastPlayedAt))
    .map((t) => t.name?.trim() ?? '')
    .filter(Boolean);
  return { wins, losses, winRate: played ? Math.round((wins / played) * 100) : null, tournaments };
}

export function toDeckListItem(deck: Deck): DeckListItem {
  const hero = heroOf(deck);
  const lines = deckLines(deck);
  const byRarity = deck.stats?.byRarity;
  const rarity: RarityCounts = byRarity && !lines.length
    ? { C: byRarity.C ?? 0, R: byRarity.R ?? 0, U: byRarity.U ?? 0, E: byRarity.E ?? 0 }
    : rarityCountsFromRefs(lines.filter((l) => !isHeroLine(l, hero)), hero?.reference);
  const total = lines.length
    ? lines.filter((l) => !isHeroLine(l, hero)).reduce((n, l) => n + l.quantity, 0)
    : deck.stats?.totalCards ?? rarity.C + rarity.R + rarity.U + rarity.E;
  const info = formatInfo(deck.format);
  const legality = legalityFromApi(deck) ?? UNKNOWN_LEGALITY;
  const legal = legality.state === 'legal';
  return {
    id: deck.id,
    name: deck.name || $localize`:@@core.deck.untitled:Sans nom`,
    hero,
    format: info.value,
    formatLabel: info.label,
    formatTone: info.badgeTone,
    legal: !!legal && !!hero,
    legality,
    // A guest deck is never archived (archiving is an account feature); older guest decks of this device were saved
    // with isDraft: true, the former « not validated » convention.
    draft: deck.isDraft === true && !deck.guest,
    isPublic: !!deck.isPublic,
    author: authorOf(deck),
    total,
    rarity,
    guest: !!deck.guest,
    updatedAt: lastModified(deck),
    createdAt: deck.createdAt && !Number.isNaN(Date.parse(deck.createdAt)) ? deck.createdAt : '',
    likes: deck.upvoteCount ?? 0,
    liked: !!deck.hasUpvoted,
    tournament: tournamentRecordOf(deck),
  };
}

/**
 * The latest of `createdAt` and `updatedAt`, or the one present: creating a deck counts as modifying it (the API leaves
 * `updatedAt` null until the first edit). `''` when neither is a valid date.
 */
export function lastModified(deck: Pick<Deck, 'createdAt' | 'updatedAt'>): string {
  const dates = [deck.createdAt, deck.updatedAt].filter((d): d is string => !!d && !Number.isNaN(Date.parse(d)));
  return dates.reduce((latest, d) => (Date.parse(d) > Date.parse(latest) ? d : latest), dates[0] ?? '');
}

/** `owner.pseudo` (public decks), else `user.username`; `null` when the API tells neither. */
export function authorOf(deck: Pick<Deck, 'owner' | 'user'>): string | null {
  const pseudo = deck.owner?.pseudo?.trim();
  if (pseudo) return pseudo;
  const user = deck.user;
  if (!user || Array.isArray(user)) return null;
  return user.username?.trim() || null;
}

export type DeckGroupId = 'characters' | 'spells' | 'permanents' | 'other';

export const GROUP_LABELS: Record<DeckGroupId, { label: string; type: string }> = {
  characters: { label: $localize`:@@core.deckGroup.characters:Personnages`, type: $localize`:@@core.deckGroup.character:Personnage` },
  spells: { label: $localize`:@@core.deckGroup.spells:Sorts`, type: $localize`:@@core.deckGroup.spell:Sort` },
  permanents: { label: $localize`:@@core.deckGroup.permanents:Permanents`, type: $localize`:@@core.deckGroup.permanent:Permanent` },
  other: { label: $localize`:@@core.deckGroup.other:Autres`, type: $localize`:@@core.deckGroup.card:Carte` },
};

export interface DeckGroup {
  id: DeckGroupId;
  label: string;
  count: number;
  distinct: number;
  lines: HydratedLine[];
}

export function groupIdOf(card: Card): DeckGroupId {
  return groupIdOfType(typeOf(card));
}

/** Group of a card type (`typeOf`): characters and tokens, spells, permanents, other. */
export function groupIdOfType(t: string): DeckGroupId {
  if (t === 'CHARACTER' || t === 'TOKEN') return 'characters';
  if (t === 'SPELL') return 'spells';
  if (t.includes('PERMANENT')) return 'permanents';
  return 'other';
}

/** Decklist order: main cost, then name in the content language. */
export function compareLines(a: HydratedLine, b: HydratedLine): number {
  const locale = cardLocale();
  return (a.card.mainCost ?? 99) - (b.card.mainCost ?? 99) || localizedText(a.card.name, locale).localeCompare(localizedText(b.card.name, locale), locale);
}

/** Groups non-hero lines by type, sorted by main cost then name (decklist order). */
export function groupLines(lines: HydratedLine[]): DeckGroup[] {
  const buckets = new Map<DeckGroupId, HydratedLine[]>();
  for (const line of lines) {
    if (typeOf(line.card) === 'HERO' || line.quantity <= 0) continue;
    const id = groupIdOf(line.card);
    buckets.set(id, [...(buckets.get(id) ?? []), line]);
  }
  const order: DeckGroupId[] = ['characters', 'spells', 'permanents', 'other'];
  return order
    .filter((id) => buckets.has(id))
    .map((id) => {
      const rows = [...(buckets.get(id) ?? [])].sort(compareLines);
      return {
        id,
        label: GROUP_LABELS[id].label,
        count: rows.reduce((n, l) => n + l.quantity, 0),
        distinct: rows.length,
        lines: rows,
      };
    });
}

/** Groups by main cost (1…7+) for the "Par coût" decklist view. */
export function groupByCost(lines: HydratedLine[]): DeckGroup[] {
  const buckets = new Map<number, HydratedLine[]>();
  for (const line of lines) {
    if (typeOf(line.card) === 'HERO' || line.quantity <= 0) continue;
    const c = Math.min(7, Math.max(0, line.card.mainCost ?? 0));
    buckets.set(c, [...(buckets.get(c) ?? []), line]);
  }
  return [...buckets.keys()]
    .sort((a, b) => a - b)
    .map((c) => {
      const rows = [...(buckets.get(c) ?? [])].sort(compareLines);
      return {
        id: 'other' as DeckGroupId,
        label: c >= 7 ? $localize`:@@core.deckGroup.cost7Plus:Coût 7+` : $localize`:@@core.deckGroup.cost:Coût ${c}:cost:`,
        count: rows.reduce((n, l) => n + l.quantity, 0),
        distinct: rows.length,
        lines: rows,
      };
    });
}

export interface DeckStatsView {
  main: number[];
  reserve: number[];
  terrain: { foret: number; montagne: number; ocean: number };
  rarity: RarityCounts;
}

export function deckStats(lines: HydratedLine[]): DeckStatsView {
  const main = [0, 0, 0, 0, 0, 0, 0];
  const reserve = [0, 0, 0, 0, 0, 0, 0];
  const terrain = { foret: 0, montagne: 0, ocean: 0 };
  const rarity: RarityCounts = { C: 0, R: 0, U: 0, E: 0 };
  const bucket = (v: number | null | undefined) => Math.min(6, Math.max(0, (v ?? 1) - 1));
  for (const { card, quantity } of lines) {
    if (typeOf(card) === 'HERO' || quantity <= 0) continue;
    main[bucket(card.mainCost)] += quantity;
    reserve[bucket(card.recallCost)] += quantity;
    if (typeOf(card) === 'CHARACTER') {
      terrain.foret += (card.forestPower ?? 0) * quantity;
      terrain.montagne += (card.mountainPower ?? 0) * quantity;
      terrain.ocean += (card.oceanPower ?? 0) * quantity;
    }
    const r = rarityOf(card);
    rarity[r === 'RARE' ? 'R' : r === 'UNIQUE' ? 'U' : r === 'EXALTED' ? 'E' : 'C'] += quantity;
  }
  return { main, reserve, terrain, rarity };
}

/** Plain-text decklist, one "qty reference" per line (the format the community site imports). */
export function decklistText(lines: HydratedLine[], hero?: DeckHero | null): string {
  const rows = lines.filter((l) => l.quantity > 0 && typeOf(l.card) !== 'HERO' && l.card.reference !== hero?.reference);
  const out = hero ? [`1 ${hero.reference}`] : [];
  for (const l of rows) out.push(`${l.quantity} ${l.card.reference}`);
  return out.join('\n');
}
