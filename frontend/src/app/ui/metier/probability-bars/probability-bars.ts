import { Component, computed, input } from '@angular/core';
import { formatPercent, formatPrecisePercent } from '../card-models';
import { uiLocale } from '../../../core/i18n/locale.service';

export interface AcProbabilityBar {
  key: string;
  label: string;
  /** 0…1; `null` = nothing to compute yet (empty bar, no figure). */
  p: number | null;
  /** Unfavourable outcome (dead hand, heavy hand…): accent colour. */
  warn?: boolean;
}

/** Probability bars: label, bar filled to p, rounded percentage (two decimals on hover). */
@Component({
  selector: 'ac-probability-bars',
  host: { '[class.wide]': "labelWidth() === 'wide'" },
  templateUrl: './probability-bars.html',
  styleUrl: './probability-bars.scss',
})
export class AcProbabilityBars {
  readonly rows = input.required<AcProbabilityBar[]>();
  readonly ariaLabel = input('');
  /** Label column: `narrow` (« 2+ », « 3 mana ») or `wide` (« Les 2 Expéditions »). */
  readonly labelWidth = input<'narrow' | 'wide'>('narrow');

  protected readonly viewRows = computed(() => {
    const locale = uiLocale();
    return this.rows().map((r) => {
      const valid = r.p !== null && Number.isFinite(r.p);
      const p = valid ? r.p! : null;
      return {
        key: r.key,
        label: r.label,
        warn: !!r.warn,
        width: p !== null && p > 0 ? Math.min(100, Math.max(p * 100, 0.8)) : 0,
        text: p !== null ? formatPercent(p, locale) : '',
        title: p !== null ? formatPrecisePercent(p, locale) : null,
      };
    });
  });
}
