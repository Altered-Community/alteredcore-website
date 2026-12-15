import { Component, OnInit, computed, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { FeatureAccess } from '../../../core/features/feature-access.service';
import { AcButton } from '../../../ui/buttons';
import { AcIcon } from '../../../ui/icon';
import { CardSearchStore } from '../../search/card-search.store';
import { CardSearch } from '../../search/card-search/card-search';
import { OwnershipSubnav } from '../ownership-subnav/ownership-subnav';

@Component({
  selector: 'app-ownership-collection-page',
  providers: [CardSearchStore],
  imports: [AcButton, AcIcon, CardSearch, OwnershipSubnav],
  templateUrl: './ownership-collection.page.html',
  styleUrl: './ownership-collection.page.scss',
})
export class OwnershipCollectionPage implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly features = inject(FeatureAccess);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  protected readonly isLoggedIn = this.auth.isLoggedIn;
  protected readonly ownedEnabled = computed(() => this.features.canUse('ownership', 'ownership'));

  ngOnInit(): void {
    const q = this.route.snapshot.queryParamMap;
    if (q.get('source') !== 'owned' || q.has('tab')) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { source: 'owned', tab: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }
}
