import {
  addTier,
  emptyRanking,
  moveHero,
  moveTier,
  normalizeRanking,
  removeTier,
  setTitle,
  shiftHero,
  tierOf,
  unrankAll,
  updateTier,
  type Ranking,
} from './ranking';

function ranking(rows: Record<string, string[]>): Ranking {
  const r = emptyRanking();
  return { ...r, tiers: r.tiers.map((t) => ({ ...t, heroes: rows[t.name] ?? [] })) };
}

const heroesOf = (r: Ranking, name: string) => r.tiers.find((t) => t.name === name)?.heroes;

describe('moveHero', () => {
  it('ranks a hero from the pool at the given place', () => {
    const r = moveHero(ranking({ S: ['a', 'b'] }), 'x', 't0', 1);
    expect(heroesOf(r, 'S')).toEqual(['a', 'x', 'b']);
  });

  it('reorders inside a tier, the index being the final place', () => {
    const r = ranking({ S: ['a', 'b', 'c', 'd'] });
    expect(heroesOf(moveHero(r, 'a', 't0', 2), 'S')).toEqual(['b', 'c', 'a', 'd']);
    expect(heroesOf(moveHero(r, 'd', 't0', 0), 'S')).toEqual(['d', 'a', 'b', 'c']);
  });

  it('moves between tiers and back to the pool', () => {
    let r = moveHero(ranking({ S: ['a', 'b'], A: ['c'] }), 'a', 't1', 0);
    expect(heroesOf(r, 'S')).toEqual(['b']);
    expect(heroesOf(r, 'A')).toEqual(['a', 'c']);
    r = moveHero(r, 'c', null);
    expect(tierOf(r, 'c')).toBeNull();
  });

  it('appends without an index and ignores an unknown tier', () => {
    const r = ranking({ S: ['a'] });
    expect(heroesOf(moveHero(r, 'b', 't0'), 'S')).toEqual(['a', 'b']);
    expect(moveHero(r, 'b', 'nope')).toBe(r);
  });

  it('returns the same ranking reference on no-op moves', () => {
    const r = ranking({ S: ['a', 'b'] });
    expect(moveHero(r, 'unranked', null)).toBe(r);
    expect(moveHero(r, 'a', 't0', 0)).toBe(r);
    expect(moveHero(r, 'b', 't0')).toBe(r);
  });
});

describe('shiftHero', () => {
  it('moves one place and stops at the ends', () => {
    const r = ranking({ S: ['a', 'b', 'c'] });
    expect(heroesOf(shiftHero(r, 'b', -1), 'S')).toEqual(['b', 'a', 'c']);
    expect(heroesOf(shiftHero(r, 'b', 1), 'S')).toEqual(['a', 'c', 'b']);
    expect(shiftHero(r, 'a', -1)).toBe(r);
    expect(shiftHero(r, 'z', 1)).toBe(r);
  });

  it('skips unknown hero ids when visibleIds is provided', () => {
    const visible = new Set(['a', 'b']);
    const leading = ranking({ S: ['ghost', 'a', 'b', 'ghost2'] });
    expect(shiftHero(leading, 'a', -1, visible)).toBe(leading);
    expect(shiftHero(leading, 'b', 1, visible)).toBe(leading);

    const gapped = ranking({ S: ['ghost', 'a', 'mid-ghost', 'b', 'tail-ghost'] });
    const right = shiftHero(gapped, 'a', 1, visible);
    expect(heroesOf(right, 'S')?.filter((id) => visible.has(id))).toEqual(['b', 'a']);
    const left = shiftHero(right, 'a', -1, visible);
    expect(heroesOf(left, 'S')?.filter((id) => visible.has(id))).toEqual(['a', 'b']);
  });
});

describe('tiers', () => {
  it('renames and recolours, keeping the old name when the new one is blank', () => {
    const r = updateTier(emptyRanking(), 't0', { name: '  Top  ', color: 'blue' });
    expect(r.tiers[0]).toMatchObject({ name: 'Top', color: 'blue' });
    const sameBlank = updateTier(r, 't0', { name: '   ' });
    expect(sameBlank).toBe(r);
    expect(sameBlank.tiers[0].name).toBe('Top');
    expect(updateTier(r, 't0', { color: 'blue' })).toBe(r);
    expect(updateTier(r, 't0', { name: 'Top' })).toBe(r);
    expect(updateTier(r, 'missing', { name: 'X' })).toBe(r);
  });

  it('keeps reference identity on no-op removeTier, setTitle, and unrankAll', () => {
    const r = setTitle(emptyRanking(), '  My Tiers  ');
    expect(r.title).toBe('My Tiers');
    expect(setTitle(r, 'My Tiers')).toBe(r);
    expect(setTitle(r, '  My Tiers  ')).toBe(r);
    expect(removeTier(r, 'unknown-tier')).toBe(r);
    expect(unrankAll(r)).toBe(r);
  });

  it('adds, moves and removes tiers; removed heroes return to the pool', () => {
    let r = addTier(ranking({ S: ['a'] }), 'E', 'e');
    expect(r.tiers.map((t) => t.name)).toEqual(['S', 'A', 'B', 'C', 'D', 'E']);
    r = moveTier(r, 'e', -1);
    expect(r.tiers.map((t) => t.name)).toEqual(['S', 'A', 'B', 'C', 'E', 'D']);
    r = removeTier(r, 't0');
    expect(tierOf(r, 'a')).toBeNull();
  });

  it('keeps the last tier', () => {
    const one: Ranking = { title: '', tiers: [emptyRanking().tiers[0]] };
    expect(removeTier(one, 't0')).toBe(one);
  });

  it('unranks every hero but keeps the tiers', () => {
    const r = unrankAll(ranking({ S: ['a'], B: ['b'] }));
    expect(r.tiers.every((t) => t.heroes.length === 0)).toBe(true);
    expect(r.tiers).toHaveLength(5);
  });
});

describe('normalizeRanking', () => {
  it('falls back to the default tiers', () => {
    expect(normalizeRanking(null)).toEqual(emptyRanking());
    expect(normalizeRanking({ tiers: [] }).tiers).toHaveLength(5);
  });

  it('drops duplicates and invalid values', () => {
    const r = normalizeRanking({
      title: 42,
      tiers: [
        { id: 'a', name: 'S', color: 'pink', heroes: ['x', 'x', 3] },
        { id: 'a', name: 'dup', color: 'red', heroes: [] },
        { id: 'b', name: '', color: 'red', heroes: ['x', 'y'] },
      ],
    });
    expect(r.title).toBe('');
    expect(r.tiers).toEqual([
      { id: 'a', name: 'S', color: 'grey', heroes: ['x'] },
      { id: 'b', name: '?', color: 'red', heroes: ['y'] },
    ]);
  });
});
