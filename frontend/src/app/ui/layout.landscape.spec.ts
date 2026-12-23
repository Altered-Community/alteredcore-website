import { TestBed } from '@angular/core/testing';
import { AcBreakpointService } from './layout.services';

describe('AcBreakpointService: a phone in landscape', () => {
  function layout(width: number, height: number) {
    const bp = TestBed.inject(AcBreakpointService);
    bp.setWidth(width);
    bp.setHeight(height);
    return { narrow: bp.narrow(), landscape: bp.landscape(), compact: bp.compact() };
  }

  it.each([
    ['a phone upright', 390, 844, { narrow: true, landscape: false, compact: true }],
    ['a small phone in landscape', 740, 360, { narrow: true, landscape: false, compact: true }],
    ['a phone in landscape', 844, 390, { narrow: false, landscape: true, compact: true }],
    ['just high enough', 844, 540, { narrow: false, landscape: false, compact: false }],
    ['a tablet upright', 820, 1180, { narrow: false, landscape: false, compact: false }],
    ['a low window on a desktop', 1200, 500, { narrow: false, landscape: false, compact: false }],
  ])('%s', (_name, width, height, expected) => {
    expect(layout(width, height)).toEqual(expected);
  });

  it('follows the window when the phone turns', async () => {
    const bp = TestBed.inject(AcBreakpointService);
    const size = { width: window.innerWidth, height: window.innerHeight };
    try {
      Object.assign(window, { innerWidth: 844, innerHeight: 390 });
      window.dispatchEvent(new Event('resize'));
      await new Promise((done) => requestAnimationFrame(() => done(undefined)));
      expect(bp.landscape()).toBe(true);
    } finally {
      Object.assign(window, { innerWidth: size.width, innerHeight: size.height });
    }
  });
});
