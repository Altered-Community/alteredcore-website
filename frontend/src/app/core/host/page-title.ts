import { Injector, Service, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { HostService } from './host.service';

/** Title of the page for content known after the route (a deck's name). */
@Service({ factory: () => new DocumentPageTitle() })
export abstract class PageTitle {
  abstract set(title: string): void;
}

export class DocumentPageTitle extends PageTitle {
  private readonly title = inject(Title);
  private readonly host = inject(HostService);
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
    const site = this.host.siteName();
    this.title.setTitle(title ? `${title} — ${site}` : site);
  }
}
