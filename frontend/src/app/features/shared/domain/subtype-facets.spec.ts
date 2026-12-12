import { defaultFilters } from './card-filters';
import { subtypeFacetParams } from './subtype-facets';

describe('subtype facets query', () => {
  it('counts « Toutes les cartes » with its filters, the subtypes left out', () => {
    const f = { ...defaultFilters('all'), factions: ['YZ'], subtypes: ['MAGE'], q: 'kadigir' };
    const hp = subtypeFacetParams('all', f, null)!;
    expect(hp.getAll('faction[]')).toEqual(['YZ']);
    expect(hp.get('q')).toBe('kadigir');
    expect(hp.getAll('cardType[]')).toEqual(['CHARACTER', 'SPELL', 'LANDMARK_PERMANENT', 'EXPEDITION_PERMANENT']);
    expect(hp.has('subTypes[]')).toBe(false);
  });

  it('counts the Uniques when selected in rarity filter, in the editor hero’s faction', () => {
    const hp = subtypeFacetParams('all', { ...defaultFilters('all'), rarities: ['UNIQUE'], subtypes: ['MAGE'] }, 'LY')!;
    expect(hp.getAll('rarity[]')).toEqual(['UNIQUE']);
    expect(hp.getAll('faction[]')).toEqual(['LY']);
    expect(hp.has('subTypes[]')).toBe(false);
  });

  it('counts with « Out of faction » for all cards and Uniques', () => {
    expect(subtypeFacetParams('all', { ...defaultFilters('all'), outOfFaction: 'no' }, null)?.get('outOfFaction')).toBe('false');
    expect(subtypeFacetParams('all', { ...defaultFilters('all'), rarities: ['UNIQUE'], outOfFaction: 'yes' }, 'LY')?.get('outOfFaction')).toBe('true');
  });

  it('has no count for the account tabs (the site’s endpoints)', () => {
    expect(subtypeFacetParams('collection', defaultFilters('collection'), null)).toBeNull();
    expect(subtypeFacetParams('owned', defaultFilters('owned'), null)).toBeNull();
    expect(subtypeFacetParams('favorites', defaultFilters('favorites'), null)).toBeNull();
  });

  it('has no count for direct card reference or collector-number lookups', () => {
    expect(subtypeFacetParams('all', { ...defaultFilters('all'), q: 'ALT_CORE_B_AX_07_U_1' }, null)).toBeNull();
    expect(subtypeFacetParams('all', { ...defaultFilters('all'), q: 'BTG-AX-004-U-1' }, null)).toBeNull();
  });
});
