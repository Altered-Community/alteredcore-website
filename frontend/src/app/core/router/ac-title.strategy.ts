import { Injector, Service, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, TitleStrategy, type RouterStateSnapshot } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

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

@Service({ autoProvided: false })
export class AcTitleStrategy extends TitleStrategy {
  private readonly pageTitle = inject(PageTitle);

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const title = this.buildTitle(snapshot);
    if (title !== undefined) {
      if (this.pageTitle instanceof DocumentPageTitle) {
        this.pageTitle.applyRouteTitle(title, snapshot.url);
      } else {
        this.pageTitle.set(title);
      }
    }
  }
}
