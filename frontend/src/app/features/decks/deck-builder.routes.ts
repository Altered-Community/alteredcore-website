import { inject } from '@angular/core';
import { Router, type CanDeactivateFn, type Routes } from '@angular/router';
import type { CanComponentDeactivate } from '../../core/router/can-component-deactivate';
import { toRouteUrl } from '../../core/router/site-url.serializer';

export const editorCanDeactivateGuard: CanDeactivateFn<CanComponentDeactivate> = (
  component,
  currentRoute,
  _currentState,
  nextState,
) => {
  const id = currentRoute.params['id'];
  if (typeof id === 'string' && id) {
    const nextRoute = toRouteUrl(nextState.url || '').split(/[?#]/, 1)[0];
    const prefix = `/pages/decks/${encodeURIComponent(id)}/edit`;
    if (nextRoute === prefix || nextRoute.startsWith(`${prefix}/`)) return true;
  }
  return component?.canDeactivate?.(nextState) ?? true;
};

const editor = () => import('../editor/editor-page/editor.page').then((m) => m.EditorPage);
const deck = () => import('../deck/deck-page/deck.page').then((m) => m.DeckPage);

/**
 * The deck builder's pages: the decks list, a deck, the editor. With `provideDeckBuilder()`, what another application
 * needs to show it; `scripts/check-deck-builder.mjs` checks that nothing behind them depends on the site.
 */
export const deckBuilderRoutes: Routes = [
  {
    path: 'pages/decks',
    title: $localize`:@@title.decks:Decks`,
    loadComponent: () => import('./decks-page/decks.page').then((m) => m.DecksPage),
  },
  { path: 'pages/rebuilder/decks/new', redirectTo: '/pages/decks/new', pathMatch: 'full' },
  { path: 'pages/rebuilder', redirectTo: '/pages/decks', pathMatch: 'full' },
  {
    path: 'pages/deck',
    pathMatch: 'full',
    redirectTo: ({ queryParams }) => {
      const router = inject(Router);
      const id = queryParams['id'];
      if (typeof id !== 'string' || !id) return router.createUrlTree(['/pages/decks']);
      const tab = queryParams['tab'];
      const sub = typeof tab === 'string' && ['deck', 'description', 'main'].includes(tab) ? [tab] : [];
      return router.createUrlTree(['/pages/decks', id, ...sub]);
    },
  },
  {
    path: 'pages/deckbuilder',
    pathMatch: 'full',
    redirectTo: ({ queryParams }) => {
      const router = inject(Router);
      const id = queryParams['id'];
      if (typeof id !== 'string' || !id) return router.createUrlTree(['/pages/decks/new']);
      const view = queryParams['view'];
      const sub = typeof view === 'string' && ['apercu', 'deck', 'main'].includes(view) ? [view] : [];
      return router.createUrlTree(['/pages/decks', id, 'edit', ...sub]);
    },
  },
  {
    path: 'pages/decks/new',
    title: $localize`:@@title.newDeck:Nouveau deck`,
    loadComponent: () => import('./new-deck-page/new-deck.page').then((m) => m.NewDeckPage),
  },
  { path: 'pages/decks/:id/edit', title: $localize`:@@title.editor:Modifier le deck`, canDeactivate: [editorCanDeactivateGuard], loadComponent: editor, data: { view: 'search' } },
  { path: 'pages/decks/:id/edit/apercu', title: $localize`:@@title.preview:Aperçu du deck`, canDeactivate: [editorCanDeactivateGuard], loadComponent: editor, data: { view: 'apercu' } },
  { path: 'pages/decks/:id/edit/deck', title: $localize`:@@title.myDeck:Mon deck`, canDeactivate: [editorCanDeactivateGuard], loadComponent: editor, data: { view: 'deck' } },
  { path: 'pages/decks/:id/edit/main', title: $localize`:@@title.editorHand:Main de départ`, canDeactivate: [editorCanDeactivateGuard], loadComponent: editor, data: { view: 'main' } },
  { path: 'pages/decks/:id/deck', title: $localize`:@@title.decklist:Deck — Decklist`, loadComponent: deck, data: { tab: 'decklist' } },
  { path: 'pages/decks/:id/description', title: $localize`:@@title.deckDescription:Deck — Description`, loadComponent: deck, data: { tab: 'description' } },
  { path: 'pages/decks/:id/main', title: $localize`:@@title.deckHand:Deck — Main de départ`, loadComponent: deck, data: { tab: 'main' } },
  {
    path: 'pages/decks/:id/cartes',
    redirectTo: ({ params }) => inject(Router).createUrlTree(['/pages/decks', params['id'] ?? '']),
  },
  { path: 'pages/decks/:id', title: $localize`:@@title.deck:Deck`, loadComponent: deck, data: { tab: 'cartes' } },
];
