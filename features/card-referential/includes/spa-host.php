<?php
/**
 * Shadow DOM host bootstrap for the card-referential Angular 22 Admin SPA.
 * Used by all cardref-* admin sections (cards, effects, catalog, lore, rulings, history, releases, index, formats, banlists).
 */

/**
 * Pure manifest resolver for features/card-referential/dist/embed-manifest.json.
 *
 * @return array{
 *   base_path: string,
 *   assets_url: string,
 *   api_url: string,
 *   js: list<string>,
 *   css: list<string>,
 *   document_css: list<string>,
 *   error: ?string
 * }
 */
function crResolveSpaManifest(string $featureDir, string $section, string $baseUrl = ''): array
{
    $baseUrl      = rtrim($baseUrl, '/');
    $manifestPath = rtrim($featureDir, '/\\') . DIRECTORY_SEPARATOR . 'dist' . DIRECTORY_SEPARATOR . 'embed-manifest.json';
    $basePath     = $baseUrl . '/admin/feature?section=' . rawurlencode($section);
    $apiUrl       = $baseUrl . '/api/card-referential/';

    if (!is_file($manifestPath)) {
        return [
            'base_path'    => $basePath,
            'assets_url'   => '',
            'api_url'      => $apiUrl,
            'js'           => [],
            'css'          => [],
            'document_css' => [],
            'error'        => 'Card referential admin SPA is not built yet (missing features/card-referential/dist/embed-manifest.json).',
        ];
    }

    $data = json_decode((string) file_get_contents($manifestPath), true);
    if (!is_array($data) || empty($data['js']) || !is_array($data['js'])) {
        return [
            'base_path'    => $basePath,
            'assets_url'   => '',
            'api_url'      => $apiUrl,
            'js'           => [],
            'css'          => [],
            'document_css' => [],
            'error'        => 'Invalid features/card-referential/dist/embed-manifest.json.',
        ];
    }

    $subBase   = trim((string) ($data['base'] ?? 'browser/'), '/');
    $assetsUrl = $baseUrl . '/features/card-referential/dist/' . ($subBase !== '' ? $subBase . '/' : '');
    $prefix    = static fn(string $file): string => $assetsUrl . ltrim($file, '/');

    return [
        'base_path'    => $basePath,
        'assets_url'   => $assetsUrl,
        'api_url'      => $apiUrl,
        'js'           => array_values(array_map($prefix, array_filter((array) $data['js'], 'is_string'))),
        'css'          => array_values(array_map($prefix, array_filter((array) ($data['css'] ?? []), 'is_string'))),
        'document_css' => array_values(array_map($prefix, array_filter((array) ($data['documentCss'] ?? []), 'is_string'))),
        'error'        => null,
    ];
}

/**
 * Design system CSS files injected inside the card-referential ShadowRoot.
 *
 * @return list<string>
 */
function crDesignSystemCssUrls(string $baseUrl = ''): array
{
    $baseUrl = rtrim($baseUrl, '/');
    $root    = dirname(__DIR__, 3);
    $files   = [
        'design-system/css/base.css',
        'design-system/css/components/button.css',
        'design-system/css/components/card.css',
        'design-system/css/components/chips.css',
        'design-system/css/components/drawer.css',
        'design-system/css/components/feedback.css',
        'design-system/css/components/field.css',
        'design-system/css/components/icon.css',
        'design-system/css/components/key.css',
        'design-system/css/components/layout.css',
        'design-system/css/components/listbox.css',
        'design-system/css/components/navigation.css',
        'design-system/css/components/segmented.css',
        'design-system/css/components/tooltip.css',
    ];
    $urls = [];
    foreach ($files as $rel) {
        $abs = $root . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel);
        $v   = is_file($abs) ? '?v=' . (int) filemtime($abs) : '';
        $urls[] = $baseUrl . '/' . $rel . $v;
    }
    return $urls;
}

function crRenderSpaAdminSection(string $section): void
{
    $baseUrl    = defined('BASE_URL') ? (string) BASE_URL : '';
    $featureDir = dirname(__DIR__);
    $resolved   = crResolveSpaManifest($featureDir, $section, $baseUrl);

    if ($resolved['error'] !== null) {
        echo '<div class="alert alert-warning" role="alert">' . h($resolved['error']) . '</div>';
        return;
    }

    foreach ($resolved['document_css'] as $href) {
        echo '<link rel="stylesheet" href="' . h($href) . '">' . "\n";
    }

    $cdnUrl = function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('CDN') : '';
    $communityCdnUrl = function_exists('spaPublicServiceUrl')
        ? (spaPublicServiceUrl('COMMUNITY_CDN') ?: $cdnUrl)
        : $cdnUrl;

    $hostConfig = [
        'version'      => 1,
        'baseUrl'      => rtrim($baseUrl, '/'),
        'siteName'     => function_exists('getSetting') ? (string) (getSetting('site_name') ?: 'AlteredCore') : 'AlteredCore',
        'lang'         => function_exists('getUiLang') ? getUiLang() : 'fr',
        'csrf'         => function_exists('csrfToken') ? csrfToken() : '',
        'services'     => [
            'cards'        => function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('CARDS_API') : '',
            'cdn'          => $cdnUrl,
            'communityCdn' => $communityCdnUrl,
            'uniques'      => function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('UNIQUES_API') : '',
        ],
        'designSystem' => [
            'css' => crDesignSystemCssUrls($baseUrl),
        ],
        'page'         => [
            'plugin'    => 'card-referential',
            'slug'      => $section,
            'basePath'  => $resolved['base_path'],
            'subPath'   => '',
            'assetsUrl' => $resolved['assets_url'],
            'apiUrl'    => $resolved['api_url'],
            'mount'     => 'shadow',
            'css'       => $resolved['css'],
        ],
    ];

    $hostJsPath = $featureDir . DIRECTORY_SEPARATOR . 'assets' . DIRECTORY_SEPARATOR . 'spa-host.js';
    $hostJsUrl  = rtrim($baseUrl, '/') . '/features/card-referential/assets/spa-host.js'
        . (is_file($hostJsPath) ? '?v=' . (int) filemtime($hostJsPath) : '');

    echo '<script id="ac-host-config" type="application/json">'
        . json_encode($hostConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG)
        . '</script>' . "\n";
    echo '<div data-ac-plugin="card-referential" data-ac-mount="shadow">'
        . '<div class="ac-spa-placeholder p-4 text-muted">Loading card referential…</div>'
        . '</div>' . "\n";
    echo '<script src="' . h($hostJsUrl) . '"></script>' . "\n";
    foreach ($resolved['js'] as $src) {
        echo '<script type="module" data-ac-plugin-module="card-referential" src="' . h($src) . '"></script>' . "\n";
    }
}
