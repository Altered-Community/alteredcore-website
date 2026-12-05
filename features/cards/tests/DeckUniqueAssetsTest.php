<?php

// The Uniques' frames and icon fonts must ship with features/cards: the deploy removes Re:Builder's sources
// (frontend/rebuilder/app) once built, and without them the image falls back to the common cards.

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
