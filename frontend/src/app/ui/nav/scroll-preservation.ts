import { DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { onPageScroll, pageScrollTop, scrollPageTo } from '../../core/host/scroller';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router } from '@angular/router';

export interface ScrollPreservationOptions {
  /** Predicate matching URLs that display the reused list component. */
  isTargetUrl: (url: string) => boolean;
  /** Called right as navigation leaves the target URL. */
  onLeave?: () => void;
  /** Called on every `NavigationEnd` landing on the target URL (whether returning or staying). */
  onRouteMatch?: () => void;
  /** Called when returning to the target URL after having left it, right before scroll restoration. */
  onReturn?: () => void;
  /** Called inside `requestAnimationFrame` right after scroll position is restored. */
  onRestored?: () => void;
}

/**
 * Preserves the page's scroll offset across `RouteReuseStrategy` transitions for a kept-alive list view.
 * Must be called inside an injection context (component constructor).
 */
export function attachScrollPreservation(options: ScrollPreservationOptions): void {
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  if (typeof window === 'undefined') return;

  let savedScroll = 0;
  let trackScroll = true;
  let manualRestoration = false;
  let rafId = 0;

  const restoreAutoScroll = () => {
    if (manualRestoration && typeof history !== 'undefined' && 'scrollRestoration' in history) {
      history.scrollRestoration = 'auto';
    }
    manualRestoration = false;
  };
  const cancelRaf = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const onScroll = () => {
    if (trackScroll && options.isTargetUrl(router.url)) savedScroll = pageScrollTop();
  };
  const stopScroll = onPageScroll(onScroll);
  destroyRef.onDestroy(() => {
    stopScroll();
    cancelRaf();
    restoreAutoScroll();
  });

  router.events.pipe(takeUntilDestroyed(destroyRef)).subscribe((e) => {
    if (e instanceof NavigationStart && options.isTargetUrl(router.url) && !options.isTargetUrl(e.url)) {
      const y = pageScrollTop();
      if (y > 0 || savedScroll === 0) savedScroll = y;
      trackScroll = false;
      options.onLeave?.();
    }
    if (e instanceof NavigationStart && e.navigationTrigger === 'popstate' && options.isTargetUrl(e.url)) {
      if (typeof history !== 'undefined' && 'scrollRestoration' in history) {
        history.scrollRestoration = 'manual';
        manualRestoration = true;
      }
    }
    if (e instanceof NavigationCancel || e instanceof NavigationError) {
      restoreAutoScroll();
      if (options.isTargetUrl(router.url)) {
        trackScroll = true;
      }
    }
    if (e instanceof NavigationEnd) {
      if (options.isTargetUrl(e.urlAfterRedirects)) {
        options.onRouteMatch?.();
        if (!trackScroll) {
          options.onReturn?.();
          const y = savedScroll;
          // Instant: the site's Bootstrap makes the root scroll smooth, and the app scrolls to the top of each page it opens.
          const apply = () => scrollPageTo(y);
          apply();
          cancelRaf();
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            apply();
            trackScroll = true;
            options.onRestored?.();
            restoreAutoScroll();
          });
        } else {
          restoreAutoScroll();
        }
      } else {
        restoreAutoScroll();
      }
    }
  });
}
