<?php
// Tests for Wave 3 page context, gated global assets, deleted tr-card cleanup, and admin sections cache.

$root = dirname(__DIR__);
if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
require_once $root . '/includes/spa-shell.php';
require_once $root . '/includes/features.php';

// 1. acPageContext() defaults, patching, and merging without legacy $GLOBALS['_ac_*'] bags
$ctx0 = acPageContext();
assertSame(false, $ctx0['is_feature'], 'acPageContext defaults is_feature to false');
assertSame([], $ctx0['feature_css'], 'acPageContext defaults feature_css to empty array');
assertSame([], $ctx0['feature_js'], 'acPageContext defaults feature_js to empty array');
assertSame([], $ctx0['global_js'], 'acPageContext defaults global_js to empty array');
assertSame(null, $ctx0['render_expect'], 'acPageContext defaults render_expect to null');

$ctx1 = acPageContext([
    'slug'        => 'cards',
    'is_feature'  => true,
    'feature_css' => ['/features/cards/assets/style.css'],
]);
assertSame('cards', $ctx1['slug'], 'acPageContext records slug');
assertSame(true, $ctx1['is_feature'], 'acPageContext updates is_feature');
assertSame(['/features/cards/assets/style.css'], $ctx1['feature_css'], 'acPageContext updates feature_css');

$ctx2 = acPageContext(['global_js' => ['/features/card-scan/js/fab.js'], 'render_expect' => 'rb-root']);
assertSame('cards', $ctx2['slug'], 'acPageContext preserves unpatched keys across updates');
assertSame(true, $ctx2['is_feature'], 'acPageContext keeps is_feature when patching global_js');
assertSame(['/features/card-scan/js/fab.js'], $ctx2['global_js'], 'acPageContext stores global_js');
assertSame('rb-root', $ctx2['render_expect'], 'acPageContext stores render_expect');

acPageContext(['slug' => '', 'is_feature' => false, 'feature_css' => [], 'feature_js' => [], 'global_js' => [], 'render_expect' => null]);

// 2. featureGlobalAssets() gates card-scan CSS/JS by active slug
$homeAssets = featureGlobalAssets('home');
assertSame([], $homeAssets['css'], 'home page does not load card-scan CSS');
assertSame([], $homeAssets['js'], 'home page does not load card-scan JS');
assertSame(
    [$root . '/features/hidden-creatures/assets/global_head.php'],
    $homeAssets['php'],
    'home page only includes always-on global_head.php scripts'
);

$qrAssets = featureGlobalAssets('qrscan');
assertSame(
    ['/features/card-scan/assets/fab.css', '/features/card-scan/assets/scanner.css'],
    $qrAssets['css'],
    'qrscan page loads card-scan CSS'
);
assertSame(
    ['/features/card-scan/js/fab.js', '/features/card-scan/assets/scanner.js'],
    $qrAssets['js'],
    'qrscan page loads card-scan JS'
);
assertTrue(
    in_array($root . '/features/card-scan/assets/global_head.php', $qrAssets['php'], true),
    'qrscan page includes card-scan global_head.php'
);

$cfgFile = $root . '/features/card-scan/config.php';
$scanCfg = file_exists($cfgFile) ? (array)require $cfgFile : [];
$decksAssets = featureGlobalAssets('decks');
$expectDecksScan = !empty($scanCfg['collect']['enabled']) || in_array('decks', (array)($scanCfg['pages'] ?? []), true);
assertSame(
    $expectDecksScan ? ['/features/card-scan/assets/fab.css', '/features/card-scan/assets/scanner.css'] : [],
    $decksAssets['css'],
    'decks page card-scan CSS matches card-scan collect/pages config'
);

// 3. Orphaned tr-card route was removed; core card route serves cards feature page; hero-tier-list SPA resolves
assertSame(null, featureFindPage('tr-card'), 'tr-card page route no longer exists');
$cardPage = featureFindPage('card');
assertTrue(is_array($cardPage) && ($cardPage['feature_id'] ?? '') === 'cards', 'card page resolves to features/cards');
$htlPage = featureFindPage('hero-tier-list');
assertTrue(
    is_array($htlPage) && ($htlPage['feature_id'] ?? '') === 'hero-tier-list' && ($htlPage['type'] ?? '') === 'spa',
    'hero-tier-list page resolves to frontend/hero-tier-list SPA'
);

// 4. featureAdminSections() returns valid admin sections including altered-json and caches cleanly
$sectionsA = featureAdminSections();
$sectionsB = featureAdminSections();
assertSame($sectionsA, $sectionsB, 'featureAdminSections returns stable cached result');
assertTrue(
    in_array('altered-json', array_column($sectionsA, 'section'), true),
    'altered-json remains registered in featureAdminSections'
);
