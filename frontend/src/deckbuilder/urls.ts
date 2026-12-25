import { PathLocationStrategy } from '@angular/common';
import { UrlHandlingStrategy, type UrlTree } from '@angular/router';

/**
 * The routes start with `/pages`, as on the site; the page shows the same paths under its own base:
 * `/pages/deck?id=…` ⇄ `/deck?id=…` with `/`.
 */
export class PagesLocationStrategy extends PathLocationStrategy {
  override path(includeHash?: boolean): string {
    const base = this.getBaseHref().replace(/\/$/, '');
    const current = super.path(includeHash);
    if (
      base &&
      current !== base &&
      !current.startsWith(`${base}/`) &&
      !current.startsWith(`${base}?`) &&
      !current.startsWith(`${base}#`)
    ) {
      return current;
    }
    return `${base}/pages${current.slice(base.length)}`;
  }

  override prepareExternalUrl(internal: string): string {
    return super.prepareExternalUrl(internal.replace(/^\/pages(?=[/?#]|$)/, ''));
  }
}

/** The page's own router has the other URLs. */
export class DeckUrls extends UrlHandlingStrategy {
  shouldProcessUrl(url: UrlTree): boolean {
    const [pages, page] = url.root.children['primary']?.segments ?? [];
    return pages?.path === 'pages' && page?.path === 'decks';
  }

  extract(url: UrlTree): UrlTree {
    return url;
  }

  merge(url: UrlTree): UrlTree {
    return url;
  }
}
