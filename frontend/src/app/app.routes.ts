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

export const componentCanDeactivateGuard: CanDeactivateFn<CanComponentDeactivate> = (
  component,
  _currentRoute,
  _currentState,
  nextState,
) => component?.canDeactivate?.(nextState) ?? true;

export const featureVisibleGuard = featureRouteGuard();

const editor = () => import('./features/editor/editor-page/editor.page').then((m) => m.EditorPage);
const deck = () => import('./features/deck/deck-page/deck.page').then((m) => m.DeckPage);
const content = () => import('./features/content/content-page/content.page').then((m) => m.ContentPage);

export const appRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    title: '',
    loadComponent: () => import('./features/home/home-page/home.page').then((m) => m.HomePage),
  },
  {
    path: 'index.php',
    redirectTo: '',
    pathMatch: 'full',
  },
  {
    path: 'pages/home',
    redirectTo: '',
    pathMatch: 'full',
  },
  {
    path: 'pages/index',
    redirectTo: '',
    pathMatch: 'full',
  },
  {
    path: 'pages/news',
    title: $localize`:@@title.news:Actualités`,
    loadComponent: () => import('./features/news/news-list-page/news-list.page').then((m) => m.NewsListPage),
  },
  {
    path: 'pages/news-detail',
    title: $localize`:@@title.newsDetail:Article`,
    loadComponent: () => import('./features/news/news-detail-page/news-detail.page').then((m) => m.NewsDetailPage),
  },
  {
    path: 'pages/projects',
    title: $localize`:@@title.projects:Projets communautaires`,
    loadComponent: () => import('./features/projects/projects-page/projects.page').then((m) => m.ProjectsPage),
  },
  {
    path: 'pages/discover',
    title: $localize`:@@title.discover:Découvrir Altered`,
    loadComponent: () => import('./features/discover/discover-page/discover.page').then((m) => m.DiscoverPage),
  },
  {
    path: 'pages/login',
    title: $localize`:@@title.login:Connexion`,
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/auth/login-page/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'pages/register',
    title: $localize`:@@title.register:Créer un compte`,
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/auth/register-page/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'pages/account',
    title: $localize`:@@title.account:Mon compte`,
    data: { requiresAuth: true, robots: 'noindex, nofollow' },
    canActivate: [authGuard],
    loadComponent: () => import('./features/auth/account-page/account.page').then((m) => m.AccountPage),
  },
  {
    path: 'pages/feedback',
    title: $localize`:@@title.feedback:Feedback`,
    data: { requiresAuth: true, robots: 'noindex, nofollow' },
    canActivate: [authGuard],
    loadComponent: () => import('./features/feedback/feedback-page/feedback.page').then((m) => m.FeedbackPage),
  },
  {
    path: 'pages/privacy',
    title: $localize`:@@title.privacy:Politique de confidentialité`,
    loadComponent: content,
    data: { slug: 'privacy' },
  },
  {
    path: 'pages/iframe',
    title: '',
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/content/iframe-page/iframe.page').then((m) => m.IframePage),
  },
  {
    path: 'pages/design-system',
    title: $localize`:@@title.designSystem:Design system`,
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/design-system/design-system-page/design-system.page').then((m) => m.DesignSystemPage),
  },
  {
    path: 'pages/maintenance',
    title: $localize`:@@title.maintenance:Maintenance`,
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/content/maintenance-page/maintenance.page').then((m) => m.MaintenancePage),
  },
  {
    path: 'pages/404',
    title: $localize`:@@title.notFound:Page introuvable`,
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/content/not-found-page/not-found.page').then((m) => m.NotFoundPage),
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
      data: { requiresAuth: true, robots: 'noindex, nofollow' },
      canActivate: [authGuard],
      canDeactivate: [componentCanDeactivateGuard],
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

  ...featureRouteGroup('hero-tier-list', [
    {
      path: 'pages/hero-tier-list',
      title: $localize`:@@page.title:Tier list des héros`,
      loadComponent: () => import('./features/hero-tier-list/tier-list/tier-list-page/tier-list-page').then((m) => m.TierListPage),
    },
  ]),

  ...featureRouteGroup('rules', [
    {
      path: 'pages/rules',
      title: $localize`:@@title.rules:Règles rapides`,
      loadComponent: () => import('./features/rules/rules-page/rules.page').then((m) => m.RulesPage),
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

  ...featureRouteGroup('events', [
    {
      path: 'pages/events',
      title: $localize`:@@title.events:Événements`,
      loadComponent: () => import('./features/events/events-page/events.page').then((m) => m.EventsPage),
    },
  ]),

  ...featureRouteGroup('tournaments', [
    {
      path: 'pages/tournaments',
      title: $localize`:@@title.tournaments:Rapports de tournois`,
      loadComponent: () => import('./features/tournaments/tournaments-page/tournaments.page').then((m) => m.TournamentsPage),
    },
    {
      path: 'pages/tournament',
      title: $localize`:@@title.tournamentDetail:Tournoi`,
      loadComponent: () =>
        import('./features/tournaments/tournament-detail-page/tournament-detail.page').then((m) => m.TournamentDetailPage),
    },
  ]),

  ...featureRouteGroup('equinox-import', [
    {
      path: 'pages/equinox-import',
      title: $localize`:@@title.equinoxImport:Import Equinox`,
      canDeactivate: [componentCanDeactivateGuard],
      loadComponent: () =>
        import('./features/equinox-import/equinox-import-page/equinox-import.page').then((m) => m.EquinoxImportPage),
    },
    { path: 'pages/equinox-deck-import', redirectTo: '/pages/equinox-import', pathMatch: 'full' },
  ]),

  ...featureRouteGroup('deck-vote', [
    {
      path: 'pages/vote',
      title: $localize`:@@title.deckVote:Vote des decks`,
      loadComponent: () => import('./features/deck-vote/deck-vote-page/deck-vote.page').then((m) => m.DeckVotePage),
    },
    { path: 'pages/deck-vote', redirectTo: '/pages/vote', pathMatch: 'full' },
  ]),

  ...featureRouteGroup('card-scan', [
    {
      path: 'pages/qrscan',
      title: $localize`:@@title.qrscan:Scanner une carte`,
      loadComponent: () => import('./features/card-scan/qrscan-page/qrscan.page').then((m) => m.QrscanPage),
    },
  ]),

  {
    path: 'admin',
    data: { robots: 'noindex, nofollow', requiresAuth: true },
    loadChildren: () => import('./features/admin/admin.routes').then((m) => m.adminRoutes),
  },
  {
    path: 'pages/:slug',
    title: '',
    canMatch: [featureVisibleGuard],
    loadComponent: content,
  },
  {
    path: '**',
    title: $localize`:@@title.notFound:Page introuvable`,
    data: { robots: 'noindex, nofollow' },
    loadComponent: () => import('./features/content/not-found-page/not-found.page').then((m) => m.NotFoundPage),
  },
];
