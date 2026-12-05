import { factionIconSrc, gemSrc, setIconClass } from './assets';

describe('core assets helpers', () => {
  it('maps API rarity names to PHP site gem files', () => {
    expect(gemSrc('COMMON')).toBe('assets/gems/C.png');
    expect(gemSrc('rare')).toBe('assets/gems/R.png');
    expect(gemSrc('UNIQUE')).toBe('assets/gems/U.png');
    expect(gemSrc('EXALTED')).toBe('assets/gems/E.png');
  });

  it('validates faction codes in factionIconSrc and matches setIconClass case-insensitively', () => {
    expect(factionIconSrc('ax')).toBe('assets/faction/64/AX.webp');
    expect(factionIconSrc('../evil')).toBe('');
    expect(factionIconSrc('UNKNOWN')).toBe('');
    expect(setIconClass('core')).toBe('fa-kit fa-ext-coreset');
    expect(setIconClass('CORE')).toBe('fa-kit fa-ext-coreset');
    expect(setIconClass(undefined)).toBeNull();
  });
});
