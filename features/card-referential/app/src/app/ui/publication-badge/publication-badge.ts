import { Component, computed, input } from '@angular/core';
import { publicationBadge } from '../../core/utils';

@Component({
  selector: 'ac-publication-badge',
  templateUrl: './publication-badge.html',
  host: { style: 'display: contents' },
})
export class PublicationBadge {
  readonly publication = input<{ published?: boolean; publishedAt?: string | null; upToDate?: boolean } | null | undefined>(null);

  protected readonly state = computed(() => publicationBadge(this.publication()));
  protected readonly badgeClass = computed(() => {
    const tone = this.state().tone;
    if (tone === 'green') return 'ac-badge ac-badge--green';
    if (tone === 'orange') return 'ac-badge ac-badge--orange';
    return 'ac-badge';
  });
}
