import { Service, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { TitleStrategy, type RouterStateSnapshot } from '@angular/router';
import { SiteBootstrapService } from '../bootstrap/site-bootstrap.service';

@Service({ factory: () => new DocumentPageTitle() })
export abstract class PageTitle {
  abstract set(title: string): void;
}

class DocumentPageTitle extends PageTitle {
  private readonly title = inject(Title);
  private readonly bootstrap = inject(SiteBootstrapService);

  set(title: string): void {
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
      this.pageTitle.set(title);
    }
  }
}
