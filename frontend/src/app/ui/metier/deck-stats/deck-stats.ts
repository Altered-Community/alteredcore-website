import { Component, input } from '@angular/core';
import { AcTerrainTotals, type RarityCounts } from '../../chips';
import type { RarityLimit } from '../card-models';
import { AcCostChart } from '../cost-chart/cost-chart';
import { AcRarityLimits } from '../rarity-limits/rarity-limits';

/** Cost charts + terrain totals + optional rarity counts (content of the Stats collapsible). */
@Component({
  selector: 'ac-deck-stats',
  imports: [AcCostChart, AcTerrainTotals, AcRarityLimits],
  templateUrl: './deck-stats.html',
  styleUrl: './deck-stats.scss',
})
export class AcDeckStats {
  readonly main = input.required<number[]>();
  readonly reserve = input.required<number[]>();
  readonly terrain = input.required<{ foret: number; montagne: number; ocean: number }>();
  readonly rarity = input<RarityCounts | null>(null);
  readonly rarityLimits = input<readonly RarityLimit[]>([]);
}
