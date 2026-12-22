import { TestBed } from '@angular/core/testing';
import { HandSkeleton } from './hand-skeleton';

describe('HandSkeleton', () => {
  it('renders an aria-busy skeleton layout for the starting hand panel', () => {
    const fixture = TestBed.createComponent(HandSkeleton);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.getAttribute('aria-busy')).toBe('true');
    expect(el.querySelectorAll('.ac-skeleton').length).toBeGreaterThan(0);
  });
});
