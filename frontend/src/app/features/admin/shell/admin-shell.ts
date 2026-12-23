import { Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { ThemeService } from '../../../core/theme/theme.service';
import { AcButton, AcIconButton } from '../../../ui/buttons';
import { AcToast } from '../../../ui/containers';
import { AcIcon, type AcIconName } from '../../../ui/icon';
import type { AdminSectionKey } from '../core/admin-sections';
import { AdminSessionService } from '../core/admin-session.service';

interface AdminNavEntry {
  label: string;
  route: string;
  icon: AcIconName;
  section: AdminSectionKey | null;
  featureId?: string;
  exact?: boolean;
  maintenanceDot?: boolean;
}

interface AdminNavGroup {
  id: string;
  title: string;
  items: AdminNavEntry[];
}

@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, AcIcon, AcButton, AcIconButton, AcToast],
  host: {
    '(document:keydown.escape)': 'closeDrawer()',
  },
  templateUrl: './admin-shell.html',
  styleUrl: './admin-shell.scss',
  // Loads shared `.admin-*` styles lazily in the admin chunk while still styling CDK overlays (e.g. media picker).
  // eslint-disable-next-line @angular-eslint/use-component-view-encapsulation
  encapsulation: ViewEncapsulation.None,
})
export class AdminShellComponent {
  protected readonly session = inject(AdminSessionService);
  protected readonly theme = inject(ThemeService);
  private readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly router = inject(Router);

  protected readonly drawerOpen = signal(false);
  protected readonly previewBusy = signal(false);
  protected readonly loggingOut = signal(false);

  protected readonly siteName = computed(() => this.bootstrap.siteName() || 'AlteredCore');
  protected readonly maintenanceEnabled = computed(() => this.session.flags()?.maintenanceEnabled ?? false);
  protected readonly isDark = computed(() => this.theme.theme() === 'dark');

  protected readonly openMenuLabel = $localize`:@@admin.shell.openMenu:Ouvrir le menu d’administration`;
  protected readonly closeMenuLabel = $localize`:@@admin.shell.closeMenu:Fermer le menu d’administration`;
  protected readonly closeToastLabel = $localize`:@@shell.close:Fermer`;
  protected readonly navAriaLabel = $localize`:@@admin.shell.navAria:Navigation d’administration`;
  protected readonly themeToggleLabel = computed(() =>
    this.isDark()
      ? $localize`:@@admin.shell.themeLight:Passer en thème clair`
      : $localize`:@@admin.shell.themeDark:Passer en thème sombre`,
  );

  private readonly allGroups: AdminNavGroup[] = [
    {
      id: 'overview',
      title: $localize`:@@admin.nav.group.overview:Général`,
      items: [
        {
          label: $localize`:@@admin.nav.dashboard:Tableau de bord`,
          route: '/admin',
          icon: 'gauge',
          section: null,
          exact: true,
        },
      ],
    },
    {
      id: 'content',
      title: $localize`:@@admin.nav.group.content:Contenu`,
      items: [
        { label: $localize`:@@admin.nav.news:Actualités`, route: '/admin/news', icon: 'newspaper', section: 'news' },
        {
          label: $localize`:@@admin.nav.categories:Catégories d’actualités`,
          route: '/admin/categories',
          icon: 'tag',
          section: 'categories',
        },
        { label: $localize`:@@admin.nav.rss:Flux RSS`, route: '/admin/rss', icon: 'rss', section: 'rss' },
        { label: $localize`:@@admin.nav.homepage:Page d’accueil`, route: '/admin/homepage', icon: 'house', section: 'homepage' },
        { label: $localize`:@@admin.nav.pages:Pages`, route: '/admin/pages', icon: 'file-text', section: 'pages' },
        { label: $localize`:@@admin.nav.media:Médiathèque`, route: '/admin/media', icon: 'images', section: 'media' },
      ],
    },
    {
      id: 'community',
      title: $localize`:@@admin.nav.group.community:Communauté`,
      items: [
        { label: $localize`:@@admin.nav.projects:Projets`, route: '/admin/projects', icon: 'puzzle', section: 'projects' },
        {
          label: $localize`:@@admin.nav.projectCategories:Catégories de projets`,
          route: '/admin/project-categories',
          icon: 'tags',
          section: 'project-categories',
        },
        {
          label: $localize`:@@admin.nav.communityBuilders:Builders communautaires`,
          route: '/admin/community-builders',
          icon: 'users',
          section: 'community-builders',
        },
      ],
    },
    {
      id: 'chrome',
      title: $localize`:@@admin.nav.group.chrome:Apparence & Paramètres`,
      items: [
        { label: $localize`:@@admin.nav.settings:Paramètres du site`, route: '/admin/settings', icon: 'settings', section: 'settings' },
        { label: $localize`:@@admin.nav.banner:Bannière`, route: '/admin/banner', icon: 'image', section: 'banner' },
        { label: $localize`:@@admin.nav.announcements:Annonces`, route: '/admin/announcements', icon: 'megaphone', section: 'announcement' },
        { label: $localize`:@@admin.nav.logo:Logo`, route: '/admin/logo', icon: 'sparkles', section: 'logo' },
        { label: $localize`:@@admin.nav.nav:Navigation`, route: '/admin/nav', icon: 'menu', section: 'nav' },
        { label: $localize`:@@admin.nav.sidebar:Barre latérale`, route: '/admin/sidebar', icon: 'list', section: 'sidebar' },
        { label: $localize`:@@admin.nav.userMenu:Menu utilisateur`, route: '/admin/user-menu', icon: 'circle-user', section: 'user-menu' },
        { label: $localize`:@@admin.nav.footer:Pied de page`, route: '/admin/footer', icon: 'columns-3', section: 'footer' },
        { label: $localize`:@@admin.nav.privacy:Confidentialité`, route: '/admin/privacy', icon: 'shield', section: 'privacy' },
        { label: $localize`:@@admin.nav.shortcodes:Shortcodes`, route: '/admin/shortcodes', icon: 'code', section: 'shortcodes' },
        {
          label: $localize`:@@admin.nav.maintenance:Maintenance`,
          route: '/admin/maintenance',
          icon: 'wrench',
          section: 'maintenance',
          maintenanceDot: true,
        },
      ],
    },
    {
      id: 'access',
      title: $localize`:@@admin.nav.group.access:Accès & Modules`,
      items: [
        { label: $localize`:@@admin.nav.users:Utilisateurs`, route: '/admin/users', icon: 'users-round', section: 'users' },
        { label: $localize`:@@admin.nav.groups:Groupes`, route: '/admin/groups', icon: 'shield-user', section: 'groups' },
        { label: $localize`:@@admin.nav.features:Fonctionnalités`, route: '/admin/features', icon: 'plug-zap', section: 'features' },
      ],
    },
    {
      id: 'cardref',
      title: $localize`:@@admin.nav.group.cardref:Référentiel cartes`,
      items: [
        {
          label: $localize`:@@admin.nav.cardrefCards:Cartes`,
          route: '/admin/cardref/cards',
          icon: 'layers',
          section: 'cardref-cards',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefEffects:Effets`,
          route: '/admin/cardref/effects',
          icon: 'wand-sparkles',
          section: 'cardref-effects',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefCatalog:Catalogue`,
          route: '/admin/cardref/catalog',
          icon: 'book-open',
          section: 'cardref-catalog',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefLore:Lore`,
          route: '/admin/cardref/lore',
          icon: 'file-text',
          section: 'cardref-lore',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefRulings:Rulings`,
          route: '/admin/cardref/rulings',
          icon: 'scale',
          section: 'cardref-rulings',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefHistory:Historique`,
          route: '/admin/cardref/history',
          icon: 'history',
          section: 'cardref-history',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefReleases:Releases`,
          route: '/admin/cardref/releases',
          icon: 'rocket',
          section: 'cardref-releases',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefIndex:Index`,
          route: '/admin/cardref/index',
          icon: 'database',
          section: 'cardref-index',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefFormats:Formats`,
          route: '/admin/cardref/formats',
          icon: 'sliders-horizontal',
          section: 'cardref-formats',
          featureId: 'card-referential',
        },
        {
          label: $localize`:@@admin.nav.cardrefBanlists:Banlists`,
          route: '/admin/cardref/banlists',
          icon: 'shield',
          section: 'cardref-banlists',
          featureId: 'card-referential',
        },
      ],
    },
    {
      id: 'features',
      title: $localize`:@@admin.nav.group.features:Modules`,
      items: [
        {
          label: $localize`:@@admin.nav.cardsJson:Cartes JSON`,
          route: '/admin/features/cards/json',
          icon: 'file-code',
          section: 'altered-json',
          featureId: 'cards',
        },
        {
          label: $localize`:@@admin.nav.uniquesFormat:Format Frontier`,
          route: '/admin/features/cards/uniques-format',
          icon: 'sparkles',
          section: 'uniques-format',
          featureId: 'cards',
        },
        {
          label: $localize`:@@admin.nav.eventsSettings:Événements`,
          route: '/admin/features/events',
          icon: 'calendar',
          section: 'events-settings',
          featureId: 'events',
        },
        {
          label: $localize`:@@admin.nav.tournaments:Tournois`,
          route: '/admin/features/tournaments',
          icon: 'trophy',
          section: 'tournament-manage',
          featureId: 'tournaments',
          exact: true,
        },
        {
          label: $localize`:@@admin.nav.tournamentsSettings:Paramètres tournois`,
          route: '/admin/features/tournaments/settings',
          icon: 'settings',
          section: 'tournament-settings',
          featureId: 'tournaments',
        },
        {
          label: $localize`:@@admin.nav.deckVote:Vote de deck`,
          route: '/admin/features/deck-vote',
          icon: 'vote',
          section: 'deck-vote',
          featureId: 'deck-vote',
        },
      ],
    },
  ];

  protected readonly visibleGroups = computed<AdminNavGroup[]>(() => {
    const sess = this.session.session();
    if (!sess) return [];
    const out: AdminNavGroup[] = [];
    for (const group of this.allGroups) {
      const items = group.items.filter((item) => {
        if (item.featureId && !this.session.isFeatureActive(item.featureId)) return false;
        if (item.section === null) return true;
        return this.session.hasSection(item.section);
      });
      if (items.length > 0) {
        out.push({ ...group, items });
      }
    }
    return out;
  });

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.drawerOpen.set(false);
      }
    });
  }

  protected toggleDrawer(): void {
    this.drawerOpen.update((v) => !v);
  }

  protected closeDrawer(): void {
    this.drawerOpen.set(false);
  }

  protected async onPreviewChange(event: Event): Promise<void> {
    const val = (event.target as HTMLSelectElement).value;
    const groupId = val ? Number(val) : null;
    await this.switchPreview(Number.isFinite(groupId) ? groupId : null);
  }

  protected async exitPreview(): Promise<void> {
    await this.switchPreview(null);
  }

  private async switchPreview(groupId: number | null): Promise<void> {
    if (this.previewBusy()) return;
    this.previewBusy.set(true);
    try {
      const ok = await this.session.setPreviewGroup(groupId);
      if (ok) {
        void this.bootstrap.refresh();
        const msg =
          groupId === null
            ? $localize`:@@admin.shell.previewExited:Mode aperçu désactivé.`
            : $localize`:@@admin.shell.previewActivated:Aperçu de groupe activé.`;
        this.session.notify(msg, 'info');
        if (this.router.url !== '/admin') {
          await this.router.navigateByUrl('/admin');
        }
      }
    } finally {
      this.previewBusy.set(false);
    }
  }

  protected async logout(): Promise<void> {
    if (this.loggingOut()) return;
    this.loggingOut.set(true);
    try {
      this.session.reset();
      await this.auth.logout();
      await this.router.navigateByUrl('/');
    } finally {
      this.loggingOut.set(false);
    }
  }
}
