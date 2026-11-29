<?php
// Tests for includes/features.php registry helpers (`featureAllPages`, `featureSpaHooks`, `featureAdminSections`).
require_once dirname(__DIR__) . '/includes/features.php';

// 1. featureAllPages() exposes toggleable slugs without legacy file/asset keys
$pages = featureAllPages();
assertSame(true, count($pages) > 0, 'featureAllPages returns registered feature pages');
$bySlug = [];
foreach ($pages as $pg) {
    $bySlug[$pg['slug']] = $pg;
}
assertSame(true, isset($bySlug['cards']), 'cards page slug is registered');
assertSame(true, isset($bySlug['rebuilder']), 'rebuilder page slug is registered');
assertSame(true, isset($bySlug['hero-tier-list']), 'hero-tier-list page slug is registered');
assertSame(false, array_key_exists('file', $bySlug['cards']), 'legacy file key is stripped from feature pages');
assertSame(false, array_key_exists('type', $bySlug['hero-tier-list']), 'legacy embed type key is stripped');

// 2. featureSpaHooks() collects card-scan bootstrap config and cards deck_meta callback declaratively
$hooks = featureSpaHooks();
assertSame(true, is_array($hooks['bootstrap']), 'featureSpaHooks returns bootstrap array');
assertSame(true, isset($hooks['bootstrap']['cardScanApiUrl']), 'card-scan contributes cardScanApiUrl via spa-hooks');
assertSame(true, is_callable($hooks['deck_meta']), 'cards contributes deck_meta callback via spa-hooks');

// 3. featureAdminSections() returns valid admin sections including altered-json and caches cleanly
$sectionsA = featureAdminSections();
$sectionsB = featureAdminSections();
assertSame($sectionsA, $sectionsB, 'featureAdminSections returns stable cached result');
assertSame(
    true,
    in_array('altered-json', array_column($sectionsA, 'section'), true),
    'altered-json remains registered in featureAdminSections'
);
