import { inject } from '@angular/core';
import {
  Router,
  type CanDeactivateFn,
  type RouterStateSnapshot,
  type Routes,
  type UrlTree,
} from '@angular/router';
import type { Observable } from 'rxjs';
import { authGuard } from './core/auth/auth.guard';
import { featureRouteGroup, featureRouteGuard } from './core/features/feature-route';
import { toRouteUrl } from './core/router/site-url.serializer';

export interface CanComponentDeactivate {
  canDeactivate?(
    nextState?: RouterStateSnapshot,
  ): boolean | UrlTree | Observable<boolean | UrlTree> | Promise<boolean | UrlTree>;
}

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

export const featureVisibleGuard = featureRouteGuard();

const editor = () => import('./features/editor/editor-page/editor.page').then((m) => m.EditorPage);
const deck = () => import('./features/deck/deck-page/deck.page').then((m) => m.DeckPage);

// Site & community feature routes are wired in PR 6.
export const appRoutes: Routes = [
  {
    path: 'pages/maintenance',
    title: $localize`:@@title.maintenance:Maintenance`,
    loadComponent: () => import('./features/content/maintenance-page/maintenance.page').then((m) => m.MaintenancePage),
  },

  ...featureRouteGroup('rebuilder', [
    {
      path: 'pages/decks',
      title: $localize`:@@title.decks:Decks`,
      loadComponent: () => import('./features/decks/decks-page/decks.page').then((m) => m.DecksPage),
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
      loadComponent: () => import('./features/decks/new-deck-page/new-deck.page').then((m) => m.NewDeckPage),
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
  ]),

  ...featureRouteGroup('cards', [
    {
      path: 'pages/cards',
      title: $localize`:@@title.cards:Cartes`,
      loadComponent: () => import('./features/cards/cards-page/cards.page').then((m) => m.CardsPage),
    },
    {
      path: 'pages/card',
      title: $localize`:@@title.cardDetail:Carte`,
      loadComponent: () => import('./features/cards/card-detail-page/card-detail.page').then((m) => m.CardDetailPage),
    },
    {
      path: 'pages/tr-card',
      pathMatch: 'full',
      redirectTo: ({ queryParams }) => inject(Router).createUrlTree(['/pages/card'], { queryParams }),
    },
    {
      path: 'pages/collection',
      title: $localize`:@@title.collection:Ma Collection Physique`,
      canActivate: [authGuard],
      loadComponent: () => import('./features/cards/collection-page/collection.page').then((m) => m.CollectionPage),
    },
    {
      path: 'pages/playset',
      title: $localize`:@@title.playset:Playset physique`,
      loadComponent: () => import('./features/cards/playset-page/playset.page').then((m) => m.PlaysetPage),
    },
    {
      path: 'pages/bgatester',
      title: $localize`:@@title.bgatester:Équipe de tests`,
      loadComponent: () => import('./features/cards/bgatester-page/bgatester.page').then((m) => m.BgatesterPage),
    },
  ]),

  ...featureRouteGroup('ownership', [
    {
      path: 'pages/ownership',
      title: $localize`:@@title.ownership:Collection Altered`,
      loadComponent: () => import('./features/ownership/ownership-page/ownership.page').then((m) => m.OwnershipPage),
    },
    {
      path: 'pages/ownership-collection',
      title: $localize`:@@title.ownershipCollection:Ma collection Altered`,
      loadComponent: () =>
        import('./features/ownership/ownership-collection-page/ownership-collection.page').then(
          (m) => m.OwnershipCollectionPage,
        ),
    },
    {
      path: 'pages/boosters',
      title: $localize`:@@title.boosters:Mes boosters`,
      loadComponent: () => import('./features/ownership/boosters-page/boosters.page').then((m) => m.BoostersPage),
    },
    { path: 'pages/ownership-boosters', redirectTo: '/pages/boosters', pathMatch: 'full' },
    {
      path: 'pages/history',
      title: $localize`:@@title.history:Historique ownership`,
      loadComponent: () => import('./features/ownership/history-page/history.page').then((m) => m.HistoryPage),
    },
    { path: 'pages/ownership-history', redirectTo: '/pages/history', pathMatch: 'full' },
    {
      path: 'pages/alt-arts',
      title: $localize`:@@title.altArts:Arts alternatifs`,
      loadComponent: () => import('./features/ownership/alt-arts-page/alt-arts.page').then((m) => m.AltArtsPage),
    },
    { path: 'pages/ownership-alt-arts', redirectTo: '/pages/alt-arts', pathMatch: 'full' },
  ]),

  ...featureRouteGroup('equinox-import', [
    {
      path: 'pages/equinox-import',
      title: $localize`:@@title.equinoxImport:Import Equinox`,
      loadComponent: () =>
        import('./features/equinox-import/equinox-import-page/equinox-import.page').then((m) => m.EquinoxImportPage),
    },
    { path: 'pages/equinox-deck-import', redirectTo: '/pages/equinox-import', pathMatch: 'full' },
  ]),

  ...featureRouteGroup('card-scan', [
    {
      path: 'pages/qrscan',
      title: $localize`:@@title.qrscan:Scanner une carte`,
      loadComponent: () => import('./features/card-scan/qrscan-page/qrscan.page').then((m) => m.QrscanPage),
    },
  ]),
];
