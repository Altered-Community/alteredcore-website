/** The player's account, held by the page. The deck builder keeps no token. */
export interface DeckbuilderAccount {
  /** Null when signed out: decks are then kept in this browser. */
  user: { username: string } | null;
  /** Access token for the decks API, renewed when it is about to expire; null when signed out. */
  token(): Promise<string | null>;
  /** Called after the decks API refused the token: a new one, or null when the session is over. */
  refresh(): Promise<string | null>;
  login(): void;
}

/** Card images the page keeps on the device, by their URL on the CDN. */
export interface DeckbuilderLocalArt {
  /** Local URL of an image already read from the device. */
  get(url: string): string | null;
  /** Reads an image from the device; null when it has none. */
  lookup(url: string): Promise<string | null>;
  /** An image was just shown from the CDN: the page may keep it. */
  keep(url: string): void;
}

export interface DeckbuilderOptions {
  /** Base URLs of the services, called straight from the page: each must accept its origin (CORS). */
  services: {
    decks: string;
    /** CardApi (`https://cardapi.altered.re`). */
    cards: string;
    uniques: string;
    cdn: string;
    /** `cdn` by default. */
    communityCdn?: string;
  };
  /** The AlteredCore site, for the links to its card pages. */
  siteUrl: string;
  /** End of the page's title: « My deck — name ». */
  appName: string;
  account: DeckbuilderAccount;
  /** Path of the pages `decks`, `deck` and `deckbuilder`; `/` by default. The deck builder ignores other URLs. */
  basePath?: string;
  /** Read once per page load: the first mount decides. French by default. */
  lang?: 'fr' | 'en';
  /** Light by default. */
  theme?: 'light' | 'dark';
  /** By default, large controls (`touch`) on a touch screen or under 768 px wide. */
  density?: 'pointer' | 'touch';
  /** Stylesheets loaded inside the shadow root after the deck builder's own, to change its tokens (`--ac-*`). */
  stylesheets?: string[];
  /** Format id of the current Frontier season on the Uniques search. */
  uniquesFrontierFormat?: string;
  /** Link to share a deck; by default, its URL in this page. */
  deckUrl?: (id: string) => string;
  localArt?: DeckbuilderLocalArt;
  /** A deck of the decks API was copied to a deck of this browser. */
  onGuestCopy?: (copy: { id: string; sourceId: string }) => void;
}

export interface Deckbuilder {
  update(change: {
    user?: DeckbuilderAccount['user'];
    uniquesFrontierFormat?: string;
    /** Fixed density, or `null` to follow the screen again. */
    density?: 'pointer' | 'touch' | null;
  }): void;
  destroy(): void;
}

/** Starts the deck builder in `element`, in a shadow root of its own. */
export type MountDeckbuilder = (element: HTMLElement, options: DeckbuilderOptions) => Promise<Deckbuilder>;
