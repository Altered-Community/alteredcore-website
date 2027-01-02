import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { appRoutes, type CanComponentDeactivate } from './app.routes';
import { editorCanDeactivateGuard } from './features/decks/deck-builder.routes';

describe('appRoutes & editorCanDeactivateGuard', () => {
  it('allows intra-editor view switches for the same deck id without invoking canDeactivate()', () => {
    const canDeactivate = vi.fn(() => false);
    const cmp: CanComponentDeactivate = { canDeactivate };
    const route = { params: { id: 'deck-42' } } as unknown as ActivatedRouteSnapshot;
    const state = { url: '/pages/decks/deck-42/edit' } as RouterStateSnapshot;

    expect(
      editorCanDeactivateGuard(cmp, route, state, { url: '/pages/decks/deck-42/edit/apercu' } as RouterStateSnapshot),
    ).toBe(true);
    expect(
      editorCanDeactivateGuard(cmp, route, state, { url: '/pages/deckbuilder?id=deck-42&view=main' } as RouterStateSnapshot),
    ).toBe(true);
    expect(canDeactivate).not.toHaveBeenCalled();

    const leaveState = { url: '/pages/decks' } as RouterStateSnapshot;
    expect(editorCanDeactivateGuard(cmp, route, state, leaveState)).toBe(false);
    expect(canDeactivate).toHaveBeenCalledTimes(1);
    expect(canDeactivate).toHaveBeenCalledWith(leaveState);
  });

  it('wires editor canDeactivate, /pages/design-system noindex data, /pages/tr-card redirect, and encoded /cartes redirect', () => {
    const ds = appRoutes.find((r) => r.path === 'pages/design-system');
    expect(ds?.data?.['robots']).toBe('noindex, nofollow');

    const editPaths = ['pages/decks/:id/edit', 'pages/decks/:id/edit/apercu', 'pages/decks/:id/edit/deck', 'pages/decks/:id/edit/main'];
    for (const p of editPaths) {
      const r = appRoutes.find((x) => x.path === p);
      expect(r?.canDeactivate).toContain(editorCanDeactivateGuard);
    }

    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const router = TestBed.inject(Router);
    const tr = appRoutes.find((r) => r.path === 'pages/tr-card');
    expect(typeof tr?.redirectTo).toBe('function');
    const trTree = TestBed.runInInjectionContext(() =>
      (tr!.redirectTo as (info: { queryParams: Record<string, string> }) => ReturnType<Router['createUrlTree']>)({
        queryParams: { ref: 'ALT_CORE_B_AX_01_C', card_lang: 'fr' },
      }),
    );
    expect(router.serializeUrl(trTree)).toBe('/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=fr');

    const cartes = appRoutes.find((r) => r.path === 'pages/decks/:id/cartes');
    const cartesTree = TestBed.runInInjectionContext(() =>
      (cartes!.redirectTo as (info: { params: Record<string, string> }) => ReturnType<Router['createUrlTree']>)({
        params: { id: 'a?b=1' },
      }),
    );
    expect(router.serializeUrl(cartesTree)).toBe('/pages/decks/a%3Fb%3D1');
  });
});
