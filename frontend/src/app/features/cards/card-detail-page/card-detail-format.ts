import { isUniqueInstanceReference } from '@ac/card-renderer/cdn';
import { factionOfReference, rarityOfReference } from '../../shared/domain/card-art';
import type { CardGroupLore, CardGroupRuling, ReminderMode } from '../../shared/domain/card-catalog.service';
import { CARD_SETS } from '../../shared/domain/card-filters';
import { PROMO_SETS, VARIATIONS, termLabel } from '../../shared/domain/card-vocabulary';
import { THREE_LANDMARK_HERO_RE, type Card, type Deck, type Localized } from '../../shared/domain/models';
import { rarityOf } from '../../../ui/metier/card-models';

export const REMINDER_STORAGE_KEY = 'acCardReminders';
export const REMINDER_MODES: readonly ReminderMode[] = ['printed', 'beginner', 'expert'];

export function parseReminderMode(raw: string | null | undefined): ReminderMode | null {
  const norm = (raw ?? '').trim().toLowerCase();
  return REMINDER_MODES.includes(norm as ReminderMode) ? (norm as ReminderMode) : null;
}

export function readStoredReminderMode(storage: Storage | undefined): ReminderMode {
  try {
    return parseReminderMode(storage?.getItem(REMINDER_STORAGE_KEY)) ?? 'printed';
  } catch {
    return 'printed';
  }
}

export function writeStoredReminderMode(storage: Storage | undefined, mode: ReminderMode): void {
  try {
    storage?.setItem(REMINDER_STORAGE_KEY, mode);
  } catch {
    /* ignore private-mode or quota errors */
  }
}

export function isUniqueCardRef(reference: string): boolean {
  return isUniqueInstanceReference(reference) || rarityOfReference(reference).toUpperCase().startsWith('U');
}

export function formatCollectorNumber(rawNumber: string | undefined, cardLang: string): string | null {
  const raw = rawNumber?.trim();
  if (!raw) return null;
  const loc = cardLang.trim().toUpperCase().slice(0, 2);
  if (/^(EN|FR|ES|DE|IT)$/.test(loc) && /-(?:EN|FR|ES|DE|IT)$/i.test(raw)) {
    return raw.replace(/-(?:EN|FR|ES|DE|IT)$/i, `-${loc}`);
  }
  return raw;
}

export function resolveSetLabel(
  cardLang: string,
  ref: string | undefined,
  fallbackName?: string,
  localizedNames?: Localized,
  englishOnly = false,
): string {
  const lang = cardLang.trim().toLowerCase().slice(0, 2) || 'en';
  const fromMap = localizedNames?.[lang]?.trim();
  const fallback = fallbackName?.trim();
  const localizedApiName = localizedNames
    ? fromMap
    : !englishOnly || lang === 'en'
      ? fallback
      : undefined;
  if (localizedApiName && (!ref || localizedApiName.toLowerCase() !== ref.toLowerCase())) {
    return localizedApiName;
  }
  if (ref) {
    const mainSet = CARD_SETS.find((s) => s.reference === ref);
    if (mainSet) return mainSet.name;
    const promoSet = PROMO_SETS.find((s) => s.code === ref);
    if (promoSet) return termLabel(promoSet);
  }
  return fromMap || fallback || ref || '';
}

export function resolveVariationLabel(variation: string | undefined): string {
  if (!variation || variation === 'standard') return '';
  const v = VARIATIONS.find((item) => item.code === variation);
  return v ? termLabel(v) : variation;
}

export function formatRulingDate(rule: CardGroupRuling): string {
  const raw = rule.rulingDate || rule.createdAt || '';
  return raw ? String(raw).slice(0, 10) : '';
}

export function splitLoreParagraphs(entry: CardGroupLore): string[] {
  if (!entry.story) return [];
  return entry.story
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function formatLoreAttribution(entry: CardGroupLore): string {
  return [entry.narrator, entry.date].filter(Boolean).join(', ');
}

export function formatBiomeStat(c: Card, key: 'forest' | 'mountain' | 'ocean'): string | null {
  const dp = c.displayPowers?.[key];
  if (dp !== undefined && dp !== null) {
    return String(dp).replace(/^#(.+)#$/, '$1');
  }
  const raw = key === 'forest' ? c.forestPower : key === 'mountain' ? c.mountainPower : c.oceanPower;
  return raw !== undefined && raw !== null ? String(raw) : null;
}

/** FUGUE Signature Tokens carry a positive Reserve cost (`MAIN_COST = null, RECALL_COST = 1|2`). */
export function hasTokenRecallCost(c: Card): boolean {
  return (
    c.cardType?.reference?.toUpperCase() === 'TOKEN'
    && typeof c.recallCost === 'number'
    && Number.isFinite(c.recallCost)
    && c.recallCost > 0
  );
}

/** Only non-Exalted Characters have Unique variants in Altered. */
export function canSearchUniques(c: Card): boolean {
  const type = c.cardType?.reference?.toUpperCase() ?? '';
  return type === 'CHARACTER' && rarityOf(c) !== 'EXALTED';
}

export function heroReserveLimitOf(c: Card): number {
  return typeof c.reserve === 'number' && Number.isFinite(c.reserve) && c.reserve > 0 ? c.reserve : 2;
}

export function heroLandmarkLimitOf(c: Card | undefined, fallbackRef: string): number {
  if (typeof c?.permanent === 'number' && Number.isFinite(c.permanent) && c.permanent > 0) return c.permanent;
  const ref = c?.reference || fallbackRef;
  return THREE_LANDMARK_HERO_RE.test(ref) ? 3 : 2;
}

export function deckFactionCodeOf(d: Deck): string {
  if (d.hero?.faction) return d.hero.faction;
  const heroRef = d.stats?.hero?.reference ?? d.hero?.reference ?? '';
  return heroRef ? factionOfReference(heroRef) : '';
}
