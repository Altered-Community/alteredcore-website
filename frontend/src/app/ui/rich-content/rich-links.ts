import { runtimeConfig, stripBaseUrl } from '../../core/bootstrap/site-bootstrap.service';
import { isRawPhpPagePath } from '../../core/features/feature-manifest';
import type { RichCardLightboxData } from './rich-card-lightbox';

/** Reads card lightbox metadata from an `.altered-card-embed` element's dataset. */
export function parseCardEmbedDataset(dataset: DOMStringMap, imgSrc: string, imgAlt = ''): RichCardLightboxData {
  const trimmedAlt = imgAlt.trim();
  return {
    ref: dataset['ref'] ?? '',
    unique: dataset['unique'] === '1',
    lang: dataset['lang'] || 'en',
    imgSrc,
    ...(trimmedAlt ? { imgAlt: trimmedAlt } : {}),
    detailUrl: dataset['url'] ?? '',
  };
}

/** Converts an internal rich-content link href into a SPA route, or null if handled natively. */
export function resolveRichLinkRoute(
  href: string,
  baseUrl: string,
  codePageSlugs: readonly string[] = runtimeConfig().flags.codePageSlugs ?? [],
): string | null {
  if (!href || href.startsWith('#') || /^https?:\/\//i.test(href)) return null;
  const path = stripBaseUrl(href, baseUrl);
  if (path !== '/' && !path.startsWith('/pages/')) return null;
  if (isRawPhpPagePath(path, codePageSlugs)) return null;
  return path.replace(/^(\/pages\/[a-z0-9_-]+)\.php(?=[?#]|$)/i, '$1');
}
