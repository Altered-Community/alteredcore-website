import { TestBed } from '@angular/core/testing';
import { AcCostCurve } from './cost-curve';

describe('AcCostCurve (NUM-005)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('clamps NaN, Infinity, and negative bar values to 0 without breaking peak height', () => {
    const fixture = TestBed.createComponent(AcCostCurve);
    fixture.componentRef.setInput('main', [Number.NaN, -5, 4, Number.POSITIVE_INFINITY, 0, 2, 0]);
    fixture.componentRef.setInput('reserve', [-1, 0, Number.NEGATIVE_INFINITY, 2, 0, 0, 1]);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const axis = [...el.querySelectorAll('.axis')].map((a) => a.textContent?.trim());
    expect(axis).toEqual(['1', '2', '3', '4', '5', '6', '7+']);

    const mainBars = [...el.querySelectorAll<HTMLElement>('.bar.main')].map((b) => b.style.height);
    expect(mainBars[0]).toBe('2px'); // NaN -> 0
    expect(mainBars[1]).toBe('2px'); // -5 -> 0
    expect(mainBars[2]).toBe('48px'); // peak 4 -> full scale
    expect(mainBars[3]).toBe('2px'); // Infinity -> 0
    expect(mainBars[5]).toBe('24px'); // 2 / 4 * 48
  });

  it('switches to 0…7+ axis when given 8 buckets', () => {
    const fixture = TestBed.createComponent(AcCostCurve);
    fixture.componentRef.setInput('main', [3, 1, 2, 0, 0, 0, 0, 1]);
    fixture.componentRef.setInput('reserve', [0, 0, 0, 0, 0, 0, 0, 0]);
    fixture.detectChanges();

    const axis = [...(fixture.nativeElement as HTMLElement).querySelectorAll('.axis')].map((a) => a.textContent?.trim());
    expect(axis).toEqual(['0', '1', '2', '3', '4', '5', '6', '7+']);
  });
});
