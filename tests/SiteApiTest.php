<?php
// Tests for the unified PHP BFF shell helpers (includes/spa-shell.php) and Site API router contract.
if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
if (!defined('CDN_URL')) {
    define('CDN_URL', 'https://cdn.alteredcore.org');
}
require_once __DIR__ . '/../design-system/php/ui.php';
require_once __DIR__ . '/../includes/spa-shell.php';

// 1. Safe path validation
assertSame('browser/main.js', spaShellSafePath('browser/main.js'), 'safe relative path preserved');
assertSame(null, spaShellSafePath(''), 'empty path rejected');
assertSame(null, spaShellSafePath('/etc/passwd'), 'leading slash rejected');
assertSame(null, spaShellSafePath('../escape.js'), 'traversal rejected');
assertSame(null, spaShellSafePath("bad\0.js"), 'null byte rejected');

// 2. Document stylesheets exclude Bootstrap and include core design-system files
$sheets = spaShellDocumentStylesheets();
assertTrue(in_array('fonts/fonts.css', $sheets, true), 'fonts/fonts.css expected');
assertTrue(in_array('tokens/tokens.css', $sheets, true), 'tokens/tokens.css expected');
assertTrue(in_array('css/base.css', $sheets, true), 'css/base.css expected');
assertTrue(in_array('icons/fa-shim.css', $sheets, true), 'icons/fa-shim.css expected');
assertTrue(in_array('css/bridges/legacy.css', $sheets, true), 'css/bridges/legacy.css expected');

// 3. Manifest parsing and preload generation
$tmpDir = sys_get_temp_dir() . '/ac-site-api-test-' . getmypid();
@mkdir($tmpDir, 0777, true);
$manifestFile = $tmpDir . '/app-manifest.json';
file_put_contents($manifestFile, json_encode([
    'version'      => 2,
    'base'         => 'browser/',
    'js'           => ['polyfills-A.js', 'main-B.js'],
    'css'          => ['app.css?v=1'],
    'cardFontsCss' => ['card-fonts.css?v=2'],
    'preload'      => [
        '*'       => ['chunk-shared.js'],
        'lang:en' => ['chunk-en.js', '../bad.js', 'style.css'],
    ],
]));

$manifest = spaReadAppManifest($manifestFile, '');
assertSame(null, $manifest['error'], 'valid manifest has no error');
assertSame(['/frontend/dist/browser/polyfills-A.js', '/frontend/dist/browser/main-B.js'], $manifest['js'], 'js URLs mapped');
assertSame(['/frontend/dist/browser/app.css?v=1'], $manifest['css'], 'css URLs mapped');
assertSame(['/frontend/dist/browser/card-fonts.css?v=2'], $manifest['card_fonts_css'], 'card fonts URLs mapped');

$preloadsFr = spaShellPreloads($manifest, 'fr');
assertSame([
    ['href' => '/frontend/dist/browser/polyfills-A.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/main-B.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/chunk-shared.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/app.css?v=1', 'as' => 'style'],
], $preloadsFr, 'fr preloads omit en chunk and invalid entries');

$preloadsEn = spaShellPreloads($manifest, 'en');
assertSame([
    ['href' => '/frontend/dist/browser/polyfills-A.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/main-B.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/chunk-shared.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/chunk-en.js', 'as' => 'module'],
    ['href' => '/frontend/dist/browser/app.css?v=1', 'as' => 'style'],
], $preloadsEn, 'en preloads include lang:en js chunks');

// Invalid traversal in manifest js is rejected
file_put_contents($manifestFile, json_encode([
    'version' => 2,
    'base'    => 'browser/',
    'js'      => ['../evil.js'],
]));
$badManifest = spaReadAppManifest($manifestFile, '');
assertTrue($badManifest['error'] !== null, 'traversal path must fail manifest parsing');

@unlink($manifestFile);
@rmdir($tmpDir);

// 4. Nav serialization preserves hierarchy, rewrites is_iframe to /pages/iframe?nav=<id>, and resolves {lang}
$serialized = spaSerializeNavItems([
    [
        'id'          => 7,
        'label'       => 'Decks',
        'description' => 'Deckbuilder',
        'url'         => '/pages/decks',
        'icon'        => 'layers',
        'is_blank'    => 1,
        'children'    => [
            ['id' => 8, 'label' => 'New', 'url' => '/pages/decks/new', 'icon' => 'plus'],
            ['id' => 9, 'label' => 'Embedded', 'url' => 'https://ext.example/{lang}', 'icon' => 'globe', 'is_iframe' => 1],
            ['id' => 10, 'label' => 'Localized', 'url' => 'https://altered.gg/{lang}/cards', 'icon' => 'link'],
        ],
    ],
]);
assertSame(7, $serialized[0]['id'], 'nav id preserved');
assertSame(true, $serialized[0]['isBlank'], 'is_blank converted to bool');
assertSame(false, $serialized[0]['isSeparator'], 'missing flag defaults false');
assertSame('New', $serialized[0]['children'][0]['label'], 'children serialized recursively');
assertSame('/pages/iframe?nav=9', $serialized[0]['children'][1]['url'], 'is_iframe nav item rewrites url to /pages/iframe?nav=<id>');
assertSame(true, $serialized[0]['children'][1]['isIframe'], 'is_iframe flag preserved');
assertSame(false, strpos($serialized[0]['children'][2]['url'], '{lang}'), '{lang} placeholder resolved in nav item url');

// 4b. Feature link filtering removes disabled tabs, children, orphan section headers/separators, and emptied dropdowns
assertSame('playset', spaUrlPageSlug('/pages/playset?tab=playset'), 'spaUrlPageSlug strips query string');
assertSame('decks', spaUrlPageSlug('/sub/pages/decks/abc/edit', '/sub'), 'spaUrlPageSlug strips baseUrl and sub-path');
assertSame(null, spaUrlPageSlug('https://altered.gg/pages/cards', 'https://alteredcore.org'), 'spaUrlPageSlug ignores external hosts');

$blocked = spaHiddenFeatureSlugSet(featureDisabledPageSlugs(['events', 'tournaments', 'ownership']));
$filteredNav = spaSerializeNavItems([
    ['id' => 1, 'label' => 'Events', 'url' => '/pages/events'],
    [
        'id'       => 2,
        'label'    => 'Decks',
        'url'      => '/pages/decks',
        'children' => [
            ['id' => 21, 'label' => 'Decks', 'url' => '#', 'is_section_header' => 1],
            ['id' => 22, 'label' => 'Decks', 'url' => '/pages/decks'],
            ['id' => 23, 'label' => 'Competition', 'url' => '#', 'is_section_header' => 1],
            ['id' => 24, 'label' => 'Tournaments', 'url' => '/pages/tournaments'],
        ],
    ],
    [
        'id'       => 3,
        'label'    => 'Digital',
        'url'      => '/pages/ownership',
        'children' => [
            ['id' => 31, 'label' => 'Boosters', 'url' => '/pages/boosters'],
            ['id' => 32, 'label' => 'Alt arts', 'url' => '/pages/alt-arts'],
        ],
    ],
    ['id' => 4, 'label' => 'News', 'url' => '/pages/news'],
], $blocked, '');
assertSame(2, count($filteredNav), 'disabled leaf tab and emptied dropdown are both removed');
assertSame(2, $filteredNav[0]['id'], 'Decks dropdown remains');
assertSame(2, count($filteredNav[0]['children']), 'orphan Competition section header pruned along with disabled Tournaments child');
assertSame(22, $filteredNav[0]['children'][1]['id'], 'active Decks child preserved');
assertSame(4, $filteredNav[1]['id'], 'unrelated News tab preserved');

// Parent dropdown with blocked own URL keeps remaining active children and neutralizes parent URL
$rebuilderBlocked = spaHiddenFeatureSlugSet(featureDisabledPageSlugs(['rebuilder']));
$partialNav = spaSerializeNavItems([
    [
        'id'       => 2,
        'label'    => 'Decks',
        'url'      => '/pages/decks',
        'children' => [
            ['id' => 21, 'label' => 'Decks', 'url' => '#', 'is_section_header' => 1],
            ['id' => 22, 'label' => 'Decks', 'url' => '/pages/decks'],
            ['id' => 23, 'label' => 'Competition', 'url' => '#', 'is_section_header' => 1],
            ['id' => 24, 'label' => 'Tournaments', 'url' => '/pages/tournaments'],
        ],
    ],
], $rebuilderBlocked, '');
assertSame(1, count($partialNav), 'parent dropdown kept when active children remain');
assertSame('#', $partialNav[0]['url'], 'parent own blocked URL neutralized to #');
assertSame(2, count($partialNav[0]['children']), 'only active Competition section + Tournaments remain');
assertSame(24, $partialNav[0]['children'][1]['id'], 'Tournaments child kept');

// 5. All declared routes in api/v1/site/_router.php map to existing PHP files
$routerSrc = (string)file_get_contents(__DIR__ . '/../api/v1/site/_router.php');
preg_match_all("/'file' => '([^']+)'/", $routerSrc, $matches);
assertTrue(count($matches[1]) >= 11, 'expected at least 11 site API routes');
foreach ($matches[1] as $file) {
    assertTrue(is_file(__DIR__ . '/../api/v1/site/' . $file), "missing site API handler: {$file}");
}

// 6. Public and proxied service URL helpers used by spa-shell.php and api/v1/services/proxy.php
if (!defined('TEST_SVC_URL')) {
    define('TEST_SVC_URL', 'https://internal.example.test/');
}
if (!defined('TEST_SVC_PUBLIC_URL')) {
    define('TEST_SVC_PUBLIC_URL', 'https://public.example.test/');
}
if (!defined('TEST_FALLBACK_URL')) {
    define('TEST_FALLBACK_URL', 'https://fallback.example.test/');
}
assertSame('https://public.example.test', spaPublicServiceUrl('TEST_SVC'), 'PUBLIC_URL overrides internal URL and trims trailing slash');
assertSame('https://fallback.example.test', spaPublicServiceUrl('TEST_FALLBACK'), 'falls back to _URL when _PUBLIC_URL absent');
assertSame('', spaPublicServiceUrl('TEST_MISSING_SVC'), 'missing service constant returns empty string');
assertTrue(is_array(spaProxyServices()), 'spaProxyServices returns an array');

// 7. Pure route-meta resolution (spaResolveRouteMetaWith)
$baseCtx = [
    'lang'         => 'es',
    'uiLang'       => 'en',
    'baseUrl'      => '/sub',
    'isAdmin'      => false,
    'featurePages' => [
        ['slug' => 'boosters', 'title_en' => 'My Boosters', 'title_fr' => 'Mes boosters'],
        ['slug' => 'ownership-history', 'title_en' => 'Ownership History', 'title_fr' => 'Historique ownership'],
    ],
    'getBanner'          => static fn (): array => ['bg_image' => 'assets/hero-bg.webp'],
    'routeMetaResolvers' => [
        static function (string $slug, string $subPath, array $query, string $lang): ?array {
            $id = $slug === 'decks' ? explode('/', $subPath)[0] : '';
            return $id === 'deck-42'
                ? ['title' => "Deck {$id} ({$lang})", 'description' => 'OG desc', 'image' => 'https://cdn.test/d.jpg', 'themeColor' => '#123456', 'oembed' => '/oembed']
                : null;
        },
    ],
    'getNews' => static fn (?string $slug, int $id): ?array => $slug === 'hello'
        ? ['title_es' => 'Hola', 'title_en' => 'Hello', 'excerpt_es' => 'Resumen', 'excerpt_en' => 'Summary', 'image' => 'https://cdn.test/n.jpg']
        : null,
    'getContentPage' => static fn (string $slug): ?array => $slug === 'hidden-draft'
        ? ['title_en' => 'Draft', 'title_fr' => 'Brouillon', 'is_visible' => 0]
        : null,
];

$homeMeta = spaResolveRouteMetaWith('/sub/pages/home', [], $baseCtx);
assertSame('/sub/assets/hero-bg.webp', $homeMeta['preloadImage'], '/pages/home preloads hero banner');

$deckPathMeta = spaResolveRouteMetaWith('/sub/pages/decks/deck-42/description', [], $baseCtx);
assertSame('Deck deck-42 (es)', $deckPathMeta['title'], '/pages/decks/:id resolves deck title');
assertSame('https://cdn.test/d.jpg', $deckPathMeta['image'], '/pages/decks/:id resolves deck OG image');

$newsMeta = spaResolveRouteMetaWith('/sub/pages/news-detail', ['slug' => 'hello'], $baseCtx);
assertSame('Hola', $newsMeta['title'], 'news-detail uses 5-lang $lang before $uiLang');
assertSame('Resumen', $newsMeta['description'], 'news-detail excerpt uses 5-lang $lang');

$coreMeta = spaResolveRouteMetaWith('/sub/pages/projects', [], $baseCtx);
assertSame('Community Projects', $coreMeta['title'], 'core route title aligned with SPA');

$featureMeta = spaResolveRouteMetaWith('/sub/pages/boosters', [], $baseCtx);
assertSame('My Boosters', $featureMeta['title'], 'feature page title resolved from featurePages');

$aliasMeta = spaResolveRouteMetaWith(
    '/sub/pages/custom-alias',
    [],
    ['slugAliasGroups' => [['boosters', 'custom-alias']]] + $baseCtx
);
assertSame('My Boosters', $aliasMeta['title'], 'feature page alias resolves title via slugAliasGroups against featurePages');

$hiddenGuest = spaResolveRouteMetaWith('/sub/pages/hidden-draft', [], $baseCtx);
assertSame(404, $hiddenGuest['status'], 'invisible content page returns 404 to non-admin');

$hiddenAdmin = spaResolveRouteMetaWith('/sub/pages/hidden-draft', [], ['isAdmin' => true] + $baseCtx);
assertSame(200, $hiddenAdmin['status'], 'invisible content page returns 200 to admin');
assertSame('Draft', $hiddenAdmin['title'], 'invisible content page exposes title to admin');

$hiddenFeatureGuest = spaResolveRouteMetaWith(
    '/sub/pages/history',
    [],
    ['hiddenFeatureSlugs' => ['ownership-history']] + $baseCtx
);
assertSame(404, $hiddenFeatureGuest['status'], 'hidden feature alias slug returns 404 to non-admin');
assertSame('noindex, nofollow', $hiddenFeatureGuest['robots'], 'hidden feature alias slug sets noindex');

$hiddenDeckGuest = spaResolveRouteMetaWith(
    '/sub/pages/decks/abc',
    [],
    ['hiddenFeatureSlugs' => ['rebuilder']] + $baseCtx
);
assertSame(404, $hiddenDeckGuest['status'], 'hidden rebuilder slug blocks /pages/decks/:id for non-admin');

$hiddenFeatureAdmin = spaResolveRouteMetaWith(
    '/sub/pages/history',
    [],
    ['isAdmin' => true, 'hiddenFeatureSlugs' => ['ownership-history']] + $baseCtx
);
assertSame(200, $hiddenFeatureAdmin['status'], 'hidden feature slug stays 200 for admin');

$disabledFeatureAdmin = spaResolveRouteMetaWith(
    '/sub/pages/history',
    [],
    ['isAdmin' => true, 'disabledFeatureSlugs' => ['ownership-history']] + $baseCtx
);
assertSame(404, $disabledFeatureAdmin['status'], 'deactivated feature alias returns 404 even for admin');
assertSame('noindex, nofollow', $disabledFeatureAdmin['robots'], 'deactivated feature alias sets noindex');

// 8. Generalized featureSpaHooks slug_aliases & redirects + discover data / shim hygiene
$expandedAliases = spaHiddenFeatureSlugSet(['ownership-history']);
assertTrue(isset($expandedAliases['history']), 'spaHiddenFeatureSlugSet expands ownership aliases via featureSpaHooks');

$hooks = featureSpaHooks();
$qrTarget = null;
foreach ($hooks['redirects'] as $redirectFn) {
    $qrTarget = $redirectFn('/pages/qrscan/', ['r' => 'ALT_CORE_B_AX_01_C', 'l' => 'fr']);
    if ($qrTarget !== null) {
        break;
    }
}
assertTrue(is_string($qrTarget) && str_ends_with($qrTarget, '/pages/card?ref=ALT_CORE_B_AX_01_C&card_lang=fr'), 'card-scan redirect hook resolves /pages/qrscan/');
assertSame(null, $hooks['redirects'][0]('/pages/cards', []), 'card-scan redirect hook returns null on non-qrscan paths');

$rootDir = dirname(__DIR__);
assertTrue(is_dir($rootDir . '/data/discover') && is_file($rootDir . '/data/discover/sections/world.php'), 'discover data moved to data/discover');
$discoverWorldSrc = (string)file_get_contents($rootDir . '/data/discover/sections/world.php');
assertTrue(strpos($discoverWorldSrc, 'altered-catalog.php') !== false, 'data/discover/sections/world.php requires altered-catalog.php before calling alteredData()');
assertSame('https://external.example/en', spaResolveNavUrl('https://external.example/{lang}', 0, false), 'spaResolveNavUrl preserves external URLs without prepending BASE_URL');
assertTrue(is_file($rootDir . '/includes/header.php') && is_file($rootDir . '/includes/footer.php'), 'legacy code-page DS shims exist');
assertTrue(!is_file($rootDir . '/js/pwa.js') && !is_file($rootDir . '/js/discover.js'), 'dead legacy JS files deleted');
