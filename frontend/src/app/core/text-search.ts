const COMBINING_MARKS = /\p{Mn}/gu;

export const MAX_SEARCH_TERMS = 10;

export interface TextFilter {
  readonly isEmpty: boolean;
  readonly terms: readonly string[];
  matches(haystack: string): boolean;
}

/**
 * Folds case, Unicode diacritics, common ligatures (`œ`/`æ`/`ß`/`ẞ`), non-NFD Latin letters
 * (`ø`/`ł`/`đ`/`ð`/`ħ`/`ı`/`ŧ`/`þ`), and curly apostrophes into a comparable search string
 * (`Élémentaire de Kélon` → `elementaire de kelon`, `GROẞER` → `grosser`, `Cœur` → `coeur`).
 */
export function normalizeSearch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ß/g, 'ss')
    .replace(/þ/g, 'th')
    .replace(/ø/g, 'o')
    .replace(/[łŀ]/g, 'l')
    .replace(/[đð]/g, 'd')
    .replace(/ħ/g, 'h')
    .replace(/ı/g, 'i')
    .replace(/ŧ/g, 't')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '');
}

const EMPTY_FILTER: TextFilter = {
  isEmpty: true,
  terms: [],
  matches: () => true,
};

/**
 * Parses a raw query once into a deduplicated, capped filter so callers inside `.filter(...)`
 * loops do not re-normalize and re-split the query for every item.
 */
export function parseSearchFilter(query: string): TextFilter {
  const q = normalizeSearch(query).trim();
  if (!q) return EMPTY_FILTER;

  const seen = new Set<string>();
  const terms: string[] = [];
  for (const term of q.split(/\s+/)) {
    if (!term || seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
    if (terms.length >= MAX_SEARCH_TERMS) break;
  }

  if (terms.length === 0) return EMPTY_FILTER;
  return {
    isEmpty: false,
    terms,
    matches(haystack: string): boolean {
      const h = normalizeSearch(haystack);
      if (!h) return false;
      return terms.every((term) => h.includes(term));
    },
  };
}

/**
 * Returns true when every whitespace-separated term in `query` appears in `haystack`
 * after case and accent folding.
 */
export function matchesSearch(haystack: string, query: string): boolean {
  return parseSearchFilter(query).matches(haystack);
}
