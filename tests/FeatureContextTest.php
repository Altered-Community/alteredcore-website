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
assertSame('cards', $bySlug['cards']['feature_id'] ?? null, 'cards page belongs to cards feature');
assertSame(true, isset($bySlug['rebuilder']), 'rebuilder page slug is registered');
assertSame('rebuilder', $bySlug['rebuilder']['feature_id'] ?? null, 'rebuilder page belongs to rebuilder feature');
assertSame('rebuilder', $bySlug['decks']['feature_id'] ?? null, 'decks page belongs to rebuilder feature');
assertSame(true, isset($bySlug['hero-tier-list']), 'hero-tier-list page slug is registered');
assertSame(true, isset($bySlug['rules']), 'rules page slug is registered');
assertSame('rules', $bySlug['rules']['feature_id'] ?? null, 'rules page belongs to rules feature');
assertSame(false, array_key_exists('file', $bySlug['cards']), 'legacy file key is stripped from feature pages');
assertSame(false, array_key_exists('type', $bySlug['hero-tier-list']), 'legacy embed type key is stripped');

// 2. featureSpaHooks() collects flags, bootstrap extensions, route_meta, redirects, and slug_aliases declaratively
$hooks = featureSpaHooks();
assertSame(true, is_array($hooks['bootstrap']), 'featureSpaHooks returns bootstrap array');
assertSame(true, is_array($hooks['flags']), 'featureSpaHooks returns flags array');
assertSame(true, array_key_exists('uniquesFrontierFormat', $hooks['bootstrap']), 'cards contributes uniquesFrontierFormat via spa-hooks');
assertSame(true, isset($hooks['flags']['cardScanApiUrl']), 'card-scan contributes cardScanApiUrl via spa-hooks');
assertSame(true, array_key_exists('ownershipActive', $hooks['flags']), 'ownership contributes ownershipActive via spa-hooks');
assertSame(true, count($hooks['route_meta']) >= 1, 'cards contributes route_meta resolver via spa-hooks');
assertSame(true, count($hooks['redirects']) >= 1, 'card-scan contributes redirect resolver via spa-hooks');
assertSame(true, count($hooks['slug_aliases']) >= 5, 'features contribute slug_aliases declaratively');

// 3. featureAdminSections() returns valid admin sections including altered-json and caches cleanly
$sectionsA = featureAdminSections();
$sectionsB = featureAdminSections();
assertSame($sectionsA, $sectionsB, 'featureAdminSections returns stable cached result');
assertSame(
    true,
    in_array('altered-json', array_column($sectionsA, 'section'), true),
    'altered-json remains registered in featureAdminSections'
);

// 4. Every feature declares English and French descriptions for Admin -> Features
foreach (featureDefinitions() as $fid => $fdef) {
    assertSame(true, trim((string)($fdef['description_en'] ?? '')) !== '', "{$fid}: description_en is non-empty");
    assertSame(true, trim((string)($fdef['description_fr'] ?? '')) !== '', "{$fid}: description_fr is non-empty");
}

// 5. Feature activation helpers (`featureDisabledIds`, `featureIsActive`, `featureDisabledPageSlugs`)
assertSame(['deck-vote', 'ownership'], featureDisabledIds(['ownership', 'unknown-id', 'deck-vote', 'ownership']), 'featureDisabledIds filters unknown IDs, deduplicates, and sorts');
assertSame(true, featureIsActive('cards', ['ownership']), 'active feature reports true');
assertSame(false, featureIsActive('ownership', ['ownership']), 'disabled feature reports false');
assertSame(false, featureIsActive('nonexistent', []), 'unknown feature reports false');

$disabledSlugs = featureDisabledPageSlugs(['ownership']);
assertSame(true, in_array('boosters', $disabledSlugs, true), 'featureDisabledPageSlugs includes disabled feature pages');
assertSame(false, in_array('cards', $disabledSlugs, true), 'featureDisabledPageSlugs excludes active feature pages');

// 6. featureAllPages, featureServiceAvailable, and featureAdminSections honor deactivated features
$allPages = featureAllPages(['rebuilder', 'ownership']);
$bySlugDisabled = [];
foreach ($allPages as $p) {
    $bySlugDisabled[$p['slug']] = $p;
}
assertSame(false, $bySlugDisabled['boosters']['feature_active'] ?? true, 'featureAllPages marks disabled ownership page inactive');
assertSame(false, $bySlugDisabled['decks']['feature_active'] ?? true, 'featureAllPages marks disabled rebuilder decks page inactive');
assertSame(false, $bySlugDisabled['deckbuilder']['feature_active'] ?? true, 'featureAllPages marks disabled rebuilder deckbuilder page inactive');
assertSame(true, $bySlugDisabled['cards']['feature_active'] ?? false, 'featureAllPages keeps active cards page active');

assertSame(true, featureServiceAvailable('decks', ['rebuilder']), 'featureServiceAvailable keeps decks proxy active when equinox-import is still active');
assertSame(true, featureServiceAvailable('decks', ['equinox-import']), 'featureServiceAvailable keeps decks proxy active when rebuilder is still active');
assertSame(false, featureServiceAvailable('decks', ['rebuilder', 'equinox-import']), 'featureServiceAvailable disables decks proxy when both rebuilder and equinox-import are inactive');
assertSame(true, featureServiceAvailable('decks', ['cards']), 'featureServiceAvailable keeps decks proxy active when only cards is inactive');
assertSame(false, featureServiceAvailable('collection', ['cards']), 'featureServiceAvailable disables collection proxy when cards is inactive');
assertSame(false, featureServiceAvailable('ownership', ['ownership']), 'featureServiceAvailable disables ownership proxy when ownership is inactive');
assertSame(true, featureServiceAvailable('ownership', []), 'featureServiceAvailable allows ownership proxy when ownership is active');
assertSame(true, featureServiceAvailable('unowned-service', ['cards', 'rebuilder', 'ownership']), 'featureServiceAvailable allows unowned services');

$activeAdminSecs = featureAdminSections(true, ['deck-vote']);
assertSame(false, in_array('deck-vote', array_column($activeAdminSecs, 'section'), true), 'featureAdminSections(true) hides deactivated feature from sidebar');
$allAdminSecs = featureAdminSections(false, ['deck-vote']);
$dvSec = null;
foreach ($allAdminSecs as $s) {
    if ($s['section'] === 'deck-vote') {
        $dvSec = $s;
        break;
    }
}
assertSame(false, $dvSec['feature_active'] ?? true, 'featureAdminSections(false) keeps deactivated section for ACL with feature_active=false');

// 7. featureSpaHooks emits declarative disabled_flags for disabled features and keeps slug_aliases so route guards block aliases
$hooksOff = featureSpaHooks(['ownership', 'card-scan', 'rebuilder']);
assertSame(false, $hooksOff['flags']['ownershipActive'] ?? null, 'disabled ownership emits ownershipActive=false via disabled_flags');
assertSame([], $hooksOff['flags']['cardScanPages'] ?? null, 'disabled card-scan emits cardScanPages=[] via disabled_flags');
assertSame(false, array_key_exists('cardScanCollect', $hooksOff['flags']), 'card-scan no longer emits unused cardScanCollect flag');
assertSame(false, array_key_exists('cardScanApiUrl', $hooksOff['flags']), 'disabled card-scan does not emit cardScanApiUrl flag');
assertSame(0, count($hooksOff['redirects']), 'disabled card-scan does not register redirect hook');
$flatAliases = array_merge(...$hooksOff['slug_aliases']);
assertSame(true, in_array('history', $flatAliases, true), 'slug_aliases stay collected for disabled ownership so aliases are blocked');
assertSame(true, in_array('rebuilder', $flatAliases, true), 'slug_aliases stay collected for disabled rebuilder so aliases are blocked');

// 8. featureServiceStatuses merges core upstream services and feature-declared service_status hooks
$trStatuses = featureServiceStatuses('tournaments');
assertSame(true, in_array('GameApi', array_column($trStatuses, 'label'), true), 'tournaments reports GameApi readiness via spa-hooks service_status');
$evStatuses = featureServiceStatuses('events');
assertSame(true, in_array('ATT API key', array_column($evStatuses, 'label'), true), 'events reports ATT API key readiness via spa-hooks service_status');
$rbStatuses = featureServiceStatuses('rebuilder');
assertSame(true, count($rbStatuses) >= 1, 'rebuilder reports core decks service readiness');

// 9. Alias-aware toggleHiddenPageSlug computation
assertSame([], FeaturePolicy::computeToggledHiddenSlugs(['rebuilder'], 'decks'), 'unhiding alias decks clears stored rebuilder peer');
assertSame(['boosters'], FeaturePolicy::computeToggledHiddenSlugs(['ownership-history', 'boosters'], 'history'), 'unhiding history removes ownership-history while keeping unrelated slugs');
assertSame(['boosters', 'decks'], FeaturePolicy::computeToggledHiddenSlugs(['boosters'], 'decks'), 'hiding visible decks appends decks');
assertSame(null, FeaturePolicy::computeToggledHiddenSlugs([], 'nonexistent-slug'), 'computeToggledHiddenSlugs rejects unknown slugs');

// 10. Card artwork route_meta hook and legacy /pages/rebuilder/* redirects
if (!defined('CDN_URL')) {
    define('CDN_URL', 'https://cdn.alteredcore.org');
}
if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
$cardsHook = FeaturePolicy::loadHooks(FeaturePolicy::definitions()['cards']);
$cardCommonMeta = ($cardsHook['route_meta'])('card', '', ['ref' => 'ALT_CORE_B_AX_01_C'], 'en');
assertSame('https://cdn.alteredcore.org/cards/assets/CORE/ALT_CORE_B_AX_01_C.webp', $cardCommonMeta['image'] ?? null, 'cards route_meta sets common card artwork og:image');
$cardUniqueMeta = ($cardsHook['route_meta'])('card', '', ['id' => 'ALT_ALIZE_B_LY_12_U_9876'], 'fr');
assertSame('Carte', $cardUniqueMeta['title'] ?? null, 'cards route_meta localizes French title');
assertSame('https://cdn.alteredcore.org/cards/assets/ALIZE/ALT_ALIZE_B_LY_12_U.webp', $cardUniqueMeta['image'] ?? null, 'cards route_meta strips Unique serial from artwork og:image and accepts ?id=');
assertSame(null, ($cardsHook['route_meta'])('card', '', ['ref' => '../bad'], 'en'), 'cards route_meta rejects invalid ref');

$rebuilderHook = FeaturePolicy::loadHooks(FeaturePolicy::definitions()['rebuilder']);
assertSame('/pages/deck?id=abc-123', ($rebuilderHook['redirects'])('/pages/rebuilder/decks/abc-123', []), 'rebuilder redirects /pages/rebuilder/decks/{id}');
assertSame('/pages/deck?id=abc-123&tab=description', ($rebuilderHook['redirects'])('/pages/rebuilder/decks/abc-123/description', []), 'rebuilder redirects /pages/rebuilder/decks/{id}/description');
assertSame('/pages/deck?id=abc-123', ($rebuilderHook['redirects'])('/pages/rebuilder/deck', ['id' => 'abc-123']), 'rebuilder redirects /pages/rebuilder/deck?id=...');
assertSame('/pages/deckbuilder?id=abc-123&view=main', ($rebuilderHook['redirects'])('/pages/rebuilder/decks/abc-123/edit/main', []), 'rebuilder redirects /pages/rebuilder/decks/{id}/edit/main');
assertSame('/pages/deckbuilder', ($rebuilderHook['redirects'])('/pages/rebuilder/decks/new', []), 'rebuilder redirects /pages/rebuilder/decks/new');
assertSame(null, ($rebuilderHook['redirects'])('/pages/cards', []), 'rebuilder redirect returns null for unrelated paths');
