import { Component, computed, input } from '@angular/core';
import { uiLocale } from '../../../core/i18n/locale.service';

const AXIS_7 = ['1', '2', '3', '4', '5', '6', '7+'] as const;
const AXIS_8 = ['0', '1', '2', '3', '4', '5', '6', '7+'] as const;

/** Cost histogram `1…7+` (7 values) or `0…7+` (8 values), main or reserve. */
@Component({
  selector: 'ac-cost-chart',
  host: {
    role: 'img',
    '[attr.aria-label]': 'summary()',
    '[class.reserve]': "tone() === 'reserve'",
    '[style.--ac-cost-cols]': 'axis().length',
  },
  templateUrl: './cost-chart.html',
  styleUrl: './cost-chart.scss',
})
export class AcCostChart {
  readonly values = input.required<number[]>();
  readonly tone = input<'main' | 'reserve'>('main');
  readonly label = input($localize`:@@ui.costChart.main:Coût main`);
  protected readonly axis = computed<readonly string[]>(() => (this.values().length >= 8 ? AXIS_8 : AXIS_7));
  private readonly peak = computed(() =>
    Math.max(
      1,
      ...this.axis().map((_, i) => {
        const v = this.values()[i] ?? 0;
        return Number.isFinite(v) ? Math.max(0, v) : 0;
      }),
    ),
  );
  protected readonly buckets = computed(() =>
    this.axis().map((cost, i) => {
      const raw = this.values()[i] ?? 0;
      const count = Number.isFinite(raw) ? Math.max(0, raw) : 0;
      return { cost, count, height: this.height(count), title: this.colTitle(count, cost) };
    }),
  );
  protected readonly summary = computed(() => `${this.label()}. ${this.buckets().map((b) => b.title).join(' ; ')}`);

  protected colTitle(count: number, cost: string): string {
    const singular = uiLocale() === 'fr' ? count <= 1 : count === 1;
    return singular
      ? $localize`:@@ui.costChart.barOne:${count}:count: carte de coût ${cost}:cost:`
      : $localize`:@@ui.costChart.bar:${count}:count: cartes de coût ${cost}:cost:`;
  }
  height(v: number): number {
    const safe = Number.isFinite(v) ? Math.max(0, v) : 0;
    return Math.round((safe / this.peak()) * 36);
  }
}
