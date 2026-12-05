import rawManifest from '@ac/features-manifest';
import type { SiteBootstrapPayload } from '../bootstrap/site-bootstrap.models';

interface ManifestPage {
  readonly slug: string;
  readonly title_en?: string;
  readonly title_fr?: string;
  readonly raw_php?: boolean;
}

interface ManifestFeature {
  readonly name: string;
  readonly pages?: readonly ManifestPage[];
  readonly slug_aliases?: readonly (readonly string[])[];
  readonly proxy_services?: readonly string[];
}

export type FeatureId = keyof typeof rawManifest.features;

type ManifestPagesOf<K extends FeatureId> = (typeof rawManifest.features)[K] extends {
  readonly pages: readonly (infer P)[];
}
  ? P extends { readonly slug: infer S extends string }
    ? S
    : never
  : never;

type ManifestAliasesOf<K extends FeatureId> = (typeof rawManifest.features)[K] extends {
  readonly slug_aliases: readonly (readonly (infer A extends string)[])[];
}
  ? A
  : never;

export type FeaturePageSlug = ManifestPagesOf<FeatureId> | ManifestAliasesOf<FeatureId>;

const FEATURES = rawManifest.features as Record<FeatureId, ManifestFeature>;

export const FEATURE_IDS: readonly FeatureId[] = Object.keys(FEATURES) as FeatureId[];

export const FEATURE_ALIAS_GROUPS: readonly (readonly string[])[] = Object.values(FEATURES).flatMap(
  (f) => f.slug_aliases ?? [],
);

const rawPhpSlugs = new Set<string>();
const allSpaSlugs = new Set<string>();
const featureBySlug = new Map<string, FeatureId>();

for (const id of FEATURE_IDS) {
  const def = FEATURES[id];
  const ownSlugs: string[] = [];
  for (const page of def.pages ?? []) {
    const slug = page.slug.toLowerCase();
    ownSlugs.push(slug);
    if (page.raw_php) rawPhpSlugs.add(slug);
    else allSpaSlugs.add(slug);
  }
  for (const group of def.slug_aliases ?? []) {
    for (const alias of group) {
      const s = alias.toLowerCase();
      ownSlugs.push(s);
      if (!rawPhpSlugs.has(s)) allSpaSlugs.add(s);
    }
  }
  for (const s of ownSlugs) {
    featureBySlug.set(s, id);
  }
}

/** Feature slugs served directly by raw PHP handlers (never intercepted as SPA routes). */
export const FEATURE_RAW_PHP_SLUGS: ReadonlySet<string> = rawPhpSlugs;

/** All canonical & alias feature slugs routed by the Angular SPA (derives rebuilder forward roots). */
export const FEATURE_ALL_SPA_SLUGS: ReadonlySet<string> = allSpaSlugs;

/** Map from any canonical or alias feature page slug to its owning FeatureId. */
export const FEATURE_BY_SLUG: ReadonlyMap<string, FeatureId> = featureBySlug;

/** Expand a list of slugs using all alias groups declared in the shared feature manifest. */
export function expandFeatureSlugs(rawSlugs: readonly string[]): ReadonlySet<string> {
  const set = new Set<string>();
  for (const slug of rawSlugs) {
    const s = slug.trim().toLowerCase();
    if (s) set.add(s);
  }
  if (set.size === 0) return set;
  for (const group of FEATURE_ALIAS_GROUPS) {
    if (group.some((candidate) => set.has(candidate.toLowerCase()))) {
      for (const alias of group) set.add(alias.toLowerCase());
    }
  }
  return set;
}

export function stripBaseUrlFromPath(url: string, baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return base && url.startsWith(base) ? url.slice(base.length) : url;
}

/** Extract the `/pages/<slug>` slug from a same-site URL, or null for external / non-page URLs. */
export function extractPageSlug(url: string, baseUrl: string, currentOrigin?: string): string | null {
  const raw = (url || '').trim();
  if (!raw || raw === '#' || /^(?:mailto|tel|javascript):/i.test(raw)) return null;

  let path: string;
  if (/^(?:https?:)?\/\//i.test(raw)) {
    try {
      const origin = currentOrigin ?? (typeof location !== 'undefined' ? location.origin : '');
      const parsed = new URL(raw, origin || 'http://localhost');
      const allowedHosts = new Set<string>();
      if (origin) {
        try {
          allowedHosts.add(new URL(origin).host.toLowerCase());
        } catch {
          // ignore
        }
      }
      if (/^https?:\/\//i.test(baseUrl)) {
        try {
          allowedHosts.add(new URL(baseUrl).host.toLowerCase());
        } catch {
          // ignore
        }
      }
      if (!allowedHosts.has(parsed.host.toLowerCase())) return null;
      path = parsed.pathname;
      if (/^https?:\/\//i.test(baseUrl)) {
        try {
          const basePath = new URL(baseUrl).pathname.replace(/\/+$/, '');
          if (basePath && path.startsWith(`${basePath}/`)) path = path.slice(basePath.length);
        } catch {
          // ignore
        }
      }
    } catch {
      return null;
    }
  } else {
    const stripped = stripBaseUrlFromPath(raw.replace(/[?#].*$/, ''), baseUrl);
    path = stripped.startsWith('/') ? stripped : `/${stripped}`;
  }

  const m = /^\/pages\/([a-z0-9_-]+)(?:\.php)?(?:\/|$)/i.exec(path);
  return m ? m[1].toLowerCase() : null;
}

/** Whether a `/pages/<slug>` URL is raw-PHP or an admin PHP code page (must bypass Angular router interception). */
export function isRawPhpPagePath(relPath: string, codePageSlugs?: readonly string[]): boolean {
  const m = /^\/pages\/([a-z0-9_-]+)(?:\.php)?(?:\/|$|\?|#)/i.exec(relPath);
  if (!m) return false;
  const slug = m[1].toLowerCase();
  if (slug === 'rss' || FEATURE_RAW_PHP_SLUGS.has(slug)) return true;
  return !!codePageSlugs?.some((s) => s.trim().toLowerCase() === slug);
}

/** Pure check for whether a slug is hidden/disabled for a given bootstrap snapshot (usable before DI). */
export function isBootstrapSlugHidden(bootstrap: Readonly<SiteBootstrapPayload>, slug: string): boolean {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return false;

  const disabledFeatures = bootstrap.flags.disabledFeatures ?? [];
  const owner = FEATURE_BY_SLUG.get(normalized);
  if (owner && disabledFeatures.includes(owner)) {
    return true;
  }

  const disabledSlugs = expandFeatureSlugs(bootstrap.flags.disabledFeatureSlugs ?? []);
  if (disabledSlugs.has(normalized)) {
    return true;
  }

  if (bootstrap.flags.isAdmin || bootstrap.user?.isAdmin) {
    return false;
  }

  const hiddenSlugs = expandFeatureSlugs(bootstrap.flags.hiddenFeatureSlugs ?? []);
  return hiddenSlugs.has(normalized);
}

/** Pure check for whether a route URL is visible for a given bootstrap snapshot (usable before DI). */
export function isBootstrapRouteVisible(bootstrap: Readonly<SiteBootstrapPayload>, url: string): boolean {
  const slug = extractPageSlug(url, bootstrap.baseUrl);
  return slug === null || !isBootstrapSlugHidden(bootstrap, slug);
}
