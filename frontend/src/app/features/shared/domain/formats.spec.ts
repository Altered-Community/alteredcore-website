import { computed } from '@angular/core';
import { BGA_TESTER_KEY, bgaTesterEnabled, bgaTag, formatInfo, heroOnBga, setBgaTesterEnabled, visibleFormats } from './formats';

describe('visibleFormats & bgaTesterEnabled', () => {
  afterEach(() => {
    setBgaTesterEnabled(false);
    localStorage.clear();
  });

  it('offers the hidden Test format reactively when setBgaTesterEnabled() toggles', () => {
    const reactiveFormats = computed(() => visibleFormats().map((f) => f.value));
    expect(bgaTesterEnabled()).toBe(false);
    expect(reactiveFormats()).not.toContain('test');

    setBgaTesterEnabled(true);
    expect(bgaTesterEnabled()).toBe(true);
    expect(localStorage.getItem(BGA_TESTER_KEY)).toBe('true');
    expect(reactiveFormats()).toContain('test');

    setBgaTesterEnabled(false);
    expect(bgaTesterEnabled()).toBe(false);
    expect(localStorage.getItem(BGA_TESTER_KEY)).toBeNull();
    expect(reactiveFormats()).not.toContain('test');
  });

  it('names Test and Sealed decks while keeping Sealed out of visibleFormats()', () => {
    expect(formatInfo('test').label).toBe('Test');
    expect(formatInfo('sealed').label).toBe('Sealed');
    expect(formatInfo('sealed').value).toBe('sealed');
    setBgaTesterEnabled(true);
    expect(visibleFormats().map((f) => f.value)).not.toContain('sealed');
  });
});

describe('BGA availability of the hero', () => {
  it('flags a hero whose prints are all of sets missing from BGA, and the format tags', () => {
    expect(heroOnBga(['ALT_FUGUE_B_AX_130_C'])).toBe(false);
    expect(heroOnBga(['ALT_FUGUE_B_AX_130_C', 'ALT_CORE_B_AX_01_C'])).toBe(true);
    expect(bgaTag(formatInfo('standard'), true)).toEqual({ label: 'Héros indispo. BGA', tone: 'red' });
    expect(bgaTag(formatInfo('standard'), false).label).toBe('BGA');
    expect(bgaTag(formatInfo('singleton'), true).tone).toBe('red');
  });
});
