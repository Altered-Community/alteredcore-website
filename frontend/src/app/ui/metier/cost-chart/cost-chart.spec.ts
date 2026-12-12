import { TestBed } from '@angular/core/testing';
import { AcCostChart } from './cost-chart';

describe('AcCostChart', () => {
  it('renders 1…7+ axis for 7-element arrays and clamps invalid values', () => {
    const fixture = TestBed.createComponent(AcCostChart);
    fixture.componentRef.setInput('values', [2, -1, Number.NaN, 4, 0, 1, 3]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('.axis span')].map((s) => s.textContent)).toEqual(['1', '2', '3', '4', '5', '6', '7+']);
    expect([...el.querySelectorAll('.col .n')].map((s) => s.textContent)).toEqual(['2', '0', '0', '4', '0', '1', '3']);
    expect(el.style.getPropertyValue('--ac-cost-cols')).toBe('7');
  });

  it('renders 0…7+ axis when an 8-element array includes 0-cost cards (WNC-095)', () => {
    const fixture = TestBed.createComponent(AcCostChart);
    fixture.componentRef.setInput('values', [3, 1, 2, 0, 0, 0, 0, 1]);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect([...el.querySelectorAll('.axis span')].map((s) => s.textContent)).toEqual(['0', '1', '2', '3', '4', '5', '6', '7+']);
    expect(el.style.getPropertyValue('--ac-cost-cols')).toBe('8');
    expect(el.getAttribute('aria-label')).toContain('3 cartes de coût 0');
  });
});
