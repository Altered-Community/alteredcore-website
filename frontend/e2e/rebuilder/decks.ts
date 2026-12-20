// Decks of the signed-in account for the Re:Builder e2e tests and tests/e2e/loading-timeline.ts (Node runs this file
// with type stripping: type-only imports, explicit extensions).
import type { Page } from '@playwright/test';

/** Creates a deck of the signed-in account through the site's relay, from an SPA page (9 cards: not legal, the API says
 * why), plus `extra` references, `copies` of each. */
export async function createServerDeck(
  page: Page,
  name: string,
  extra: string[] = [],
  copies = 1,
  format = 'standard',
): Promise<string> {
  return page.evaluate(async ([deckName, more, n, deckFormat]) => {
    let csrf = '';
    let decksBase = '/api/v1/services/decks';
    try {
      const raw = document.getElementById('ac-bootstrap')?.textContent ?? '';
      const boot = JSON.parse(raw) as { csrf?: string; services?: { decks?: string } };
      csrf = boot.csrf ?? '';
      if (boot.services?.decks) decksBase = boot.services.decks;
    } catch {
      // Fallback to bootstrap endpoint below.
    }
    if (!csrf) {
      const b = (await (await fetch('/api/v1/site/bootstrap', { credentials: 'same-origin' })).json()) as { csrf?: string; services?: { decks?: string } };
      csrf = b.csrf ?? '';
      if (b.services?.decks) decksBase = b.services.decks;
    }
    const res = await fetch(`${decksBase}/api/decks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf },
      body: JSON.stringify({
        name: deckName,
        description: 'Première ligne\nDeuxième ligne',
        format: deckFormat,
        isPublic: false,
        deckCards: [
          { cardReference: 'ALT_CORE_B_AX_01_C', quantity: 1 },
          { cardReference: 'ALT_CORE_B_AX_08_C', quantity: 3 },
          { cardReference: 'ALT_CORE_B_AX_09_C', quantity: 3 },
          { cardReference: 'ALT_CORE_B_AX_10_C', quantity: 3 },
          ...more.map((cardReference) => ({ cardReference, quantity: n })),
        ],
      }),
    });
    if (res.status !== 201) throw new Error(`deck creation: HTTP ${res.status}`);
    return ((await res.json()) as { id: string }).id;
  }, [name, extra, copies, format] as const);
}
