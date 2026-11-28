import { Component, computed, inject } from '@angular/core';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';

@Component({
  selector: 'app-maintenance-page',
  templateUrl: './maintenance.page.html',
  styleUrl: './maintenance.page.scss',
})
export class MaintenancePage {
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly siteName = this.bootstrap.siteName;
  protected readonly iconUrl = computed(() => this.bootstrap.siteUrl('/assets/img/sadrobot.webp'));
}
