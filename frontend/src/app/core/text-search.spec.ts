import { describe, expect, it } from 'vitest';
import { matchesSearch, normalizeSearch } from './text-search';

describe('text-search', () => {
  it('folds case, diacritics, ligatures, and curly apostrophes', () => {
    expect(normalizeSearch('Élémentaire de Kélon')).toBe('elementaire de kelon');
    expect(normalizeSearch('Vaike, l’Énergéticienne')).toBe("vaike, l'energeticienne");
    expect(normalizeSearch('Cœur de Forêt')).toBe('coeur de foret');
  });

  it('matches case-insensitively, accent-insensitively, and across multiple terms', () => {
    expect(matchesSearch('Martengale', 'mar')).toBe(true);
    expect(matchesSearch('Amarok', 'MAR')).toBe(true);
    expect(matchesSearch('Élémentaire de Kélon', 'elementaire')).toBe(true);
    expect(matchesSearch('Élémentaire de Kélon', 'kelon elem')).toBe(true);
    expect(matchesSearch('Dédale', 'dedale')).toBe(true);
    expect(matchesSearch('Amarok', 'martengale')).toBe(false);
    expect(matchesSearch('Martengale', '   ')).toBe(true);
  });
});
