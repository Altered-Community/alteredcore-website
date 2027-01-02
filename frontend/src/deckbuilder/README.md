# @altered/deckbuilder

The deck builder of the AlteredCore site (decks list, deck, editor), to show in another application. It comes with its
own Angular and runs in a shadow root: the page's styles and framework do not matter.

Built from [alteredcore-website](https://github.com/Altered-Community/alteredcore-website), `frontend/src/deckbuilder`.
A tag `deckbuilder-vX.Y.Z` there publishes a release with the archive to install:

```sh
npm install https://github.com/Altered-Community/alteredcore-website/releases/download/deckbuilder-v1.0.0/altered-deckbuilder-1.0.0.tgz
```

## Use

Serve the package's folder as it is, for example under `/deckbuilder/`, and import it **from there**, not through a
bundler: its files load each other by relative URL.

```ts
import type { MountDeckbuilder } from '@altered/deckbuilder';

const url = new URL('deckbuilder/index.js', document.baseURI).href;
const { mountDeckbuilder } = (await import(url)) as { mountDeckbuilder: MountDeckbuilder };

const deckbuilder = await mountDeckbuilder(element, {
  services: { decks: '…', cards: '…', uniques: '…', cdn: '…' },
  siteUrl: 'https://altered.re',
  appName: 'My app',
  account: { user: null, token: async () => null, refresh: async () => null, login: () => signIn() },
});
// …
deckbuilder.destroy();
```

`index.d.ts` describes every option.

- **URLs**: `decks`, `deck?id=…` and `deckbuilder?id=…` under `basePath`. The page's router must leave them alone.
- **Colours and sizes**: a stylesheet in `stylesheets` sets the `--ac-*` tokens on `:host`, or
  `:host([data-theme='dark'])` for the dark theme.
- **Scroll**: `element` or its nearest ancestor that scrolls, otherwise the window.
- **Not available outside the site**: favourites, the collection, the Equinox import, the deck's image, the community
  deck builders, and drawing the cards whose printed image is missing.

## Versions

Major when an application has to change its code: an option removed or made mandatory, a URL or the name of a token
changed.
