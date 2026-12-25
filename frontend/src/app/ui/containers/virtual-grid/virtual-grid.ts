import { Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, input, signal } from '@angular/core';
import { onPageScroll, scrollerHeight, scrollerTop } from '../../../core/host/scroller';

/** Rows `[start, end)` to render: those within `overscan` viewports of the visible part of the grid. */
export function visibleRows(opts: { top: number; viewport: number; rowHeight: number; overscan: number; rowCount: number }): {
  start: number;
  end: number;
} {
  const { top, viewport, rowHeight, overscan, rowCount } = opts;
  if (!Number.isFinite(rowHeight) || rowHeight <= 0 || rowCount <= 0) {
    return { start: 0, end: 0 };
  }
  const margin = viewport * overscan;
  const start = Math.min(rowCount, Math.max(0, Math.floor((-top - margin) / rowHeight)));
  const end = Math.min(rowCount, Math.max(start, Math.ceil((-top + viewport + margin) / rowHeight)));
  return { start, end };
}

/**
 * CSS grid that keeps only the rows near the viewport in the DOM; the others are replaced by padding
 * of the same height, so the page keeps its full length. The parent renders `slice()` itself, as
 * projected content (`@for (item of grid.slice(); …)`, position `grid.first() + $index`), then its
 * tail (skeletons) when `atEnd()`. The host is the grid: the parent sets its columns and gaps with a
 * class. Cells must all have the height of the first one (card tiles). Scrolls with the page.
 */
@Component({
  selector: 'ac-virtual-grid',
  host: {
    '[style.padding-top.px]': 'padTop()',
    '[style.padding-bottom.px]': 'padBottom()',
  },
  templateUrl: './virtual-grid.html',
  styleUrl: './virtual-grid.scss',
})
export class AcVirtualGrid<T> {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);
  readonly items = input.required<readonly T[]>();
  /** Viewports of rows kept above and below the screen. */
  readonly overscan = input(1.5);
  /** Cells rendered before the grid is measured. */
  readonly initial = input(36);

  private readonly cols = signal(1);
  /** Row height including the row gap; 0 until measured. */
  private readonly rowHeight = signal(0);
  private readonly rows = signal({ start: 0, end: 0 });
  /** Width and row gap at the last successful measure, so height-only ResizeObserver ticks during scroll keep `rowHeight` stable. */
  private lastWidth = -1;
  private lastRowGap = -1;
  /** Set when a width/column change occurred while no cell was rendered to measure. */
  private staleMeasure = false;

  private readonly rowCount = computed(() => Math.ceil(this.items().length / this.cols()));
  /** Index in `items` of the first rendered item. */
  readonly first = computed(() => (this.rowHeight() ? this.rows().start * this.cols() : 0));
  private readonly last = computed(() =>
    this.rowHeight() ? Math.min(this.items().length, this.rows().end * this.cols()) : Math.min(this.items().length, this.initial()),
  );
  /** Items to render. */
  readonly slice = computed(() => this.items().slice(this.first(), this.last()));
  /** The last item is rendered: time for the tail. */
  readonly atEnd = computed(() => this.last() >= this.items().length);
  /** Whole pixels, so the rendered rows stay on the pixel grid; each rounding is under half a pixel, it does not add up. */
  protected readonly padTop = computed(() => Math.round(Math.min(this.rows().start, this.rowCount()) * this.rowHeight()));
  protected readonly padBottom = computed(() =>
    this.rowHeight() ? Math.round(Math.max(0, this.rowCount() - Math.max(this.rows().start, this.rows().end)) * this.rowHeight()) : 0,
  );

  constructor() {
    let frame = 0;
    const schedule = () => (frame ||= requestAnimationFrame(() => this.update(() => (frame = 0))));
    this.destroyRef.onDestroy(() => {
      if (frame && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame);
      frame = 0;
    });

    // New pages or a new query: recompute the rows once the list is rendered.
    effect(() => {
      this.items();
      this.overscan();
      if (typeof requestAnimationFrame !== 'undefined') schedule();
    });

    afterNextRender(() => {
      const el = this.host.nativeElement;
      const resize =
        typeof ResizeObserver !== 'undefined'
          ? new ResizeObserver(() => {
              this.measureIfNeeded();
              schedule();
            })
          : null;
      // Border box: observe width / column-count changes; height-only changes from scroll swaps or new pages skip re-measuring `rowHeight`.
      resize?.observe(el, { box: 'border-box' });
      const stopScroll = onPageScroll(schedule);
      addEventListener('resize', schedule, { passive: true });
      this.destroyRef.onDestroy(() => {
        resize?.disconnect();
        stopScroll();
        removeEventListener('resize', schedule);
      });
    });
  }

  private readCols(style: CSSStyleDeclaration): number {
    return Math.max(1, style.gridTemplateColumns.split(' ').filter(Boolean).length);
  }

  /** Re-measures only when unmeasured, or when width, column count, or row gap actually changed. */
  private measureIfNeeded(): void {
    const el = this.host.nativeElement;
    if (!el.isConnected) return;
    if (!this.rowHeight() || this.staleMeasure || el.clientWidth !== this.lastWidth) {
      this.staleMeasure = !this.measure();
      return;
    }
    const style = getComputedStyle(el);
    const rowGap = parseFloat(style.rowGap) || 0;
    if (this.readCols(style) !== this.cols() || rowGap !== this.lastRowGap) {
      this.staleMeasure = !this.measure(style);
    }
  }

  /** Columns from the computed grid template, row height from the first cell (fractional, so padding does not drift). */
  private measure(precomputedStyle?: CSSStyleDeclaration): boolean {
    const el = this.host.nativeElement;
    if (!el.isConnected || this.slice().length === 0) return false;
    const cell = el.firstElementChild;
    if (!cell) return false;
    const height = cell.getBoundingClientRect().height;
    if (height <= 0) return false;
    const style = precomputedStyle ?? getComputedStyle(el);
    const rowGap = parseFloat(style.rowGap) || 0;
    this.lastWidth = el.clientWidth;
    this.lastRowGap = rowGap;
    this.staleMeasure = false;
    this.cols.set(this.readCols(style));
    this.rowHeight.set(height + rowGap);
    return true;
  }

  private update(done: () => void): void {
    done();
    const el = this.host.nativeElement;
    if (!el.isConnected) return;
    if (this.items().length === 0) {
      const cur = this.rows();
      if (cur.start !== 0 || cur.end !== 0) this.rows.set({ start: 0, end: 0 });
      return;
    }
    if (!this.rowHeight() || this.staleMeasure) this.measure();
    const rowHeight = this.rowHeight();
    if (!rowHeight) return;
    const next = visibleRows({
      top: el.getBoundingClientRect().top - scrollerTop(),
      viewport: scrollerHeight(),
      rowHeight,
      overscan: this.overscan(),
      rowCount: this.rowCount(),
    });
    const cur = this.rows();
    if (cur.start !== next.start || cur.end !== next.end) this.rows.set(next);
  }
}
