import { Component, InjectionToken, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router,
  type Event as RouterEvent,
} from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachScrollPreservation, type ScrollPreservationOptions } from './scroll-preservation';

const TEST_OPTIONS = new InjectionToken<ScrollPreservationOptions>('TEST_SCROLL_OPTIONS');

@Component({ template: '' })
class ScrollTestHost {
  private readonly options = inject(TEST_OPTIONS);

  constructor() {
    attachScrollPreservation(this.options);
  }
}

describe('attachScrollPreservation', () => {
  let events$: Subject<RouterEvent>;
  let currentUrl: string;
  let origDescriptor: PropertyDescriptor | undefined;

  beforeEach(() => {
    events$ = new Subject<RouterEvent>();
    currentUrl = '/pages/decks';
    origDescriptor = Object.getOwnPropertyDescriptor(history, 'scrollRestoration');
    Object.defineProperty(history, 'scrollRestoration', {
      value: 'auto',
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    if (origDescriptor) {
      Object.defineProperty(history, 'scrollRestoration', origDescriptor);
    } else {
      delete (history as Partial<History>).scrollRestoration;
    }
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  function mount(callbacks?: { onRestored?: () => void; onReturn?: () => void; onLeave?: () => void }) {
    TestBed.configureTestingModule({
      imports: [ScrollTestHost],
      providers: [
        {
          provide: TEST_OPTIONS,
          useValue: {
            isTargetUrl: (url: string) => url.startsWith('/pages/decks'),
            ...callbacks,
          },
        },
        {
          provide: Router,
          useValue: {
            get url() {
              return currentUrl;
            },
            events: events$.asObservable(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(ScrollTestHost);
    fixture.detectChanges();
    return fixture;
  }

  it('restores scrollRestoration to auto on NavigationCancel and NavigationError', () => {
    mount();
    currentUrl = '/pages/cards';
    events$.next(new NavigationStart(2, '/pages/decks', 'popstate'));
    expect(history.scrollRestoration).toBe('manual');

    events$.next(new NavigationCancel(2, '/pages/decks', 'guarded'));
    expect(history.scrollRestoration).toBe('auto');

    events$.next(new NavigationStart(3, '/pages/decks', 'popstate'));
    expect(history.scrollRestoration).toBe('manual');

    events$.next(new NavigationError(3, '/pages/decks', new Error('boom')));
    expect(history.scrollRestoration).toBe('auto');
  });

  it('restores scrollRestoration to auto when popstate redirects to a non-target URL or target is already tracking', () => {
    mount();
    events$.next(new NavigationStart(2, '/pages/decks', 'popstate'));
    expect(history.scrollRestoration).toBe('manual');
    events$.next(new NavigationEnd(2, '/pages/decks', '/pages/login'));
    expect(history.scrollRestoration).toBe('auto');

    events$.next(new NavigationStart(3, '/pages/decks', 'popstate'));
    expect(history.scrollRestoration).toBe('manual');
    events$.next(new NavigationEnd(3, '/pages/decks', '/pages/decks'));
    expect(history.scrollRestoration).toBe('auto');
  });

  it('cancels pending rAF and restores scrollRestoration on destroy', () => {
    let rafCallback: FrameRequestCallback | null = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafCallback = cb;
      return 42;
    });
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      rafCallback = null;
    });
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const onRestored = vi.fn();

    const fixture = mount({ onRestored });
    events$.next(new NavigationStart(1, '/pages/card', 'imperative'));
    currentUrl = '/pages/card';
    events$.next(new NavigationEnd(1, '/pages/card', '/pages/card'));

    events$.next(new NavigationStart(2, '/pages/decks', 'popstate'));
    expect(history.scrollRestoration).toBe('manual');
    currentUrl = '/pages/decks';
    events$.next(new NavigationEnd(2, '/pages/decks', '/pages/decks'));
    expect(rafCallback).not.toBeNull();

    fixture.destroy();
    expect(cancelSpy).toHaveBeenCalledWith(42);
    expect(history.scrollRestoration).toBe('auto');
    expect(onRestored).not.toHaveBeenCalled();
  });
});
