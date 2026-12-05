import { factionIconSrc } from '../../../core/assets';
import { factionColor, factionName } from '../../../ui/metier/factions';

export interface TournamentPlayerLike {
  faction?: string | null;
  hero?: string | null;
}

export interface DistributionSegment {
  key: string;
  label: string;
  count: number;
  pct: number;
  color: string;
  icon?: string;
}

export interface DistributionResult {
  total: number;
  segments: DistributionSegment[];
}

const CHART_OTHER_COLOR = 'var(--ac-color-text-disabled)';
const HERO_SHADE_STEPS = [0, -25, 25, -45, 45, -60] as const;

function shadeColor(color: string, percent: number): string {
  if (percent === 0) return color;
  const target = percent < 0 ? 'black' : 'white';
  return `color-mix(in srgb, ${color}, ${target} ${Math.abs(percent)}%)`;
}

export function computeFactionDistribution(players: readonly TournamentPlayerLike[]): DistributionResult {
  const counts = new Map<string, number>();
  let total = 0;
  for (const p of players) {
    const code = (p.faction ?? '').trim();
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
    total++;
  }
  if (!total) return { total: 0, segments: [] };

  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const segments: DistributionSegment[] = entries.map(([code, count]) => ({
    key: code,
    label: factionName(code) || code,
    count,
    pct: Math.round((count / total) * 1000) / 10,
    color: factionColor(code) || CHART_OTHER_COLOR,
    icon: factionIconSrc(code),
  }));
  return { total, segments };
}

export function computeHeroDistribution(
  players: readonly TournamentPlayerLike[],
  resolveHeroName: (heroRef: string) => string,
): DistributionResult {
  const counts = new Map<string, number>();
  const heroFaction = new Map<string, string>();
  let total = 0;
  for (const p of players) {
    const hero = (p.hero ?? '').trim();
    if (!hero) continue;
    counts.set(hero, (counts.get(hero) ?? 0) + 1);
    if (p.faction && !heroFaction.has(hero)) {
      heroFaction.set(hero, p.faction.trim());
    }
    total++;
  }
  if (!total) return { total: 0, segments: [] };

  const entries = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const seenPerFaction = new Map<string, number>();
  const segments: DistributionSegment[] = entries.map(([heroRef, count]) => {
    const faction = heroFaction.get(heroRef) ?? '';
    const base = faction ? factionColor(faction) : CHART_OTHER_COLOR;
    const seen = seenPerFaction.get(faction) ?? 0;
    seenPerFaction.set(faction, seen + 1);
    const step = HERO_SHADE_STEPS[seen % HERO_SHADE_STEPS.length];
    return {
      key: heroRef,
      label: resolveHeroName(heroRef),
      count,
      pct: Math.round((count / total) * 1000) / 10,
      color: seen === 0 ? base : shadeColor(base, step),
      icon: faction ? factionIconSrc(faction) : undefined,
    };
  });
  return { total, segments };
}

function formatStopPct(value: number): string {
  return `${Math.round(value * 1000) / 1000}%`;
}

export function donutBackground(segments: readonly DistributionSegment[]): string {
  if (!segments.length) return 'var(--ac-color-track)';
  const countTotal = segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0);
  const useCounts = countTotal > 0;
  const total = useCounts ? countTotal : segments.reduce((sum, seg) => sum + Math.max(0, seg.pct), 0);
  if (total <= 0) return 'var(--ac-color-track)';

  let acc = 0;
  const stops: string[] = [];
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const start = i === 0 ? '0%' : formatStopPct((acc / total) * 100);
    acc += Math.max(0, useCounts ? seg.count : seg.pct);
    const end = i === segments.length - 1 ? '100%' : formatStopPct((acc / total) * 100);
    stops.push(`${seg.color} ${start} ${end}`);
  }
  return `conic-gradient(${stops.join(', ')})`;
}
