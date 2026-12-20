<?php

// The Uniques' frames and icon fonts must ship with features/cards: the deploy removes the Angular sources
// (frontend/) once built, and without them the image falls back to the common cards.

require_once __DIR__ . '/../includes/deck-preview/unique-card.php';

$featureDir = realpath(DECK_PREVIEW_DIR);
$inFeature = function (string $path) use ($featureDir): bool {
    $real = realpath($path);
    return $real !== false && strpos($real, $featureDir . DIRECTORY_SEPARATOR) === 0;
};

assertTrue(deckUniqueAvailable(), 'unique card: frames and fonts available');
$fonts = deckUniqueFonts();
assertTrue($inFeature($fonts['icons']) && $inFeature($fonts['circled']), 'unique card: icon fonts in features/cards');
foreach (['AX', 'BR', 'LY', 'MU', 'OR', 'YZ'] as $faction) {
    foreach (['T1', 'T2', 'T3', 'T4'] as $frame) {
        assertTrue($inFeature(deckUniqueFramePath($faction, $frame)), "unique card: frame {$faction}_{$frame} in features/cards");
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
assertTrue(count($biomeFiles) > 0, 'unique card: biome PNGs present');
foreach ($biomeFiles as $biomePath) {
    $name = basename($biomePath);
    $size = filesize($biomePath);
    assertTrue($size !== false && $size > 0, "unique card: biome {$name} is non-empty");
    assertSame($pngMagic, (string)file_get_contents($biomePath, false, null, 0, 8), "unique card: biome {$name} has valid PNG magic bytes");
}

// Parity with SPA card-text.ts (effectLines) & unique-layout.ts (uniqueFrame / effectFontPx) for 4-line uniques and LF/CRLF.
$linesDbl  = deckUniqueLines('{H} Ligne 1.  {J} Ligne 2.  {R} Ligne 3.');
$linesLf   = deckUniqueLines("{H} Ligne 1.\n{J} Ligne 2.\n{R} Ligne 3.");
$linesCrlf = deckUniqueLines("{H} Ligne 1.\r\n{J} Ligne 2.\r\n{R} Ligne 3.");
assertSame(3, count($linesDbl), 'deckUniqueLines splits on double spaces');
assertSame($linesDbl, $linesLf, 'deckUniqueLines splits LF identically to double spaces');
assertSame($linesDbl, $linesCrlf, 'deckUniqueLines splits CRLF identically to double spaces');

$threeShort = 'Je suis [Gigant].  {H} Piochez.  {R} [Ravitaillez].';
$fourShortDbl = 'Je suis [Gigant].  Je suis [Coriace 1].  {H} Piochez.  {R} [Ravitaillez].';
$fourShortLf  = "Je suis [Gigant].\nJe suis [Coriace 1].\n{H} Piochez.\n{R} [Ravitaillez].";
assertSame('T3', deckUniqueFrame(['mainEffect' => ['fr' => $threeShort]], 'fr'), '3 short lines without echo stay T3');
assertSame('T1', deckUniqueFrame(['mainEffect' => ['fr' => $threeShort], 'echoEffect' => ['fr' => '{D} : Piochez.']], 'fr'), '3 short lines with echo stay T1');
assertSame('T4', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortDbl]], 'fr'), '4 short lines (double space) without echo promote to T4');
assertSame('T2', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortDbl], 'echoEffect' => ['fr' => '{D} : Piochez.']], 'fr'), '4 short lines (double space) with echo promote to T2');
assertSame('T4', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortLf]], 'fr'), '4 short lines (LF) without echo promote to T4');
assertSame('T2', deckUniqueFrame(['mainEffect' => ['fr' => $fourShortLf], 'echoEffect' => ['fr' => '{D} : Piochez.']], 'fr'), '4 short lines (LF) with echo promote to T2');

$fourMed = deckUniqueLines("Si j'ai au moins 1 boost : Je suis [Éternel].  À la tombée de la Nuit — Je perds 1 boost.  {J} S'il y a au moins une carte dans vos Repères : Je gagne 1 boost.  {R} [Ravitaillez].");
assertSame(4, count($fourMed), '4-line unique parses into 4 lines');
assertSame(28, deckUniqueMainFontPx($fourMed), '4-line unique (168 chars) steps down from 31px to 28px');
assertSame(31, deckUniqueMainFontPx(deckUniqueLines($threeShort)), 'short 3-line unique keeps 31px');
assertSame(15, deckUniqueMainFontPx(deckUniqueLines(str_repeat('a', 150) . '  ' . str_repeat('b', 150) . '  ' . str_repeat('c', 150) . '  ' . str_repeat('d', 150))), 'extreme 4-line unique steps down to 15px');

// Underlined status keywords (including NFC-normalized NFD decomposed accents such as "Ancre\u{0301}" and "Verga\u{0308}nglich").
assertTrue(deckUniqueIsUnderlinedKeyword('Fleeting'), 'Fleeting is underlined');
assertTrue(deckUniqueIsUnderlinedKeyword('Ancré'), 'Ancré (NFC) is underlined');
assertTrue(deckUniqueIsUnderlinedKeyword("Ancre\u{0301}"), 'Ancré (NFD) is underlined after NFC normalization');
assertTrue(deckUniqueIsUnderlinedKeyword("Verga\u{0308}nglich"), 'Vergänglich (NFD) is underlined after NFC normalization');
assertTrue(deckUniqueIsUnderlinedKeyword("Suen\u{0303}o"), 'Sueño (NFD) is underlined after NFC normalization');
assertTrue(!deckUniqueIsUnderlinedKeyword('Sabotez'), 'Non-status keyword Sabotez is not underlined');
