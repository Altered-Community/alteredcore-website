import { copyDeckImage, DeckImageUnavailable, downloadDeckImage, openDeckImage, type DeckImageSource } from '../shared/domain/deck-image';

/** « Copier en image » (deck page) and its menu: copy to the clipboard, save, open in a new tab. */
export type DeckImageAction = 'copy' | 'save' | 'open';

/** Shown while the image is drawn (the mobile sheet's toast; the desktop button's label). */
export function deckImageBusyMessage(): string {
  return $localize`:@@deck.image.busy:Génération de l’image…`;
}

/**
 * Runs `action` on the deck's image; resolves with the toast's message, `null` when the browser shows the outcome
 * (download, new tab). Call it during the click: the clipboard and the new tab need the click's permission.
 * When `prepare` is given (e.g. flushing a dirty server deck via `saveNow()`), `'copy'` chains it inside the
 * `ClipboardItem` promise and `'open'` opens the tab synchronously to preserve Safari/popup user-gesture tokens.
 * Delegates all fetching, MIME validation, CSRF scoping, `opener` isolation, and canvas decoding to `deck-image.ts`.
 */
export async function runDeckImageAction(
  action: DeckImageAction,
  source: DeckImageSource,
  name: string,
  prepare?: () => Promise<boolean>,
): Promise<string | null> {
  try {
    if (action === 'copy') {
      await copyDeckImage(source, prepare);
      return $localize`:@@deck.image.copied:Image copiée dans le presse-papiers.`;
    }
    if (action === 'save') {
      if (prepare && !(await prepare())) throw new DeckImageUnavailable('save');
      await downloadDeckImage(source, name);
      return null;
    }
    await openDeckImage(source, prepare);
    return null;
  } catch (err) {
    if (action === 'copy' && !(err instanceof DeckImageUnavailable)) {
      return $localize`:@@deck.image.copyFailed:Copie de l’image impossible dans ce navigateur. Enregistrez-la plutôt.`;
    }
    return $localize`:@@deck.image.unavailable:Image du deck indisponible pour le moment. Réessayez plus tard.`;
  }
}
