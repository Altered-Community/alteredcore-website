import { DOCUMENT } from '@angular/common';
import { Service, inject } from '@angular/core';
import { Meta } from '@angular/platform-browser';
import { TitleStrategy, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';
import { DocumentPageTitle, PageTitle } from '../host/page-title';

const DEFAULT_ROBOTS = 'index, follow';

function deepestRouteData(root: ActivatedRouteSnapshot): Record<string, unknown> {
  let r = root;
  while (r.firstChild) r = r.firstChild;
  return r.data;
}

@Service({ autoProvided: false })
export class AcTitleStrategy extends TitleStrategy {
  private readonly pageTitle = inject(PageTitle);
  private readonly meta = inject(Meta);
  private readonly doc = inject(DOCUMENT);
  private readonly bootstrap = inject(SiteBootstrapService);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot);
    if (title !== undefined) {
      if (this.pageTitle instanceof DocumentPageTitle) {
        this.pageTitle.applyRouteTitle(title, snapshot.url);
      } else {
        this.pageTitle.set(title);
      }
    }
    const robots = deepestRouteData(snapshot.root)['robots'];
    this.meta.updateTag({
      name: 'robots',
      content: typeof robots === 'string' && robots ? robots : DEFAULT_ROBOTS,
    });
    this.syncSeoUrls(snapshot.url);
  }

  private syncSeoUrls(routerUrl: string): void {
    const origin = this.doc.defaultView?.location?.origin;
    if (!origin || origin === 'null') return;
    const raw = (routerUrl || '/').split('#', 1)[0] || '/';
    const baseUrl = this.bootstrap.siteUrl(raw.startsWith('/') ? raw : `/${raw}`);
    const canonicalUrl = `${origin}${baseUrl}`;

    let canonical = this.doc.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!canonical) {
      canonical = this.doc.createElement('link');
      canonical.rel = 'canonical';
      this.doc.head?.appendChild(canonical);
    }
    canonical.href = canonicalUrl;

    this.meta.updateTag({ property: 'og:url', content: canonicalUrl });

    const alternates = this.doc.querySelectorAll<HTMLLinkElement>('link[rel="alternate"][hreflang]');
    alternates.forEach((link) => {
      const hreflang = link.getAttribute('hreflang') ?? '';
      try {
        const u = new URL(canonicalUrl);
        if (hreflang === 'x-default') {
          u.searchParams.delete('lang');
        } else if (hreflang) {
          u.searchParams.set('lang', hreflang.split('-')[0].toLowerCase());
        }
        link.href = u.toString();
      } catch {
        // Ignore malformed URLs.
      }
    });
  }
}
