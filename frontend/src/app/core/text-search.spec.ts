import { describe, expect, it } from 'vitest';
import { MAX_SEARCH_TERMS, matchesSearch, normalizeSearch, parseSearchFilter } from './text-search';

describe('text-search', () => {
  it('folds case, diacritics, ligatures, non-NFD Latin letters, and curly apostrophes', () => {
    expect(normalizeSearch('Élémentaire de Kélon')).toBe('elementaire de kelon');
    expect(normalizeSearch('E\u0301le\u0301mentaire de Ke\u0301lon')).toBe('elementaire de kelon');
    expect(normalizeSearch('Vaike, l’Énergéticienne')).toBe("vaike, l'energeticienne");
    expect(normalizeSearch('Cœur de Forêt')).toBe('coeur de foret');
    expect(normalizeSearch('Æther')).toBe('aether');
    expect(normalizeSearch('Großer Bwa')).toBe('grosser bwa');
    expect(normalizeSearch('GROẞER BWA')).toBe('grosser bwa');
    expect(normalizeSearch('Søren Łódź Đorđe Þór Ștefan')).toBe('soren lodz dorde thor stefan');
    expect(normalizeSearch('café ﬁnal')).toBe('cafe final');
    expect(normalizeSearch('Пётр άλφα')).toBe('петр αλφα');
  });

  it('matches case-insensitively, accent-insensitively, and across multiple terms', () => {
    expect(matchesSearch('Martengale', 'mar')).toBe(true);
    expect(matchesSearch('Amarok', 'MAR')).toBe(true);
    expect(matchesSearch('Élémentaire de Kélon', 'elementaire')).toBe(true);
    expect(matchesSearch('Élémentaire de Kélon', 'kelon elem')).toBe(true);
    expect(matchesSearch('Dédale', 'dedale')).toBe(true);
    expect(matchesSearch('GROẞER BWA', 'grosser')).toBe(true);
    expect(matchesSearch('Søren Łódź', 'soren lodz')).toBe(true);
    expect(matchesSearch('Amarok', 'martengale')).toBe(false);
    expect(matchesSearch('Martengale', '   ')).toBe(true);
    expect(matchesSearch('Martengale', '\u0301')).toBe(true);
  });

  it('deduplicates and caps terms in parseSearchFilter', () => {
    const deduped = parseSearchFilter('Élémentaire ELEMENTAIRE elementaire \u0301');
    expect(deduped.isEmpty).toBe(false);
    expect(deduped.terms).toEqual(['elementaire']);

    const capped = parseSearchFilter('t1 t2 t3 t4 t5 t6 t7 t8 t9 t10 t11 t12');
    expect(capped.terms.length).toBe(MAX_SEARCH_TERMS);

    expect(parseSearchFilter('   ').isEmpty).toBe(true);
    expect(parseSearchFilter('\u0301').isEmpty).toBe(true);
  });
});
