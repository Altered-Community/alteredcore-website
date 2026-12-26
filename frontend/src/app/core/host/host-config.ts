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
  /** The site's own endpoints under `baseUrl` (`/api/rebuilder/…`, `/api/cards/…`), called with its session. */
  siteApi: boolean;
  /** Favourites and physical collection. */
  cards: boolean;
  ownership: boolean;
  equinoxImport: boolean;
  /** The page of a card (`/pages/card`): a route of this application, a link to the site in a new tab, or none. */
  cardPage: 'route' | 'link' | null;
  /** The page of the default alt arts (`/pages/alt-arts`). */
  altArtsPage: boolean;
  /** Frames to draw any card whose printed image is missing (`cardAssetsUrl`); Uniques are always drawn. */
  renderedCards: boolean;
}

/** Card images the page keeps on the device, by their URL on the CDN. */
export interface LocalArt {
  /** Local URL of an image already read from the device. */
  get(url: string): string | null;
  /** Reads an image from the device; null when it has none. */
  lookup(url: string): Promise<string | null>;
  /** An image was just shown from the CDN: the page may keep it. */
  keep(url: string): void;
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
  /** Icon sprite (`design-system/icons/sprite.svg`). */
  iconsUrl: string;
  /** Files the live cards are drawn with (`assets/card-renderer`): frames, fonts, logos. */
  cardAssetsUrl: string;
  /** Format id of the current Frontier season on the Uniques search (empty when unconfigured). */
  uniquesFrontierFormat: string;
  services: HostServices;
  features: HostFeatures;
  /** Element that scrolls the page; null: the window. */
  scroller: HTMLElement | null;
  localArt: LocalArt | null;
  /** A deck of the decks API was copied to a deck of this device. */
  guestCopy: ((copy: { id: string; sourceId: string }) => void) | null;
  /** Link to share a deck; null: its URL in this page. */
  deckUrl: ((id: string) => string) | null;
}

export const DEFAULT_HOST_CONFIG: Readonly<HostConfig> = {
  baseUrl: '',
  siteName: 'AlteredCore',
  csrf: '',
  iconsUrl: '/design-system/icons/sprite.svg',
  cardAssetsUrl: '/assets/card-renderer',
  uniquesFrontierFormat: '',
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
  features: { siteApi: true, cards: true, ownership: true, equinoxImport: true, cardPage: 'route', altArtsPage: true, renderedCards: true },
  scroller: null,
  localArt: null,
  guestCopy: null,
  deckUrl: null,
};

const current = signal<Readonly<HostConfig>>(DEFAULT_HOST_CONFIG);

/** The page's configuration, for the modules without injection (card art, filters, URLs); elsewhere, `HostService`. */
export const hostConfig = current.asReadonly();

/** Given before the application starts, then at each change (sign-in, new Frontier season). */
export function setHostConfig(config: Readonly<HostConfig>): void {
  current.set(config);
}

/**
 * Returns a SearchApi-compatible season-scoped Frontier format id (e.g. `frontier_s05`),
 * or `undefined` when unconfigured or set to bare `'frontier'` (which SearchApi rejects with HTTP 400).
 */
export function resolvedUniquesFrontierFormat(raw: string | null | undefined): string | undefined {
  const id = raw?.trim() ?? '';
  if (!id || id.toLowerCase() === 'frontier') return undefined;
  return id;
}
