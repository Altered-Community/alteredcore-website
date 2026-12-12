import type { HttpParams } from '@angular/common/http';
import { toSearchParams, type CardSource, type SearchFilters } from './card-filters';
import { buildUnifiedSearchParams } from './card-catalog.service';
import { looksLikeCollectorNumber, looksLikeReference } from './card-suggestions';

/**
 * Query of `GET /api/v2/search/facets` for the subtypes still giving cards with the other filters of a tab: the tab's
 * own search query (the API ignores paging and sorting, and counts without `subTypes[]`). « Toutes les cartes » sends
 * the unified search's filters (including effects, support, Frontier, rarities). The account tabs (the site's
 * endpoints) and direct reference / collector-number lookups have no such count: `null`, the full list.
 */
export function subtypeFacetParams(source: CardSource, filters: SearchFilters, faction: string | null, browse = faction === null): HttpParams | null {
  if (source !== 'all') return null;
  const q = filters.q.trim();
  if (q && (looksLikeReference(q) || looksLikeCollectorNumber(q))) return null;
  const withoutSubtypes = { ...filters, subtypes: [] };
  return buildUnifiedSearchParams(toSearchParams(withoutSubtypes, faction, 1, 1, browse));
}
