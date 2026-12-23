import { TestBed } from '@angular/core/testing';
import { formatPercent, formatPrecisePercent } from '../card-models';
import { AcProbabilityBars } from './probability-bars';

describe('AcProbabilityBars & cached Intl.NumberFormat (NUM-006)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
  });

  it('caches Intl.NumberFormat instances per locale in formatPercent and formatPrecisePercent', () => {
    const Original = Intl.NumberFormat;
    let constructed = 0;
    class CountingNumberFormat extends Original {
      constructor(locales?: Intl.LocalesArgument, options?: Intl.NumberFormatOptions) {
        super(locales, options);
        constructed++;
      }
    }
    Object.defineProperty(Intl, 'NumberFormat', { value: CountingNumberFormat, configurable: true, writable: true });
    try {
      expect(formatPercent(0.5, 'en-GB')).toContain('50');
      expect(formatPercent(0.25, 'en-GB')).toContain('25');
      expect(formatPercent(0.005, 'en-GB')).toContain('<');
      expect(formatPrecisePercent(0.5, 'en-GB')).toContain('50.00');
      expect(formatPrecisePercent(0.1234, 'en-GB')).toContain('12.34');
      expect(constructed).toBe(2);
    } finally {
      Object.defineProperty(Intl, 'NumberFormat', { value: Original, configurable: true, writable: true });
    }
  });

  it('renders empty text and zero width for null, NaN, and Infinity probabilities', () => {
    const fixture = TestBed.createComponent(AcProbabilityBars);
    fixture.componentRef.setInput('rows', [
      { key: 'ok', label: 'OK', p: 0.5 },
      { key: 'nil', label: 'Null', p: null },
      { key: 'nan', label: 'NaN', p: Number.NaN },
      { key: 'inf', label: 'Inf', p: Number.POSITIVE_INFINITY },
    ]);
    fixture.detectChanges();

    const values = [...(fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.value')];
    expect(values[0].textContent).toContain('50');
    expect(values[1].textContent).toBe('');
    expect(values[2].textContent).toBe('');
    expect(values[2].getAttribute('title')).toBeNull();
    expect(values[3].textContent).toBe('');
    expect(values[3].getAttribute('title')).toBeNull();
  });

  it('applies the wide host class when labelWidth is wide', () => {
    const fixture = TestBed.createComponent(AcProbabilityBars);
    fixture.componentRef.setInput('rows', [{ key: 'exp', label: 'Les 2 Expéditions', p: 0.55 }]);
    fixture.componentRef.setInput('labelWidth', 'wide');
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).classList.contains('wide')).toBe(true);
  });
});
