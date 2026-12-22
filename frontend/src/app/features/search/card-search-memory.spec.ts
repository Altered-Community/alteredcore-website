import { TestBed } from '@angular/core/testing';
import { defaultFilters } from '../shared/domain/card-filters';
import { CardSearchMemory } from './card-search-memory';

describe('CardSearchMemory', () => {
  beforeEach(() => {
    sessionStorage.clear();
    TestBed.resetTestingModule();
  });

  it('remembers the last tab and the filters of each tab, per deck', () => {
    const memory = TestBed.inject(CardSearchMemory);
    expect(memory.source('d1')).toBeNull();
    expect(memory.filters('d1', 'all', 'standard')).toBeUndefined();

    const all = { ...defaultFilters('all', 'standard'), q: 'Sierra', mainCost: '3' };
    const favorites = { ...defaultFilters('favorites', 'standard'), q: 'Kojo' };
    memory.save('d1', 'all', all, 'standard');
    memory.save('d1', 'favorites', favorites, 'standard');

    expect(memory.source('d1')).toBe('favorites');
    expect(memory.filters('d1', 'all', 'standard')).toEqual(all);
    expect(memory.filters('d1', 'favorites', 'standard')).toEqual(favorites);
    expect(memory.source('d2')).toBeNull();
  });

  it('survives a new instance (a reload) through sessionStorage', () => {
    const all = { ...defaultFilters('all', 'standard'), q: 'Sierra' };
    TestBed.inject(CardSearchMemory).save('d1', 'all', all, 'standard');
    TestBed.resetTestingModule();
    expect(TestBed.inject(CardSearchMemory).filters('d1', 'all', 'standard')).toEqual(all);
  });

  it('follows a format change on the unified tab (Frontier), other filters kept', () => {
    const memory = TestBed.inject(CardSearchMemory);
    memory.save('d1', 'all', { ...defaultFilters('all', 'standard'), q: 'Sierra' }, 'standard');
    expect(memory.filters('d1', 'all', 'frontier')).toMatchObject({ q: 'Sierra', environment: 'frontier' });
  });

  it('handles corrupt sessionStorage JSON lacking tabs and merges partial legacy filter schemas over defaults (WND-007)', () => {
    const memory = TestBed.inject(CardSearchMemory);
    sessionStorage.setItem('rebuilder.search.bad1', '{}');
    expect(memory.filters('bad1', 'all', 'standard')).toBeUndefined();
    expect(sessionStorage.getItem('rebuilder.search.bad1')).toBeNull();

    sessionStorage.setItem('rebuilder.search.bad2', '123');
    expect(memory.source('bad2')).toBeNull();
    expect(sessionStorage.getItem('rebuilder.search.bad2')).toBeNull();

    sessionStorage.setItem('rebuilder.search.bad3', '{not-json');
    expect(memory.filters('bad3', 'all', 'standard')).toBeUndefined();
    expect(sessionStorage.getItem('rebuilder.search.bad3')).toBeNull();

    sessionStorage.setItem(
      'rebuilder.search.legacy',
      JSON.stringify({ source: 'uniques', tabs: { all: { format: 'standard', filters: { q: 'Akesha', rarities: ['COMMON', 42] } } } }),
    );
    expect(memory.source('legacy')).toBe('all');
    const restored = memory.filters('legacy', 'all', 'standard');
    expect(restored).toBeDefined();
    expect(restored!.q).toBe('Akesha');
    expect(restored!.rarities).toEqual(['COMMON']);
    expect(restored!.promoSets).toEqual([]);
    expect(restored!.otherFactions).toEqual([]);
    expect(restored!.artists).toEqual([]);
    expect(restored!.isErrated).toBe(false);
    expect(restored!.effects).toEqual([]);
    expect(restored!.support.triggers).toEqual([]);
  });

  it('persists costRelation, normalizes random order on unified search, and sanitizes ability extraIds', () => {
    const memory = TestBed.inject(CardSearchMemory);
    const withCostRel = { ...defaultFilters('all', 'standard'), costRelation: 'main_gt' as const };
    memory.save('d-cr', 'all', withCostRel, 'standard');
    expect(memory.filters('d-cr', 'all', 'standard')?.costRelation).toBe('main_gt');

    sessionStorage.setItem(
      'rebuilder.search.d-san',
      JSON.stringify({
        source: 'all',
        tabs: {
          all: {
            format: 'standard',
            filters: {
              costRelation: 'bogus',
              order: 'random',
              effects: [
                {
                  id: 'fx-1',
                  triggers: [{ id: 10, text: 'T', extraIds: [11, 'bad', 12.5, 13] }],
                  conditions: [],
                  effects: [],
                },
              ],
            },
          },
        },
      }),
    );
    const restored = memory.filters('d-san', 'all', 'standard')!;
    expect(restored.costRelation).toBe('');
    expect(restored.order).toBe('setDate-desc');
    expect(restored.effects[0].triggers[0].extraIds).toEqual([11, 13]);
  });
});
