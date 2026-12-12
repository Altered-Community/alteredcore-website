import { Component, computed, input } from '@angular/core';

const AXIS_7 = ['1', '2', '3', '4', '5', '6', '7+'] as const;
const AXIS_8 = ['0', '1', '2', '3', '4', '5', '6', '7+'] as const;

function clampCount(value: number | undefined): number {
  return value !== undefined && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Main and reserve costs side by side, `1…7+` (7 values) or `0…7+` (8 values), for the deck bar.
 * `md`: legend and counts above the bars (deck bar); `sm`: bars and axis only, one row high
 * (reduced bar), the `highlight` bucket outlined (cost of the last card added).
 */
@Component({
  selector: 'ac-cost-curve',
  host: { role: 'img', '[attr.aria-label]': 'summary()', '[class.sm]': "size() === 'sm'" },
  templateUrl: './cost-curve.html',
  styleUrl: './cost-curve.scss',
})
export class AcCostCurve {
  readonly main = input.required<number[]>();
  readonly reserve = input.required<number[]>();
  readonly size = input<'md' | 'sm'>('md');
  /** Bucket index (`0…6`, or `0…7` with cost 0) outlined, `null` for none. */
  readonly highlight = input<number | null>(null);

  private readonly axis = computed<readonly string[]>(() =>
    this.main().length >= 8 || this.reserve().length >= 8 ? AXIS_8 : AXIS_7,
  );
  private readonly peak = computed(() =>
    Math.max(
      1,
      ...this.axis().map((_, i) => Math.max(clampCount(this.main()[i]), clampCount(this.reserve()[i]))),
    ),
  );
  private readonly scale = computed(() => (this.size() === 'sm' ? 26 : 48));
  protected readonly buckets = computed(() =>
    this.axis().map((label, i) => {
      const m = clampCount(this.main()[i]);
      const r = clampCount(this.reserve()[i]);
      return {
        label,
        m,
        r,
        mh: this.height(m),
        rh: this.height(r),
        title: $localize`:@@ui.costCurve.bucket:Coût ${label}:cost: : ${m}:main: en main, ${r}:reserve: en réserve`,
      };
    }),
  );
  protected readonly summary = computed(
    () => `${$localize`:@@ui.costCurve.label:Courbe de coût : main et réserve`}. ${this.buckets().map((b) => b.title).join(' ; ')}`,
  );

  private height(v: number): number {
    const safe = clampCount(v);
    return safe > 0 ? Math.max(3, Math.round((safe / this.peak()) * this.scale())) : 2;
  }
}
