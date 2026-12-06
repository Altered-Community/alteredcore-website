import { Service } from '@angular/core';
import {
  BaseRouteReuseStrategy,
  destroyDetachedRouteHandle,
  type ActivatedRouteSnapshot,
  type DetachedRouteHandle,
} from '@angular/router';
import { tabFromParam } from './decks-url-codec';

/**
 * Keeps the Decks list mounted across deck consultation.
 * Remounting it refetches from an empty page: the browser then restores the old scroll
 * onto that short skeleton list and the viewport sits on the gray placeholders.
 * Same tab (`?tab=`) reattaches the stored list unless an explicit filtered deep link targets
 * different query params; leaving `/pages/decks*` drops the detached handle.
 */
@Service({ autoProvided: false })
export class DecksListReuseStrategy extends BaseRouteReuseStrategy {
  private stored: { key: string; filterSig: string; handle: DetachedRouteHandle } | null = null;

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return decksListKey(route) !== null;
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    const key = decksListKey(route);
    if (key === null) return;
    if (!handle) {
      this.stored = null;
      return;
    }
    if (this.stored && this.stored.handle !== handle) destroyDetachedRouteHandle(this.stored.handle);
    this.stored = { key, filterSig: decksFilterSignature(route), handle };
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    const key = decksListKey(route);
    if (!this.stored) return false;
    if (key === null) {
      const path = route.routeConfig?.path;
      if (path !== undefined && !path.startsWith('pages/decks')) this.discard();
      return false;
    }
    if (this.stored.key !== key) {
      this.discard();
      return false;
    }
    const incomingSig = decksFilterSignature(route);
    if (incomingSig !== '' && incomingSig !== this.stored.filterSig) {
      this.discard();
      return false;
    }
    return true;
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    const key = decksListKey(route);
    if (!key || this.stored?.key !== key) return null;
    const incomingSig = decksFilterSignature(route);
    if (incomingSig !== '' && incomingSig !== this.stored.filterSig) return null;
    return this.stored.handle;
  }

  /** While the list is detached, its lazy injector must stay alive. */
  retrieveStoredRouteHandles(): DetachedRouteHandle[] {
    return this.stored ? [this.stored.handle] : [];
  }

  private discard(): void {
    const handle = this.stored?.handle;
    this.stored = null;
    if (handle) destroyDetachedRouteHandle(handle);
  }
}

/** `null` when `route` is not the Decks list (`/pages/decks`, not `/pages/decks/:id`). */
export function decksListKey(route: ActivatedRouteSnapshot): string | null {
  if (route.routeConfig?.path !== 'pages/decks') return null;
  return tabFromParam(route.queryParamMap.get('tab')) ?? 'default';
}

/** Stable signature of all non-`tab` query parameters (`''` when navigating back without explicit filters). */
function decksFilterSignature(route: ActivatedRouteSnapshot): string {
  const map = route.queryParamMap;
  const keys = map.keys.filter((k) => k !== 'tab').sort();
  return keys.map((k) => `${k}=${map.getAll(k).join('\0')}`).join('&');
}

/** True for `/pages/decks` and `/pages/decks?tab=…`, false for a deck, the editor, or `/pages/decks/new`. */
export function isDecksListUrl(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path === '/pages/decks';
}
