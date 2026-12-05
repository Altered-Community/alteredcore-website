/**
 * « Partager » on a guest deck, then « Se connecter »: the site's login reloads the page, so the editor remembers in
 * `sessionStorage` (this tab) which guest deck to move to the account and share once the user is back, signed in.
 */
export const SHARE_AFTER_SIGN_IN_KEY = 'arb.share-after-sign-in';
/** A sign-in abandoned for longer than this does not share the deck at the next one. */
export const SHARE_AFTER_SIGN_IN_TTL_MS = 30 * 60 * 1000;

export function rememberShareAfterSignIn(deckId: string, now = Date.now()): void {
  try {
    sessionStorage.setItem(SHARE_AFTER_SIGN_IN_KEY, JSON.stringify({ deckId, at: now }));
  } catch {
    // Storage blocked: the user shares again after signing in.
  }
}

/** `true` when `deckId` was waiting to be shared (the entry is removed either way, once read). */
export function takeShareAfterSignIn(deckId: string, now = Date.now()): boolean {
  try {
    const raw = sessionStorage.getItem(SHARE_AFTER_SIGN_IN_KEY);
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      sessionStorage.removeItem(SHARE_AFTER_SIGN_IN_KEY);
      return false;
    }
    const entry = parsed as { deckId?: unknown; at?: unknown };
    if (typeof entry.deckId !== 'string' || typeof entry.at !== 'number') {
      sessionStorage.removeItem(SHARE_AFTER_SIGN_IN_KEY);
      return false;
    }
    if (entry.deckId !== deckId) return false;
    sessionStorage.removeItem(SHARE_AFTER_SIGN_IN_KEY);
    return now - entry.at <= SHARE_AFTER_SIGN_IN_TTL_MS;
  } catch {
    try {
      sessionStorage.removeItem(SHARE_AFTER_SIGN_IN_KEY);
    } catch {
      // Storage blocked.
    }
    return false;
  }
}
