import { convertToParamMap, type Params } from '@angular/router';
import { resetRuntimeConfigForTests, setRuntimeConfigForTests } from '../../../core/bootstrap/site-bootstrap.service';
import { defaultFilters } from './card-filters';
import { SUBTYPES } from './card-vocabulary';
import { SEARCH_URL_KEYS, filtersFromParams, filtersToParams, sourceFromParams } from './search-url';

/** The params `navigate` would write, `null` left out, then read back as the URL gives them. */
function roundTrip(params: Params) {
  const written = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== null));
  const map = convertToParamMap(written);
  return { get: (k: string) => map.get(k), getAll: (k: string) => map.getAll(k) };
}

describe('card browser URL', () => {
  it('writes nothing for the default filters', () => {
    const base = defaultFilters('all');
    const params = filtersToParams(base, base);
    expect(Object.values(params).every((v) => v === null)).toBe(true);
  });

  it('keeps the filters through a reload', () => {
    const base = defaultFilters('all');
    const f = {
      ...base,
      q: 'Kuraokami',
      factions: ['OR'],
      types: ['HERO', 'TOKEN'],
      sets: [],
      subtypes: ['ANIMAL'],
      forestPower: '0',
      noEffect: true,
      zeroPower: true,
      isErrated: true,
      costRelation: 'recall_gt' as const,
      artists: ['Zero Wen'],
      altArts: 'only' as const,
      promoSets: ['EOLECB'],
      outOfFaction: 'no' as const,
      order: 'name-asc' as const,
    };
    const params = filtersToParams(f, base);
    expect(params['set[]']).toEqual(['']);
    expect(params['forest']).toBe('0');
    const url = roundTrip(params);
    expect(filtersFromParams(base, url.getAll, url.get)).toEqual(f);
  });

  it('opens the links of the site’s former card search (including ?tab=unique)', () => {
    const map = convertToParamMap({
      tab: 'unique',
      'faction[]': ['AX', 'BR'],
      'type[]': ['TOKEN_MANA', 'PERMANENT', 'NOPE'],
      'variation[]': ['alt-art'],
      hasNoEffect: 'true',
      sort: 'set_date_desc',
      mountain: '2+',
    });
    expect(sourceFromParams((k) => map.get(k))).toBe('all');
    const f = filtersFromParams(defaultFilters('all'), (k) => map.getAll(k), (k) => map.get(k));
    expect(f).toMatchObject({
      factions: ['AX', 'BR'],
      rarities: ['UNIQUE'],
      types: ['TOKEN', 'LANDMARK_PERMANENT'],
      altArts: 'only',
      noEffect: true,
      mountainPower: '2+',
      order: 'setDate-desc',
    });
    expect(f.sets).toContain('COREKS');
  });

  it('accepts custom and historical Frontier season format ids from ?format= URLs', () => {
    const map = convertToParamMap({ format: 'frontier' });
    expect(filtersFromParams(defaultFilters('all'), (k) => map.getAll(k), (k) => map.get(k)).environment).toBe('frontier');
    setRuntimeConfigForTests({ uniquesFrontierFormat: 'frontier_s05' });
    try {
      const currentMap = convertToParamMap({ format: 'frontier_s05' });
      expect(filtersFromParams(defaultFilters('all'), (k) => currentMap.getAll(k), (k) => currentMap.get(k)).environment).toBe('frontier');
      const pastMap = convertToParamMap({ format: 'frontier_s04' });
      expect(filtersFromParams(defaultFilters('all'), (k) => pastMap.getAll(k), (k) => pastMap.get(k)).environment).toBe('frontier');
    } finally {
      resetRuntimeConfigForTests();
    }
  });

  it('auto-includes COREKS when ?rarity[]=UNIQUE is present without set[], and accepts F rarity & NE faction aliases', () => {
    const uniqueUrl = convertToParamMap({ 'rarity[]': ['UNIQUE'] });
    const parsedUnique = filtersFromParams(defaultFilters('all', null, true), (k) => uniqueUrl.getAll(k), (k) => uniqueUrl.get(k));
    expect(parsedUnique.rarities).toEqual(['UNIQUE']);
    expect(parsedUnique.sets).toContain('COREKS');

    const explicitSets = convertToParamMap({ 'rarity[]': ['UNIQUE'], 'set[]': ['EOLE'] });
    expect(filtersFromParams(defaultFilters('all', null, true), (k) => explicitSets.getAll(k), (k) => explicitSets.get(k)).sets).toEqual(['EOLE']);

    const aliases = convertToParamMap({ 'rarity[]': ['F'], 'faction[]': ['NE'] });
    const parsedAliases = filtersFromParams(defaultFilters('all', null, true), (k) => aliases.getAll(k), (k) => aliases.get(k));
    expect(parsedAliases.rarities).toEqual(['RARE']);
    expect(parsedAliases.factions).toEqual(['NE']);

    const bareKeys = convertToParamMap({ rarity: 'RARE', faction: ['AX', 'BR'], set: 'CORE' });
    const parsedBare = filtersFromParams(defaultFilters('all', null, true), (k) => bareKeys.getAll(k), (k) => bareKeys.get(k));
    expect(parsedBare.rarities).toEqual(['RARE']);
    expect(parsedBare.factions).toEqual(['AX', 'BR']);
    expect(parsedBare.sets).toEqual(['CORE']);
    const normalized = filtersToParams(parsedBare, defaultFilters('all', null, true));
    expect(normalized['rarity[]']).toEqual(['RARE']);
    expect(normalized['rarity']).toBeNull();
  });

  it('prefers ?source= and falls back to « Toutes les cartes »', () => {
    expect(sourceFromParams((k) => ({ source: 'owned', tab: 'unique' })[k] ?? null)).toBe('owned');
    expect(sourceFromParams((k) => ({ source: 'nope' })[k] ?? null)).toBe('all');
    expect(sourceFromParams(() => null)).toBe('all');
    expect(sourceFromParams((k) => ({ tab: 'toString' })[k] ?? null)).toBe('all');
    expect(sourceFromParams((k) => ({ tab: 'constructor' })[k] ?? null)).toBe('all');
    expect(sourceFromParams((k) => ({ tab: '__proto__' })[k] ?? null)).toBe('all');
  });

  it('infers owned source from defaultFilters("owned"), avoids ?source=owned&tab=unique clobber, and validates/normalizes URL lists', () => {
    const ownedBase = defaultFilters('owned');
    expect(filtersToParams(ownedBase, ownedBase)['source']).toBe('owned');

    const mixedMap = convertToParamMap({ source: 'owned', tab: 'unique' });
    expect(filtersFromParams(ownedBase, (k) => mixedMap.getAll(k), (k) => mixedMap.get(k)).rarities).toEqual([
      'COMMON',
      'RARE',
      'EXALTED',
      'UNIQUE',
    ]);

    const dirtyMap = convertToParamMap({
      'faction[]': ['ax', 'AX', 'NOPE'],
      'rarity[]': ['c', 'R1', 'R2', 'e', 'u', 'FOO', 'R'],
      'set[]': ['core', 'CORE', 'BOGUS'],
      'subtype[]': ['animal', 'UNKNOWN'],
      'promoSet[]': ['eolecb', 'BAD'],
    });
    const parsed = filtersFromParams(defaultFilters('all'), (k) => dirtyMap.getAll(k), (k) => dirtyMap.get(k));
    expect(parsed.factions).toEqual(['AX']);
    expect(parsed.rarities).toEqual(['COMMON', 'RARE', 'EXALTED', 'UNIQUE']);
    expect(parsed.sets).toEqual(['CORE']);
    expect(parsed.subtypes).toEqual(['ANIMAL']);
    expect(parsed.promoSets).toEqual(['EOLECB']);
  });

  it('includes legacy URL keys in SEARCH_URL_KEYS so reset clears them, while preserving active account source tabs', () => {
    expect(SEARCH_URL_KEYS).toEqual(expect.arrayContaining(['tab', 'format', 'variation[]', 'promo', 'source', 'isErrated', 'costRelation']));
    const resetAll = filtersToParams(defaultFilters('all'), defaultFilters('all'));
    expect(resetAll['tab']).toBeNull();
    expect(resetAll['format']).toBeNull();
    expect(resetAll['variation[]']).toBeNull();
    expect(resetAll['promo']).toBeNull();
    expect(resetAll['source']).toBeNull();

    const ownedParams = filtersToParams(defaultFilters('owned'), defaultFilters('owned'), 'owned');
    expect(ownedParams['tab']).toBeNull();
    expect(ownedParams['source']).toBe('owned');

    // The digital collection shows alt arts by default: leaving them out is what the URL has to remember.
    const browse = defaultFilters('owned', null, true);
    expect(filtersToParams(browse, browse, 'owned')['prints']).toBeNull();
    expect(filtersToParams({ ...browse, altArts: 'off' }, browse, 'owned')['prints']).toBe('off');
    const reloaded = filtersFromParams(browse, () => [], (k) => (k === 'prints' ? 'off' : k === 'source' ? 'owned' : null));
    expect(reloaded.altArts).toBe('off');
    expect(filtersFromParams(browse, () => [], (k) => (k === 'source' ? 'owned' : null))).toMatchObject({ altArts: 'with', sets: [] });

    const collectionParams = filtersToParams(defaultFilters('collection'), defaultFilters('collection'), 'collection');
    expect(collectionParams['tab']).toBeNull();
    expect(collectionParams['source']).toBe('collection');
  });
});

describe('subtypes', () => {
  it('leaves out the « #Bureaucrate# » entry of the data', () => {
    expect(SUBTYPES.map((s) => s.code)).not.toContain('BUREAUCRATOOF');
    expect(SUBTYPES.map((s) => s.code)).toContain('BUREAUCRAT');
  });
});
