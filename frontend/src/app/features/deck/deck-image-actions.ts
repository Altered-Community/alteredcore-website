import { runtimeConfig } from '../../core/bootstrap/site-bootstrap.service';
import { copyDeckImage, DeckImageUnavailable, downloadDeckImage, openDeckImage, type DeckImageSource } from '../shared/domain/deck-image';

/** « Copier en image » (deck page) and its menu: copy to the clipboard, save, open in a new tab. */
export type DeckImageAction = 'copy' | 'save' | 'open';

/** Shown while the image is drawn (the mobile sheet's toast; the desktop button's label). */
export function deckImageBusyMessage(): string {
  return $localize`:@@deck.image.busy:Génération de l’image…`;
}

async function fetchFreshImage({ url, body }: DeckImageSource): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(
      url,
      body === undefined
        ? { credentials: 'same-origin', cache: 'no-store' }
        : {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            body,
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': runtimeConfig().csrf },
          },
    );
  } catch {
    throw new DeckImageUnavailable('network');
  }
  if (!res.ok) throw new DeckImageUnavailable(String(res.status));
  return res.blob();
}

async function blobToPng(image: Blob): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(image);
  } catch {
    throw new DeckImageUnavailable('decode');
  }
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((png) => (png ? resolve(png) : reject(new Error('png'))), 'image/png'));
}

/**
 * Runs `action` on the deck's image; resolves with the toast's message, `null` when the browser shows the outcome
 * (download, new tab). Call it during the click: the clipboard and the new tab need the click's permission.
 * When `prepare` is given (e.g. flushing a dirty server deck via `saveNow()`), `'copy'` chains it inside the
 * `ClipboardItem` promise and `'open'` opens the tab synchronously to preserve Safari/popup user-gesture tokens.
 */
export async function runDeckImageAction(
  action: DeckImageAction,
  source: DeckImageSource,
  name: string,
  prepare?: () => Promise<boolean>,
): Promise<string | null> {
  try {
    if (action === 'copy') {
      if (prepare) {
        if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('clipboard');
        const png = prepare().then((ok) => {
          if (!ok) throw new DeckImageUnavailable('save');
          return fetchFreshImage(source).then(blobToPng);
        });
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        } catch (err) {
          await png;
          throw err;
        }
      } else {
        await copyDeckImage(source);
      }
      return $localize`:@@deck.image.copied:Image copiée dans le presse-papiers.`;
    }
    if (action === 'save') {
      if (prepare && !(await prepare())) throw new DeckImageUnavailable('save');
      await downloadDeckImage(source, name);
      return null;
    }
    if (prepare) {
      const tab = window.open('', '_blank');
      try {
        if (!(await prepare())) throw new DeckImageUnavailable('save');
        const href = URL.createObjectURL(await fetchFreshImage(source));
        if (tab) tab.location.href = href;
        else window.open(href, '_blank');
        setTimeout(() => URL.revokeObjectURL(href), 60_000);
      } catch (err) {
        tab?.close();
        throw err;
      }
      return null;
    }
    await openDeckImage(source);
    return null;
  } catch (err) {
    if (action === 'copy' && !(err instanceof DeckImageUnavailable)) {
      return $localize`:@@deck.image.copyFailed:Copie de l’image impossible dans ce navigateur. Enregistrez-la plutôt.`;
    }
    return $localize`:@@deck.image.unavailable:Image du deck indisponible pour le moment. Réessayez plus tard.`;
  }
}
