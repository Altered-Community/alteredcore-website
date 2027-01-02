/** URL of a deck on the decks API. `prefetch.ts` asks for it before the app starts: both must build the same string. */
export function deckApiUrl(base: string, id: string, locale: string): string {
  return `${base.replace(/\/+$/, '')}/api/decks/${encodeURIComponent(id)}?locale=${encodeURIComponent(locale)}`;
}
