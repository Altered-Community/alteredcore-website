import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcIcon } from '../../../ui/icon';

@Component({
  selector: 'app-card-scan-fab',
  imports: [RouterLink, AcIcon],
  templateUrl: './card-scan-fab.html',
  styleUrl: './card-scan-fab.scss',
})
export class CardScanFab {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly router = inject(Router);
  private readonly currentUrl = signal(this.router.url);

  protected readonly visible = computed(() => {
    const pages = this.bootstrap.flags().cardScanPages;
    if (!pages.length) return false;
    const match = /\/pages\/([a-z0-9_-]+)/i.exec(this.currentUrl().split('?')[0] ?? '');
    const slug = match ? match[1] : '';
    return slug !== '' && pages.includes(slug);
  });

  protected readonly scanLabel = $localize`:@@cardScan.fab:Scanner`;

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((ev) => {
      if (ev instanceof NavigationEnd) {
        this.currentUrl.set(ev.urlAfterRedirects);
      }
    });
  }
}
