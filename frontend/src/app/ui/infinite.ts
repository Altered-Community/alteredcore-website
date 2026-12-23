import { Directive, ElementRef, afterRenderEffect, inject, input, output, type OnDestroy } from '@angular/core';
import { scroller } from '../core/host/scroller';

/**
 * Emits `visible` while the host sits within `lookahead` viewports below the fold.
 * Place it after the last result; 3 viewports of lookahead covers a fast mobile flick.
 */
@Directive({ selector: '[acInfiniteSentinel]' })
export class AcInfiniteSentinel implements OnDestroy {
  private readonly el = inject(ElementRef<HTMLElement>);
  readonly lookahead = input(3);
  readonly visible = output<boolean>();
  private observer?: IntersectionObserver;

  constructor() {
    afterRenderEffect(() => {
      const lookahead = this.lookahead();
      this.observer?.disconnect();
      this.observer = undefined;
      if (typeof IntersectionObserver === 'undefined') {
        this.visible.emit(true);
        return;
      }
      this.observer = new IntersectionObserver(
        (entries) => {
          // A single sentinel can transition true -> false within one frame (e.g. virtual-grid mount + measure);
          // always emit the latest entry rather than `entries.some(...)`, which would stick `visible` at true forever.
          const latest = entries.at(-1);
          if (latest) this.visible.emit(latest.isIntersecting);
        },
        { root: scroller(), rootMargin: `0px 0px ${lookahead * 100}% 0px` },
      );
      this.observer.observe(this.el.nativeElement);
    });
  }

  ngOnDestroy(): void {
    this.observer?.disconnect();
  }
}
