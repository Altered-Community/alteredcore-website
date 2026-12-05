import { Component, computed, inject, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import type { SiteSidebarItem } from '../../core/bootstrap/site-bootstrap.models';
import { AcIcon, AcIconButton } from '../../ui';
import { resolveSiteRouteTarget } from '../site-route';

@Component({
  selector: 'ac-site-sidebar',
  imports: [RouterLink, AcIcon, AcIconButton],
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
  templateUrl: './site-sidebar.html',
  styleUrl: './site-sidebar.scss',
})
export class AcSiteSidebar {
  private readonly bootstrap = inject(SiteBootstrapService);
  readonly open = model(false);

  protected readonly siteName = this.bootstrap.siteName;
  protected readonly logoPath = this.bootstrap.logoPath;
  protected readonly logoWidth = this.bootstrap.logoWidth;
  protected readonly logoHeight = this.bootstrap.logoHeight;
  protected readonly items = computed(() =>
    this.bootstrap.sidebar().map((item) => ({
      ...item,
      route: item.isBlank ? null : resolveSiteRouteTarget(item.url, this.bootstrap.baseUrl(), this.bootstrap.codePageSlugs()),
    })),
  );
  protected readonly closeLabel = $localize`:@@shell.sidebar.close:Fermer le menu latéral`;

  protected close(): void {
    this.open.set(false);
  }

  protected onEscape(): void {
    if (this.open()) this.close();
  }

  protected trackItem(item: SiteSidebarItem, index: number): string {
    return `${item.id}-${index}`;
  }
}
