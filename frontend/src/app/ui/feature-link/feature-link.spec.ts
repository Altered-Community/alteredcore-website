import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FeatureAccess } from '../../core/features/feature-access.service';
import { AcFeatureLink } from './feature-link';

@Component({
  imports: [AcFeatureLink],
  template: `
    <ac-feature-link
      path="/pages/events"
      linkClass="ac-button ac-button--secondary"
      [fallbackClass]="fallbackClass()"
      [fallbackTag]="fallbackTag()"
    >
      Events
    </ac-feature-link>
  `,
})
class Host {
  readonly fallbackClass = signal<string | null>(null);
  readonly fallbackTag = signal<'span' | 'div'>('span');
}

describe('AcFeatureLink (NED-010)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('renders an active anchor when visible and uses fallbackClass when hidden', () => {
    const visible = signal(true);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: FeatureAccess, useValue: { isUrlVisible: () => visible() } }],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;

    const anchor = el.querySelector('a');
    expect(anchor?.className).toContain('ac-button');

    // Hidden without fallbackClass: preserves linkClass for backwards compatibility
    visible.set(false);
    fixture.detectChanges();
    expect(el.querySelector('a')).toBeNull();
    expect(el.querySelector('span')?.className).toBe('ac-button ac-button--secondary');

    // Hidden with empty fallbackClass: removes clickable CTA styling
    fixture.componentInstance.fallbackClass.set('');
    fixture.detectChanges();
    expect(el.querySelector('span')?.className).toBe('');

    // Hidden with custom fallbackClass and div tag
    fixture.componentInstance.fallbackTag.set('div');
    fixture.componentInstance.fallbackClass.set('inert-label');
    fixture.detectChanges();
    expect(el.querySelector('div')?.className).toBe('inert-label');
  });
});
