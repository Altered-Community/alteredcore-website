import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, vi } from 'vitest';
import { DEFAULT_HOST_CONFIG, setHostConfig } from '../../../core/host/host-config';
import { AcVirtualGrid, visibleRows } from './virtual-grid';

describe('visibleRows', () => {
  const base = { viewport: 800, rowHeight: 200, overscan: 1, rowCount: 100 };

  it('keeps the rows on screen plus one viewport on each side', () => {
    // Grid scrolled 4 000 px: rows 20–23 are on screen, 4 rows of margin on each side.
    expect(visibleRows({ ...base, top: -4000 })).toEqual({ start: 16, end: 28 });
  });

  it('starts at the first row while the grid is below the fold', () => {
    expect(visibleRows({ ...base, top: 300 })).toEqual({ start: 0, end: 7 });
  });

  it('never goes past the last row, even after a jump beyond the end', () => {
    expect(visibleRows({ ...base, top: -19_500 })).toEqual({ start: 93, end: 100 });
    expect(visibleRows({ ...base, top: -50_000 })).toEqual({ start: 100, end: 100 });
  });

  it('returns an empty range when rowHeight or rowCount is non-positive (NUB-008)', () => {
    expect(visibleRows({ ...base, rowHeight: 0, top: 0 })).toEqual({ start: 0, end: 0 });
    expect(visibleRows({ ...base, rowHeight: -10, top: 0 })).toEqual({ start: 0, end: 0 });
    expect(visibleRows({ ...base, rowHeight: Number.NaN, top: 0 })).toEqual({ start: 0, end: 0 });
    expect(visibleRows({ ...base, rowCount: 0, top: 0 })).toEqual({ start: 0, end: 0 });
  });
});

@Component({
  imports: [AcVirtualGrid],
  template: `
    <ac-virtual-grid #grid [items]="items()" [initial]="4">
      @for (n of grid.slice(); track n) {
        <span class="cell" [attr.data-pos]="grid.first() + $index + 1 + '/' + items().length">{{ n }}</span>
      }
      @if (grid.atEnd()) {
        <span class="tail">…</span>
      }
    </ac-virtual-grid>
  `,
})
class Host {
  readonly items = signal(Array.from({ length: 10 }, (_, i) => i * 10));
}

describe('AcVirtualGrid', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe(): void {
          /* stub */
        }
        unobserve(): void {
          /* stub */
        }
        disconnect(): void {
          /* stub */
        }
      },
    );
  });

  afterEach(() => {
    setHostConfig(DEFAULT_HOST_CONFIG);
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('renders the first cells with their position in the whole list until it is measured', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const cells = [...fixture.nativeElement.querySelectorAll('.cell')] as HTMLElement[];
    expect(cells.map((c) => c.textContent)).toEqual(['0', '10', '20', '30']);
    expect(cells[3].dataset['pos']).toBe('4/10');
    expect(fixture.nativeElement.querySelector('.tail')).toBeNull();
  });

  it('shows the tail once the last item is rendered', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.items.set([1, 2, 3]);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('.cell').length).toBe(3);
    expect(fixture.nativeElement.querySelector('.tail')).not.toBeNull();
  });

  it('does not measure skeleton tail nodes while items is empty or while detached (NUB-008)', () => {
    let rafCb: FrameRequestCallback | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafCb = cb;
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.items.set([]);
    fixture.detectChanges();
    const hostEl = fixture.nativeElement as HTMLElement;
    const gridEl = hostEl.querySelector<HTMLElement>('ac-virtual-grid')!;
    const tail = gridEl.querySelector<HTMLElement>('.tail')!;
    const tailRectSpy = vi.spyOn(tail, 'getBoundingClientRect').mockReturnValue({ height: 42 } as DOMRect);

    // Attached with empty items -> must not calibrate rowHeight from the projected tail skeleton
    document.body.appendChild(hostEl);
    try {
      (rafCb as FrameRequestCallback | null)?.(0);
      expect(tailRectSpy).not.toHaveBeenCalled();

      // Detached with items -> update() exits early without measuring
      hostEl.remove();
      fixture.componentInstance.items.set([1, 2, 3, 4, 5]);
      fixture.detectChanges();
      const firstCell = gridEl.querySelector<HTMLElement>('.cell')!;
      const cellRectSpy = vi.spyOn(firstCell, 'getBoundingClientRect').mockReturnValue({ height: 120 } as DOMRect);
      (rafCb as FrameRequestCallback | null)?.(0);
      expect(cellRectSpy).not.toHaveBeenCalled();
    } finally {
      hostEl.remove();
    }
  });

  it('keeps rowHeight stable on height-only ResizeObserver ticks, and re-measures when width or columns change', () => {
    let roCallback: ResizeObserverCallback | null = null;
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: ResizeObserverCallback) {
          roCallback = cb;
        }
        observe(): void {
          /* stub */
        }
        unobserve(): void {
          /* stub */
        }
        disconnect(): void {
          /* stub */
        }
      },
    );
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const flushRaf = () => {
      while (rafQueue.length) rafQueue.shift()!(0);
    };

    vi.stubGlobal('innerHeight', 400);
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.items.set(Array.from({ length: 100 }, (_, i) => i));
    fixture.detectChanges();
    const hostEl = fixture.nativeElement as HTMLElement;
    const gridEl = hostEl.querySelector<HTMLElement>('ac-virtual-grid')!;
    const firstCell = gridEl.querySelector<HTMLElement>('.cell')!;
    let width = 800;
    let colsStyle = '200px 200px 200px 200px';
    let cellHeight = 100;

    Object.defineProperty(gridEl, 'clientWidth', { get: () => width, configurable: true });
    vi.spyOn(gridEl, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 3000 } as DOMRect);
    vi.spyOn(firstCell, 'getBoundingClientRect').mockImplementation(() => ({ height: cellHeight }) as DOMRect);
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el === gridEl) {
        return { gridTemplateColumns: colsStyle, rowGap: '20px' } as CSSStyleDeclaration;
      }
      return origGetComputedStyle(el);
    });

    document.body.appendChild(hostEl);
    try {
      // Initial measurement: 100 items / 4 cols = 25 rows, rowHeight = 120, end = ceil((400 + 600) / 120) = 9 -> padBottom = 16 * 120 = 1920.
      (roCallback as ResizeObserverCallback | null)?.([], {} as ResizeObserver);
      flushRaf();
      fixture.detectChanges();
      expect(parseFloat(gridEl.style.paddingBottom)).toBe(1920);

      // Height-only ResizeObserver tick (same width & columns) with a differently-sized first cell must NOT overwrite rowHeight.
      cellHeight = 250;
      (roCallback as ResizeObserverCallback | null)?.([], {} as ResizeObserver);
      flushRaf();
      fixture.detectChanges();
      expect(parseFloat(gridEl.style.paddingBottom)).toBe(1920);

      // Column count change (e.g. card size slider) at same width DOES re-measure: 100 / 2 = 50 rows, rowHeight = 270, end = 4 -> 46 * 270 = 12420.
      colsStyle = '400px 400px';
      (roCallback as ResizeObserverCallback | null)?.([], {} as ResizeObserver);
      flushRaf();
      fixture.detectChanges();
      expect(parseFloat(gridEl.style.paddingBottom)).toBe(12420);

      // Width change DOES re-measure: 50 rows, rowHeight = 320, end = 4 -> 46 * 320 = 14720.
      width = 900;
      cellHeight = 300;
      (roCallback as ResizeObserverCallback | null)?.([], {} as ResizeObserver);
      flushRaf();
      fixture.detectChanges();
      expect(parseFloat(gridEl.style.paddingBottom)).toBe(14720);
    } finally {
      hostEl.remove();
    }
  });

  it('measures top and viewport against HostConfig.scroller when embedded in a scrolling pane', () => {
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const flushRaf = () => {
      while (rafQueue.length) rafQueue.shift()!(0);
    };

    const scroller = document.createElement('main');
    Object.defineProperty(scroller, 'clientHeight', { value: 300, configurable: true });
    vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 300 } as DOMRect);
    setHostConfig({ ...DEFAULT_HOST_CONFIG, scroller });
    vi.stubGlobal('innerHeight', 1200);

    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.items.set(Array.from({ length: 100 }, (_, i) => i));
    fixture.detectChanges();
    const hostEl = fixture.nativeElement as HTMLElement;
    const gridEl = hostEl.querySelector<HTMLElement>('ac-virtual-grid')!;
    const firstCell = gridEl.querySelector<HTMLElement>('.cell')!;

    Object.defineProperty(gridEl, 'clientWidth', { value: 800, configurable: true });
    vi.spyOn(gridEl, 'getBoundingClientRect').mockReturnValue({ top: 100, height: 3000 } as DOMRect);
    vi.spyOn(firstCell, 'getBoundingClientRect').mockReturnValue({ height: 100 } as DOMRect);
    const origGetComputedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el === gridEl) {
        return { gridTemplateColumns: '200px 200px 200px 200px', rowGap: '20px' } as CSSStyleDeclaration;
      }
      return origGetComputedStyle(el);
    });

    document.body.appendChild(hostEl);
    try {
      // Relative top = 100 - 100 = 0, viewport = 300, overscan = 1.5 -> margin = 450, rowHeight = 120:
      // end = ceil((0 + 300 + 450) / 120) = 7 -> padBottom = (25 - 7) * 120 = 2160.
      // (Using window.innerHeight = 1200 would render all 25 rows with padBottom = 0.)
      flushRaf();
      fixture.detectChanges();
      expect(parseFloat(gridEl.style.paddingBottom)).toBe(2160);
    } finally {
      hostEl.remove();
    }
  });
});
