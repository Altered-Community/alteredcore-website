<?php

// deckImageGuestDeck() turns the guest deck Re:Builder sends (kept in the browser) into a deck of the decks API
// for the image: names resolved in the language, card references checked (they go in the CDN's URLs), sizes capped.

require_once __DIR__ . '/../includes/deck-preview/image.php';

$deck = deckImageGuestDeck([
    'name'   => '  Mon deck  ',
    'format' => 'standard',
    'hero'   => ['reference' => 'ALT_CORE_B_AX_01_C', 'name' => ['fr' => 'Sierra', 'en' => 'Sierra EN'], 'hasCommunityImages' => true, 'imageVersion' => 3],
    'cards'  => [
        ['cardReference' => 'ALT_CORE_B_AX_04_C', 'quantity' => 3, 'name' => ['fr' => 'Carte', 'en' => 'Card'], 'cardTypeReference' => 'CHARACTER', 'mainCost' => 2, 'forestPower' => '1', 'hasCommunityImages' => true, 'imageVersion' => 2],
        ['cardReference' => 'ALT_CORE_B_AX_05_U_42', 'quantity' => 1, 'name' => 'Unique'],
        ['cardReference' => '../../etc/passwd', 'quantity' => 1],
        ['cardReference' => 'ALT_CORE_B_AX_06_C', 'quantity' => 0],
    ],
], 'fr');

assertSame('Mon deck', $deck['name'], 'guest deck: name trimmed');
assertSame('standard', $deck['format'], 'guest deck: known format kept');
assertSame(['reference' => 'ALT_CORE_B_AX_01_C', 'name' => 'Sierra', 'hasCommunityImages' => true, 'imageVersion' => 3], $deck['stats']['hero'], 'guest deck: hero preserves community image metadata');
assertSame(2, count($deck['cards']), 'guest deck: invalid reference and empty line left out');
assertSame('Carte', $deck['cards'][0]['name'], 'guest deck: card name in the language');
assertSame(1, $deck['cards'][0]['forestPower'], 'guest deck: numeric string power as int');
assertSame(true, $deck['cards'][0]['hasCommunityImages'], 'guest deck: card preserves hasCommunityImages');
assertSame(2, $deck['cards'][0]['imageVersion'], 'guest deck: card preserves imageVersion');

// Hero banner URL: community & FAN alt-art/promo keep exact _A_/_P_ segment + ?v={N}; official Equinox normalizes via cacHeroPortraitRef
$commBase = defined('COMMUNITY_CDN_URL') && trim((string)COMMUNITY_CDN_URL) !== ''
    ? rtrim((string)COMMUNITY_CDN_URL, '/')
    : rtrim(CDN_URL, '/');
assertSame(
    $commBase . '/community/cards/hero/ALT_CORE_A_AX_01_C_1.webp?v=3',
    deckImageHeroBannerUrl('ALT_CORE_A_AX_01_C', true, 3),
    'hero banner: community alt-art hero keeps _A_ segment and appends ?v=3'
);
assertSame(
    $commBase . '/community/cards/hero/FAN_S1_P_AX_01_C_1.webp?v=2',
    deckImageHeroBannerUrl('FAN_S1_P_AX_01_C', false, 2),
    'hero banner: FAN promo hero keeps _P_ segment and appends ?v=2'
);
assertSame(
    $commBase . '/community/cards/hero/ALT_DUSTERCB_A_AX_01_C_42_1.webp?v=1',
    deckImageHeroBannerUrl('ALT_DUSTERCB_A_AX_01_C_42', true, 1),
    'hero banner: community DUSTERCB 7-segment hero preserves exact ref matching CardApi CommunityMediaPaths.HeroPath'
);
assertSame(
    rtrim(CDN_URL, '/') . '/cards/hero/ALT_CORE_B_AX_01_C_1.webp',
    deckImageHeroBannerUrl('ALT_CORE_P_AX_01_C', false, 0),
    'hero banner: official Equinox promo hero normalizes via cacHeroPortraitRef'
);

// I5: hero community metadata is NOT clobbered when the hero also appears in $deck['cards'] without metadata,
// and reference keys are normalized with strtoupper(trim($ref)).
$collected = deckImageCollectCardMeta([
    'stats' => [
        'hero' => [
            'reference'          => ' alt_core_b_ax_01_c ',
            'hasCommunityImages' => true,
            'imageVersion'       => 5,
        ],
    ],
    'cards' => [
        ['cardReference' => 'ALT_CORE_B_AX_01_C', 'cardTypeReference' => 'HERO', 'quantity' => 1],
        ['cardReference' => '  alt_alize_b_ly_39_c  ', 'hasCommunityImages' => true, 'imageVersion' => 4],
        ['cardReference' => 'ALT_ALIZE_B_LY_39_C', 'quantity' => 2],
    ],
]);
assertSame(
    ['hasCommunityImages' => true, 'imageVersion' => 5],
    $collected['cardMeta']['ALT_CORE_B_AX_01_C'] ?? null,
    'deck meta: hero line repeated in cards without metadata does not clobber hero community metadata'
);
assertSame(true, $collected['explicitMetaRefs']['ALT_CORE_B_AX_01_C'] ?? false, 'deck meta: trimmed hero key marked explicit');
assertSame(
    ['hasCommunityImages' => true, 'imageVersion' => 4],
    $collected['cardMeta']['ALT_ALIZE_B_LY_39_C'] ?? null,
    'deck meta: card line repeated without metadata does not clobber earlier complete metadata'
);

// Shared JSON CDN URL parity fixtures (100% parity with shared/card-renderer/src/cdn.ts)
$fixturePath = dirname(__DIR__, 3) . '/shared/card-renderer/src/cdn-parity.fixtures.json';
assertTrue(is_file($fixturePath), 'cdn parity fixture file exists');
$fixtures = json_decode((string)file_get_contents($fixturePath), true);
assertTrue(is_array($fixtures), 'cdn parity fixture decodes as JSON');
$cdnBase = rtrim(CDN_URL, '/');
$subBase = static fn(string $tpl): string => str_replace(['{CDN}', '{COMMUNITY_CDN}'], [$cdnBase, $commBase], $tpl);

foreach ($fixtures['cardImage'] ?? [] as $tc) {
    assertSame(
        $subBase((string)$tc['expected']),
        deckImageCardUrl((string)$tc['ref'], (string)$tc['locale'], !empty($tc['hasCommunityImages']), (int)($tc['imageVersion'] ?? 0)),
        'cdn parity cardImage: ' . ($tc['label'] ?? '')
    );
}
foreach ($fixtures['heroPortrait'] ?? [] as $tc) {
    assertSame(
        $subBase((string)$tc['expected']),
        deckImageHeroBannerUrl((string)$tc['ref'], !empty($tc['hasCommunityImages']), (int)($tc['imageVersion'] ?? 0)),
        'cdn parity heroPortrait: ' . ($tc['label'] ?? '')
    );
}
foreach ($fixtures['uniqueArt'] ?? [] as $tc) {
    $expectedList = array_map($subBase, (array)$tc['expected']);
    $actualList = deckUniqueArtUrls((string)$tc['ref'], (string)$tc['frame'], [
        'hasCommunityImages' => !empty($tc['hasCommunityImages']),
        'imageVersion'       => (int)($tc['imageVersion'] ?? 0),
    ]);
    // Preprod unique-card.php inserts T1 frameless fallback(s) before cards/assets/ for non-T1 frames.
    if (strtoupper((string)$tc['frame']) !== 'T1') {
        $actualList = array_values(array_filter(
            $actualList,
            static fn(string $u): bool => !str_contains($u, '_U_FRAMELESS_T1.webp') || in_array($u, $expectedList, true)
        ));
    }
    assertSame(
        $expectedList,
        $actualList,
        'cdn parity uniqueArt: ' . ($tc['label'] ?? '')
    );
}
assertTrue(!isset($deck['cards'][0]['recallCost']), 'guest deck: missing cost stays missing');
assertSame('ALT_CORE_B_AX_05_U_42', $deck['cards'][1]['cardReference'], 'guest deck: unique reference kept');
assertTrue(!isset($deck['id']), 'guest deck: no id (no QR code)');

assertSame('', deckImageGuestDeck(['format' => 'nope', 'hero' => ['reference' => 'ALT_CORE_B_AX_01_C']], 'en')['format'], 'guest deck: unknown format dropped');
assertSame(null, deckImageGuestDeck(['cards' => [['cardReference' => 'x', 'quantity' => 1]]], 'en'), 'guest deck: nothing to draw → null');
assertSame(null, deckImageGuestDeck('nope', 'en'), 'guest deck: not an object → null');
$big = array_fill(0, 4, ['cardReference' => 'ALT_CORE_B_AX_04_C', 'quantity' => 99]);
assertSame(null, deckImageGuestDeck(['cards' => $big], 'en'), 'guest deck: more than 300 copies → null');

// PFA-001: reference length cap (<= 80), distinct refs cap (<= 80), distinct uniques cap (<= 20), per-IP rate limit.
$overLongRef = 'ALT_CORE_B_AX_' . str_repeat('1', 80) . '_C';
assertSame(null, deckImageGuestDeck(['cards' => [['cardReference' => $overLongRef, 'quantity' => 1]]], 'en'), 'guest deck: ref > 80 chars dropped');

$tooManyRefs = [];
for ($i = 1; $i <= DECK_IMAGE_GUEST_MAX_REFS + 1; $i++) {
    $tooManyRefs[] = ['cardReference' => "ALT_CORE_B_AX_{$i}_C", 'quantity' => 1];
}
assertSame(null, deckImageGuestDeck(['cards' => $tooManyRefs], 'en'), 'guest deck: >80 distinct refs rejected');

$tooManyUniques = [];
for ($i = 1; $i <= DECK_IMAGE_GUEST_MAX_UNIQUES + 1; $i++) {
    $tooManyUniques[] = ['cardReference' => "ALT_CORE_B_AX_04_U_{$i}", 'quantity' => 1];
}
assertSame(null, deckImageGuestDeck(['cards' => $tooManyUniques], 'en'), 'guest deck: >20 distinct uniques rejected');

$rlDir = sys_get_temp_dir() . '/ac-guest-rl-' . bin2hex(random_bytes(4));
try {
    $t0 = 1700000000;
    assertSame(true, deckImageGuestRateLimitAllow('203.0.113.10', 2, 60, $rlDir, $t0), 'guest RL: 1st request allowed');
    assertSame(true, deckImageGuestRateLimitAllow('203.0.113.10', 2, 60, $rlDir, $t0 + 1), 'guest RL: 2nd request allowed');
    assertSame(false, deckImageGuestRateLimitAllow('203.0.113.10', 2, 60, $rlDir, $t0 + 2), 'guest RL: 3rd request blocked');
    assertSame(true, deckImageGuestRateLimitAllow('203.0.113.11', 2, 60, $rlDir, $t0 + 2), 'guest RL: other IP unaffected');
    assertSame(true, deckImageGuestRateLimitAllow('203.0.113.10', 2, 60, $rlDir, $t0 + 61), 'guest RL: allowed after window expires');
} finally {
    foreach (glob($rlDir . '/*') ?: [] as $f) @unlink($f);
    @rmdir($rlDir);
}
