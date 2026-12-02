import { describe, expect, it } from 'vitest';
import {
  computeFactionDistribution,
  computeHeroDistribution,
  donutBackground,
  type TournamentPlayerLike,
} from './tournament-stats';

describe('tournament-stats', () => {
  const players: TournamentPlayerLike[] = [
    { faction: 'AX', hero: 'ALT_CORE_B_AX_01_C' },
    { faction: 'AX', hero: 'ALT_CORE_B_AX_01_C' },
    { faction: 'AX', hero: 'ALT_CORE_B_AX_02_C' },
    { faction: 'BR', hero: 'ALT_CORE_B_BR_01_C' },
    { faction: 'YZ', hero: null },
  ];

  it('computes faction distribution sorted descending with localized names and percentages', () => {
    const dist = computeFactionDistribution(players);
    expect(dist.total).toBe(5);
    expect(dist.segments.map((s) => [s.key, s.label, s.count, s.pct])).toEqual([
      ['AX', 'Axiom', 3, 60],
      ['BR', 'Bravos', 1, 20],
      ['YZ', 'Yzmir', 1, 20],
    ]);
    expect(dist.segments[0].color).toBe('var(--ac-faction-axiom)');
    expect(dist.segments[0].icon).toContain('AX');
  });

  it('computes hero distribution with resolved names and distinct shades within the same faction', () => {
    const names: Record<string, string> = {
      ALT_CORE_B_AX_01_C: 'Sierra & Oddball',
      ALT_CORE_B_AX_02_C: 'Subhash & Marmo',
      ALT_CORE_B_BR_01_C: 'Kojo & Booda',
    };
    const dist = computeHeroDistribution(players, (ref) => names[ref] ?? ref);
    expect(dist.total).toBe(4);
    expect(dist.segments.map((s) => [s.key, s.label, s.count, s.pct])).toEqual([
      ['ALT_CORE_B_AX_01_C', 'Sierra & Oddball', 2, 50],
      ['ALT_CORE_B_AX_02_C', 'Subhash & Marmo', 1, 25],
      ['ALT_CORE_B_BR_01_C', 'Kojo & Booda', 1, 25],
    ]);
    // Two Axiom heroes get base color + shaded variant
    expect(dist.segments[0].color).toBe('var(--ac-faction-axiom)');
    expect(dist.segments[1].color).toContain('color-mix(in srgb, var(--ac-faction-axiom)');
    expect(dist.segments[2].color).toBe('var(--ac-faction-bravos)');
  });

  it('builds a valid conic-gradient string from segments', () => {
    const bg = donutBackground([
      { key: 'AX', label: 'Axiom', count: 3, pct: 60, color: 'var(--ac-faction-axiom)' },
      { key: 'BR', label: 'Bravos', count: 2, pct: 40, color: 'var(--ac-faction-bravos)' },
    ]);
    expect(bg).toBe('conic-gradient(var(--ac-faction-axiom) 0% 60%, var(--ac-faction-bravos) 60% 100%)');
  });
});
