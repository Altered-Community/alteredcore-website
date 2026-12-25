import { TestBed } from '@angular/core/testing';
import { AC_DENSITY_ROOT, AcBreakpointService, AcDensityService } from './layout.services';

describe('AcBreakpointService', () => {
  const { matchMedia, innerWidth, innerHeight } = window;
  const setWindow = (width: number, height: number) => Object.assign(window, { innerWidth: width, innerHeight: height });

  afterEach(() => {
    window.matchMedia = matchMedia;
    setWindow(innerWidth, innerHeight);
  });

  /** `matchMedia` for a screen of this size, as the stylesheets see it; the returned function changes the size. */
  function screen(width: number, height: number) {
    const lists = new Map<string, EventTarget & { matches: boolean }>();
    const matches = (query: string) =>
      [...query.matchAll(/\((min|max)-(width|height): ([\d.]+)px\)/g)].every(([, bound, side, px]) => {
        const value = side === 'width' ? width : height;
        return bound === 'min' ? value >= Number(px) : value <= Number(px);
      });
    window.matchMedia = ((query: string) => {
      const list = lists.get(query) ?? Object.assign(new EventTarget(), { matches: matches(query) });
      lists.set(query, list);
      return list;
    }) as unknown as typeof window.matchMedia;
    return (w: number, h: number) => {
      [width, height] = [w, h];
      for (const [query, list] of lists) {
        if (list.matches === matches(query)) continue;
        list.matches = matches(query);
        list.dispatchEvent(new Event('change'));
      }
    };
  }

  const state = (bp: AcBreakpointService) => ({ size: bp.size(), narrow: bp.narrow(), landscape: bp.landscape(), compact: bp.compact() });

  it.each([
    ['a phone upright', 390, 844, { size: 'compact', narrow: true, landscape: false, compact: true }],
    ['a small phone in landscape', 740, 360, { size: 'compact', narrow: true, landscape: false, compact: true }],
    ['a phone in landscape', 844, 390, { size: 'medium', narrow: false, landscape: true, compact: true }],
    ['just high enough', 844, 540, { size: 'medium', narrow: false, landscape: false, compact: false }],
    ['a tablet upright', 820, 1180, { size: 'medium', narrow: false, landscape: false, compact: false }],
    ['a low window on a desktop', 1200, 500, { size: 'expanded', narrow: false, landscape: false, compact: false }],
  ])('%s', (_name, width, height, expected) => {
    screen(width, height);
    expect(state(TestBed.inject(AcBreakpointService))).toEqual(expected);
  });

  it('agrees with the stylesheets when `innerWidth` does not (a phone showing the desktop site)', () => {
    setWindow(1240, 2400);
    screen(980, 1900);
    expect(state(TestBed.inject(AcBreakpointService))).toEqual({ size: 'medium', narrow: false, landscape: false, compact: false });
  });

  it('follows the window: a phone that turns, a window that widens', () => {
    const resize = screen(390, 844);
    const bp = TestBed.inject(AcBreakpointService);
    resize(844, 390);
    expect(bp.landscape()).toBe(true);
    resize(1440, 900);
    expect(bp.expanded()).toBe(true);
    expect(bp.compact()).toBe(false);
  });

  it('lets the tests set the size, whatever the window', () => {
    screen(1440, 900);
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(390);
    expect(bp.size()).toBe('compact');
    bp.setWidth(844);
    bp.setHeight(390);
    expect(bp.landscape()).toBe(true);
  });

  it('reads the window itself without `matchMedia`', () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    setWindow(390, 844);
    const bp = TestBed.inject(AcBreakpointService);
    expect(bp.narrow()).toBe(true);
    setWindow(844, 390);
    window.dispatchEvent(new Event('resize'));
    expect(bp.landscape()).toBe(true);
  });
});

describe('AcDensityService', () => {
  afterEach(() => {
    document.documentElement.removeAttribute('data-density');
  });

  it('reads and observes data-density on <html> by default', async () => {
    document.documentElement.setAttribute('data-density', 'touch');
    const service = TestBed.inject(AcDensityService);
    expect(service.density()).toBe('touch');

    document.documentElement.setAttribute('data-density', 'pointer');
    await Promise.resolve();
    expect(service.density()).toBe('pointer');

    service.set('touch');
    expect(document.documentElement.getAttribute('data-density')).toBe('touch');
    expect(service.density()).toBe('touch');
  });

  it('observes AC_DENSITY_ROOT when embedded in a shadow host, leaving <html> alone', async () => {
    const host = document.createElement('ac-deckbuilder');
    host.setAttribute('data-density', 'touch');
    document.documentElement.setAttribute('data-density', 'pointer');

    TestBed.configureTestingModule({
      providers: [{ provide: AC_DENSITY_ROOT, useValue: host }],
    });
    const service = TestBed.inject(AcDensityService);
    expect(service.density()).toBe('touch');

    // Changes on <html> alone do not affect the embedded instance.
    document.documentElement.setAttribute('data-density', 'touch');
    await Promise.resolve();
    expect(service.density()).toBe('touch');
    document.documentElement.setAttribute('data-density', 'pointer');
    await Promise.resolve();
    expect(service.density()).toBe('touch');

    // Updating the host attribute updates the signal live.
    host.setAttribute('data-density', 'pointer');
    await Promise.resolve();
    expect(service.density()).toBe('pointer');

    host.setAttribute('data-density', 'touch');
    await Promise.resolve();
    expect(service.density()).toBe('touch');

    // set() writes to the embedded host, not <html>.
    service.set('pointer');
    expect(host.getAttribute('data-density')).toBe('pointer');
    expect(document.documentElement.getAttribute('data-density')).toBe('pointer');

    document.documentElement.setAttribute('data-density', 'touch');
    service.set('pointer');
    expect(document.documentElement.getAttribute('data-density')).toBe('touch');
  });

  it('disconnects its MutationObserver when the injector is destroyed', async () => {
    const host = document.createElement('ac-deckbuilder');
    host.setAttribute('data-density', 'touch');

    TestBed.configureTestingModule({
      providers: [{ provide: AC_DENSITY_ROOT, useValue: host }],
    });
    const service = TestBed.inject(AcDensityService);
    expect(service.density()).toBe('touch');

    TestBed.resetTestingModule();
    host.setAttribute('data-density', 'pointer');
    await Promise.resolve();
    expect(service.density()).toBe('touch');
  });
});
