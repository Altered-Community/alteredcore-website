import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, vi } from 'vitest';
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
});
