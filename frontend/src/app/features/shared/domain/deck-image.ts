import { runtimeConfig } from '../../../core/bootstrap/site-bootstrap.service';
import { cardLocale } from '../../../core/i18n/locale.service';
import type { Deck } from './models';

/** The image could not be had (deck not found, decks API down): not the browser's fault. */
export class DeckImageUnavailable extends Error {}

/** Where the image is asked for: a deck of the decks API by its id (GET), a guest deck by its content (`body`, POST). */
export interface DeckImageSource {
  url: string;
  body?: string;
}

/**
 * The deck's decklist image (its link preview's og:image, 2400×1260 JPEG), drawn by the site's cards API
 * (`/api/cards/deck-image`), the user's private decks included.
 *
 * A guest deck, kept on this device, is unknown to the decks API: its hero and cards are sent instead, and its image
 * has no QR code (the deck has no page).
 */
export function deckImageSource(id: string, guest?: Deck | null): DeckImageSource | null {
  if (!id) return null;
  const params = new URLSearchParams(guest ? { lang: cardLocale() } : { id, lang: cardLocale() });
  const base = runtimeConfig().baseUrl.replace(/\/$/, '');
  const url = `${base}/api/cards/deck-image?${params}`;
  if (!guest) return { url };
  const body = { name: guest.name, format: guest.format ?? '', hero: guest.hero ?? null, cards: guest.deckCards ?? guest.cards ?? [] };
  return { url, body: JSON.stringify(body) };
}

/** File name of the saved image: the deck's name in lower case, without accents or punctuation. */
export function deckImageFileName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
  return `${slug || 'deck'}.jpg`;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function isSameOriginForCsrf(url: string): boolean {
  if (!url || url.includes('\\') || url.startsWith('//')) return false;
  if (url.startsWith('/')) return true;
  if (typeof window === 'undefined' || !window.location?.origin || window.location.origin === 'null') return false;
  try {
    return new URL(url, window.location.origin).origin === window.location.origin;
  } catch {
    return false;
  }
}

export async function fetchImage({ url, body }: DeckImageSource): Promise<Blob> {
  let res: Response;
  try {
    let init: RequestInit;
    if (body === undefined) {
      init = { credentials: 'same-origin', cache: 'no-store' };
    } else {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (isSameOriginForCsrf(url)) {
        headers['X-CSRF-Token'] = runtimeConfig().csrf;
      }
      init = { method: 'POST', credentials: 'same-origin', cache: 'no-store', body, headers };
    }
    res = await fetch(url, init);
  } catch {
    throw new DeckImageUnavailable('network');
  }
  if (!res.ok) throw new DeckImageUnavailable(String(res.status));
  const ct = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(ct)) {
    throw new DeckImageUnavailable('invalid-content-type');
  }
  const blob = await res.blob();
  return new Blob([blob], { type: ct });
}

/** Clipboards take PNG images only. */
export async function toPng(image: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image);
  } catch {
    throw new DeckImageUnavailable('decode');
  }
  const canvas = document.createElement('canvas');
  try {
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas-2d');
    ctx.drawImage(bitmap, 0, 0);
  } finally {
    bitmap.close();
  }
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('png'))), 'image/png'));
}

/**
 * Copies the image to the clipboard. The ClipboardItem gets the image's promise during the click: Safari refuses a
 * write once the click's permission is gone, and drawing the image takes seconds.
 */
export async function copyDeckImage(source: DeckImageSource, prepare?: () => Promise<boolean>): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('clipboard');
  const png = prepare
    ? prepare().then((ok) => {
        if (!ok) throw new DeckImageUnavailable('save');
        return fetchImage(source).then(toPng);
      })
    : fetchImage(source).then(toPng);
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
  } catch (err) {
    // The image's own failure, rather than the clipboard's.
    await png;
    throw err;
  }
}

/** Saves the image in the browser's downloads. */
export async function downloadDeckImage(source: DeckImageSource, name: string): Promise<void> {
  const href = URL.createObjectURL(await fetchImage(source));
  const link = document.createElement('a');
  link.href = href;
  link.download = deckImageFileName(name);
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

/** Opens the image in a new tab. The tab is opened during the click (popup blockers), then shown the image. */
export async function openDeckImage(source: DeckImageSource, prepare?: () => Promise<boolean>): Promise<void> {
  const tab = window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    if (prepare && !(await prepare())) throw new DeckImageUnavailable('save');
    const href = URL.createObjectURL(await fetchImage(source));
    if (tab) {
      tab.location.href = href;
    } else {
      window.open(href, '_blank', 'noopener,noreferrer');
    }
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
