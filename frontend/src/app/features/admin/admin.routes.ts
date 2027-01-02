import { inject } from '@angular/core';
import { Router, type Routes } from '@angular/router';
import { componentCanDeactivateGuard } from '../../app.routes';
import { FEATURE_ADMIN_ROUTES, isCardRefSlug } from './core/admin-sections';
import { adminAuthGuard, adminSectionGuard } from './core/admin.guards';
import { AdminShellComponent } from './shell/admin-shell';

export const adminRoutes: Routes = [
  {
    path: '',
    component: AdminShellComponent,
    canActivate: [adminAuthGuard],
    children: [
      {
        path: '',
        pathMatch: 'full',
        title: $localize`:@@admin.route.dashboard:Administration`,
        loadComponent: () => import('./pages/dashboard/dashboard.page').then((m) => m.AdminDashboardPage),
      },

      /* ── Content CMS ── */
      {
        path: 'news',
        canActivate: [adminSectionGuard('news')],
        title: $localize`:@@admin.route.news:Administration · Actualités`,
        loadComponent: () => import('./pages/content/news-list.page').then((m) => m.AdminNewsListPage),
      },
      {
        path: 'news/new',
        canActivate: [adminSectionGuard('news')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.newsNew:Administration · Nouvel article`,
        loadComponent: () => import('./pages/content/news-edit.page').then((m) => m.AdminNewsEditPage),
      },
      {
        path: 'news/:id/edit',
        canActivate: [adminSectionGuard('news')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.newsEdit:Administration · Modifier l’article`,
        loadComponent: () => import('./pages/content/news-edit.page').then((m) => m.AdminNewsEditPage),
      },
      {
        path: 'news/:id/newsletter',
        canActivate: [adminSectionGuard('news')],
        title: $localize`:@@admin.route.newsNewsletter:Administration · Newsletter`,
        loadComponent: () => import('./pages/content/news-newsletter.page').then((m) => m.AdminNewsNewsletterPage),
      },
      {
        path: 'categories',
        canActivate: [adminSectionGuard('categories')],
        data: { categoryKind: 'news' },
        title: $localize`:@@admin.route.categories:Administration · Catégories`,
        loadComponent: () => import('./pages/shared/category-list.page').then((m) => m.AdminCategoryListPage),
      },
      {
        path: 'categories/new',
        canActivate: [adminSectionGuard('categories')],
        canDeactivate: [componentCanDeactivateGuard],
        data: { categoryKind: 'news' },
        title: $localize`:@@admin.route.categoryNew:Administration · Nouvelle catégorie`,
        loadComponent: () => import('./pages/shared/category-edit.page').then((m) => m.AdminCategoryEditPage),
      },
      {
        path: 'categories/:id/edit',
        canActivate: [adminSectionGuard('categories')],
        canDeactivate: [componentCanDeactivateGuard],
        data: { categoryKind: 'news' },
        title: $localize`:@@admin.route.categoryEdit:Administration · Modifier la catégorie`,
        loadComponent: () => import('./pages/shared/category-edit.page').then((m) => m.AdminCategoryEditPage),
      },
      {
        path: 'rss',
        canActivate: [adminSectionGuard('rss')],
        title: $localize`:@@admin.route.rss:Administration · Flux RSS`,
        loadComponent: () => import('./pages/content/rss-list.page').then((m) => m.AdminRssListPage),
      },
      {
        path: 'rss/new',
        canActivate: [adminSectionGuard('rss')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.rssNew:Administration · Nouveau flux RSS`,
        loadComponent: () => import('./pages/content/rss-edit.page').then((m) => m.AdminRssEditPage),
      },
      {
        path: 'rss/:id/edit',
        canActivate: [adminSectionGuard('rss')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.rssEdit:Administration · Modifier le flux RSS`,
        loadComponent: () => import('./pages/content/rss-edit.page').then((m) => m.AdminRssEditPage),
      },
      {
        path: 'homepage',
        canActivate: [adminSectionGuard('homepage')],
        canDeactivate: [componentCanDeactivateGuard],
        data: { bilingualPageKind: 'homepage' },
        title: $localize`:@@admin.route.homepage:Administration · Page d’accueil`,
        loadComponent: () => import('./pages/shared/bilingual-html.page').then((m) => m.AdminBilingualHtmlPage),
      },
      {
        path: 'pages',
        canActivate: [adminSectionGuard('pages')],
        title: $localize`:@@admin.route.pages:Administration · Pages`,
        loadComponent: () => import('./pages/content/pages-list.page').then((m) => m.AdminPagesListPage),
      },
      {
        path: 'pages/new',
        canActivate: [adminSectionGuard('pages')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.pageNew:Administration · Nouvelle page`,
        loadComponent: () => import('./pages/content/page-edit.page').then((m) => m.AdminPageEditPage),
      },
      {
        path: 'pages/:id/edit',
        canActivate: [adminSectionGuard('pages')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.pageEdit:Administration · Modifier la page`,
        loadComponent: () => import('./pages/content/page-edit.page').then((m) => m.AdminPageEditPage),
      },
      {
        path: 'media',
        canActivate: [adminSectionGuard('media')],
        title: $localize`:@@admin.route.media:Administration · Médiathèque`,
        loadComponent: () => import('./pages/content/media-library.page').then((m) => m.AdminMediaLibraryPage),
      },

      /* ── Community ── */
      {
        path: 'projects',
        canActivate: [adminSectionGuard('projects')],
        title: $localize`:@@admin.route.projects:Administration · Projets`,
        loadComponent: () => import('./pages/community/projects-list.page').then((m) => m.AdminProjectsListPage),
      },
      {
        path: 'projects/new',
        canActivate: [adminSectionGuard('projects')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.projectNew:Administration · Nouveau projet`,
        loadComponent: () => import('./pages/community/project-edit.page').then((m) => m.AdminProjectEditPage),
      },
      {
        path: 'projects/:id/edit',
        canActivate: [adminSectionGuard('projects')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.projectEdit:Administration · Modifier le projet`,
        loadComponent: () => import('./pages/community/project-edit.page').then((m) => m.AdminProjectEditPage),
      },
      {
        path: 'project-categories',
        canActivate: [adminSectionGuard('project-categories')],
        data: { categoryKind: 'project' },
        title: $localize`:@@admin.route.projectCategories:Administration · Catégories de projets`,
        loadComponent: () => import('./pages/shared/category-list.page').then((m) => m.AdminCategoryListPage),
      },
      {
        path: 'project-categories/new',
        canActivate: [adminSectionGuard('project-categories')],
        canDeactivate: [componentCanDeactivateGuard],
        data: { categoryKind: 'project' },
        title: $localize`:@@admin.route.projectCategoryNew:Administration · Nouvelle catégorie de projet`,
        loadComponent: () => import('./pages/shared/category-edit.page').then((m) => m.AdminCategoryEditPage),
      },
      {
        path: 'project-categories/:id/edit',
        canActivate: [adminSectionGuard('project-categories')],
        canDeactivate: [componentCanDeactivateGuard],
        data: { categoryKind: 'project' },
        title: $localize`:@@admin.route.projectCategoryEdit:Administration · Modifier la catégorie de projet`,
        loadComponent: () => import('./pages/shared/category-edit.page').then((m) => m.AdminCategoryEditPage),
      },
      {
        path: 'community-builders',
        canActivate: [adminSectionGuard('community-builders')],
        title: $localize`:@@admin.route.communityBuilders:Administration · Builders communautaires`,
        loadComponent: () =>
          import('./pages/community/community-builders-list.page').then((m) => m.AdminCommunityBuildersListPage),
      },
      {
        path: 'community-builders/new',
        canActivate: [adminSectionGuard('community-builders')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.communityBuilderNew:Administration · Nouveau builder`,
        loadComponent: () =>
          import('./pages/community/community-builder-edit.page').then((m) => m.AdminCommunityBuilderEditPage),
      },
      {
        path: 'community-builders/:id/edit',
        canActivate: [adminSectionGuard('community-builders')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.communityBuilderEdit:Administration · Modifier le builder`,
        loadComponent: () =>
          import('./pages/community/community-builder-edit.page').then((m) => m.AdminCommunityBuilderEditPage),
      },

      /* ── Chrome & Settings ── */
      {
        path: 'settings',
        canActivate: [adminSectionGuard('settings')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.settings:Administration · Paramètres`,
        loadComponent: () => import('./pages/chrome/site-settings.page').then((m) => m.AdminSiteSettingsPage),
      },
      {
        path: 'banner',
        canActivate: [adminSectionGuard('banner')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.banner:Administration · Bannière`,
        loadComponent: () => import('./pages/chrome/banner.page').then((m) => m.AdminBannerPage),
      },
      {
        path: 'announcements',
        canActivate: [adminSectionGuard('announcement')],
        title: $localize`:@@admin.route.announcements:Administration · Annonces`,
        loadComponent: () =>
          import('./pages/chrome/announcements-list.page').then((m) => m.AdminAnnouncementsListPage),
      },
      {
        path: 'announcements/new',
        canActivate: [adminSectionGuard('announcement')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.announcementNew:Administration · Nouvelle annonce`,
        loadComponent: () => import('./pages/chrome/announcement-edit.page').then((m) => m.AdminAnnouncementEditPage),
      },
      {
        path: 'announcements/:id/edit',
        canActivate: [adminSectionGuard('announcement')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.announcementEdit:Administration · Modifier l’annonce`,
        loadComponent: () => import('./pages/chrome/announcement-edit.page').then((m) => m.AdminAnnouncementEditPage),
      },
      {
        path: 'logo',
        canActivate: [adminSectionGuard('logo')],
        title: $localize`:@@admin.route.logo:Administration · Logo`,
        loadComponent: () => import('./pages/chrome/logo.page').then((m) => m.AdminLogoPage),
      },
      {
        path: 'nav',
        canActivate: [adminSectionGuard('nav')],
        title: $localize`:@@admin.route.nav:Administration · Navigation`,
        loadComponent: () => import('./pages/chrome/nav-list.page').then((m) => m.AdminNavListPage),
      },
      {
        path: 'nav/new',
        canActivate: [adminSectionGuard('nav')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.navNew:Administration · Nouvel élément de navigation`,
        loadComponent: () => import('./pages/chrome/nav-edit.page').then((m) => m.AdminNavEditPage),
      },
      {
        path: 'nav/:id/edit',
        canActivate: [adminSectionGuard('nav')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.navEdit:Administration · Modifier l’élément de navigation`,
        loadComponent: () => import('./pages/chrome/nav-edit.page').then((m) => m.AdminNavEditPage),
      },
      {
        path: 'sidebar',
        canActivate: [adminSectionGuard('sidebar')],
        title: $localize`:@@admin.route.sidebar:Administration · Barre latérale`,
        loadComponent: () => import('./pages/chrome/sidebar-list.page').then((m) => m.AdminSidebarListPage),
      },
      {
        path: 'sidebar/new',
        canActivate: [adminSectionGuard('sidebar')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.sidebarNew:Administration · Nouvel élément de barre latérale`,
        loadComponent: () => import('./pages/chrome/sidebar-edit.page').then((m) => m.AdminSidebarEditPage),
      },
      {
        path: 'sidebar/:id/edit',
        canActivate: [adminSectionGuard('sidebar')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.sidebarEdit:Administration · Modifier l’élément de barre latérale`,
        loadComponent: () => import('./pages/chrome/sidebar-edit.page').then((m) => m.AdminSidebarEditPage),
      },
      {
        path: 'user-menu',
        canActivate: [adminSectionGuard('user-menu')],
        title: $localize`:@@admin.route.userMenu:Administration · Menu utilisateur`,
        loadComponent: () => import('./pages/chrome/user-menu-list.page').then((m) => m.AdminUserMenuListPage),
      },
      {
        path: 'user-menu/new',
        canActivate: [adminSectionGuard('user-menu')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.userMenuNew:Administration · Nouveau lien utilisateur`,
        loadComponent: () => import('./pages/chrome/user-menu-edit.page').then((m) => m.AdminUserMenuEditPage),
      },
      {
        path: 'user-menu/:id/edit',
        canActivate: [adminSectionGuard('user-menu')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.userMenuEdit:Administration · Modifier le lien utilisateur`,
        loadComponent: () => import('./pages/chrome/user-menu-edit.page').then((m) => m.AdminUserMenuEditPage),
      },
      {
        path: 'footer',
        canActivate: [adminSectionGuard('footer')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.footer:Administration · Pied de page`,
        loadComponent: () => import('./pages/chrome/footer.page').then((m) => m.AdminFooterPage),
      },
      {
        path: 'privacy',
        canActivate: [adminSectionGuard('privacy')],
        canDeactivate: [componentCanDeactivateGuard],
        data: { bilingualPageKind: 'privacy' },
        title: $localize`:@@admin.route.privacy:Administration · Confidentialité`,
        loadComponent: () => import('./pages/shared/bilingual-html.page').then((m) => m.AdminBilingualHtmlPage),
      },
      {
        path: 'shortcodes',
        canActivate: [adminSectionGuard('shortcodes')],
        title: $localize`:@@admin.route.shortcodes:Administration · Shortcodes`,
        loadComponent: () => import('./pages/chrome/shortcodes-list.page').then((m) => m.AdminShortcodesListPage),
      },
      {
        path: 'shortcodes/new',
        canActivate: [adminSectionGuard('shortcodes')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.shortcodeNew:Administration · Nouveau shortcode`,
        loadComponent: () => import('./pages/chrome/shortcode-edit.page').then((m) => m.AdminShortcodeEditPage),
      },
      {
        path: 'shortcodes/:tag/edit',
        canActivate: [adminSectionGuard('shortcodes')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.shortcodeEdit:Administration · Modifier le shortcode`,
        loadComponent: () => import('./pages/chrome/shortcode-edit.page').then((m) => m.AdminShortcodeEditPage),
      },
      {
        path: 'maintenance',
        canActivate: [adminSectionGuard('maintenance')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.maintenance:Administration · Maintenance`,
        loadComponent: () => import('./pages/chrome/maintenance.page').then((m) => m.AdminMaintenancePage),
      },

      /* ── Access & Features ── */
      {
        path: 'users',
        canActivate: [adminSectionGuard('users')],
        title: $localize`:@@admin.route.users:Administration · Utilisateurs`,
        loadComponent: () => import('./pages/access/users-list.page').then((m) => m.AdminUsersListPage),
      },
      {
        path: 'users/new',
        canActivate: [adminSectionGuard('users')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.userNew:Administration · Nouvel utilisateur`,
        loadComponent: () => import('./pages/access/user-edit.page').then((m) => m.AdminUserEditPage),
      },
      {
        path: 'users/:id/edit',
        canActivate: [adminSectionGuard('users')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.userEdit:Administration · Modifier l’utilisateur`,
        loadComponent: () => import('./pages/access/user-edit.page').then((m) => m.AdminUserEditPage),
      },
      {
        path: 'groups',
        canActivate: [adminSectionGuard('groups')],
        title: $localize`:@@admin.route.groups:Administration · Groupes`,
        loadComponent: () => import('./pages/access/groups-list.page').then((m) => m.AdminGroupsListPage),
      },
      {
        path: 'groups/new',
        canActivate: [adminSectionGuard('groups')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.groupNew:Administration · Nouveau groupe`,
        loadComponent: () => import('./pages/access/group-edit.page').then((m) => m.AdminGroupEditPage),
      },
      {
        path: 'groups/:id/edit',
        canActivate: [adminSectionGuard('groups')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.groupEdit:Administration · Modifier le groupe`,
        loadComponent: () => import('./pages/access/group-edit.page').then((m) => m.AdminGroupEditPage),
      },
      {
        path: 'features',
        canActivate: [adminSectionGuard('features')],
        title: $localize`:@@admin.route.features:Administration · Fonctionnalités`,
        loadComponent: () => import('./pages/access/features.page').then((m) => m.AdminFeaturesPage),
      },

      /* ── Feature Admin ── */
      {
        path: 'features/cards/json',
        canActivate: [adminSectionGuard('altered-json')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.cardsJson:Administration · Cartes JSON`,
        loadComponent: () => import('./pages/feature-admin/altered-json.page').then((m) => m.AdminAlteredJsonPage),
      },
      {
        path: 'features/cards/uniques-format',
        canActivate: [adminSectionGuard('uniques-format')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.uniquesFormat:Administration · Format Frontier`,
        loadComponent: () => import('./pages/feature-admin/uniques-format.page').then((m) => m.AdminUniquesFormatPage),
      },
      {
        path: 'features/events',
        canActivate: [adminSectionGuard('events-settings')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.events:Administration · Événements`,
        loadComponent: () => import('./pages/feature-admin/events-settings.page').then((m) => m.AdminEventsSettingsPage),
      },
      {
        path: 'features/tournaments',
        canActivate: [adminSectionGuard('tournament-manage')],
        title: $localize`:@@admin.route.tournaments:Administration · Tournois`,
        loadComponent: () =>
          import('./pages/feature-admin/tournaments-list.page').then((m) => m.AdminTournamentsListPage),
      },
      {
        path: 'features/tournaments/settings',
        canActivate: [adminSectionGuard('tournament-settings')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.tournamentsSettings:Administration · Paramètres tournois`,
        loadComponent: () =>
          import('./pages/feature-admin/tournament-settings.page').then((m) => m.AdminTournamentSettingsPage),
      },
      {
        path: 'features/tournaments/:id/ranking',
        canActivate: [adminSectionGuard('tournament-ranking')],
        title: $localize`:@@admin.route.tournamentRanking:Administration · Classement tournoi`,
        loadComponent: () =>
          import('./pages/feature-admin/tournament-ranking.page').then((m) => m.AdminTournamentRankingPage),
      },
      {
        path: 'features/deck-vote',
        canActivate: [adminSectionGuard('deck-vote')],
        canDeactivate: [componentCanDeactivateGuard],
        title: $localize`:@@admin.route.deckVote:Administration · Vote de deck`,
        loadComponent: () => import('./pages/feature-admin/deck-vote.page').then((m) => m.AdminDeckVotePage),
      },

      /* ── Card Referential (native Angular 22 absorption) ── */
      {
        path: 'cardref',
        loadChildren: () => import('./card-referential/cardref.routes').then((m) => m.cardRefRoutes),
      },

      /* ── Legacy PHP `/admin/feature?section=...` redirect ── */
      {
        path: 'feature',
        pathMatch: 'full',
        redirectTo: ({ queryParams }) => {
          const router = inject(Router);
          const section = typeof queryParams['section'] === 'string' ? queryParams['section'] : '';
          if (section.startsWith('cardref-')) {
            const slug = section.slice('cardref-'.length);
            if (isCardRefSlug(slug)) {
              const rest: Record<string, string> = {};
              for (const [k, v] of Object.entries(queryParams)) {
                if (k !== 'section' && typeof v === 'string') rest[k] = v;
              }
              return router.createUrlTree(['/admin/cardref', slug], { queryParams: rest });
            }
          }
          if (section === 'tournament-ranking') {
            const tid = queryParams['tournament'];
            if (typeof tid === 'string' && tid) {
              return router.createUrlTree(['/admin/features/tournaments', tid, 'ranking']);
            }
            return router.createUrlTree(['/admin/features/tournaments']);
          }
          const direct = Object.hasOwn(FEATURE_ADMIN_ROUTES, section)
            ? FEATURE_ADMIN_ROUTES[section as keyof typeof FEATURE_ADMIN_ROUTES]
            : undefined;
          if (direct) return router.createUrlTree([direct]);
          return router.createUrlTree(['/admin']);
        },
      },

      { path: '**', redirectTo: '' },
    ],
  },
];
