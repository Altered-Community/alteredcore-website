<?php
// Unified Full-SPA build manifest, preload computation, and script-src policy (includes/spa-shell.php).
if (!defined('BASE_URL')) define('BASE_URL', '');
require_once __DIR__ . '/../includes/spa-shell.php';

$dir = sys_get_temp_dir() . '/ac-spa-preload-' . getmypid();
@mkdir($dir . '/dist', 0777, true);
$manifestFile = $dir . '/dist/app-manifest.json';
$writeManifest = function (array $m) use ($manifestFile): void {
    file_put_contents($manifestFile, json_encode($m));
};
$assets = '/frontend/dist/browser/';

$writeManifest([
    'version' => 2,
    'base'    => 'browser/',
    'js'      => ['polyfills-A.js', 'main-B.js'],
    'css'     => ['app.css?v=1'],
    'cardFontsCss' => ['card-fonts.css?v=2'],
    'preload' => [
        '*'       => ['chunk-boot.js', 'chunk-shared.js'],
        'lang:en' => ['chunk-shared.js', 'chunk-en.js'],
        'bad'     => ['../escape.js', '/abs.js', 'style.css', 42],
    ],
]);

$manifest = spaReadAppManifest($manifestFile, '');
assertSame(null, $manifest['error'], 'valid manifest loads without error');
assertSame([$assets . 'polyfills-A.js', $assets . 'main-B.js'], $manifest['js'], 'JS entrypoints resolved under assets URL');
assertSame([$assets . 'app.css?v=1'], $manifest['css'], 'CSS resolved under assets URL');
assertSame([$assets . 'card-fonts.css?v=2'], $manifest['card_fonts_css'], 'cardFontsCss resolved under assets URL');

assertSame([
    ['href' => $assets . 'polyfills-A.js', 'as' => 'module'],
    ['href' => $assets . 'main-B.js', 'as' => 'module'],
    ['href' => $assets . 'chunk-boot.js', 'as' => 'module'],
    ['href' => $assets . 'chunk-shared.js', 'as' => 'module'],
    ['href' => $assets . 'app.css?v=1', 'as' => 'style'],
], spaShellPreloads($manifest, 'fr'), 'French preloads include entry modules, "*", and app CSS once each');

$enHrefs = array_column(spaShellPreloads($manifest, 'en'), 'href');
assertTrue(in_array($assets . 'chunk-en.js', $enHrefs, true), 'English preloads include lang:en chunk');
assertSame(
    count($enHrefs),
    count(array_unique($enHrefs)),
    'Duplicate chunk shared between * and lang:en is deduplicated'
);

assertSame([], $manifest['preload']['bad'] ?? [], 'paths outside build, absolute paths, and non-JS entries are dropped');

$writeManifest(['version' => 2, 'js' => ['../bad.js']]);
$badManifest = spaReadAppManifest($manifestFile, '');
assertTrue($badManifest['error'] !== null, 'unsafe js path fails manifest validation');

@unlink($manifestFile);
$missing = spaReadAppManifest($manifestFile, '');
assertTrue($missing['error'] !== null, 'missing manifest reports error');
assertSame([], spaShellPreloads($missing, 'fr'), 'missing manifest yields empty preloads');

@rmdir($dir . '/dist');
@rmdir($dir);
