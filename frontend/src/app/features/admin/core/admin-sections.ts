export const CARDREF_SECTION_SLUGS = [
  'cards',
  'effects',
  'catalog',
  'lore',
  'rulings',
  'history',
  'releases',
  'index',
  'formats',
  'banlists',
] as const;

export type CardRefSectionSlug = (typeof CARDREF_SECTION_SLUGS)[number];

export const FEATURE_ADMIN_ROUTES = {
  'altered-json': '/admin/features/cards/json',
  'uniques-format': '/admin/features/cards/uniques-format',
  'events-settings': '/admin/features/events',
  'tournament-manage': '/admin/features/tournaments',
  'tournament-settings': '/admin/features/tournaments/settings',
  'deck-vote': '/admin/features/deck-vote',
} as const;

export type FeatureAdminSectionKey = keyof typeof FEATURE_ADMIN_ROUTES;

export const ADMIN_SECTION_KEYS = [
  /* Content CMS */
  'news',
  'categories',
  'rss',
  'homepage',
  'pages',
  'media',
  /* Community */
  'projects',
  'project-categories',
  'community-builders',
  /* Chrome & Settings */
  'settings',
  'banner',
  'announcement',
  'logo',
  'nav',
  'sidebar',
  'user-menu',
  'footer',
  'privacy',
  'shortcodes',
  'maintenance',
  /* Access & Features */
  'users',
  'groups',
  'features',
  /* Feature Admin */
  'altered-json',
  'uniques-format',
  'events-settings',
  'tournament-manage',
  'tournament-settings',
  'tournament-ranking',
  'deck-vote',
  /* Card Referential */
  'cardref-cards',
  'cardref-effects',
  'cardref-catalog',
  'cardref-lore',
  'cardref-rulings',
  'cardref-history',
  'cardref-releases',
  'cardref-index',
  'cardref-formats',
  'cardref-banlists',
] as const;

export type AdminSectionKey = (typeof ADMIN_SECTION_KEYS)[number];

const CARDREF_SLUG_SET: ReadonlySet<string> = new Set(CARDREF_SECTION_SLUGS);

export function isCardRefSlug(slug: string): slug is CardRefSectionSlug {
  return CARDREF_SLUG_SET.has(slug);
}

/** Resolves a feature-admin or CardRef section key (optionally prefixed with `feature:<id>/`) to its SPA route. */
export function resolveFeatureAdminRoute(section: string): string | null {
  const normalized = section.replace(/^feature:[^/]+\//, '');
  if (Object.hasOwn(FEATURE_ADMIN_ROUTES, normalized)) {
    return FEATURE_ADMIN_ROUTES[normalized as FeatureAdminSectionKey];
  }
  if (normalized.startsWith('cardref-')) {
    const slug = normalized.slice('cardref-'.length);
    return isCardRefSlug(slug) ? `/admin/cardref/${slug}` : null;
  }
  return null;
}
