import { Component, computed, input } from '@angular/core';
import type { RarityLimit } from '../card-models';
import { AcBadge, RARITY_ICONS, type RarityCounts } from '../../chips';

/** A capped rarity as shown: its icon, its name, `under` / `at` / `over` the cap, and « Rare : 12 sur 15 maximum ». */
export interface RarityLimitItem extends RarityLimit {
  icon: string;
  /** The icon file's size (`width` / `height` attributes). */
  iconWidth: number;
  iconHeight: number;
  name: string;
  state: 'under' | 'at' | 'over';
  label: string;
}

/** A rarity badge rendered by `AcRarityLimits` (either capped `count/limit` or uncapped `count`). */
export interface RarityBadgeItem {
  key: keyof RarityCounts;
  icon: string;
  iconWidth: number;
  iconHeight: number;
  text: string;
  tone: 'neutral' | 'green' | 'red';
  label: string;
}

export function rarityLimitItems(limits: readonly RarityLimit[]): RarityLimitItem[] {
  return limits.map((r) => {
    const { src: icon, label: name, width: iconWidth, height: iconHeight } = RARITY_ICONS.find((i) => i.key === r.key) ?? RARITY_ICONS[0];
    return {
      ...r,
      icon,
      iconWidth,
      iconHeight,
      name,
      state: r.count > r.limit ? 'over' : r.limit > 0 && r.count === r.limit ? 'at' : 'under',
      label: $localize`:@@ui.rarityLimits.item:${name}:rarity: : ${r.count}:count: sur ${r.limit}:limit: maximum`,
    };
  });
}

const TONES = { under: 'neutral', at: 'green', over: 'red' } as const;

/** An uncapped rarity count: its icon, its name and « Commune : 20 ». */
export function rarityCountItem(key: keyof RarityCounts, count: number) {
  const { src: icon, label: name, width: iconWidth, height: iconHeight } = RARITY_ICONS.find((i) => i.key === key) ?? RARITY_ICONS[0];
  return { icon, iconWidth, iconHeight, count, label: $localize`:@@ui.rarityLimits.common:${name}:rarity: : ${count}:count:` };
}

/** All 4 rarities in display order (`C`, `R`, `E`, `U`), showing `count/limit` when capped or `count` otherwise. */
export function rarityBadgeItems(limits: readonly RarityLimit[], counts: RarityCounts): RarityBadgeItem[] {
  const byKey = new Map<keyof RarityCounts, RarityLimitItem>(rarityLimitItems(limits).map((item) => [item.key, item]));
  return RARITY_ICONS.map(({ key }) => {
    const capped = byKey.get(key);
    if (capped) {
      return {
        key,
        icon: capped.icon,
        iconWidth: capped.iconWidth,
        iconHeight: capped.iconHeight,
        text: `${capped.count}/${capped.limit}`,
        tone: TONES[capped.state],
        label: capped.label,
      };
    }
    const plain = rarityCountItem(key, counts[key]);
    return {
      key,
      icon: plain.icon,
      iconWidth: plain.iconWidth,
      iconHeight: plain.iconHeight,
      text: String(plain.count),
      tone: 'neutral',
      label: plain.label,
    };
  });
}

/**
 * Rarity counts and caps, one badge each: grey below a cap (or uncapped), green at the cap, red above.
 * Always displays all 4 rarities (`C`, `R`, `E`, `U`).
 */
@Component({
  selector: 'ac-rarity-limits',
  imports: [AcBadge],
  host: { role: 'group', '[attr.aria-label]': 'groupLabel()', '[class.dense]': 'dense()' },
  templateUrl: './rarity-limits.html',
  styleUrl: './rarity-limits.scss',
})
export class AcRarityLimits {
  readonly limits = input<readonly RarityLimit[]>([]);
  /** Dense badges and smaller icons: a phone's app bar. */
  readonly dense = input(false);
  /** Full rarity counts (`C`, `R`, `E`, `U`). */
  readonly counts = input.required<RarityCounts>();
  protected readonly groupLabel = computed(() =>
    this.limits().length
      ? $localize`:@@ui.rarityLimits.label:Raretés limitées par le format`
      : $localize`:@@ui.raritySummary.label:Répartition par rareté`,
  );
  protected readonly entries = computed<RarityBadgeItem[]>(() => rarityBadgeItems(this.limits(), this.counts()));
}
