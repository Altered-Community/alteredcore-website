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
