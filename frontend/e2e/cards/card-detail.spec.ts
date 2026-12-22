import { expect, test } from '../../../tests/e2e/fixtures';
import { CORS_HEADERS, MOCK_CARDS, setupCardsMocks } from './mocks';

test.describe('Card detail (/pages/card) · unified cards & uniques', () => {
  test('renders non-Unique detail with stats, legality verdicts, and Prints/Deck tabs vs Unique detail with decorative card, links, and Copy Image', { tag: '@mobile' }, async ({ page, compact }) => {
    await setupCardsMocks(page);

    // Non-Unique Common Character
    await page.goto(`/pages/card?ref=${MOCK_CARDS.commonChar.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Élémentaire de Kélon' })).toBeVisible();
    await expect(page.locator('.card-detail-media ac-card-art')).toBeVisible();

    // Language switcher (5 locales) stays inside the media column and never overlaps the right detail panel.
    const langs = page.locator('.card-detail-langs');
    await expect(langs.locator('button')).toHaveCount(5);
    const langsBox = await langs.boundingBox();
    const mediaBox = await page.locator('.card-detail-media').boundingBox();
    const mainBox = await page.locator('.card-detail-main').boundingBox();
    const lastLangBox = await langs.locator('button').last().boundingBox();
    expect(langsBox).not.toBeNull();
    expect(mediaBox).not.toBeNull();
    expect(mainBox).not.toBeNull();
    expect(lastLangBox).not.toBeNull();
    expect(langsBox!.x + langsBox!.width).toBeLessThanOrEqual(mediaBox!.x + mediaBox!.width + 1);
    expect(lastLangBox!.x + lastLangBox!.width).toBeLessThanOrEqual(langsBox!.x + langsBox!.width + 1);
    if (!compact) {
      expect(langsBox!.x + langsBox!.width).toBeLessThanOrEqual(mainBox!.x);
      expect(lastLangBox!.x + lastLangBox!.width).toBeLessThanOrEqual(mainBox!.x);
    } else {
      const vw = page.viewportSize()?.width ?? 390;
      expect(langsBox!.x).toBeGreaterThanOrEqual(0);
      expect(langsBox!.x + langsBox!.width).toBeLessThanOrEqual(vw);
    }
    await expect(page.locator('.card-stats-row [title="Main"]')).toContainText('2');
    await expect(page.locator('.card-stats-row [title="Réserve"]')).toContainText('2');
    await expect(page.locator('.card-info-dl')).toContainText('Autorisée en');
    await expect(page.getByRole('tab', { name: /Éditions/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Deck/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copier l’image' })).toBeVisible();

    // Unique Character
    await page.goto(`/pages/card?ref=${MOCK_CARDS.uniqueChar.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Élémentaire de Kélon' })).toBeVisible();
    await expect(page.locator('.card-detail-art-btn ac-unique-card')).toHaveAttribute('aria-hidden', 'true');
    await expect(page.getByRole('tab', { name: /Éditions/ })).toHaveCount(0);
    await expect(page.getByRole('tab', { name: /Deck/ })).toBeVisible();
    await expect(page.locator('.card-info-dl')).toContainText(MOCK_CARDS.uniqueChar.collectorNumber);
    await expect(page.getByRole('button', { name: 'Copier l’image' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Voir la carte de base' })).toHaveAttribute(
      'href',
      /\/pages\/card\?ref=ALT_CORE_B_AX_04_C&card_lang=fr/,
    );
    await expect(page.getByRole('link', { name: /Autres Uniques de Élémentaire de Kélon/ })).toHaveAttribute(
      'href',
      /\/pages\/cards\?/,
    );
  });

  test('renders 3-landmark Heroes from explicit permanent field (BR_105) and regex fallback (AX_130) with legality verdicts and no cost badges', async ({ page }) => {
    await setupCardsMocks(page);

    // Gretel & Rust (BR_105): explicit permanent=3, reserve=2
    await page.goto(`/pages/card?ref=${MOCK_CARDS.heroGretel.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Gretel & Rust' })).toBeVisible();
    await expect(page.locator('.card-stats-row')).toContainText('Réserve 2');
    await expect(page.locator('.card-stats-row')).toContainText('Repères 3');
    await expect(page.locator('.card-stats-row [title="Main"]')).toHaveCount(0);
    await expect(page.locator('.card-stats-row [title="Réserve"]')).toHaveCount(0);
    await expect(page.locator('.card-info-dl')).toContainText('Autorisée en');
    await expect(page.getByRole('tab', { name: /Deck/ })).toHaveCount(0);

    // Axiom 3-landmark Hero (AX_130): omits permanent/reserve, uses THREE_LANDMARK_HERO_RE fallback
    await page.goto(`/pages/card?ref=${MOCK_CARDS.heroAxiomFallback.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Héros Repères Axiom' })).toBeVisible();
    await expect(page.locator('.card-stats-row')).toContainText('Réserve 2');
    await expect(page.locator('.card-stats-row')).toContainText('Repères 3');
    await expect(page.locator('.card-info-dl')).toContainText('Autorisée en');
  });

  test('shows positive Reserve cost on FUGUE Signature Token while hiding costs & format verdicts on vanilla Token and FOILER', { tag: '@mobile' }, async ({ page }) => {
    await setupCardsMocks(page);

    // FUGUE Signature Token (MAIN_COST = null, RECALL_COST = 2): Reserve badge shown, Hand cost & format verdicts hidden
    await page.goto(`/pages/card?ref=${MOCK_CARDS.signatureToken.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Jeton Signature Axiom' })).toBeVisible();
    await expect(page.locator('.card-stats-row [title="Main"]')).toHaveCount(0);
    const reserveBadge = page.locator('.card-stats-row [title="Réserve"]');
    await expect(reserveBadge).toBeVisible();
    await expect(reserveBadge).toHaveAttribute('aria-label', 'Réserve 2');
    await expect(reserveBadge).toContainText('2');
    await expect(page.locator('.card-info-dl')).not.toContainText('Autorisée en');
    await expect(page.getByRole('tab', { name: /Deck/ })).toHaveCount(0);

    // Vanilla Token: neither Hand nor Reserve cost shown, no format verdicts
    await page.goto(`/pages/card?ref=${MOCK_CARDS.vanillaToken.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Recrue Ordis' })).toBeVisible();
    await expect(page.locator('.card-stats-row [title="Main"]')).toHaveCount(0);
    await expect(page.locator('.card-stats-row [title="Réserve"]')).toHaveCount(0);
    await expect(page.locator('.card-info-dl')).not.toContainText('Autorisée en');

    // FOILER: 0/0 costs hidden, format verdicts hidden, and type badge rendered as plain <span> (no broken search link)
    await page.goto(`/pages/card?ref=${MOCK_CARDS.foilerCard.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Foiler' })).toBeVisible();
    await expect(page.locator('.card-stats-row [title="Main"]')).toHaveCount(0);
    await expect(page.locator('.card-stats-row [title="Réserve"]')).toHaveCount(0);
    await expect(page.locator('.card-info-dl')).not.toContainText('Autorisée en');
    await expect(page.locator('.card-detail-badges a[href*="FOILER"]')).toHaveCount(0);
    await expect(page.locator('.card-detail-badges')).toContainText('Foiler');
  });

  test('gates Unique search CTA to non-Exalted Characters and searches Uniques with COREKS when clicked', async ({ page }) => {
    const rec = await setupCardsMocks(page);

    // Spell: Unique search CTA hidden on Prints tab
    await page.goto(`/pages/card?ref=${MOCK_CARDS.spellCard.reference}&card_lang=fr&lang=fr`);
    await page.getByRole('tab', { name: /Éditions/ }).click();
    await expect(page.getByRole('link', { name: /Chercher des variantes Uniques/ })).toHaveCount(0);

    // Exalted Character: Unique search CTA hidden on Prints tab
    await page.goto(`/pages/card?ref=${MOCK_CARDS.exaltedChar.reference}&card_lang=fr&lang=fr`);
    await page.getByRole('tab', { name: /Éditions/ }).click();
    await expect(page.getByRole('link', { name: /Chercher des variantes Uniques/ })).toHaveCount(0);

    // Common Character: Unique search CTA visible and routes to /pages/cards with UNIQUE + COREKS
    await page.goto(`/pages/card?ref=${MOCK_CARDS.commonChar.reference}&card_lang=fr&lang=fr`);
    await page.getByRole('tab', { name: /Éditions/ }).click();
    const cta = page.getByRole('link', { name: /Chercher des variantes Uniques de Élémentaire de Kélon/ });
    await expect(cta).toBeVisible();
    await cta.click();

    await expect(page).toHaveURL(/\/pages\/cards\?/);
    await expect.poll(() => new URL(page.url()).searchParams.getAll('rarity[]')).toEqual(['UNIQUE']);
    await expect.poll(() => {
      const hit = rec.v2Searches.find((sp) => sp.getAll('rarity[]').includes('UNIQUE') && sp.get('q') === 'Élémentaire de Kélon');
      return hit?.getAll('set[]') ?? [];
    }).toContain('COREKS');
  });

  test('navigates Unique base-card & other-Uniques links and copies PNG via Copier l’image', async ({ page }) => {
    await page.addInitScript(() => {
      const captured: { type: string; size: number }[] = [];
      (window as unknown as { __copiedBlobs: { type: string; size: number }[] }).__copiedBlobs = captured;
      class FakeClipboardItem {
        readonly types: readonly string[];
        private readonly items: Record<string, Blob>;
        constructor(items: Record<string, Blob>) {
          this.items = items;
          this.types = Object.keys(items);
        }
        async getType(type: string): Promise<Blob> {
          return this.items[type];
        }
      }
      Object.defineProperty(window, 'ClipboardItem', { value: FakeClipboardItem, configurable: true });
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          write: async (entries: FakeClipboardItem[]) => {
            for (const entry of entries) {
              for (const type of entry.types) {
                const blob = await entry.getType(type);
                captured.push({ type: blob.type || type, size: blob.size });
              }
            }
          },
        },
      });
    });

    await setupCardsMocks(page);
    await page.goto(`/pages/card?ref=${MOCK_CARDS.uniqueChar.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Élémentaire de Kélon' })).toBeVisible();

    // Explicit Copy Image button exports PNG blob to clipboard and announces success toast.
    await page.getByRole('button', { name: 'Copier l’image' }).click();
    await expect(page.locator('ac-toast')).toContainText('Image copiée !');
    const blobs = await page.evaluate(
      () => (window as unknown as { __copiedBlobs: { type: string; size: number }[] }).__copiedBlobs,
    );
    expect(blobs.length).toBe(1);
    expect(blobs[0].type).toBe('image/png');
    expect(blobs[0].size).toBeGreaterThan(0);

    // "Voir la carte de base" navigates to the base Common print.
    await page.getByRole('link', { name: 'Voir la carte de base' }).click();
    await expect(page).toHaveURL(/\/pages\/card\?ref=ALT_CORE_B_AX_04_C&card_lang=fr/);
    await expect(page.locator('.card-detail-media ac-card-art')).toBeVisible();

    // Go back to Unique and follow "Autres Uniques de …" to /pages/cards?rarity[]=UNIQUE.
    await page.goBack();
    await expect(page).toHaveURL(/\/pages\/card\?ref=ALT_CORE_B_AX_04_U_42/);
    await page.getByRole('link', { name: /Autres Uniques de Élémentaire de Kélon/ }).click();
    await expect(page).toHaveURL(/\/pages\/cards\?/);
    await expect.poll(() => new URL(page.url()).searchParams.getAll('rarity[]')).toEqual(['UNIQUE']);
  });

  test('switches non-Unique card detail to live rendered card when toggling reminders (Imprimé / Débutant / Expert)', async ({ page }) => {
    await setupCardsMocks(page);
    await page.route('**/api/cards/reference/**', async (route) => {
      const url = new URL(route.request().url());
      const reminders = url.searchParams.get('reminders');
      if (reminders === 'beginner' || reminders === 'expert') {
        const text = reminders === 'beginner' ? '{J} Piochez une carte. (Rappel débutant)' : '{J} Piochez une carte.';
        await route.fulfill({
          status: 200,
          headers: CORS_HEADERS,
          json: {
            ...MOCK_CARDS.commonChar,
            mainEffect: { fr_FR: text, en_US: text, fr: text, en: text },
          },
        });
        return;
      }
      await route.fallback();
    });

    await page.goto(`/pages/card?ref=${MOCK_CARDS.commonChar.reference}&card_lang=fr&lang=fr`);
    await expect(page.getByRole('heading', { level: 1, name: 'Élémentaire de Kélon' })).toBeVisible();
    await expect(page.locator('.card-detail-media ac-card-art')).toBeVisible();

    const remindersGroup = page.locator('.card-detail-reminders');
    await expect(remindersGroup).toBeVisible();
    await remindersGroup.getByRole('button', { name: 'Débutant' }).click();
    await expect(page.locator('.card-detail-media ac-rendered-card .ac-card-face')).toBeVisible();
    await expect(page.locator('.card-detail-media ac-rendered-card .ac-card-effects')).toContainText('Rappel débutant');

    await remindersGroup.getByRole('button', { name: 'Expert' }).click();
    await expect(page.locator('.card-detail-media ac-rendered-card .ac-card-face')).toBeVisible();
    await expect(page.locator('.card-detail-media ac-rendered-card .ac-card-effects')).not.toContainText('Rappel débutant');

    await remindersGroup.getByRole('button', { name: 'Imprimé' }).click();
    await expect(page.locator('.card-detail-media ac-card-art')).toBeVisible();
  });

  test('highlights Rare-vs-Common stat divergences in gold on live render and detail panel', async ({ page }) => {
    await setupCardsMocks(page);

    await page.goto(`/pages/card?ref=${MOCK_CARDS.rareOofChar.reference}&card_lang=fr&lang=fr&reminders=expert`);
    await expect(page.getByRole('heading', { level: 1, name: 'Élémentaire de Kélon' })).toBeVisible();

    const liveCard = page.locator('.card-detail-media ac-rendered-card');
    await expect(liveCard.locator('.ac-card-cost--main')).toHaveClass(/is-rare-diff/);
    await expect(liveCard.locator('.ac-card-cost--recall')).not.toHaveClass(/is-rare-diff/);
    await expect(liveCard.locator('.ac-card-biome-row--f')).toHaveClass(/is-rare-diff/);
    await expect(liveCard.locator('.ac-card-biome-row--m')).not.toHaveClass(/is-rare-diff/);

    await expect(page.locator('.card-stats-row [title="Main"]')).toHaveClass(/card-stat-gold/);
    await expect(page.locator('.card-stats-row [title="Réserve"]')).not.toHaveClass(/card-stat-gold/);
  });
});
