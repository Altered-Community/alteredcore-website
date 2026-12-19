import { Service } from '@angular/core';
import {
  BaseRouteReuseStrategy,
  destroyDetachedRouteHandle,
  type ActivatedRouteSnapshot,
  type DetachedRouteHandle,
} from '@angular/router';

type ReuseKind = 'decks' | 'cards';

function tabFromParam(value: string | null): 'mine' | 'community' | 'contest' | undefined {
  if (value === 'my') return 'mine';
  if (value === 'public') return 'community';
  if (value === 'mine' || value === 'community' || value === 'contest') return value;
  return undefined;
}

/**
 * Keeps list views mounted across detail consultation:
 * - `/pages/decks` across `/pages/decks/:id*` (same tab, unless an explicit filtered deep link targets other params).
 * - `/pages/cards` across `/pages/card` (and `/pages/tr-card`) when returning with the same query-param signature
 *   (e.g. browser Back), discarding when navigating to `/pages/cards` with new query params or leaving card routes.
 */
@Service({ autoProvided: false })
export class DecksListReuseStrategy extends BaseRouteReuseStrategy {
  private stored: { kind: ReuseKind; key: string; filterSig: string; handle: DetachedRouteHandle } | null = null;

  override shouldDetach(route: ActivatedRouteSnapshot): boolean {
    return listDescriptor(route) !== null;
  }

  override store(route: ActivatedRouteSnapshot, handle: DetachedRouteHandle | null): void {
    const desc = listDescriptor(route);
    if (!desc) return;
    if (!handle) {
      if (this.stored?.kind === desc.kind) this.stored = null;
      return;
    }
    if (this.stored && this.stored.handle !== handle) destroyDetachedRouteHandle(this.stored.handle);
    this.stored = { ...desc, handle };
  }

  override shouldAttach(route: ActivatedRouteSnapshot): boolean {
    if (!this.stored) return false;
    const desc = listDescriptor(route);
    if (!desc) {
      const path = route.routeConfig?.path;
      if (path !== undefined && !staysWithinFamily(this.stored.kind, path)) this.discard();
      return false;
    }
    if (this.stored.kind !== desc.kind || this.stored.key !== desc.key) {
      this.discard();
      return false;
    }
    if (desc.kind === 'cards') {
      if (desc.filterSig !== this.stored.filterSig) {
        this.discard();
        return false;
      }
      return true;
    }
    if (desc.filterSig !== '' && desc.filterSig !== this.stored.filterSig) {
      this.discard();
      return false;
    }
    return true;
  }

  override retrieve(route: ActivatedRouteSnapshot): DetachedRouteHandle | null {
    const desc = listDescriptor(route);
    if (!desc || !this.stored || this.stored.kind !== desc.kind || this.stored.key !== desc.key) return null;
    if (desc.kind === 'cards') {
      return desc.filterSig === this.stored.filterSig ? this.stored.handle : null;
    }
    if (desc.filterSig !== '' && desc.filterSig !== this.stored.filterSig) return null;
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

function listDescriptor(route: ActivatedRouteSnapshot): { kind: ReuseKind; key: string; filterSig: string } | null {
  const deckKey = decksListKey(route);
  if (deckKey !== null) {
    return { kind: 'decks', key: deckKey, filterSig: decksFilterSignature(route) };
  }
  if (route.routeConfig?.path === 'pages/cards') {
    return { kind: 'cards', key: 'cards', filterSig: allParamsSignature(route) };
  }
  return null;
}

function staysWithinFamily(kind: ReuseKind, path: string): boolean {
  if (kind === 'decks') return path.startsWith('pages/decks');
  return path === 'pages/cards' || path === 'pages/card' || path === 'pages/tr-card';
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

/** Stable signature of every query parameter on `/pages/cards`. */
function allParamsSignature(route: ActivatedRouteSnapshot): string {
  const map = route.queryParamMap;
  const keys = map.keys.slice().sort();
  return keys.map((k) => `${k}=${map.getAll(k).join('\0')}`).join('&');
}

/** True for `/pages/decks` and `/pages/decks?tab=…`, false for a deck, the editor, or `/pages/decks/new`. */
export function isDecksListUrl(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path === '/pages/decks';
}

/** True for `/pages/cards` (with or without query parameters), false for `/pages/card` or other pages. */
export function isCardsListUrl(url: string): boolean {
  const path = url.split(/[?#]/)[0];
  return path === '/pages/cards';
}
