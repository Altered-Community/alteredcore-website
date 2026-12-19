import { CdkTrapFocus } from '@angular/cdk/a11y';
import { DOCUMENT } from '@angular/common';
import { Component, computed, effect, inject, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../core/bootstrap/site-bootstrap.service';
import type { SiteSidebarItem } from '../../core/bootstrap/site-bootstrap.models';
import { BodyScrollLockService } from '../../core/ui/body-scroll-lock.service';
import { AcIconButton } from '../../ui/buttons/icon-button/icon-button';
import { AcIcon } from '../../ui/icon/icon';
import { resolveSiteRouteTarget } from '../site-route';

@Component({
  selector: 'ac-site-sidebar',
  imports: [CdkTrapFocus, RouterLink, AcIcon, AcIconButton],
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
  templateUrl: './site-sidebar.html',
  styleUrl: './site-sidebar.scss',
})
export class AcSiteSidebar {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly scrollLock = inject(BodyScrollLockService);
  private readonly doc = inject(DOCUMENT);
  private readonly scrollLockToken = Symbol('site-sidebar');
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

  constructor() {
    effect((onCleanup) => {
      if (!this.open()) return;
      const previouslyFocused = this.doc.activeElement instanceof HTMLElement ? this.doc.activeElement : null;
      this.scrollLock.acquire(this.scrollLockToken);
      onCleanup(() => {
        this.scrollLock.release(this.scrollLockToken);
        if (previouslyFocused?.isConnected) {
          previouslyFocused.focus();
        }
      });
    });
  }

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
