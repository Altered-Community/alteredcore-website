import asciiFolder from 'fold-to-ascii';

const COMBINING_MARKS = /\p{Mn}/gu;

export const MAX_SEARCH_TERMS = 10;

export interface TextFilter {
  readonly isEmpty: boolean;
  readonly terms: readonly string[];
  matches(haystack: string): boolean;
}

/**
 * Folds case, Unicode diacritics (NFC and NFD), ligatures (`œ`/`æ`/`ß`/`ẞ`), non-NFD Latin
 * letters (`ø`/`ł`/`đ`/`ð`/`ħ`/`ı`/`ŧ`/`þ`/`ș`), and curly apostrophes using Apache Lucene's
 * ASCIIFoldingFilter (`fold-to-ascii`).
 */
export function normalizeSearch(s: string): string {
  return asciiFolder.foldMaintaining(s.normalize('NFD').replace(COMBINING_MARKS, '')).toLowerCase();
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
