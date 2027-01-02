import rawManifest from '@ac/features-manifest';
import type { SiteBootstrapPayload } from '../bootstrap/site-bootstrap.models';
import { extractBasePath } from '../http/safe-url';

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
const featureBySlug = new Map<string, FeatureId>();

for (const id of FEATURE_IDS) {
  const def = FEATURES[id];
  const ownSlugs: string[] = [];
  for (const page of def.pages ?? []) {
    const slug = page.slug.toLowerCase();
    ownSlugs.push(slug);
    if (page.raw_php) rawPhpSlugs.add(slug);
  }
  for (const group of def.slug_aliases ?? []) {
    for (const alias of group) {
      const s = alias.toLowerCase();
      ownSlugs.push(s);
    }
  }
  for (const s of ownSlugs) {
    featureBySlug.set(s, id);
  }
}

/** Feature slugs served directly by raw PHP handlers (never intercepted as SPA routes). */
export const FEATURE_RAW_PHP_SLUGS: ReadonlySet<string> = rawPhpSlugs;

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
  const base = extractBasePath(baseUrl);
  if (!base) return url;
  if (url === base) return '/';
  if (url.startsWith(`${base}/`) || url.startsWith(`${base}?`) || url.startsWith(`${base}#`)) {
    return url.slice(base.length);
  }
  return url;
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
          if (basePath) path = stripBaseUrlFromPath(path, basePath);
        } catch {
          // ignore
        }
      } else if (baseUrl.startsWith('/')) {
        path = stripBaseUrlFromPath(path, baseUrl);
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

const expandedDisabledCache = new WeakMap<SiteBootstrapPayload['flags'], ReadonlySet<string>>();
const expandedHiddenCache = new WeakMap<SiteBootstrapPayload['flags'], ReadonlySet<string>>();

/** Pure check for whether a slug is hidden/disabled for a given bootstrap snapshot (usable before DI). */
export function isBootstrapSlugHidden(bootstrap: Readonly<SiteBootstrapPayload>, slug: string): boolean {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return false;

  const flags = bootstrap.flags;
  const disabledFeatures = flags.disabledFeatures ?? [];
  const owner = FEATURE_BY_SLUG.get(normalized);
  if (owner && disabledFeatures.includes(owner)) {
    return true;
  }

  let disabledSlugs = expandedDisabledCache.get(flags);
  if (!disabledSlugs) {
    disabledSlugs = expandFeatureSlugs(flags.disabledFeatureSlugs ?? []);
    expandedDisabledCache.set(flags, disabledSlugs);
  }
  if (disabledSlugs.has(normalized)) {
    return true;
  }

  if (flags.isAdmin || bootstrap.user?.isAdmin) {
    return false;
  }

  let hiddenSlugs = expandedHiddenCache.get(flags);
  if (!hiddenSlugs) {
    hiddenSlugs = expandFeatureSlugs(flags.hiddenFeatureSlugs ?? []);
    expandedHiddenCache.set(flags, hiddenSlugs);
  }
  return hiddenSlugs.has(normalized);
}

/** Pure check for whether a route URL is visible for a given bootstrap snapshot (usable before DI). */
export function isBootstrapRouteVisible(bootstrap: Readonly<SiteBootstrapPayload>, url: string): boolean {
  const slug = extractPageSlug(url, bootstrap.baseUrl);
  return slug === null || !isBootstrapSlugHidden(bootstrap, slug);
}
