import { DefaultUrlSerializer, type UrlTree } from '@angular/router';

const PAGES = {
  deck: { key: 'tab', subs: new Set(['deck', 'description', 'main']), base: [] as string[], none: ['pages', 'decks'] },
  deckbuilder: {
    key: 'view',
    subs: new Set(['apercu', 'deck', 'main']),
    base: ['edit'],
    none: ['pages', 'decks', 'new'],
  },
};
type Page = keyof typeof PAGES;

interface Parts {
  path: string[];
  query: URLSearchParams;
  hash: string;
}

function split(url: string): Parts {
  const u = new URL(url, 'http://x');
  return { path: u.pathname.split('/').filter(Boolean).map(decodeURIComponent), query: u.searchParams, hash: u.hash };
}

function join({ path, query, hash }: Parts): string {
  const q = query.toString();
  return `/${path.map(encodeURIComponent).join('/')}${q ? `?${q}` : ''}${hash}`;
}

const REBUILDER_FORWARD_ROOTS = new Set([
  'decks',
  'deck',
  'deckbuilder',
  'cards',
  'card',
  'collection',
  'boosters',
  'alt-arts',
  'history',
  'ownership',
  'playset',
  'tournaments',
  'tournament',
  'hero-tier-list',
  'events',
  'vote',
  'equinox-import',
  'qrscan',
  'bgatester',
]);

/** Site URLs (`/pages/deck?id=…`, `/pages/deckbuilder?id=…`, `/pages/rebuilder/…`) → internal router paths. */
export function toRouteUrl(url: string): string {
  if (/^\/pages\/rebuilder(\/|$|\?)/.test(url)) {
    const parts = split(url);
    const tail = parts.path.slice(2);
    const sub = tail.join('/');
    const id = parts.query.get('id') ?? '';
    parts.query.delete('id');
    if (!sub && id) return join({ ...parts, path: ['pages', 'decks', id, 'edit'] });
    if (sub === 'deck' && id) return join({ ...parts, path: ['pages', 'decks', id] });
    if (sub === 'decks/new') return join({ ...parts, path: ['pages', 'decks', 'new'] });
    if (tail.length > 0 && REBUILDER_FORWARD_ROOTS.has(tail[0])) {
      return join({ ...parts, path: ['pages', ...tail] });
    }
    return join({ ...parts, path: ['pages', 'decks'] });
  }
  if (!/^\/pages\/deck(builder)?([?#]|$)/.test(url)) return url;
  const parts = split(url);
  const page = PAGES[parts.path[1] as Page];
  const id = parts.query.get('id');
  const sub = parts.query.get(page.key) ?? '';
  parts.query.delete('id');
  parts.query.delete(page.key);
  const path = id ? ['pages', 'decks', id, ...page.base, ...(page.subs.has(sub) ? [sub] : [])] : page.none;
  return join({ ...parts, path });
}

/** Internal router paths (`/pages/decks/:id…`) → canonical public site URLs (`/pages/deck?id=…`, `/pages/deckbuilder?id=…`). */
export function toSiteUrl(url: string): string {
  if (!url.startsWith('/pages/decks/')) return url;
  const parts = split(url);
  const [, , id, ...rest] = parts.path;
  if (id === 'new' && !rest.length) return join({ ...parts, path: ['pages', 'deckbuilder'] });
  const name: Page = rest[0] === 'edit' ? 'deckbuilder' : 'deck';
  const page = PAGES[name];
  const subs = rest.slice(page.base.length);
  const sub = subs[0];
  if (subs.length > 1 || (sub !== undefined && !page.subs.has(sub) && !(name === 'deck' && sub === 'cartes'))) {
    return url;
  }
  const query = new URLSearchParams({ id });
  if (sub && page.subs.has(sub)) query.set(page.key, sub);
  parts.query.forEach((v, k) => query.append(k, v));
  return join({ ...parts, path: ['pages', name], query });
}

export class SiteUrlSerializer extends DefaultUrlSerializer {
  override parse(url: string): UrlTree {
    return super.parse(toRouteUrl(url));
  }

  override serialize(tree: UrlTree): string {
    return toSiteUrl(super.serialize(tree));
  }
}
