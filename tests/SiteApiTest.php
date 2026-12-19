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
assertTrue(!in_array('css/bridges/legacy.css', $sheets, true), 'deprecated legacy.css excluded');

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
assertTrue(count($matches[1]) >= 10, 'expected at least 10 site API routes');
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
assertTrue(!is_dir($rootDir . '/data/discover') && !is_file($rootDir . '/api/v1/site/discover.php'), 'discover migrated natively into Angular');
assertSame('https://external.example/en', spaResolveNavUrl('https://external.example/{lang}', 0, false), 'spaResolveNavUrl preserves external URLs without prepending BASE_URL');
assertTrue(is_file($rootDir . '/includes/header.php') && is_file($rootDir . '/includes/footer.php'), 'legacy code-page DS shims exist');
assertTrue(is_file($rootDir . '/pages/template_code.php'), 'pages/template_code.php starter template exists');
assertTrue(!is_file($rootDir . '/js/pwa.js') && !is_file($rootDir . '/js/discover.js'), 'dead legacy JS files deleted');

// 9. Strict 404 guards on news-detail, unknown subpaths, non-/pages/* paths, custom maintenance title, and relative news image
$missingNews = spaResolveRouteMetaWith('/sub/pages/news-detail', ['slug' => 'does-not-exist'], $baseCtx);
assertSame(404, $missingNews['status'], 'news-detail returns 404 when article is missing');
assertSame('noindex, nofollow', $missingNews['robots'], 'missing news-detail sets noindex');

$relNewsCtx = ['getNews' => static fn (?string $s, int $i): ?array => ['title_en' => 'Local Img', 'excerpt_en' => 'Ex', 'image' => 'uploads/news/pic.webp']] + $baseCtx;
$relNews = spaResolveRouteMetaWith('/sub/pages/news-detail', ['id' => 5], $relNewsCtx);
assertSame('/sub/uploads/news/pic.webp', $relNews['image'], 'news-detail resolves relative image path using ctx baseUrl');

assertSame(404, spaResolveRouteMetaWith('/sub/pages/news-detail/extra', ['slug' => 'hello'], $baseCtx)['status'], 'news-detail rejects unexpected subpath with 404');
assertSame(404, spaResolveRouteMetaWith('/sub/pages/projects/extra', [], $baseCtx)['status'], 'non-subpath core route rejects extra subpath with 404');
assertSame(404, spaResolveRouteMetaWith('/sub/pages/boosters/extra', [], $baseCtx)['status'], 'non-subpath feature route rejects extra subpath with 404');
assertSame(404, spaResolveRouteMetaWith('/sub/not-a-pages-path', [], $baseCtx)['status'], 'non-/pages/* path hitting spa-entry returns 404');
assertSame(200, spaResolveRouteMetaWith('/sub/pages/projects/', [], $baseCtx)['status'], 'trailing slash on valid core route stays 200');

$maintMeta = spaResolveRouteMetaWith('/sub/pages/maintenance', [], ['maintenanceTitle' => 'Custom Maint'] + $baseCtx);
assertSame(200, $maintMeta['status'], 'maintenance route returns 200 metadata');
assertSame('Custom Maint', $maintMeta['title'], 'maintenance route uses custom maintenanceTitle');
assertSame('noindex, nofollow', $maintMeta['robots'], 'maintenance route sets noindex');

// 10. Tracked page slug, maintenance auth bypass, legacy content-page 301, codePageSlugs, and reserved page slug validation
assertSame('index', spaExtractTrackedPageSlug('/', ''), 'tracked slug for / is index');
assertSame('index', spaExtractTrackedPageSlug('/sub/', '/sub'), 'tracked slug for /sub/ is index');
assertSame('index', spaExtractTrackedPageSlug('/sub/pages/home', '/sub'), 'tracked slug for /pages/home is index');
assertSame('decks', spaExtractTrackedPageSlug('/sub/pages/decks/abc-1', '/sub'), 'tracked slug extracts real slug for deep SPA links');
assertSame('news-detail', spaExtractTrackedPageSlug('/pages/news-detail', ''), 'tracked slug preserves hyphenated slug');
assertSame('404', spaExtractTrackedPageSlug('/sub/unknown-url', '/sub'), 'tracked slug for non-/pages/* path is 404');

assertSame(true, spaIsMaintenanceAuthBypassPath('/pages/login', ''), 'login bypasses maintenance 503');
assertSame(false, spaIsMaintenanceAuthBypassPath('/sub/pages/register/', '/sub'), 'register does not bypass maintenance 503');
assertSame(false, spaIsMaintenanceAuthBypassPath('/pages/maintenance', ''), 'maintenance page still receives 503 during maintenance');
assertSame(false, spaIsMaintenanceAuthBypassPath('/pages/decks', ''), 'regular pages receive 503 during maintenance');
assertSame(false, spaIsMaintenanceAuthBypassPath('/pages/login/extra', ''), 'subpath under login does not bypass maintenance 503');

assertSame('/pages/faq?lang=fr', spaContentPageLegacyRedirectUrl('/pages/faq.php?lang=fr', ''), 'content-page redirects direct .php hit preserving query');
assertSame('/sub/pages/faq?a=1', spaContentPageLegacyRedirectUrl('/sub/pages/faq.php?a=1', '/sub'), 'content-page preserves baseUrl on 301 redirect');
assertSame(null, spaContentPageLegacyRedirectUrl('/pages/faq?lang=fr', ''), 'content-page does not redirect extensionless internal rewrite');

$codeSlugsGuest = spaFilterCodePageSlugs(
    [
        ['slug' => 'custom-tool', 'type' => 'code', 'is_visible' => 1],
        ['slug' => 'secret-tool', 'type' => 'code', 'is_visible' => 0],
        ['slug' => 'missing-file', 'type' => 'code', 'is_visible' => 1],
        ['slug' => 'news', 'type' => 'code', 'is_visible' => 1],
        ['slug' => 'faq', 'type' => 'content', 'is_visible' => 1],
    ],
    spaReservedPageSlugSet(),
    static fn (string $s): bool => $s !== 'missing-file',
    false
);
assertSame(['custom-tool'], $codeSlugsGuest, 'codePageSlugs for guest includes only visible existing non-reserved code pages');
$codeSlugsAdmin = spaFilterCodePageSlugs(
    [
        ['slug' => 'custom-tool', 'type' => 'code', 'is_visible' => 1],
        ['slug' => 'secret-tool', 'type' => 'code', 'is_visible' => 0],
    ],
    spaReservedPageSlugSet(),
    static fn (string $s): bool => true,
    true
);
assertSame(['custom-tool', 'secret-tool'], $codeSlugsAdmin, 'codePageSlugs for effective admin includes hidden code pages');

assertSame(null, spaValidateCustomPageSlug('my-custom-tool', 0, ''), 'custom slug passes validation');
assertTrue(spaValidateCustomPageSlug('news', 0, '') !== null, 'creating new page with core SPA slug is rejected');
assertTrue(spaValidateCustomPageSlug('decks', 0, '') !== null, 'creating new page with feature SPA slug is rejected');
assertTrue(spaValidateCustomPageSlug('history', 0, '') !== null, 'creating new page with feature alias slug is rejected');
assertTrue(spaValidateCustomPageSlug('template_code', 0, '') !== null, 'creating new page with core template slug is rejected');
assertSame(null, spaValidateCustomPageSlug('news', 10, 'news'), 'editing existing core SPA metadata without rename is allowed');
assertTrue(spaValidateCustomPageSlug('news-2', 10, 'news') !== null, 'renaming existing core SPA slug is rejected');

// 11. Shortcodes accessibility, code-page header guards, and admin icon/feature hygiene
require_once $rootDir . '/includes/shortcodes.php';
if (!function_exists('h')) {
    function h(string $str): string { return htmlspecialchars($str, ENT_QUOTES, 'UTF-8', false); }
}
if (!function_exists('getLang')) {
    function getLang(): string { return 'en'; }
}
$cardShortcodeHtml = renderShortcodes('[card ref="ALT_CORE_B_AX_01_C" lang="en"] [altered-card-unique ref="ALT_CORE_B_AX_01_U_5" width="120" height="160"]', FeaturePolicy::fromSnapshot([], [], false, ''));
assertSame(2, substr_count($cardShortcodeHtml, 'role="button" tabindex="0"'), 'clickable altered-card-embed shortcodes emit role="button" tabindex="0"');

$alteredJsonSrc = (string)file_get_contents($rootDir . '/features/cards/admin/altered-json.php');
assertSame(false, strpos($alteredJsonSrc, 'fa-solid'), 'features/cards/admin/altered-json.php replaces all fa-solid icons with ac_icon()');
assertTrue(substr_count($alteredJsonSrc, 'ac_icon(') >= 5, 'features/cards/admin/altered-json.php uses ac_icon() for all 5 icons');

$headerShimSrc = (string)file_get_contents($rootDir . '/includes/header.php');
assertTrue(strpos($headerShimSrc, 'checkMaintenance()') !== false, 'includes/header.php enforces checkMaintenance()');
assertTrue(strpos($headerShimSrc, 'trackPageView(') !== false, 'includes/header.php calls trackPageView()');
assertTrue(strpos($headerShimSrc, 'acEvaluateCodePageAccess(') !== false, 'includes/header.php evaluates code-page visibility/template/nav guards');

$cardScanHooksSrc = (string)file_get_contents($rootDir . '/features/card-scan/spa-hooks.php');
assertTrue(strpos($cardScanHooksSrc, "isPageBlocked('qrscan')") !== false, 'features/card-scan/spa-hooks.php checks qrscan blocked state before redirecting');

$adminPagesSrc = (string)file_get_contents($rootDir . '/admin/pages.php');
assertTrue(strpos($adminPagesSrc, 'hiddenSlugSet()') !== false, 'admin/pages.php uses alias-expanded hiddenSlugSet()');
assertTrue(strpos($adminPagesSrc, 'aria-label=') !== false, 'admin/pages.php sets aria-label on icon-only buttons');

$adminFeaturesSrc = (string)file_get_contents($rootDir . '/admin/features.php');
assertTrue(strpos($adminFeaturesSrc, 'hiddenSlugSet()') !== false, 'admin/features.php uses alias-expanded hiddenSlugSet()');

$adminIndexSrc = (string)file_get_contents($rootDir . '/admin/index.php');
assertTrue(strpos($adminIndexSrc, "isCoreAdminSectionActive('community-builders')") !== false, 'admin/index.php hides pending community-builders when rebuilder inactive');

foreach (['admin/community-builders.php', 'admin/community-builders-edit.php'] as $cbFile) {
    $cbSrc = (string)file_get_contents($rootDir . '/' . $cbFile);
    assertTrue(strpos($cbSrc, "isCoreAdminSectionActive('community-builders')") !== false, "{$cbFile} renders inactive-feature banner when rebuilder inactive");
}

// 12. Pure code-page access decision unit assertions (header.php)
$corePagesFixture = [
    'template'      => ['public' => false],
    'template_code' => ['public' => false],
    'rss'           => ['public' => true],
];
assertSame('not_found', acEvaluateCodePageAccess('template_code', $corePagesFixture, false, null, []), 'template_code blocked for guest');
assertSame('not_found', acEvaluateCodePageAccess('template_code', $corePagesFixture, true, null, []), 'template_code blocked even for admin');
assertSame('not_found', acEvaluateCodePageAccess('template', $corePagesFixture, true, null, []), 'template blocked even for admin');
assertSame('allow', acEvaluateCodePageAccess('rss', $corePagesFixture, false, null, []), 'public core page rss allowed for guest');
assertSame('not_found', acEvaluateCodePageAccess('secret-code', $corePagesFixture, false, ['is_visible' => 0], []), 'hidden DB code page blocked for non-admin / previewing admin');
assertSame('allow', acEvaluateCodePageAccess('secret-code', $corePagesFixture, true, ['is_visible' => 0], []), 'hidden DB code page allowed for effective admin');
assertSame('allow', acEvaluateCodePageAccess('public-code', $corePagesFixture, false, ['is_visible' => 1], []), 'visible DB code page allowed without nav item');
assertSame('not_found', acEvaluateCodePageAccess('unregistered', $corePagesFixture, false, null, []), 'unregistered physical PHP file blocked without visible nav item');
assertSame('not_found', acEvaluateCodePageAccess('unregistered', $corePagesFixture, false, null, [['id' => 1, 'url' => '/pages/unregistered', 'is_visible' => 0, 'is_iframe' => 0]]), 'unregistered PHP file with hidden nav item stays blocked');
assertSame('allow', acEvaluateCodePageAccess('unregistered', $corePagesFixture, false, null, [['id' => 1, 'url' => '/pages/unregistered', 'is_visible' => 1, 'is_iframe' => 0]]), 'unregistered PHP file with visible nav item allowed');
assertSame('allow', acEvaluateCodePageAccess('unregistered', $corePagesFixture, true, null, []), 'unregistered PHP file allowed for effective admin');

$evalSrc = (string)file_get_contents($rootDir . '/includes/functions.php');
assertTrue(strpos($evalSrc, 'function canViewAdminPanelEffective()') !== false, 'includes/functions.php defines canViewAdminPanelEffective()');
assertTrue(strpos($evalSrc, 'function checkMaintenance()') !== false, 'includes/functions.php defines checkMaintenance()');

// 13. Security & edge-case guardrails (WPC-001, WPC-004, WPC-010, WPC-025, WNO-027)
$pubHeaderSrc = (string)file_get_contents($rootDir . '/includes/header.php');
assertTrue(strpos($pubHeaderSrc, "SCRIPT_NAME") !== false, 'includes/header.php resolves current page from SCRIPT_NAME (not PHP_SELF alone)');
assertTrue(strpos($pubHeaderSrc, "PATH_INFO") !== false, 'includes/header.php rejects non-empty PATH_INFO');

$htSrc = (string)file_get_contents($rootDir . '/.htaccess');
assertTrue(strpos($htSrc, 'AcceptPathInfo Off') !== false, '.htaccess disables AcceptPathInfo');
assertTrue(strpos($htSrc, 'logs') !== false && strpos($htSrc, '.deploy-hashes') !== false, '.htaccess denies direct access to logs/ and .deploy-hashes/');
assertTrue(strpos($htSrc, 'AC_SITE_ENDPOINT') !== false && strpos($htSrc, 'AC_API_DOMAIN') !== false && strpos($htSrc, 'AC_API_ENDPOINT') !== false, '.htaccess exports router captures via env vars against QSA pollution');
assertTrue(strpos($htSrc, 'includes/_api_router') !== false && strpos($htSrc, 'api/v1/site/_router') !== false && strpos($htSrc, 'api/v1/services/proxy') !== false, '.htaccess blocks direct external HTTP hits to internal routers');
assertTrue(strpos($htSrc, 'pages/tr-card') !== false && strpos($htSrc, '/pages/card') !== false, '.htaccess redirects legacy /pages/tr-card to /pages/card');

$upperMeta = spaResolveRouteMetaWith('/sub/pages/PROJECTS', [], $baseCtx);
assertSame('Community Projects', $upperMeta['title'], 'spaResolveRouteMetaWith matches /pages/ slug case-insensitively');

$arrayQueryMeta = spaResolveRouteMetaWith('/sub/pages/news-detail', ['slug' => ['bad'], 'id' => ['bad']], $baseCtx);
assertTrue(is_array($arrayQueryMeta), 'spaResolveRouteMetaWith safely handles non-scalar slug/id query params');

$protoRelNav = spaSerializeNavItems([['id' => 99, 'label' => 'Proto', 'url' => '//cdn.example.test/x']], [], '/sub');
assertSame('//cdn.example.test/x', $protoRelNav[0]['url'] ?? null, 'spaSerializeNavItems does not prepend baseUrl to protocol-relative URLs');

// Companion SSR metadata checks (WNO-023, WNO-046)
$dsMeta = spaResolveRouteMetaWith('/sub/pages/design-system', [], $baseCtx);
assertSame('noindex, nofollow', $dsMeta['robots'], '/pages/design-system sets robots noindex, nofollow (WNO-023)');
$discEnMeta = spaResolveRouteMetaWith('/sub/pages/discover', [], $baseCtx);
assertSame('A card game, free to play online, maintained by a community.', $discEnMeta['description'], '/pages/discover sets EN SSR description (WNO-046)');
$discFrMeta = spaResolveRouteMetaWith('/sub/pages/discover', [], ['uiLang' => 'fr'] + $baseCtx);
assertSame('Un jeu de cartes, gratuit en ligne, maintenu par une communauté.', $discFrMeta['description'], '/pages/discover sets FR SSR description (WNO-046)');

// 14. Exact feature-page match before alias fallback, draft page section check, noindex routes, manifest updates
$exactVsAlias = spaResolveRouteMetaWith(
    '/sub/pages/alias-slug',
    [],
    [
        'slugAliasGroups' => [['primary-slug', 'alias-slug']],
        'featurePages'    => [
            ['slug' => 'primary-slug', 'title_en' => 'Primary Title', 'title_fr' => 'Titre principal'],
            ['slug' => 'alias-slug', 'title_en' => 'Alias Exact Title', 'title_fr' => 'Titre alias exact'],
        ],
    ] + $baseCtx
);
assertSame('Alias Exact Title', $exactVsAlias['title'], 'spaResolveRouteMetaWith prefers exact slug match over alias match');

$draftNoPagesPerm = spaResolveRouteMetaWith('/sub/pages/hidden-draft', [], ['isAdmin' => true, 'canViewDraftPages' => false] + $baseCtx);
assertSame(404, $draftNoPagesPerm['status'], 'spaResolveRouteMetaWith hides draft page when canViewDraftPages=false even if isAdmin=true');

foreach (['login', 'register', 'account', 'feedback', 'iframe'] as $noindexSlug) {
    $niMeta = spaResolveRouteMetaWith('/sub/pages/' . $noindexSlug, [], $baseCtx);
    assertSame('noindex, nofollow', $niMeta['robots'], "/pages/{$noindexSlug} sets noindex, nofollow");
}

$manifestJson = json_decode((string)file_get_contents($rootDir . '/includes/features-manifest.json'), true);
assertSame([['decks', 'rebuilder']], $manifestJson['features']['rebuilder']['slug_aliases'] ?? null, 'rebuilder.slug_aliases narrowed to decks/rebuilder');
$eventsPages = $manifestJson['features']['events']['pages'] ?? [];
$bgaPage = null;
foreach ($eventsPages as $ep) {
    if (($ep['slug'] ?? '') === 're-bga-json-download') {
        $bgaPage = $ep;
        break;
    }
}
assertSame(true, $bgaPage['admin_only'] ?? null, 're-bga-json-download marked admin_only: true in features-manifest.json');
