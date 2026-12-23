import type { Routes } from '@angular/router';
import { adminSectionGuard } from '../core/admin.guards';
import { CardRefHostComponent } from './cardref-host/cardref-host';
import { provideCardReferentialHost } from './cardref-host.provider';
import { cardRefUnsavedGuard } from './core/admin-nav.service';

export const cardRefRoutes: Routes = [
  {
    path: '',
    component: CardRefHostComponent,
    providers: [provideCardReferentialHost()],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'cards' },
      {
        path: 'cards',
        canActivate: [adminSectionGuard('cardref-cards')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.cards:Référentiel · Cartes`,
        loadComponent: () => import('./features/cards/cards-section/cards-section').then((m) => m.CardsSection),
      },
      {
        path: 'effects',
        canActivate: [adminSectionGuard('cardref-effects')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.effects:Référentiel · Effets`,
        loadComponent: () => import('./features/effects/effects-section/effects-section').then((m) => m.EffectsSection),
      },
      {
        path: 'catalog',
        canActivate: [adminSectionGuard('cardref-catalog')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.catalog:Référentiel · Catalogue`,
        loadComponent: () => import('./features/catalog/catalog-section/catalog-section').then((m) => m.CatalogSection),
      },
      {
        path: 'lore',
        canActivate: [adminSectionGuard('cardref-lore')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.lore:Référentiel · Lore`,
        loadComponent: () => import('./features/lore/lore-section/lore-section').then((m) => m.LoreSection),
      },
      {
        path: 'rulings',
        canActivate: [adminSectionGuard('cardref-rulings')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.rulings:Référentiel · Q&R de règles`,
        loadComponent: () => import('./features/rulings/rulings-section/rulings-section').then((m) => m.RulingsSection),
      },
      {
        path: 'history',
        canActivate: [adminSectionGuard('cardref-history')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.history:Référentiel · Historique`,
        loadComponent: () => import('./features/history/history-section/history-section').then((m) => m.HistorySection),
      },
      {
        path: 'releases',
        canActivate: [adminSectionGuard('cardref-releases')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.releases:Référentiel · Releases`,
        loadComponent: () => import('./features/releases/releases-section/releases-section').then((m) => m.ReleasesSection),
      },
      {
        path: 'index',
        canActivate: [adminSectionGuard('cardref-index')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.index:Référentiel · Index de recherche`,
        loadComponent: () =>
          import('./features/search-index/search-index-section/search-index-section').then((m) => m.SearchIndexSection),
      },
      {
        path: 'formats',
        canActivate: [adminSectionGuard('cardref-formats')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.formats:Référentiel · Formats`,
        loadComponent: () => import('./features/formats/formats-section/formats-section').then((m) => m.FormatsSection),
      },
      {
        path: 'banlists',
        canActivate: [adminSectionGuard('cardref-banlists')],
        canDeactivate: [cardRefUnsavedGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        title: $localize`:@@cardref.route.banlists:Référentiel · Banlists`,
        loadComponent: () => import('./features/banlists/banlists-section/banlists-section').then((m) => m.BanlistsSection),
      },
    ],
  },
];
