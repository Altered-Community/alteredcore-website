import { Service, computed } from '@angular/core';
import { hostConfig } from './host-config';

/** `HostConfig` value by value: a change of one (the CSRF token) does not wake up the readers of another. */
@Service()
export class HostService {
  readonly baseUrl = computed(() => hostConfig().baseUrl);
  readonly siteName = computed(() => hostConfig().siteName);
  readonly iconsUrl = computed(() => hostConfig().iconsUrl);
  readonly cardAssetsUrl = computed(() => hostConfig().cardAssetsUrl);

  readonly cardsApiUrl = computed(() => hostConfig().services.cards);
  readonly cardApiUrl = computed(() => hostConfig().services.cardApi);
  readonly cdnUrl = computed(() => hostConfig().services.cdn);
  readonly communityCdnUrl = computed(() => hostConfig().services.communityCdn);
  readonly uniquesApiUrl = computed(() => hostConfig().services.uniques);
  readonly decksApiUrl = computed(() => hostConfig().services.decks);
  readonly collectionApiUrl = computed(() => hostConfig().services.collection);
  readonly ownershipApiUrl = computed(() => hostConfig().services.ownership);

  readonly siteApi = computed(() => hostConfig().features.siteApi);
  readonly cardsEnabled = computed(() => hostConfig().features.cards);
  readonly ownershipEnabled = computed(() => hostConfig().features.ownership);
  readonly equinoxImportEnabled = computed(() => hostConfig().features.equinoxImport);
  readonly cardPage = computed(() => hostConfig().features.cardPage);
  readonly altArtsPageAvailable = computed(() => hostConfig().features.altArtsPage);
  readonly renderedCards = computed(() => hostConfig().features.renderedCards);

  /** URL of a path of the site (`/api/…`, `/assets/…`). */
  siteUrl(path: string): string {
    return `${this.baseUrl().replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
  }
}
