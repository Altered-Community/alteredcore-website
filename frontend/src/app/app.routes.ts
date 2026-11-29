import { inject } from '@angular/core';
import type { CanMatchFn, Routes } from '@angular/router';
import { authGuard } from './core/auth/auth.guard';
import { SiteBootstrapService } from './core/bootstrap/site-bootstrap.service';

export const featureVisibleGuard: CanMatchFn = (_route, segments) => {
  const slug = segments[0]?.path === 'pages' ? (segments[1]?.path ?? '') : '';
  if (!slug) {
    return true;
  }
  return !inject(SiteBootstrapService).isFeatureHidden(slug);
};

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
    loadComponent: () => import('./features/auth/login-page/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'pages/register',
    title: $localize`:@@title.register:Créer un compte`,
    loadComponent: () => import('./features/auth/register-page/register.page').then((m) => m.RegisterPage),
  },
  {
    path: 'pages/account',
    title: $localize`:@@title.account:Mon compte`,
    canActivate: [authGuard],
    loadComponent: () => import('./features/auth/account-page/account.page').then((m) => m.AccountPage),
  },
  {
    path: 'pages/feedback',
    title: $localize`:@@title.feedback:Feedback`,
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
    loadComponent: () => import('./features/content/iframe-page/iframe.page').then((m) => m.IframePage),
  },
  {
    path: 'pages/design-system',
    title: 'Design system',
    loadComponent: () => import('./features/design-system/design-system-page/design-system.page').then((m) => m.DesignSystemPage),
  },
  {
    path: 'pages/maintenance',
    title: $localize`:@@title.maintenance:Maintenance`,
    loadComponent: () => import('./features/content/maintenance-page/maintenance.page').then((m) => m.MaintenancePage),
  },
  {
    path: 'pages/404',
    title: $localize`:@@title.notFound:Page introuvable`,
    loadComponent: () => import('./features/content/not-found-page/not-found.page').then((m) => m.NotFoundPage),
  },
  {
    path: 'pages/decks',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.decks:Decks`,
    loadComponent: () => import('./features/decks/decks-page/decks.page').then((m) => m.DecksPage),
  },
  { path: 'pages/rebuilder/decks/new', canMatch: [featureVisibleGuard], redirectTo: '/pages/decks/new', pathMatch: 'full' },
  { path: 'pages/rebuilder', canMatch: [featureVisibleGuard], redirectTo: '/pages/decks', pathMatch: 'full' },
  {
    path: 'pages/decks/new',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.newDeck:Nouveau deck`,
    loadComponent: () => import('./features/decks/new-deck-page/new-deck.page').then((m) => m.NewDeckPage),
  },
  { path: 'pages/decks/:id/edit', canMatch: [featureVisibleGuard], title: $localize`:@@title.editor:Modifier le deck`, loadComponent: editor, data: { view: 'search' } },
  { path: 'pages/decks/:id/edit/apercu', canMatch: [featureVisibleGuard], title: $localize`:@@title.preview:Aperçu du deck`, loadComponent: editor, data: { view: 'apercu' } },
  { path: 'pages/decks/:id/edit/deck', canMatch: [featureVisibleGuard], title: $localize`:@@title.myDeck:Mon deck`, loadComponent: editor, data: { view: 'deck' } },
  { path: 'pages/decks/:id/edit/main', canMatch: [featureVisibleGuard], title: $localize`:@@title.editorHand:Main de départ`, loadComponent: editor, data: { view: 'main' } },
  { path: 'pages/decks/:id/deck', canMatch: [featureVisibleGuard], title: $localize`:@@title.decklist:Deck — Decklist`, loadComponent: deck, data: { tab: 'decklist' } },
  { path: 'pages/decks/:id/description', canMatch: [featureVisibleGuard], title: $localize`:@@title.deckDescription:Deck — Description`, loadComponent: deck, data: { tab: 'description' } },
  { path: 'pages/decks/:id/main', canMatch: [featureVisibleGuard], title: $localize`:@@title.deckHand:Deck — Main de départ`, loadComponent: deck, data: { tab: 'main' } },
  { path: 'pages/decks/:id/cartes', canMatch: [featureVisibleGuard], redirectTo: ({ params }) => `/pages/decks/${params['id']}` },
  { path: 'pages/decks/:id', canMatch: [featureVisibleGuard], title: $localize`:@@title.deck:Deck`, loadComponent: deck, data: { tab: 'cartes' } },
  {
    path: 'pages/cards',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.cards:Cartes`,
    loadComponent: () => import('./features/cards/cards-page/cards.page').then((m) => m.CardsPage),
  },
  {
    path: 'pages/card',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.cardDetail:Carte`,
    loadComponent: () => import('./features/cards/card-detail-page/card-detail.page').then((m) => m.CardDetailPage),
  },
  {
    path: 'pages/collection',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.collection:Ma Collection Physique`,
    canActivate: [authGuard],
    loadComponent: () => import('./features/cards/collection-page/collection.page').then((m) => m.CollectionPage),
  },
  {
    path: 'pages/playset',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.playset:Playset physique`,
    loadComponent: () => import('./features/cards/playset-page/playset.page').then((m) => m.PlaysetPage),
  },
  {
    path: 'pages/bgatester',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.bgatester:Équipe de tests`,
    loadComponent: () => import('./features/cards/bgatester-page/bgatester.page').then((m) => m.BgatesterPage),
  },
  {
    path: 'pages/hero-tier-list',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@page.title:Tier list des héros`,
    loadComponent: () => import('./features/hero-tier-list/tier-list/tier-list-page/tier-list-page').then((m) => m.TierListPage),
  },
  {
    path: 'pages/ownership',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.ownership:Collection Altered`,
    loadComponent: () => import('./features/ownership/ownership-page/ownership.page').then((m) => m.OwnershipPage),
  },
  {
    path: 'pages/ownership-collection',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.ownershipCollection:Ma collection Altered`,
    loadComponent: () =>
      import('./features/ownership/ownership-collection-page/ownership-collection.page').then(
        (m) => m.OwnershipCollectionPage,
      ),
  },
  {
    path: 'pages/boosters',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.boosters:Mes boosters`,
    loadComponent: () => import('./features/ownership/boosters-page/boosters.page').then((m) => m.BoostersPage),
  },
  { path: 'pages/ownership-boosters', canMatch: [featureVisibleGuard], redirectTo: '/pages/boosters', pathMatch: 'full' },
  {
    path: 'pages/history',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.history:Historique ownership`,
    loadComponent: () => import('./features/ownership/history-page/history.page').then((m) => m.HistoryPage),
  },
  { path: 'pages/ownership-history', canMatch: [featureVisibleGuard], redirectTo: '/pages/history', pathMatch: 'full' },
  {
    path: 'pages/alt-arts',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.altArts:Arts alternatifs`,
    loadComponent: () => import('./features/ownership/alt-arts-page/alt-arts.page').then((m) => m.AltArtsPage),
  },
  { path: 'pages/ownership-alt-arts', canMatch: [featureVisibleGuard], redirectTo: '/pages/alt-arts', pathMatch: 'full' },
  {
    path: 'pages/events',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.events:Événements`,
    loadComponent: () => import('./features/events/events-page/events.page').then((m) => m.EventsPage),
  },
  {
    path: 'pages/tournaments',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.tournaments:Rapports de tournois`,
    loadComponent: () => import('./features/tournaments/tournaments-page/tournaments.page').then((m) => m.TournamentsPage),
  },
  {
    path: 'pages/tournament',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.tournamentDetail:Tournoi`,
    loadComponent: () =>
      import('./features/tournaments/tournament-detail-page/tournament-detail.page').then((m) => m.TournamentDetailPage),
  },
  {
    path: 'pages/equinox-import',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.equinoxImport:Import Equinox`,
    loadComponent: () =>
      import('./features/equinox-import/equinox-import-page/equinox-import.page').then((m) => m.EquinoxImportPage),
  },
  { path: 'pages/equinox-deck-import', canMatch: [featureVisibleGuard], redirectTo: '/pages/equinox-import', pathMatch: 'full' },
  {
    path: 'pages/vote',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.deckVote:Vote des decks`,
    loadComponent: () => import('./features/deck-vote/deck-vote-page/deck-vote.page').then((m) => m.DeckVotePage),
  },
  { path: 'pages/deck-vote', canMatch: [featureVisibleGuard], redirectTo: '/pages/vote', pathMatch: 'full' },
  {
    path: 'pages/qrscan',
    canMatch: [featureVisibleGuard],
    title: $localize`:@@title.qrscan:Scanner une carte`,
    loadComponent: () => import('./features/card-scan/qrscan-page/qrscan.page').then((m) => m.QrscanPage),
  },
  {
    path: 'pages/:slug',
    canMatch: [featureVisibleGuard],
    loadComponent: content,
  },
  {
    path: '**',
    title: $localize`:@@title.notFound:Page introuvable`,
    loadComponent: () => import('./features/content/not-found-page/not-found.page').then((m) => m.NotFoundPage),
  },
];
