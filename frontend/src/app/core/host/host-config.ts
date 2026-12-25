import { signal } from '@angular/core';

/** Services called by the deck builder and the cards; no trailing slash, `''` for one the page does not offer. */
export interface HostServices {
  cards: string;
  /** One card in full; `cards` unless the page has another address for it. */
  cardApi: string;
  cdn: string;
  communityCdn: string;
  uniques: string;
  decks: string;
  /** Physical collection. */
  collection: string;
  /** Digital ownership and alt-art preferences. */
  ownership: string;
}

/** What the page offers beside the decks. */
export interface HostFeatures {
  /** Favourites and physical collection. */
  cards: boolean;
  ownership: boolean;
  equinoxImport: boolean;
  /** The page of a card (`/pages/card`). */
  cardPage: boolean;
  /** The page of the default alt arts (`/pages/alt-arts`). */
  altArtsPage: boolean;
}

/**
 * What the deck builder, the card search and the components of `ui/` know of the page they are in. They read nothing
 * else of the site: `SiteBootstrapService` fills it from the site's startup data, another application can fill it itself.
 * The language is in `core/i18n/locale-state`, the account in `AuthSession`, the title in `PageTitle`.
 */
export interface HostConfig {
  /** Start of the site's URLs, `''` at the domain root. */
  baseUrl: string;
  siteName: string;
  /** Token of the site's session, sent with the requests that change something on it. */
  csrf: string;
  /** Version of the icon sprite (`design-system/icons/sprite.svg`). */
  spriteVersion: string;
  /** Format id of the current Frontier season on the Uniques search. */
  uniquesFrontierFormat: string;
  services: HostServices;
  features: HostFeatures;
}

export const DEFAULT_HOST_CONFIG: Readonly<HostConfig> = {
  baseUrl: '',
  siteName: 'AlteredCore',
  csrf: '',
  spriteVersion: '',
  uniquesFrontierFormat: 'frontier',
  services: {
    cards: 'https://cards.alteredcore.org',
    cardApi: 'https://cards.alteredcore.org',
    cdn: 'https://cdn.alteredcore.org',
    communityCdn: 'https://cdn.alteredcore.org',
    uniques: 'https://search.altered.re',
    decks: '',
    collection: '',
    ownership: '',
  },
  features: { cards: true, ownership: true, equinoxImport: true, cardPage: true, altArtsPage: true },
};

const current = signal<Readonly<HostConfig>>(DEFAULT_HOST_CONFIG);

/** The page's configuration, for the modules without injection (card art, filters, URLs); elsewhere, `HostService`. */
export const hostConfig = current.asReadonly();

/** Given before the application starts, then at each change (sign-in, new Frontier season). */
export function setHostConfig(config: Readonly<HostConfig>): void {
  current.set(config);
}
