import { rarityOfReference } from './card-art';
import { isFoilerReference } from './models';

/** Most copies of a card in the collection (the site's `set_qty` caps at 99). */
export const COLLECTION_MAX = 99;

export interface CollectionSummary {
  enabled: boolean;
  lineCount: number;
  totalQty: number;
  byRarity: { C: number; R: number; E: number; U: number };
  updatedAt: string | null;
  text: string;
}

export interface RawCollectionEntry {
  id?: number;
  cardReference?: string;
  quantity?: number;
  isFoil?: boolean;
  updatedAt?: string | null;
  createdAt?: string | null;
}

export interface BulkCollectionCard {
  cardReference: string;
  quantity: number;
  isFoil: boolean;
}

export interface CollectionDiff {
  toAdd: BulkCollectionCard[];
  toPatch: { id: number; quantity: number }[];
  deleteIds: number[];
}

export function entryKey(cardReference: string, isFoil: boolean): string {
  return `${cardReference}|${isFoil ? '1' : '0'}`;
}

export function extractCollectionEntries(raw: unknown): RawCollectionEntry[] {
  if (Array.isArray(raw)) return raw as RawCollectionEntry[];
  if (raw && typeof raw === 'object' && Array.isArray((raw as { member?: unknown }).member)) {
    return (raw as { member: RawCollectionEntry[] }).member;
  }
  return [];
}

/** Parses `qty ALT_REF` lines into a deduplicated reference -> quantity map (1..99, summing duplicates, skipping FOILER). */
export function parseCollectionText(text: string): Map<string, number> {
  const map = new Map<string, number>();
  for (const rawLine of text.replace(/\r\n|\r/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = /^(\d+)\s+(ALT_[A-Z0-9_]{1,80})$/i.exec(line);
    if (!m) continue;
    const ref = m[2].toUpperCase();
    const qty = Number.parseInt(m[1], 10);
    if (qty > 0 && !isFoilerReference(ref)) {
      map.set(ref, Math.min(COLLECTION_MAX, (map.get(ref) ?? 0) + qty));
    }
  }
  return map;
}

function normalizedRarityCode(ref: string): string {
  const raw = rarityOfReference(ref).toUpperCase();
  if (raw === 'R') return 'R1';
  return raw;
}

/**
 * Computes summary counters and sorted editable non-foil plain-text representation from raw collection API entries.
 * Foil entries (`isFoil: true`) are preserved and summed into totals/rarity counters without being overwritten or
 * duplicated into the non-foil text buffer.
 */
export function summarizeCollectionEntries(entries: readonly RawCollectionEntry[], enabled = true): CollectionSummary {
  const allMap = new Map<string, number>();
  const nonFoilMap = new Map<string, number>();
  let updatedAt: string | null = null;
  for (const entry of entries) {
    const ref = typeof entry?.cardReference === 'string' ? entry.cardReference : '';
    const qty = Number(entry?.quantity ?? 0);
    if (ref && Number.isFinite(qty) && qty > 0) {
      allMap.set(ref, (allMap.get(ref) ?? 0) + qty);
      if (!entry.isFoil) nonFoilMap.set(ref, (nonFoilMap.get(ref) ?? 0) + qty);
    }
    const ua = entry?.updatedAt ?? entry?.createdAt ?? null;
    if (ua && (!updatedAt || ua > updatedAt)) updatedAt = String(ua);
  }

  const lines: string[] = [];
  for (const [ref, qty] of nonFoilMap.entries()) {
    lines.push(`${qty} ${ref}`);
  }
  lines.sort();

  let totalQty = 0;
  const byRarity = { C: 0, R: 0, E: 0, U: 0 };
  for (const [ref, qty] of allMap.entries()) {
    totalQty += qty;
    const r = normalizedRarityCode(ref);
    if (r === 'C') byRarity.C += qty;
    else if (r === 'R1' || r === 'R2') byRarity.R += qty;
    else if (r === 'E') byRarity.E += qty;
    else if (r === 'U') byRarity.U += qty;
  }

  return {
    enabled,
    lineCount: allMap.size,
    totalQty,
    byRarity,
    updatedAt,
    text: lines.join('\n'),
  };
}

export function emptyCollectionSummary(enabled: boolean): CollectionSummary {
  return { enabled, lineCount: 0, totalQty: 0, byRarity: { C: 0, R: 0, E: 0, U: 0 }, updatedAt: null, text: '' };
}

/** Computes minimal batch add / quantity patch / delete id operations between current server entries and desired cards. */
export function diffCollectionEntries(
  existing: readonly RawCollectionEntry[],
  cards: readonly BulkCollectionCard[],
  preserveFoil: boolean,
): CollectionDiff {
  const desired = new Map<string, BulkCollectionCard>();
  for (const card of cards) {
    const ref = card.cardReference.trim().toUpperCase();
    if (!ref || !Number.isFinite(card.quantity)) continue;
    const qty = Math.min(COLLECTION_MAX, Math.round(card.quantity));
    if (qty <= 0) continue;
    const isFoil = Boolean(card.isFoil);
    const key = entryKey(ref, isFoil);
    const prev = desired.get(key);
    desired.set(key, {
      cardReference: ref,
      quantity: prev ? Math.min(COLLECTION_MAX, prev.quantity + qty) : qty,
      isFoil,
    });
  }

  const existingByKey = new Map<string, { id: number; quantity: number }>();
  const allExistingIds: number[] = [];
  for (const entry of existing) {
    const isFoil = Boolean(entry?.isFoil);
    if (preserveFoil && isFoil) continue;
    const id = Number(entry?.id ?? 0);
    if (Number.isSafeInteger(id) && id > 0) allExistingIds.push(id);
    const ref = typeof entry?.cardReference === 'string' ? entry.cardReference.trim().toUpperCase() : '';
    const qty = Number(entry?.quantity ?? 0);
    if (!ref || !Number.isSafeInteger(id) || id <= 0) continue;
    const key = entryKey(ref, isFoil);
    if (!existingByKey.has(key)) {
      existingByKey.set(key, { id, quantity: qty });
    }
  }

  const toAdd: BulkCollectionCard[] = [];
  const toPatch: { id: number; quantity: number }[] = [];
  const keptIds = new Set<number>();
  for (const [key, card] of desired.entries()) {
    const current = existingByKey.get(key);
    if (current) {
      keptIds.add(current.id);
      if (current.quantity !== card.quantity) {
        toPatch.push({ id: current.id, quantity: card.quantity });
      }
    } else {
      toAdd.push(card);
    }
  }
  const deleteIds = allExistingIds.filter((id) => !keptIds.has(id));
  return { toAdd, toPatch, deleteIds };
}

export interface PlaysetSummaryBucket {
  faction: string;
  cardSet: string;
  total: number;
  owned1: number;
  owned2: number;
  owned3: number;
  playsetComplete: number;
  zero?: number;
  one?: number;
  two?: number;
}

export interface PlaysetCardVersion {
  reference: string;
  collectorNumberFormatedId?: string;
  faction?: string | null;
  rarity?: string | null;
  transfuge?: boolean;
  owned: number;
  imagePath?: string | null;
}

export interface PlaysetCard {
  reference: string;
  baseReference?: string;
  name?: string | Record<string, string>;
  faction?: string | { code?: string };
  cardSet?: string | { reference?: string };
  rarity?: string | { reference?: string };
  quantity?: number;
  imagePath?: string | null;
  versions: PlaysetCardVersion[];
}

export interface PlaysetCardsSummary {
  totalOwned: number;
  totalVersions: number;
  ownedBuckets: {
    '0': number;
    '1-2': number;
    '3': number;
    '4plus': number;
  };
}

export interface PlaysetCardsQuery {
  page: number;
  itemsPerPage?: number;
  cardSets?: string[];
  factions?: string[];
  rarities?: string[];
  rarity?: string;
  copies?: string[] | string;
  name?: string;
}

export interface PlaysetCardsPage {
  cards: PlaysetCard[];
  totalItems: number;
  summary: PlaysetCardsSummary | null;
}

interface RawPlaysetBucket {
  faction: string;
  cardSet: string;
  total?: number;
  quantities?: { '0'?: number; '1'?: number; '2'?: number; '3+'?: number };
  owned1?: number;
  owned2?: number;
  owned3?: number;
  playsetComplete?: number;
  zero?: number;
  one?: number;
  two?: number;
  threePlus?: number;
}

interface RawPlaysetCardItem {
  baseReference?: string;
  reference?: string;
  name?: string | Record<string, string>;
  faction?: string | { code?: string };
  cardSet?: string | { reference?: string };
  rarity?: string | { reference?: string };
  quantity?: number;
  versions?: {
    reference: string;
    collectorNumberFormatedId?: string;
    faction?: string | null;
    rarity?: string | null;
    transfuge?: boolean;
    owned?: number;
    imagePath?: string | null;
  }[];
}

export interface RawPlaysetCardsResponse {
  items?: RawPlaysetCardItem[];
  member?: RawPlaysetCardItem[];
  cards?: RawPlaysetCardItem[];
  totalItems?: number;
  iter?: { total?: number };
  summary?: {
    totalOwned?: number;
    totalVersions?: number;
    ownedBuckets?: { '0'?: number; '1-2'?: number; '3'?: number; '4plus'?: number };
  } | null;
}

export function normalizeBuckets(raw: unknown): PlaysetSummaryBucket[] {
  let rows: RawPlaysetBucket[] = [];
  if (Array.isArray(raw)) {
    rows = raw as RawPlaysetBucket[];
  } else if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    for (const k of ['byFactionAndSet', 'buckets', 'groups', 'member', 'sets']) {
      if (Array.isArray(obj[k])) {
        rows = obj[k] as RawPlaysetBucket[];
        break;
      }
    }
  }
  return rows.map((b) => {
    const q = b.quantities;
    const zero = q?.['0'] ?? b.zero ?? 0;
    const owned1 = q?.['1'] ?? b.owned1 ?? b.one ?? 0;
    const owned2 = q?.['2'] ?? b.owned2 ?? b.two ?? 0;
    const owned3 = q?.['3+'] ?? b.owned3 ?? b.threePlus ?? b.playsetComplete ?? 0;
    const total = b.total ?? zero + owned1 + owned2 + owned3;
    return {
      faction: b.faction,
      cardSet: b.cardSet,
      total,
      owned1,
      owned2,
      owned3,
      playsetComplete: owned3,
      zero,
      one: owned1,
      two: owned2,
    };
  });
}

export function normalizePlaysetCard(item: RawPlaysetCardItem): PlaysetCard {
  const versions: PlaysetCardVersion[] =
    Array.isArray(item.versions) && item.versions.length > 0
      ? item.versions.map((v) => ({
          reference: v.reference,
          collectorNumberFormatedId: v.collectorNumberFormatedId,
          faction: v.faction ?? null,
          rarity: v.rarity ?? null,
          transfuge: v.transfuge,
          owned: Number(v.owned ?? 0),
          imagePath: null,
        }))
      : item.reference
        ? [
            {
              reference: item.reference,
              faction: typeof item.faction === 'string' ? item.faction : item.faction?.code ?? null,
              rarity: typeof item.rarity === 'string' ? item.rarity : item.rarity?.reference ?? null,
              owned: Number(item.quantity ?? 0),
              imagePath: null,
            },
          ]
        : [];
  const primary =
    versions.find((v) => v.rarity?.toUpperCase() === 'COMMON' || rarityOfReference(v.reference).toUpperCase() === 'C') ??
    versions[0];
  return {
    reference: primary?.reference ?? item.reference ?? item.baseReference ?? '',
    baseReference: item.baseReference,
    name: item.name,
    faction: item.faction ?? primary?.faction ?? undefined,
    cardSet: item.cardSet,
    rarity: item.rarity ?? primary?.rarity ?? undefined,
    quantity: primary?.owned ?? item.quantity ?? 0,
    imagePath: null,
    versions,
  };
}

export function normalizePlaysetSummary(rawSum: RawPlaysetCardsResponse['summary']): PlaysetCardsSummary | null {
  if (!rawSum?.ownedBuckets) return null;
  return {
    totalOwned: Number(rawSum.totalOwned ?? 0),
    totalVersions: Number(rawSum.totalVersions ?? 0),
    ownedBuckets: {
      '0': Number(rawSum.ownedBuckets['0'] ?? 0),
      '1-2': Number(rawSum.ownedBuckets['1-2'] ?? 0),
      '3': Number(rawSum.ownedBuckets['3'] ?? 0),
      '4plus': Number(rawSum.ownedBuckets['4plus'] ?? 0),
    },
  };
}
