import { untracked } from '@angular/core';
import { hostConfig } from './host-config';

/** Element that scrolls the page (`HostConfig.scroller`), null for the window: also the root of an IntersectionObserver. */
export function scroller(): HTMLElement | null {
  return untracked(hostConfig).scroller;
}

export function pageScrollTop(): number {
  return scroller()?.scrollTop ?? window.scrollY;
}

/** Top of the visible part of the page in the window. */
export function scrollerTop(): number {
  return scroller()?.getBoundingClientRect().top ?? 0;
}

/** Height of the visible part of the page. */
export function scrollerHeight(): number {
  return scroller()?.clientHeight ?? window.innerHeight;
}

export function scrollPageTo(top: number, behavior: ScrollBehavior = 'instant'): void {
  (scroller() ?? window).scrollTo({ top, behavior });
}

/** Listens to the page's scroll; returns the function that stops listening. */
export function onPageScroll(listener: () => void): () => void {
  const target = scroller() ?? window;
  target.addEventListener('scroll', listener, { passive: true });
  return () => target.removeEventListener('scroll', listener);
}
