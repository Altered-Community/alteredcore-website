<?php

// Active client.php helpers: crActorHeaders(), crHeaderValue(), crActorId(), crUrl(), crBaseUrl(), crConfigured(), crCardsDataRepoUrl().
assertSame(['X-Actor-Id: 1b2c-kc', 'X-Actor: Reverb'], crActorHeaders(['kc_sub' => '1b2c-kc', 'kc_username' => 'Reverb']),
    'actor: Keycloak id and pseudo');
assertSame(['X-Actor-Id: 1b2c-kc', 'X-Actor: 1b2c-kc'], crActorHeaders(['kc_sub' => '1b2c-kc', 'kc_username' => '']),
    'actor: the id stands in for a missing pseudo');
assertSame(['X-Actor: local-admin'], crActorHeaders(['admin_logged_in' => true]), 'actor: local admin login, no id');
assertSame([], crActorHeaders([]), 'actor: nobody');
assertSame(['X-Actor-Id: a b', 'X-Actor: evil X-Api-Key: x'], crActorHeaders(['kc_sub' => "a\r\nb", 'kc_username' => "evil\r\nX-Api-Key: x"]),
    'actor: line breaks cannot inject a header');
assertSame(100, mb_strlen(crHeaderValue(str_repeat('é', 150))), 'header value: at most 100 characters');

$_SESSION = ['kc_sub' => "sub-123\r\nX-Bad: 1"];
assertSame('sub-123 X-Bad: 1', crActorId(), 'crActorId: sanitizes session kc_sub without warning when headers already sent');
$_SESSION = [];
assertSame('', crActorId(), 'crActorId: empty when no kc_sub');

assertSame(false, crConfigured(), 'crConfigured: false when CARDAPI_URL/KEY undefined');
assertSame('', crBaseUrl(), 'crBaseUrl: empty when CARDAPI_URL undefined');
assertSame(CR_CARDSDATA_REPO_DEFAULT, crCardsDataRepoUrl(), 'crCardsDataRepoUrl: falls back to default GitHub repo URL');
assertSame('/api/admin/rulings?locale=en', crUrl('/api/admin/rulings', ['locale' => 'en', 'empty' => '', 'missing' => null]),
    'crUrl: strips null and empty query params');

if (!defined('CARDAPI_URL')) define('CARDAPI_URL', 'https://cardapi.example.test/');
if (!defined('CARDAPI_ADMIN_KEY')) define('CARDAPI_ADMIN_KEY', 'adm-secret');
assertSame('https://cardapi.example.test', crBaseUrl(), 'crBaseUrl: trims trailing slash');
assertSame(true, crConfigured(), 'crConfigured: true when both URL and key defined');
assertSame('https://cardapi.example.test/api/admin/history?page=2', crUrl('/api/admin/history', ['page' => 2, 'status' => '']),
    'crUrl: prefixes configured CardApi base URL');

if (!defined('CARDAPI_CARDSDATA_REPO_URL')) define('CARDAPI_CARDSDATA_REPO_URL', 'https://github.com/example/CardsData/');
assertSame('https://github.com/example/CardsData', crCardsDataRepoUrl(), 'crCardsDataRepoUrl: trims trailing slash from configured URL');

// crDesignSystemCssUrls(): returns versioned design system URLs.
$dsUrls = crDesignSystemCssUrls('/sub');
assertTrue(count($dsUrls) > 0, 'crDesignSystemCssUrls: returns stylesheet list');
assertTrue(str_starts_with($dsUrls[0], '/sub/design-system/css/'), 'crDesignSystemCssUrls: prefixes baseUrl');

// Dead files from the pre-SPA PHP UI are removed.
assertSame(false, file_exists(dirname(__DIR__) . '/includes/ui.php'), 'dead includes/ui.php deleted');
assertSame(false, file_exists(dirname(__DIR__) . '/includes/texts.php'), 'dead includes/texts.php deleted');
assertSame(false, file_exists(dirname(__DIR__) . '/assets/admin.css'), 'dead assets/admin.css deleted');

// All 10 admin wrapper PHP files mount the Angular SPA via crRenderSpaAdminSection().
$adminWrappers = [
    'cards.php'        => 'cardref-cards',
    'effects.php'      => 'cardref-effects',
    'catalog.php'      => 'cardref-catalog',
    'lore.php'         => 'cardref-lore',
    'rulings.php'      => 'cardref-rulings',
    'history.php'      => 'cardref-history',
    'releases.php'     => 'cardref-releases',
    'search-index.php' => 'cardref-index',
    'formats.php'      => 'cardref-formats',
    'banlists.php'     => 'cardref-banlists',
];
foreach ($adminWrappers as $file => $slug) {
    $src = (string) file_get_contents(dirname(__DIR__) . '/admin/' . $file);
    assertTrue(str_contains($src, "crRenderSpaAdminSection('{$slug}')"), "admin/{$file} mounts {$slug}");
}

// spa-host.php and api/context.php harmonize missing getUiLang fallback to 'en'.
$spaHostSrc = (string) file_get_contents(dirname(__DIR__) . '/includes/spa-host.php');
assertTrue(str_contains($spaHostSrc, "getUiLang() : 'en'"), "spa-host.php falls back to 'en'");
$contextSrc = (string) file_get_contents(dirname(__DIR__) . '/api/context.php');
assertTrue(str_contains($contextSrc, "getUiLang() : 'en'"), "api/context.php falls back to 'en'");

// Active Angular contract sanity checks.
$utilsTs = (string) file_get_contents(dirname(__DIR__) . '/app/src/app/core/utils.ts');
$formatsHelpersTs = (string) file_get_contents(dirname(__DIR__) . '/app/src/app/core/formats-helpers.ts');
assertTrue(strpos($utilsTs, "'ruling'") !== false, 'core/utils.ts CR_RELEASE_ENTITY_TYPES includes ruling');
assertTrue(strpos($utilsTs, "'effectDecomposition'") !== false, 'core/utils.ts CR_RELEASE_ENTITY_TYPES includes effectDecomposition');
assertTrue(strpos($formatsHelpersTs, 'CR_RELEASE_ENTITY_TYPES') !== false, 'formats-helpers re-exports CR_RELEASE_ENTITY_TYPES');
$releasesCompTs = (string) file_get_contents(dirname(__DIR__) . '/app/src/app/features/releases/releases-section/releases-section.ts');
assertTrue(str_contains($releasesCompTs, 'autoIndex: true'), 'releases-section always sends autoIndex: true');
$searchIndexTs = (string) file_get_contents(dirname(__DIR__) . '/app/src/app/features/search-index/search-index-section/search-index-section.ts');
assertTrue(str_contains($searchIndexTs, 'nonUniqueArchiveUrl') && str_contains($searchIndexTs, 'latestPublishedBuild('),
    'search-index-section links the archive matching the build mode and uses max(releaseVersion)');
