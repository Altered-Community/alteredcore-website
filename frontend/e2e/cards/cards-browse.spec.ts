import type { Locator } from '@playwright/test';
import { expect, test, type Page } from '../../../tests/e2e/fixtures';
import { MOCK_CARDS, setupCardsMocks } from './mocks';

/** Opens the filters panel (desktop aside is open by default; compact opens the sheet and expands advanced filters). */
async function filtersScope(page: Page, compact: boolean): Promise<Locator> {
  if (!compact) return page.locator('aside#search-filters');
  await page.locator('button.filters-btn').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const advanced = dialog.getByRole('button', { name: 'Recherche avancée' });
  if ((await advanced.count()) > 0 && (await advanced.getAttribute('aria-expanded')) === 'false') {
    await advanced.click();
  }
  return dialog;
}

/** Switches browse results between grid and list layouts on desktop and mobile. */
async function switchToList(page: Page, compact: boolean): Promise<void> {
  if (compact) {
    await page.getByRole('button', { name: 'Afficher en liste' }).click();
  } else {
    await page.getByRole('button', { name: 'Liste', exact: true }).click();
  }
  await expect(page.locator('app-search-results ac-deck-row').first()).toBeVisible();
}

test.describe('Cards browser (/pages/cards) · unified cards & uniques', () => {
  test('renders C+R+E+U, Heroes, and Tokens in one unified grid and resolves exact Hero ref lookup', { tag: '@mobile' }, async ({ page, compact }) => {
    const rec = await setupCardsMocks(page);
    await page.goto('/pages/cards?lang=fr');

    const tiles = page.locator('app-search-results ac-card-tile');
    // Default browse shows C/R/E across default sets (excl. FUGUE/COREKS) including Heroes and Tokens (V-H1).
    await expect(tiles).toHaveCount(6);
    await expect(tiles.filter({ has: page.getByRole('button', { name: /Gretel & Rust/ }) })).toHaveCount(1);
    await expect(tiles.filter({ has: page.getByRole('button', { name: /Recrue Ordis/ }) })).toHaveCount(1);

    // Enable Unique rarity from the filters panel so C+R+E+U render together in one unified grid.
    const scope = await filtersScope(page, compact);
    await scope.getByRole('button', { name: 'Unique' }).click();
    if (compact) {
      await scope.getByRole('button', { name: 'Rechercher' }).click();
    }

    await expect(tiles).toHaveCount(8);
    // Toggling Unique also adds COREKS (V-H8), surfacing both CORE and COREKS Uniques alongside C/R/E/HERO/TOKEN.
    await expect(page.locator('app-search-results ac-card-tile ac-unique-card')).toHaveCount(2);
    await expect(page.locator('app-search-results ac-card-tile:not(:has(ac-unique-card))')).toHaveCount(6);

    // Exact non-Unique Hero reference lookup hits CardApi /api/cards/reference/{ref} (authoritative, PR #218) without being dropped as non-deckable.
    const searchInput = compact
      ? page.locator('.search-head').getByRole('textbox', { name: 'Rechercher par nom' })
      : page.locator('aside#search-filters').getByRole('textbox', { name: 'Rechercher par nom' });
    await searchInput.fill(MOCK_CARDS.heroGretel.reference);

    await expect.poll(() => rec.cardApiLookups).toContain(MOCK_CARDS.heroGretel.reference);
    await expect(tiles).toHaveCount(1);
    await expect(tiles.first().getByRole('button', { name: /Gretel & Rust/ })).toBeVisible();
  });

  test('maps legacy ?tab=unique to UNIQUE rarity including COREKS set', async ({ page }) => {
    const rec = await setupCardsMocks(page);
    await page.goto('/pages/cards?lang=fr&tab=unique');

    await expect(page.locator('app-search-results ac-card-tile ac-unique-card')).toHaveCount(2);
    await expect(page.locator('app-search-results ac-card-tile:not(:has(ac-unique-card))')).toHaveCount(0);

    // URL normalizes off legacy ?tab=unique onto rarity[]=UNIQUE.
    await expect.poll(() => {
      const sp = new URL(page.url()).searchParams;
      return { tab: sp.get('tab'), rarities: sp.getAll('rarity[]') };
    }).toEqual({ tab: null, rarities: ['UNIQUE'] });

    // Outgoing unified search includes UNIQUE and COREKS (so Kickstarter Uniques like uniqueOofChar match).
    const uniqueReq = rec.v2Searches.find((sp) => sp.getAll('rarity[]').includes('UNIQUE'));
    expect(uniqueReq).toBeDefined();
    expect(uniqueReq!.getAll('set[]')).toContain('COREKS');
  });

  test('applies costRelation from UI, syncs URL, and restores it on direct reload', { tag: '@mobile' }, async ({ page, compact }) => {
    const rec = await setupCardsMocks(page);
    await page.goto('/pages/cards?lang=fr');
    await expect(page.locator('app-search-results ac-card-tile')).toHaveCount(6);

    const scope = await filtersScope(page, compact);
    await scope.getByRole('combobox', { name: /^Gestion des coûts/ }).click();
    await page.getByRole('option', { name: 'Main > Réserve' }).click();
    if (compact) {
      await scope.getByRole('button', { name: 'Rechercher' }).click();
    }

    await expect.poll(() => new URL(page.url()).searchParams.get('costRelation')).toBe('main_gt');
    await expect.poll(() => rec.v2Searches.at(-1)?.get('costRelation')).toBe('mainHigher');
    // Only default-set non-uniques with mainCost > recallCost remain: rareOofChar (3/2), exaltedChar (4/3).
    await expect(page.locator('app-search-results ac-card-tile')).toHaveCount(2);

    // Reload directly with ?costRelation=recall_gt and verify combobox + API param restore cleanly.
    await page.goto('/pages/cards?lang=fr&costRelation=recall_gt');
    await expect.poll(() => rec.v2Searches.at(-1)?.get('costRelation')).toBe('recallHigher');
    // spellCard (2/3) matches recallCost > mainCost.
    await expect(page.locator('app-search-results ac-card-tile')).toHaveCount(1);
    const restoredScope = await filtersScope(page, compact);
    await expect(restoredScope.getByRole('combobox', { name: /^Gestion des coûts/ })).toContainText('Réserve > Main');
  });

  test('hides and ignores isErrated on account tabs while keeping it active on Toutes les cartes (Decision 3A)', async ({ page, compact }) => {
    const rec = await setupCardsMocks(page, { signedIn: true });
    await page.goto('/pages/cards?lang=fr&isErrated=true');

    await expect.poll(() => rec.v2Searches.at(-1)?.get('isErrated')).toBe('true');
    await expect(page.locator('app-search-results ac-card-tile')).toHaveCount(1);
    const allScope = await filtersScope(page, compact);
    await expect(allScope.getByRole('button', { name: 'Erratum' })).toHaveAttribute('aria-pressed', 'true');
    if (compact) {
      await page.keyboard.press('Escape');
      await expect(allScope).toBeHidden();
    }

    // Switch to Collection physique: Erratum chip disappears and collection-search omits isErrated.
    await page.getByRole('tab', { name: /Collection/ }).click();
    await expect.poll(() => rec.accountSearches.some((r) => r.endpoint === 'collection-search')).toBe(true);
    const collReq = rec.accountSearches.find((r) => r.endpoint === 'collection-search')!;
    expect(collReq.params.get('isErrated')).toBeNull();
    const collScope = await filtersScope(page, compact);
    await expect(collScope.getByRole('button', { name: 'Erratum' })).toHaveCount(0);
    if (compact) {
      await page.keyboard.press('Escape');
      await expect(collScope).toBeHidden();
    }

    // Direct navigation to ?source=owned&isErrated=true also strips isErrated from UI and ownership-search.
    await page.goto('/pages/cards?lang=fr&source=owned&isErrated=true');
    await expect.poll(() => rec.accountSearches.some((r) => r.endpoint === 'ownership-search')).toBe(true);
    const ownedReq = rec.accountSearches.find((r) => r.endpoint === 'ownership-search')!;
    expect(ownedReq.params.get('isErrated')).toBeNull();
    const ownedScope = await filtersScope(page, compact);
    await expect(ownedScope.getByRole('button', { name: 'Erratum' })).toHaveCount(0);
  });

  test('renders rich metadata in unified List mode (faction, OOF, serial, powers, Unique preview) and opens zoom', { tag: '@mobile' }, async ({ page, compact }) => {
    await setupCardsMocks(page);
    await page.goto(
      '/pages/cards?lang=fr&rarity[]=COMMON&rarity[]=RARE&rarity[]=EXALTED&rarity[]=UNIQUE&set[]=CORE&set[]=COREKS&set[]=DUSTER&set[]=EOLE',
    );
    await expect(page.locator('app-search-results ac-card-tile')).toHaveCount(8);

    await switchToList(page, compact);
    const rows = page.locator('app-search-results ac-deck-row');
    await expect(rows).toHaveCount(8);

    // Unique row displays faction icon, serial/collector tag, biome powers, costs, and 2-line main+echo effect preview.
    const uniqueRow = rows.filter({ hasText: 'BTG-004-U-42' });
    await expect(uniqueRow).toHaveCount(1);
    await expect(uniqueRow.locator('img.faction')).toBeVisible();
    await expect(uniqueRow.locator('.powers .pow')).toHaveCount(3);
    await expect(uniqueRow.locator('.costs .c.main')).toHaveText('3');
    await expect(uniqueRow.locator('.costs .c.res')).toHaveText('2');
    await expect(uniqueRow.locator('.effect-preview')).toContainText('Piochez deux cartes uniques.');
    await expect(uniqueRow.locator('.effect-preview')).toContainText('Gagnez 1 boost en réserve.');

    // Out-of-faction Unique displays the HF / Hors-faction badge.
    const oofUniqueRow = rows.filter({ hasText: 'Élémentaire Transfuge' });
    await expect(oofUniqueRow.locator('.oof')).toHaveText('HF');
    await expect(oofUniqueRow.locator('.oof')).toHaveAttribute('title', 'Hors-faction');

    // Clicking the Unique row name opens CardZoomOverlay with explicit Copy Image button.
    await uniqueRow.locator('button.name-btn').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('ac-unique-card')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Copier l’image' })).toBeVisible();
  });

  test('preserves /pages/cards state and avoids re-fetching when navigating to /pages/card and pressing Back (FV-3)', async ({ page, compact }) => {
    const rec = await setupCardsMocks(page);
    await page.goto('/pages/cards?lang=fr');
    await expect(page.locator('app-search-results ac-card-tile')).toHaveCount(6);

    // Switch to List mode so route reuse can be verified both via UI state and zero extra fetches.
    await switchToList(page, compact);
    const searchesBeforeNav = rec.v2Searches.length;

    // Open zoom from a row, then follow "Accéder au détail" to /pages/card.
    await page.locator('app-search-results ac-deck-row button.name-btn').first().click();
    const zoom = page.getByRole('dialog');
    await expect(zoom).toBeVisible();
    await zoom.getByRole('link', { name: 'Accéder au détail' }).click();

    await expect(page).toHaveURL(/\/pages\/card\?ref=ALT_CORE_B_AX_04_C/);
    await expect(page.getByRole('heading', { level: 1, name: 'Élémentaire de Kélon' })).toBeVisible();

    // Navigate Back: DecksListReuseStrategy reattaches /pages/cards immediately in List mode without re-fetching.
    await page.goBack();
    await expect(page).toHaveURL(/\/pages\/cards/);
    await expect(page.locator('app-search-results ac-deck-row')).toHaveCount(6);
    expect(rec.v2Searches.length).toBe(searchesBeforeNav);
  });

  test('header card search opens /pages/cards?q= from another page and updates query in-place', { tag: '@mobile' }, async ({ page, compact }) => {
    await setupCardsMocks(page);
    await page.goto('/?lang=fr');

    const headerSearchInput = async (): Promise<Locator> => {
      if (compact) {
        await expect(page.locator('header form.az-search')).toBeHidden();
        await page.locator('.az-burger').click();
        const mobileMenu = page.locator('#ac-mobile-menu');
        await expect(mobileMenu).toBeVisible();
        return mobileMenu.locator('form.az-mm-search input[name="q"]');
      }
      return page.locator('header form.az-search input[name="q"]');
    };

    const firstInput = await headerSearchInput();
    await firstInput.fill('Kélon');
    await firstInput.press('Enter');

    await expect(page).toHaveURL(/\/pages\/cards\?.*q=K%C3%A9lon/);
    if (compact) {
      await expect(page.locator('#ac-mobile-menu')).toBeHidden();
    }
    const tiles = page.locator('app-search-results ac-card-tile');
    await expect(tiles).toHaveCount(2);
    await expect(tiles.first().getByRole('button', { name: /Élémentaire de Kélon/ })).toBeVisible();

    const secondInput = await headerSearchInput();
    await secondInput.fill('Gretel');
    await secondInput.press('Enter');

    await expect(page).toHaveURL(/\/pages\/cards\?.*q=Gretel/);
    if (compact) {
      await expect(page.locator('#ac-mobile-menu')).toBeHidden();
    }
    await expect(tiles).toHaveCount(1);
    await expect(tiles.first().getByRole('button', { name: /Gretel & Rust/ })).toBeVisible();

    const thirdInput = await headerSearchInput();
    await thirdInput.fill('   ');
    await thirdInput.press('Enter');

    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBeNull();
    await expect(page).toHaveURL(/\/pages\/cards/);
    if (compact) {
      await expect(page.locator('#ac-mobile-menu')).toBeHidden();
    }
    await expect(tiles).toHaveCount(6);
  });
});
