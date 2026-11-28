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

// 4. Nav serialization preserves hierarchy and flags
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
        ],
    ],
]);
assertSame(7, $serialized[0]['id'], 'nav id preserved');
assertSame(true, $serialized[0]['isBlank'], 'is_blank converted to bool');
assertSame(false, $serialized[0]['isSeparator'], 'missing flag defaults false');
assertSame('New', $serialized[0]['children'][0]['label'], 'children serialized recursively');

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
