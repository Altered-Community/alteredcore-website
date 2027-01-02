import { DOCUMENT } from '@angular/common';
import { Injector, Service, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { Router, TitleStrategy, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

const DEFAULT_ROBOTS = 'index, follow';

@Service({ factory: () => new DocumentPageTitle() })
export abstract class PageTitle {
  abstract set(title: string): void;
}

class DocumentPageTitle extends PageTitle {
  private readonly title = inject(Title);
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly injector = inject(Injector);
  private dynamicUrl: string | null = null;

  set(title: string): void {
    this.dynamicUrl = this.injector.get(Router, null)?.url ?? '';
    this.apply(title);
  }

  applyRouteTitle(title: string, url: string): void {
    if (this.dynamicUrl === url) return;
    this.dynamicUrl = null;
    this.apply(title);
  }

  private apply(title: string): void {
    const site = this.bootstrap.siteName();
    this.title.setTitle(title ? `${title} — ${site}` : site);
  }
}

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
