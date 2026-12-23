import { type DeckListItem } from '../shared/domain/deck-view';
import { uiLocale } from '../../core/i18n/locale.service';
import { parseSearchFilter } from '../../core/text-search';
import type { AcOption } from '../../ui/fields';
import { FACTIONS } from '../../ui/metier/factions';

export type Visibility = 'all' | 'public' | 'private';

/** « Mes decks »: active decks, or archived ones (`isDraft`: hidden in BGA). */
export type DeckStatus = 'active' | 'archived';

export type DeckSort = 'updated' | 'updated-asc' | 'created' | 'created-asc' | 'name' | 'name-desc' | 'likes';

export interface DeckFilters {
  q: string;
  format: string;
  hero: string;
  visibility: Visibility;
  /** « Mes decks » only (the community list shows archived public decks too). */
  status: DeckStatus;
  factions: string[];
  sort: DeckSort;
  /** Community tab: illegal decks are hidden (on by default). */
  legalOnly: boolean;
  /** Community tab: decks played in a BGA tournament only. */
  tournament: boolean;
  /** Community tab: canonical reference of a card the decks must hold (`''`: any). */
  card: string;
}

export const EMPTY_DECK_FILTERS: DeckFilters = {
  q: '',
  format: '',
  hero: '',
  visibility: 'all',
  status: 'active',
  factions: [],
  sort: 'updated',
  legalOnly: true,
  tournament: false,
  card: '',
};

/** The decks that match the filters, in the order of `items` (`f.sort` is not used). */
export function matchDecks(items: DeckListItem[], f: DeckFilters): DeckListItem[] {
  const nameFilter = parseSearchFilter(f.q);
  return items.filter(
    (d) =>
      (nameFilter.isEmpty || nameFilter.matches(`${d.name} ${d.hero?.name ?? ''}`)) &&
      (!f.format || d.format === f.format) &&
      (!f.hero || d.hero?.name === f.hero) &&
      (f.visibility === 'all' || (f.visibility === 'public') === d.isPublic) &&
      (!f.factions.length || (!!d.hero && f.factions.includes(d.hero.faction))),
  );
}

/** The decks that match the filters, sorted by `f.sort`; ties go to the most recently modified. */
export function filterDecks(items: DeckListItem[], f: DeckFilters): DeckListItem[] {
  const time = (d: string) => Date.parse(d) || 0;
  const byUpdate = (a: DeckListItem, b: DeckListItem) => time(b.updatedAt) - time(a.updatedAt);
  return matchDecks(items, f).sort((a, b) => {
    switch (f.sort) {
      case 'name':
        return a.name.localeCompare(b.name, uiLocale());
      case 'name-desc':
        return b.name.localeCompare(a.name, uiLocale());
      case 'likes':
        return b.likes - a.likes || byUpdate(a, b);
      case 'created':
        return time(b.createdAt) - time(a.createdAt) || byUpdate(a, b);
      case 'created-asc':
        return time(a.createdAt) - time(b.createdAt) || byUpdate(b, a);
      case 'updated':
        return byUpdate(a, b);
      case 'updated-asc':
        return byUpdate(b, a);
    }
  });
}

/** A hero of the hero filter: `value` is what the filter holds (a name, or a reference on the community tab). */
export interface HeroChoice {
  value: string;
  label: string;
  faction: string;
}

/**
 * Hero filter options, grouped by faction in the order of the faction chips (as on the site's decks page), limited to
 * `factions` when some are selected. `choices` keep their order inside a faction.
 */
export function heroOptions(choices: HeroChoice[], factions: string[], allLabel: string): AcOption[] {
  const grouped = FACTIONS.filter((f) => !factions.length || factions.includes(f.code)).flatMap((f) =>
    choices.filter((h) => h.faction === f.code).map((h) => ({ value: h.value, label: h.label, group: f.name, color: f.color })),
  );
  return [{ value: '', label: allLabel }, ...grouped];
}
