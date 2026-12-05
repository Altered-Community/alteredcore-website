import { Component, computed, effect, inject } from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { PageTitle } from '../../../core/router/ac-title.strategy';

@Component({
  selector: 'app-maintenance-page',
  templateUrl: './maintenance.page.html',
  styleUrl: './maintenance.page.scss',
})
export class MaintenancePage {
  private readonly bootstrap = inject(SiteBootstrapService);
  private readonly pageTitle = inject(PageTitle);

  protected readonly siteName = this.bootstrap.siteName;
  protected readonly customTitle = computed(() => this.bootstrap.maintenanceTitle().trim());
  protected readonly customText = computed(() => this.bootstrap.maintenanceText().trim());
  protected readonly iconUrl = computed(() => this.bootstrap.siteUrl('/assets/img/sadrobot.webp'));

  constructor() {
    effect(() => {
      const title = this.customTitle();
      if (title) this.pageTitle.set(title);
    });
  }
}
