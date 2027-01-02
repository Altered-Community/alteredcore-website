import { DEFAULT_ART_CONFIG } from '../../../core/card-renderer.service';
import {
  type ArtConfig,
  type CardDetailResponse,
  type CardFamily,
  type CardPrint,
  type EffectLineInput,
} from '../../../core/models';
import { diffLocaleMap, parseNum } from '../../../core/utils';
import type { EditableEffectLine } from '../effect-lines-editor/effect-lines-editor';

export interface VariantGroup {
  key: string;
  faction: string;
  raritySegment: string;
  label: string;
  prints: CardPrint[];
}

export interface LevelStats {
  mainCost: number | null;
  recallCost: number | null;
  forestPower: number | null;
  mountainPower: number | null;
  oceanPower: number | null;
  reserve: number | null;
  permanent: number | null;
}

export function parseIntOrNull(raw: string): number | null {
  const n = parseNum(raw);
  return n === null ? null : Math.trunc(n);
}

export function isArtConfigDifferent(a: ArtConfig | null | undefined, b: ArtConfig): boolean {
  const base = a ?? DEFAULT_ART_CONFIG;
  return base.zoom !== b.zoom || base.x !== b.x || base.y !== b.y || base.flipX !== b.flipX;
}

export function isLevel1ContentDirty(
  fam: CardFamily,
  l1Names: Record<string, string>,
  l1Flavors: Record<string, string>,
  l1Type: string,
  l1SubTypes: readonly string[],
): boolean {
  const namePatch = diffLocaleMap(fam.name, l1Names);
  const flavorPatch = diffLocaleMap(fam.flavorText, l1Flavors);
  const prevSubs = [...(fam.subTypes ?? [])].sort().join('|');
  const nextSubs = [...l1SubTypes].sort().join('|');
  return namePatch !== null || flavorPatch !== null || l1Type !== fam.cardTypeReference || prevSubs !== nextSubs;
}

export function buildEffectLineInputs(lines: readonly EditableEffectLine[]): EffectLineInput[] {
  const out: EffectLineInput[] = [];
  for (const l of lines) {
    if (!l.trigger && !l.condition && !l.output) continue;
    out.push({
      triggerId: l.trigger?.id ?? null,
      conditionId: l.condition?.id ?? null,
      effectId: l.output?.id ?? null,
      reminders: l.reminders.length > 0 ? [...l.reminders] : null,
      ...(Object.keys(l.gold).length > 0 ? { gold: { ...l.gold } } : {}),
      slot: l.slot,
    });
  }
  return out;
}

function goldKeyOf(gold: Record<string, string> | null | undefined): string {
  return JSON.stringify(Object.entries(gold ?? {}).sort(([a], [b]) => a.localeCompare(b)));
}

export function isLevel2ContentDirty(
  pr: CardPrint,
  detail: CardDetailResponse | null,
  nextStats: LevelStats,
  nextLines: readonly EffectLineInput[],
  opts: { ignoreGold?: boolean } = {},
): boolean {
  if (
    nextStats.mainCost !== (pr.mainCost ?? null) ||
    nextStats.recallCost !== (pr.recallCost ?? null) ||
    nextStats.forestPower !== (pr.forestPower ?? null) ||
    nextStats.mountainPower !== (pr.mountainPower ?? null) ||
    nextStats.oceanPower !== (pr.oceanPower ?? null) ||
    nextStats.reserve !== (pr.reserve ?? null) ||
    nextStats.permanent !== (pr.permanent ?? null)
  ) {
    return true;
  }
  const prevLines = (detail?.effects ?? []).map((e) => ({
    slot: e.slot === 'ECHO_EFFECT' ? 'ECHO_EFFECT' : 'MAIN_EFFECT',
    triggerId: e.trigger?.id ?? null,
    conditionId: e.condition?.id ?? null,
    effectId: e.output?.id ?? null,
    reminders: (e.reminders ?? []).join(';'),
    gold: goldKeyOf(e.gold),
  }));
  if (prevLines.length !== nextLines.length) return true;
  return prevLines.some((p, i) => {
    const n = nextLines[i];
    const nextSlot = n.slot === 'ECHO_EFFECT' ? 'ECHO_EFFECT' : 'MAIN_EFFECT';
    return (
      p.slot !== nextSlot ||
      p.triggerId !== n.triggerId ||
      p.conditionId !== n.conditionId ||
      p.effectId !== n.effectId ||
      p.reminders !== (n.reminders ?? []).join(';') ||
      (!opts.ignoreGold && p.gold !== goldKeyOf(n.gold))
    );
  });
}

export function moveArrayItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const next = [...list];
  const target = index + delta;
  if (target < 0 || target >= next.length) return [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}
