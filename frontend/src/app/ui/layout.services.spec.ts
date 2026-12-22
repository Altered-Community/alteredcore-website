import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcBreakpointService } from './layout.services';

interface FakeMq {
  matches: boolean;
  media: string;
  listeners: Set<() => void>;
  addEventListener: ReturnType<typeof vi.fn>;
  removeEventListener: ReturnType<typeof vi.fn>;
  fire: (matches: boolean) => void;
}

function createFakeMatchMedia(initial: { medium: boolean; expanded: boolean }) {
  const mqs: Record<string, FakeMq> = {};
  const make = (query: string, matches: boolean): FakeMq => {
    const listeners = new Set<() => void>();
    return {
      matches,
      media: query,
      listeners,
      addEventListener: vi.fn((_ev: string, cb: () => void) => listeners.add(cb)),
      removeEventListener: vi.fn((_ev: string, cb: () => void) => listeners.delete(cb)),
      fire(next: boolean) {
        this.matches = next;
        for (const cb of listeners) cb();
      },
    };
  };
  const fn = vi.fn((query: string) => {
    if (!mqs[query]) {
      const isExpanded = query.includes('1200');
      mqs[query] = make(query, isExpanded ? initial.expanded : initial.medium);
    }
    return mqs[query];
  });
  return { fn, mqs };
}

describe('AcBreakpointService', () => {
  const origMatchMedia = window.matchMedia;
  const origInnerWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: origMatchMedia });
    if (origInnerWidth) Object.defineProperty(window, 'innerWidth', origInnerWidth);
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  it('prefers matchMedia over window.innerWidth (desktop-mode mobile mismatch)', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, get: () => 1240 });
    const fake = createFakeMatchMedia({ medium: true, expanded: false });
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: fake.fn });

    const bp = TestBed.inject(AcBreakpointService);
    expect(bp.size()).toBe('medium');
    expect(bp.expanded()).toBe(false);
    expect(bp.compact()).toBe(false);
  });

  it('updates size reactively on MediaQueryList change events', () => {
    const fake = createFakeMatchMedia({ medium: false, expanded: false });
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: fake.fn });

    const bp = TestBed.inject(AcBreakpointService);
    expect(bp.size()).toBe('compact');

    fake.mqs['(min-width: 768px)'].fire(true);
    expect(bp.size()).toBe('medium');
    expect(bp.compact()).toBe(false);
    expect(bp.expanded()).toBe(false);

    fake.mqs['(min-width: 1200px)'].fire(true);
    expect(bp.size()).toBe('expanded');
    expect(bp.expanded()).toBe(true);
  });

  it('lets setWidth() override matchMedia deterministically in tests', () => {
    const fake = createFakeMatchMedia({ medium: true, expanded: true });
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: fake.fn });

    const bp = TestBed.inject(AcBreakpointService);
    expect(bp.size()).toBe('expanded');

    bp.setWidth(390);
    expect(bp.size()).toBe('compact');
    bp.setWidth(1024);
    expect(bp.size()).toBe('medium');
    bp.setWidth(1440);
    expect(bp.size()).toBe('expanded');
  });

  it('falls back to windowSizeFor(width) when matchMedia is unavailable', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, writable: true, value: undefined });
    const bp = TestBed.inject(AcBreakpointService);
    expect(bp.size()).toBe('medium');
  });
});
