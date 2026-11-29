import { Component, computed, inject } from '@angular/core';
import { AuthService } from '../../../core/auth/auth.service';
import { SiteBootstrapService } from '../../../core/bootstrap/site-bootstrap.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { CardSearch } from '../../search/card-search/card-search';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

@Component({
  selector: 'app-ownership-collection-page',
  imports: [AcButton, AcIcon, CardSearch, OwnershipSubnav],
  templateUrl: './ownership-collection.page.html',
  styleUrl: './ownership-collection.page.scss',
})
export class OwnershipCollectionPage {
  protected readonly auth = inject(AuthService);
  private readonly bootstrap = inject(SiteBootstrapService);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.bootstrap.flags().ownershipActive);
}
