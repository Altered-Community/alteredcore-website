const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * Folds case, Unicode diacritics, common ligatures (`œ`/`æ`/`ß`), and curly apostrophes into a
 * comparable search string (`Élémentaire de Kélon` → `elementaire de kelon`, `Cœur` → `coeur`).
 */
export function normalizeSearch(s: string): string {
  return s
    .replace(/[’‘]/g, "'")
    .replace(/[Ææ]/g, 'ae')
    .replace(/[Œœ]/g, 'oe')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase();
}

/**
 * Returns true when every whitespace-separated term in `query` appears in `haystack`
 * after case and accent folding.
 */
export function matchesSearch(haystack: string, query: string): boolean {
  const q = normalizeSearch(query).trim();
  if (!q) return true;
  const h = normalizeSearch(haystack);
  if (!h) return false;
  return q.split(/\s+/).every((term) => h.includes(term));
}
