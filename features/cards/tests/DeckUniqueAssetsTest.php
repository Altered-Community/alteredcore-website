<?php

// The Uniques' frames and fonts ship from assets/card-renderer/ (single source of truth shared with the SPA
// and mirrored by deploy.yml; never under frontend/, which deploy removes once built). Pre-rasterised PNGs
// of the SVG biome badges and set logos live under features/cards/assets/deck-image/.

require_once __DIR__ . '/../includes/deck-preview/unique-card.php';
require_once __DIR__ . '/../includes/deck-preview/image.php';

$siteDir     = realpath(DECK_PREVIEW_SITE);
$rendererDir = realpath(DECK_UNIQUE_RENDERER_DIR);
$frontendDir = realpath(DECK_PREVIEW_SITE . '/frontend');
$inRenderer  = function (string $path) use ($rendererDir, $frontendDir): bool {
    $real = realpath($path);
    if ($real === false || $rendererDir === false) return false;
    if ($frontendDir !== false && str_starts_with($real, $frontendDir . DIRECTORY_SEPARATOR)) return false;
    return str_starts_with($real, $rendererDir . DIRECTORY_SEPARATOR);
};

assertTrue(deckUniqueAvailable(), 'unique card: official frames and fonts available');
$fonts = deckUniqueFonts();
foreach (['regular', 'bold', 'italic', 'icons'] as $slot) {
    assertTrue($inRenderer($fonts[$slot] ?? ''), "unique card: font {$slot} lives in assets/card-renderer/ (outside frontend/)");
}
foreach (['AX', 'BR', 'LY', 'MU', 'OR', 'YZ'] as $faction) {
    foreach (['T1', 'T2', 'T3', 'T4'] as $frame) {
        $path = deckUniqueFramePath($faction, $frame);
        assertTrue($inRenderer($path), "unique card: official frame {$faction}_{$frame} lives in assets/card-renderer/");
        assertTrue(str_ends_with($path, '.png'), "unique card: official frame {$faction}_{$frame} is lossless PNG");
    }
}

// PFA-007: every PNG in logos/ (including FUGUE.png) and biomes/ must be non-empty with valid PNG header.
$pngMagic = "\x89PNG\r\n\x1a\n";
$logosDir = DECK_PREVIEW_DIR . '/assets/deck-image/logos';
$logoFiles = glob($logosDir . '/*.png') ?: [];
assertTrue(count($logoFiles) >= 9, 'unique card: set logo PNGs present');
assertTrue(is_file($logosDir . '/FUGUE.png'), 'unique card: FUGUE.png exists');
foreach ($logoFiles as $logoPath) {
    $name = basename($logoPath);
    $size = filesize($logoPath);
    assertTrue($size !== false && $size > 0, "unique card: logo {$name} is non-empty");
    $head = (string)file_get_contents($logoPath, false, null, 0, 24);
    assertSame($pngMagic, substr($head, 0, 8), "unique card: logo {$name} has valid PNG magic bytes");
    $dims = unpack('Nw/Nh', substr($head, 16, 8));
    assertTrue(($dims['w'] ?? 0) > 0 && ($dims['h'] ?? 0) > 0, "unique card: logo {$name} has positive dimensions");
}

$biomeFiles = glob(DECK_PREVIEW_DIR . '/assets/deck-image/biomes/*.png') ?: [];
assertSame(12, count($biomeFiles), 'unique card: all 12 calibrated biome PNGs present');
foreach ($biomeFiles as $biomePath) {
    $name = basename($biomePath);
    $size = filesize($biomePath);
    assertTrue($size !== false && $size > 0, "unique card: biome {$name} is non-empty");
    assertSame($pngMagic, (string)file_get_contents($biomePath, false, null, 0, 8), "unique card: biome {$name} has valid PNG magic bytes");
}

// Parity with shared/card-renderer/src/text.ts (effectLines, effectFontPx, supportFontPx) and frames.ts.
$linesDbl  = deckUniqueLines('{H} Ligne 1.  {J} Ligne 2.  {R} Ligne 3.');
$linesLf   = deckUniqueLines("{H} Ligne 1.\n{J} Ligne 2.\n{R} Ligne 3.");
$linesCrlf = deckUniqueLines("{H} Ligne 1.\r\n{J} Ligne 2.\r\n{R} Ligne 3.");
assertSame(3, count($linesDbl), 'deckUniqueLines splits on double spaces');
assertSame($linesDbl, $linesLf, 'deckUniqueLines splits LF identically to double spaces');
assertSame($linesDbl, $linesCrlf, 'deckUniqueLines splits CRLF identically to double spaces');

// Circled digits use official alteredicons glyphs (including {0}..{9} and {X}), and em-dashes are preserved.
$numLine = deckUniqueLines('Coût {2} et {X} — (Texte de rappel assez long.)');
assertSame(1, count($numLine), 'circled/em-dash/reminder line parses as one line');
$kinds = array_column($numLine[0], 0);
assertTrue(in_array('number', $kinds, true), 'deckUniqueLines emits number atoms for {2} and {X}');
$glyphs = array_values(array_map(fn($p) => $p[1], array_filter($numLine[0], fn($p) => $p[0] === 'number')));
assertSame([DECK_UNIQUE_CIRCLED['2'], DECK_UNIQUE_CIRCLED['X']], $glyphs, 'circled digits use alteredicons glyphs');
$remParts = array_values(array_filter($numLine[0], fn($p) => $p[0] === 'text' && !empty($p[2]['reminder'])));
assertTrue(count($remParts) === 1 && !empty($remParts[0][2]['italic']), 'parenthesized sentence parsed as italic reminder');
$plainJoined = implode('', array_map(fn($p) => $p[0] === 'text' ? $p[1] : '', $numLine[0]));
assertTrue(str_contains($plainJoined, '—'), 'deckUniqueLines preserves em-dash');

// Cross-line balanced #gold# spans stay gold across ability lines.
$goldLines = deckUniqueLines("#Ligne une.  Ligne deux.#");
assertSame(2, count($goldLines), 'cross-line gold splits into 2 lines');
assertTrue(!empty($goldLines[0][0][2]['gold']) && !empty($goldLines[1][0][2]['gold']), 'cross-line balanced # keeps both lines gold');

$threeShort = 'Je suis [Gigant].  {H} Piochez.  {R} [Ravitaillez].';
$fourShortDbl = 'Je suis [Gigant].  Je suis [Coriace 1].  {H} Piochez.  {R} [Ravitaillez].';
$fourShortLf  = "Je suis [Gigant].\nJe suis [Coriace 1].\n{H} Piochez.\n{R} [Ravitaillez].";
assertSame('T3', deckUniqueFrame(['mainEffect' => ['fr' => $threeShort]], 'fr'), '3 short lines without echo stay T3');
assertSame('T1', deckUniqueFrame(['mainEffect' => ['fr' => $threeShort], 'echoEffect' => ['fr' => '{D} : Piochez.']], 'fr'), '3 short lines with echo stay T1');
assertSame('T4', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortDbl]], 'fr'), '4 short lines (double space) without echo promote to T4');
assertSame('T2', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortDbl], 'echoEffect' => ['fr' => '{D} : Piochez.']], 'fr'), '4 short lines (double space) with echo promote to T2');
assertSame('T4', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortLf]], 'fr'), '4 short lines (LF) without echo promote to T4');
assertSame('T2', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortLf], 'echoEffect' => ['fr' => '{D} : Piochez.']], 'fr'), '4 short lines (LF) with echo promote to T2');

// Parity with shared/card-renderer/src/text.ts effectFontPx() & supportFontPx().
$fourMed = deckUniqueLines("Si j'ai au moins 1 boost : Je suis [Éternel].  À la tombée de la Nuit — Je perds 1 boost.  {J} S'il y a au moins une carte dans vos Repères : Je gagne 1 boost.  {R} [Ravitaillez].");
assertSame(4, count($fourMed), '4-line unique parses into 4 lines');
assertSame(31, deckUniqueMainFontPx($fourMed), '4-line unique (effective 168+36=204 < 210) starts at 31px before box fit');
assertSame(28, deckUniqueMainFontPx(deckUniqueLines(str_repeat('a', 180) . '  ' . str_repeat('b', 35))), '215-char main effect steps down to 28px');
assertSame(17, deckUniqueMainFontPx(deckUniqueLines(str_repeat('a', 175) . '  ' . str_repeat('b', 175) . '  ' . str_repeat('c', 175) . '  ' . str_repeat('d', 175))), 'extreme 4-line unique base step reaches 17px');
assertSame(25, deckUniqueSupportFontPx(deckUniqueLines('{D} : Piochez une carte.')), 'short echo starts at 25px');
assertSame(22, deckUniqueSupportFontPx(deckUniqueLines(str_repeat('a', 125))), '125-char echo steps down to 22px');

// Illustration fallback chain (T3 falls back to T1 before cards/assets; FAN_ has zero official Equinox URLs).
$t3Urls = deckUniqueArtUrls('ALT_COREKS_B_AX_04_U_12', 'T3');
assertTrue(str_contains($t3Urls[0], 'ALT_COREKS_B_AX_04_U_FRAMELESS_T3.webp'), 'T3 unique art tries COREKS T3 first');
assertTrue(str_contains($t3Urls[1], '/CORE/ALT_CORE_B_AX_04_U_FRAMELESS_T3.webp'), 'COREKS falls back to CORE T3');
assertTrue(str_contains($t3Urls[2], 'ALT_COREKS_B_AX_04_U_FRAMELESS_T1.webp'), 'T3 falls back to T1 frameless before cards/assets');
assertTrue(str_contains($t3Urls[count($t3Urls) - 1], '/cards/assets/COREKS/ALT_COREKS_B_AX_04_U.webp'), 'cards/assets fallback last');

$fanUrls = deckUniqueArtUrls('FAN_CUSTOM_B_LY_01_U_7', 'T1');
assertSame(1, count($fanUrls), 'FAN_ unique emits only its community asset URL');
assertTrue(str_contains($fanUrls[0], '/community/cards/assets/CUSTOM/FAN_CUSTOM_B_LY_01_U.webp'), 'FAN_ unique routes to community CDN');

// Adobe RGB -> sRGB detection parity with cdn.ts.
assertTrue(deckUniqueNeedsAdobeRgbCorrection('https://cdn.alteredcore.org/illustrations/EOLE/ALT_EOLE_B_AX_106_U_FRAMELESS_T3.webp'), 'EOLE CDN webp requires Adobe RGB fix');
assertTrue(deckUniqueNeedsAdobeRgbCorrection('https://cdn.alteredcore.org/cards/assets/CORE/ALT_CORE_B_AX_04_U.webp'), 'CORE CDN webp requires Adobe RGB fix');
assertTrue(!deckUniqueNeedsAdobeRgbCorrection('https://cdn.alteredcore.org/illustrations/DUSTER/ALT_DUSTER_B_LY_10_U_FRAMELESS_T1.webp'), 'DUSTER CDN webp is already sRGB');
assertTrue(!deckUniqueNeedsAdobeRgbCorrection('https://cdn.alteredcore.org/community/cards/assets/EOLE/ALT_EOLE_B_AX_106_U.webp'), 'community webp is already sRGB');

// Underlined status keywords (including NFC-normalized NFD decomposed accents such as "Ancre\u{0301}" and "Verga\u{0308}nglich").
assertTrue(deckUniqueIsUnderlinedKeyword('Fleeting'), 'Fleeting is underlined');
assertTrue(deckUniqueIsUnderlinedKeyword('Ancré'), 'Ancré (NFC) is underlined');
assertTrue(deckUniqueIsUnderlinedKeyword("Ancre\u{0301}"), 'Ancré (NFD) is underlined after NFC normalization');
assertTrue(deckUniqueIsUnderlinedKeyword("Verga\u{0308}nglich"), 'Vergänglich (NFD) is underlined after NFC normalization');
assertTrue(deckUniqueIsUnderlinedKeyword("Suen\u{0303}o"), 'Sueño (NFD) is underlined after NFC normalization');
assertTrue(!deckUniqueIsUnderlinedKeyword('Sabotez'), 'Non-status keyword Sabotez is not underlined');

// Deck stats count copies per rarity (C, R, E, U) excluding hero, including R1/R2 and serialized prints.
$stats = deckImageStats([
    'cards' => [
        ['cardReference' => 'ALT_CORE_B_LY_01_C', 'quantity' => 1, 'cardTypeReference' => 'HERO'],
        ['cardReference' => 'ALT_CORE_B_LY_05_C', 'quantity' => 3, 'cardTypeReference' => 'CHARACTER', 'mainCost' => 2, 'forestPower' => 2],
        ['cardReference' => 'ALT_CORE_B_LY_06_R1', 'quantity' => 2, 'cardTypeReference' => 'SPELL', 'mainCost' => 3],
        ['cardReference' => 'ALT_DUSTERCB_A_OR_98_R2_001', 'quantity' => 1, 'cardTypeReference' => 'SPELL', 'mainCost' => 3],
        ['cardReference' => 'ALT_DUSTER_B_LY_98_E', 'quantity' => 2, 'cardTypeReference' => 'CHARACTER', 'mainCost' => 7],
        ['cardReference' => 'ALT_EOLE_B_AX_106_U_1310', 'quantity' => 1, 'cardTypeReference' => 'CHARACTER', 'mainCost' => 3],
    ],
]);
assertSame(['C' => 3, 'R' => 3, 'E' => 2, 'U' => 1], $stats['rarities'], 'deckImageStats counts copies per rarity (C, R, E, U) excluding hero');

// Smoke test full GD render of a Unique with reminder text, gold text, double-digit costs, and circled numbers.
if (function_exists('imagecreatetruecolor')) {
    $rendered = deckUniqueRender([
        'reference' => 'ALT_EOLE_B_LY_99_U_42',
        'name'      => ['fr' => 'Kaibara, Léviathan Asgarthi'],
        'faction'   => ['code' => 'LY'],
        'cardType'  => ['name' => ['fr' => 'Personnage']],
        'cardSubTypes' => [['name' => ['fr' => 'Léviathan']]],
        'set'       => ['reference' => 'EOLE', 'code' => 'ROC'],
        'mainCost'  => 10,
        'recallCost' => 10,
        'forestPower' => 10,
        'mountainPower' => 8,
        'oceanPower' => 0,
        'mainEffect' => ['fr' => '{J} Je gagne [Fugace] et #2 boosts#. (Un boost est un compteur +1/+1/+1.)  {R} Coût {2} ou {X} — Piochez.'],
        'echoEffect' => ['fr' => '{D} : Payez {1} de moins.'],
        'artists'    => [['name' => 'Khoa Viet']],
    ], null, 'fr', null);
    assertSame(DECK_UNIQUE_W, imagesx($rendered), 'deckUniqueRender returns 744px wide GD image');
    assertSame(DECK_UNIQUE_H, imagesy($rendered), 'deckUniqueRender returns 1039px tall GD image');
    unset($rendered);
}
