import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, vi } from 'vitest';
import { AcInfiniteSentinel } from './infinite';

@Component({
  imports: [AcInfiniteSentinel],
  template: `<div acInfiniteSentinel (visible)="seen.push($event)"></div>`,
})
class Host {
  readonly seen: boolean[] = [];
}

describe('AcInfiniteSentinel', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    TestBed.resetTestingModule();
  });

  it('emits the latest entry state when IntersectionObserver batches true then false in one callback', () => {
    let ioCallback: IntersectionObserverCallback | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: IntersectionObserverCallback) {
          ioCallback = cb;
        }
        observe(): void {
          /* stub */
        }
        unobserve(): void {
          /* stub */
        }
        disconnect(): void {
          /* stub */
        }
      },
    );

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const host = fixture.componentInstance;

    const cb = ioCallback as IntersectionObserverCallback | null;
    expect(cb).not.toBeNull();

    // Batched transition within one frame: entering then immediately leaving lookahead.
    cb!(
      [{ isIntersecting: true } as IntersectionObserverEntry, { isIntersecting: false } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    expect(host.seen).toEqual([false]);

    // Reverse batched transition: leaving then entering.
    cb!(
      [{ isIntersecting: false } as IntersectionObserverEntry, { isIntersecting: true } as IntersectionObserverEntry],
      {} as IntersectionObserver,
    );
    expect(host.seen).toEqual([false, true]);
  });

  it('does nothing when the observer callback receives an empty entries list', () => {
    let ioCallback: IntersectionObserverCallback | null = null;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: IntersectionObserverCallback) {
          ioCallback = cb;
        }
        observe(): void {
          /* stub */
        }
        unobserve(): void {
          /* stub */
        }
        disconnect(): void {
          /* stub */
        }
      },
    );

    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    (ioCallback as IntersectionObserverCallback | null)?.([], {} as IntersectionObserver);
    expect(fixture.componentInstance.seen).toEqual([]);
  });
});
