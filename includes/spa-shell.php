<?php
/**
 * Unified Angular 22 Full-SPA shell helpers:
 * - Reads `frontend/dist/app-manifest.json`
 * - Builds the initial `#ac-bootstrap` JSON payload
 * - Resolves server-side SEO / OpenGraph / oEmbed metadata and HTTP status codes
 */

require_once __DIR__ . '/features.php';
require_once __DIR__ . '/service-client.php';

const SPA_APP_CONTRACT_VERSION = 2;

function spaShellSafePath(string $path): ?string
{
    $path = str_replace('\\', '/', $path);
    if ($path === '' || $path[0] === '/' || strpos($path, '..') !== false || strpos($path, "\0") !== false) {
        return null;
    }
    return $path;
}

/**
 * Design system stylesheets loaded in `<head>` for the public Angular 22 Full-SPA (no Bootstrap bridge).
 *
 * @return string[]
 */
function spaShellDocumentStylesheets(): array
{
    return array_merge(
        ['fonts/fonts.css', 'tokens/tokens.css', 'css/base.css'],
        dsComponentFiles(),
        ['icons/fa-shim.css']
    );
}

/**
 * Reads and validates `frontend/dist/app-manifest.json`.
 *
 * @return array{error: ?string, assets_url: string, js: string[], css: string[], card_fonts_css: string[], preload: array<string, string[]>}
 */
function spaReadAppManifest(?string $manifestFile = null, ?string $baseUrl = null): array
{
    $root = dirname(__DIR__);
    $file = $manifestFile ?? ($root . '/frontend/dist/app-manifest.json');
    $base = $baseUrl ?? (defined('BASE_URL') ? BASE_URL : '');
    $empty = [
        'error'          => null,
        'assets_url'     => '',
        'js'             => [],
        'css'            => [],
        'card_fonts_css' => [],
        'preload'        => [],
    ];
    if (!is_file($file)) {
        return ['error' => 'build manifest not found (frontend/dist/app-manifest.json)'] + $empty;
    }
    $m = json_decode((string)file_get_contents($file), true);
    if (!is_array($m) || empty($m['js']) || !is_array($m['js'])) {
        return ['error' => 'invalid build manifest'] + $empty;
    }

    $subBase = trim(str_replace('\\', '/', (string)($m['base'] ?? 'browser/')), '/');
    if ($subBase !== '' && spaShellSafePath($subBase) === null) {
        return ['error' => 'invalid base path'] + $empty;
    }

    $assetsUrl = rtrim($base, '/') . '/frontend/dist/' . ($subBase !== '' ? $subBase . '/' : '');
    $files = [];
    foreach (['js', 'css', 'cardFontsCss'] as $key) {
        $files[$key] = [];
        foreach ((array)($m[$key] ?? []) as $f) {
            $safe = is_string($f) ? spaShellSafePath($f) : null;
            if ($safe === null) {
                return ['error' => "invalid file in build manifest ({$key})"] + $empty;
            }
            $files[$key][] = $assetsUrl . $safe;
        }
    }

    $preload = [];
    foreach ((is_array($m['preload'] ?? null) ? $m['preload'] : []) as $key => $list) {
        if (!is_string($key) || !is_array($list)) {
            continue;
        }
        foreach ($list as $f) {
            $safe = is_string($f) && substr($f, -3) === '.js' ? spaShellSafePath($f) : null;
            if ($safe !== null) {
                $preload[$key][] = $assetsUrl . $safe;
            }
        }
    }

    return [
        'error'          => null,
        'assets_url'     => $assetsUrl,
        'js'             => $files['js'],
        'css'            => $files['css'],
        'card_fonts_css' => $files['cardFontsCss'],
        'preload'        => $preload,
    ];
}

/**
 * Computes `<link rel="modulepreload">` / `<link rel="preload">` hints for the active manifest and UI language.
 *
 * @param array{error: ?string, js: string[], css: string[], preload: array<string, string[]>} $manifest
 * @return array<int, array{href: string, as: string}>
 */
function spaShellPreloads(array $manifest, string $uiLang): array
{
    if (($manifest['error'] ?? null) !== null) {
        return [];
    }
    $modules = $manifest['js'];
    foreach (['*', 'lang:' . $uiLang] as $key) {
        $modules = array_merge($modules, $manifest['preload'][$key] ?? []);
    }
    $out = [];
    foreach (array_values(array_unique($modules)) as $href) {
        $out[] = ['href' => $href, 'as' => 'module'];
    }
    foreach ($manifest['css'] as $href) {
        $out[] = ['href' => $href, 'as' => 'style'];
    }
    return $out;
}

function spaResolveNavUrl(string $rawUrl, int $id, bool $isIframe): string
{
    $base = defined('BASE_URL') ? (string)BASE_URL : '';
    if ($isIframe && $id > 0) {
        return $base . '/pages/iframe?nav=' . $id;
    }
    if ($rawUrl === '' || $rawUrl === '#') {
        return $rawUrl;
    }
    if (function_exists('resolveUrlLang')) {
        $resolved = resolveUrlLang($rawUrl);
    } else {
        $lang     = function_exists('getLang') ? (string)getLang() : 'en';
        $fullMap  = ['en' => 'en-us', 'fr' => 'fr-fr', 'es' => 'es-es', 'it' => 'it-it', 'de' => 'de-de'];
        $langFull = $fullMap[$lang] ?? 'en-us';
        $resolved = str_replace(
            ['{lang}', '{LANG}', '{langfull}', '{LANGFULL}'],
            [$lang, strtoupper($lang), $langFull, strtoupper($langFull)],
            $rawUrl
        );
    }
    if ($base !== '' && $resolved[0] === '/' && strpos($resolved, '//') !== 0 && strpos($resolved, $base . '/') !== 0 && $resolved !== $base) {
        return $base . $resolved;
    }
    return $resolved;
}

function spaUrlPageSlug(string $url, string $baseUrl = ''): ?string
{
    return FeaturePolicy::extractUrlPageSlug($url, $baseUrl);
}

/**
 * @param array<string, true> $blockedSlugSet
 * @return array<int, array<string, mixed>>
 */
function spaSerializeNavItems(array $items, array $blockedSlugSet = [], ?string $baseUrl = null): array
{
    $base   = $baseUrl ?? (defined('BASE_URL') ? (string)BASE_URL : '');
    $policy = FeaturePolicy::fromSnapshot([], array_keys($blockedSlugSet), false, $base);
    return $policy->filterNavItems($items, 'spaResolveNavUrl');
}

/**
 * Core SPA page slugs routed unconditionally to `spa-entry.php` (never backed by `pages/{slug}.php`).
 *
 * @return array<string, true>
 */
function spaCoreSpaSlugSet(): array
{
    static $set = null;
    if ($set === null) {
        $slugs = [
            'index', 'home', 'news', 'news-detail', 'projects', 'discover',
            'login', 'register', 'account', 'feedback', 'privacy', 'iframe',
            'design-system', 'maintenance', '404',
        ];
        $set = array_fill_keys($slugs, true);
    }
    return $set;
}

/**
 * All reserved slugs that cannot be created as custom admin pages (core pages + feature pages/aliases).
 *
 * @return array<string, true>
 */
function spaReservedPageSlugSet(): array
{
    static $set = null;
    if ($set === null) {
        $__corePages = [];
        $coreFile = __DIR__ . '/core-pages.php';
        if (is_file($coreFile)) {
            require $coreFile;
        }
        $set = spaCoreSpaSlugSet();
        foreach (array_keys($__corePages) as $s) {
            $set[strtolower((string)$s)] = true;
        }
        foreach (array_keys(FeaturePolicy::knownPageSlugSet()) as $s) {
            $set[strtolower((string)$s)] = true;
        }
    }
    return $set;
}

/**
 * Pure filter for admin-created `type='code'` PHP page slugs exposed in `#ac-bootstrap` (`flags.codePageSlugs`).
 * Excludes core/feature reserved slugs, enforces visibility for non-admins, and verifies physical file existence.
 *
 * @param array<int, array<string, mixed>> $dbRows
 * @param array<string, true> $reservedSet
 * @param callable(string): bool $fileExists
 * @return string[]
 */
function spaFilterCodePageSlugs(array $dbRows, array $reservedSet, callable $fileExists, bool $isAdmin): array
{
    $slugs = [];
    foreach ($dbRows as $row) {
        if (($row['type'] ?? 'code') !== 'code') {
            continue;
        }
        if (!$isAdmin && (int)($row['is_visible'] ?? 0) !== 1) {
            continue;
        }
        $slug = strtolower(trim((string)($row['slug'] ?? '')));
        if ($slug === '' || !preg_match('/^[a-z0-9_-]+$/', $slug)) {
            continue;
        }
        if (isset($reservedSet[$slug])) {
            continue;
        }
        if (!$fileExists($slug)) {
            continue;
        }
        $slugs[$slug] = true;
    }
    $out = array_keys($slugs);
    sort($out);
    return $out;
}

/**
 * Live list of admin-created physical PHP code page slugs (`pages/{slug}.php`) that Angular
 * should navigate to natively instead of handling in the SPA router.
 *
 * @return string[]
 */
function spaCodePageSlugs(bool $isAdmin = false, ?string $pagesDir = null): array
{
    $dir = rtrim($pagesDir ?? (dirname(__DIR__) . '/pages'), '/\\');
    if (!function_exists('getDB') || !function_exists('q')) {
        return [];
    }
    try {
        $sql  = $isAdmin
            ? "SELECT slug, type, is_visible FROM {pages} WHERE type = 'code' ORDER BY slug ASC"
            : "SELECT slug, type, is_visible FROM {pages} WHERE type = 'code' AND is_visible = 1 ORDER BY slug ASC";
        $rows = getDB()->query(q($sql))->fetchAll(PDO::FETCH_ASSOC);
    } catch (Exception $e) {
        return [];
    }
    return spaFilterCodePageSlugs(
        $rows,
        spaReservedPageSlugSet(),
        static fn (string $slug): bool => is_file($dir . DIRECTORY_SEPARATOR . $slug . '.php'),
        $isAdmin
    );
}

/**
 * Strip a leading `BASE_URL` prefix from `$path` while preserving the remainder verbatim.
 */
function spaStripBaseUrl(string $path, string $baseUrl = ''): string
{
    $base = rtrim($baseUrl, '/');
    if ($base !== '' && ($path === $base || strpos($path, $base . '/') === 0)) {
        return substr($path, strlen($base));
    }
    return $path;
}

/**
 * Derive the real page slug recorded in `{page_views}` from `REQUEST_URI` (instead of `'spa-entry'`).
 */
function spaExtractTrackedPageSlug(string $requestPath, string $baseUrl = ''): string
{
    $rel = '/' . ltrim(spaStripBaseUrl($requestPath, $baseUrl), '/');
    $relTrimmed = $rel === '/' ? '/' : rtrim($rel, '/');

    if ($relTrimmed === '/' || $relTrimmed === '/index.php' || $relTrimmed === '/pages/index' || $relTrimmed === '/pages/home') {
        return 'index';
    }
    if (preg_match('#^/pages/([a-z0-9_-]+)(?:/|$)#i', $relTrimmed, $m)) {
        return strtolower($m[1]);
    }
    return '404';
}

/**
 * True when `$requestPath` targets an auth route allowed through during maintenance mode without HTTP 503
 * (so admins can sign in; `/pages/maintenance` itself still returns HTTP 503 during maintenance).
 */
function spaIsMaintenanceAuthBypassPath(string $requestPath, string $baseUrl = ''): bool
{
    $rel = spaStripBaseUrl($requestPath, $baseUrl);
    $relTrimmed = '/' . ltrim(rtrim($rel, '/'), '/');
    return in_array($relTrimmed, ['/pages/login'], true);
}

/**
 * When a legacy `pages/{slug}.php` content stub on disk is requested directly with `.php` in `REQUEST_URI`,
 * compute the extensionless 301 target URL (preserving `BASE_URL` and query string). Returns null for
 * extensionless internal rewrites so there is never a redirect loop.
 */
function spaContentPageLegacyRedirectUrl(string $requestUri, string $baseUrl = ''): ?string
{
    $path  = (string)(parse_url($requestUri, PHP_URL_PATH) ?? '');
    $query = (string)(parse_url($requestUri, PHP_URL_QUERY) ?? '');
    $base  = rtrim($baseUrl, '/');
    $rel   = spaStripBaseUrl($path, $base);
    if (!preg_match('#^/pages/([a-z0-9_-]+)\.php$#i', $rel, $m)) {
        return null;
    }
    $slug = strtolower($m[1]);
    return $base . '/pages/' . $slug . ($query !== '' ? '?' . $query : '');
}

/**
 * Page slug a menu URL points at: `/pages/{slug}/...` gives `{slug}`, otherwise the file name.
 */
function navUrlPage(string $url): string
{
    $path = (string)(parse_url($url, PHP_URL_PATH) ?: '');
    if (preg_match('#/pages/([a-z0-9_-]+)/#', $path . '/', $m)) {
        return $m[1];
    }
    return basename($path, '.php');
}

/**
 * Pure access-control decision for standalone PHP code pages served through includes/header.php.
 * Returns 'allow' or 'not_found'.
 *
 * @param array<string, array{public: bool}> $corePages
 * @param array<string, mixed>|null $dbPageRow
 * @param array<int, array<string, mixed>> $navRows
 */
function acEvaluateCodePageAccess(
    string $currentPage,
    array $corePages,
    bool $isEffectiveAdmin,
    ?array $dbPageRow,
    array $navRows,
    int $iframeNavId = 0
): string {
    // Non-public core templates (e.g. template, template_code) are always blocked, even for admins.
    if (isset($corePages[$currentPage]) && empty($corePages[$currentPage]['public'])) {
        return 'not_found';
    }
    if ($isEffectiveAdmin) {
        return 'allow';
    }
    if (isset($corePages[$currentPage]) && !empty($corePages[$currentPage]['public'])) {
        return 'allow';
    }
    if ($dbPageRow !== null) {
        return ((int)($dbPageRow['is_visible'] ?? 0) === 1) ? 'allow' : 'not_found';
    }
    // Unregistered physical PHP file: allow only if explicitly linked by a visible nav_items row.
    foreach ($navRows as $nr) {
        if ((int)($nr['is_visible'] ?? 0) !== 1) {
            continue;
        }
        if (!empty($nr['is_iframe'])) {
            if ($currentPage === 'iframe' && $iframeNavId === (int)($nr['id'] ?? 0)) {
                return 'allow';
            }
        } elseif ($currentPage === navUrlPage((string)($nr['url'] ?? ''))) {
            return 'allow';
        }
    }
    return 'not_found';
}

/**
 * Validate a custom admin page slug against reserved core/feature routes.
 * Returns null if valid, or an English error message when rejected.
 */
function spaValidateCustomPageSlug(string $slug, int $existingPageId = 0, string $origSlug = ''): ?string
{
    if (!preg_match('/^[a-z0-9][a-z0-9\-]*$/', $slug)) {
        return 'Slug must start with a letter or digit and contain only lowercase letters, numbers, and hyphens.';
    }
    $coreSpa = spaCoreSpaSlugSet();
    if ($existingPageId > 0 && isset($coreSpa[$origSlug])) {
        return $slug === $origSlug ? null : 'Core SPA page slugs cannot be renamed.';
    }
    if ($existingPageId === 0 || $slug !== $origSlug) {
        $reserved = spaReservedPageSlugSet();
        if (isset($reserved[$slug])) {
            return 'Slug "' . $slug . '" is reserved for a core or feature route and cannot be used.';
        }
    }
    return null;
}

/**
 * Canonical fallback user-menu items used when `{user_menu_items}` cannot be queried.
 *
 * @return array<int, array<string, mixed>>
 */
function acDefaultUserMenuItems(string $lang = 'en'): array
{
    $isFr = ($lang === 'fr');
    return [
        ['type' => 'system',    'system_key' => 'email_display', 'label' => '',                                  'url' => null, 'icon' => null,          'is_visible' => 1, 'admin_only' => 0],
        ['type' => 'system',    'system_key' => 'account',       'label' => $isFr ? 'Mon compte' : 'My account', 'url' => null, 'icon' => 'circle-user', 'is_visible' => 1, 'admin_only' => 0],
        ['type' => 'system',    'system_key' => 'admin',         'label' => 'Admin',                             'url' => null, 'icon' => 'gauge',       'is_visible' => 1, 'admin_only' => 1],
        ['type' => 'separator', 'system_key' => null,            'label' => '',                                  'url' => null, 'icon' => null,          'is_visible' => 1, 'admin_only' => 0],
        ['type' => 'system',    'system_key' => 'theme',         'label' => $isFr ? 'Thème' : 'Theme',           'url' => null, 'icon' => 'contrast',    'is_visible' => 1, 'admin_only' => 0],
        ['type' => 'system',    'system_key' => 'language',      'label' => $isFr ? 'Langue' : 'Language',       'url' => null, 'icon' => 'globe',       'is_visible' => 1, 'admin_only' => 0],
        ['type' => 'separator', 'system_key' => null,            'label' => '',                                  'url' => null, 'icon' => null,          'is_visible' => 1, 'admin_only' => 0],
        ['type' => 'system',    'system_key' => 'logout',        'label' => $isFr ? 'Déconnexion' : 'Sign out',  'url' => null, 'icon' => 'log-out',     'is_visible' => 1, 'admin_only' => 0],
    ];
}

/**
 * Normalize raw `{user_menu_items}` rows (including hidden rows for upgrade detection):
 * - Synthesizes `admin`, `theme`, `language` when completely absent from a pre-migration DB
 *   (rows present with `is_visible = 0` stay hidden as configured).
 * - Resolves `label_{$lang}` with fallback to `label_en`.
 * - Returns only rows where `is_visible` is truthy.
 *
 * @param array<int, array<string, mixed>> $allRows
 * @return array<int, array<string, mixed>>
 */
function acFinalizeUserMenuRows(array $allRows, string $lang = 'en'): array
{
    if ($allRows === []) {
        return [];
    }
    $isFr = ($lang === 'fr');
    $existingKeys = [];
    foreach ($allRows as $r) {
        if (($r['type'] ?? '') === 'system' && !empty($r['system_key'])) {
            $existingKeys[(string)$r['system_key']] = true;
        }
    }

    $rows = array_values($allRows);

    if (!isset($existingKeys['admin'])) {
        $adminRow = [
            'type'       => 'system',
            'system_key' => 'admin',
            'label'      => 'Admin',
            'url'        => null,
            'icon'       => 'gauge',
            'is_visible' => 1,
            'admin_only' => 1,
        ];
        $insertAt = null;
        foreach ($rows as $idx => $r) {
            if (($r['type'] ?? '') === 'system' && ($r['system_key'] ?? '') === 'account') {
                $insertAt = $idx + 1;
                break;
            }
        }
        if ($insertAt === null) {
            foreach ($rows as $idx => $r) {
                if (($r['type'] ?? '') === 'system' && ($r['system_key'] ?? '') === 'email_display') {
                    $insertAt = $idx + 1;
                    break;
                }
            }
        }
        array_splice($rows, $insertAt ?? 0, 0, [$adminRow]);
    }

    $needTheme = !isset($existingKeys['theme']);
    $needLang  = !isset($existingKeys['language']);
    if ($needTheme || $needLang) {
        $logoutIdx = null;
        foreach ($rows as $idx => $r) {
            if (($r['type'] ?? '') === 'system' && ($r['system_key'] ?? '') === 'logout') {
                $logoutIdx = $idx;
                break;
            }
        }
        $insertAt  = $logoutIdx ?? count($rows);
        $toInsert  = [];
        $hasBefore = $insertAt > 0;
        $prevIsSep = $hasBefore && (($rows[$insertAt - 1]['type'] ?? '') === 'separator');
        if ($hasBefore && !$prevIsSep) {
            $toInsert[] = ['type' => 'separator', 'system_key' => null, 'label' => '', 'url' => null, 'icon' => null, 'is_visible' => 1, 'admin_only' => 0];
        }
        if ($needTheme) {
            $toInsert[] = ['type' => 'system', 'system_key' => 'theme', 'label' => $isFr ? 'Thème' : 'Theme', 'url' => null, 'icon' => 'contrast', 'is_visible' => 1, 'admin_only' => 0];
        }
        if ($needLang) {
            $toInsert[] = ['type' => 'system', 'system_key' => 'language', 'label' => $isFr ? 'Langue' : 'Language', 'url' => null, 'icon' => 'globe', 'is_visible' => 1, 'admin_only' => 0];
        }
        if ($logoutIdx !== null) {
            $toInsert[] = ['type' => 'separator', 'system_key' => null, 'label' => '', 'url' => null, 'icon' => null, 'is_visible' => 1, 'admin_only' => 0];
        }
        array_splice($rows, $insertAt, 0, $toInsert);
    }

    $visible = [];
    foreach ($rows as $r) {
        if (array_key_exists('is_visible', $r) && !(int)$r['is_visible']) {
            continue;
        }
        $label = trim((string)($r['label'] ?? ''));
        if ($label === '') {
            $langLabel = trim((string)($r['label_' . $lang] ?? ''));
            $enLabel   = trim((string)($r['label_en'] ?? ''));
            $label     = $langLabel !== '' ? $langLabel : $enLabel;
        }
        $sysKey    = isset($r['system_key']) && $r['system_key'] !== '' ? (string)$r['system_key'] : null;
        $adminOnly = (!empty($r['admin_only']) || (($r['type'] ?? '') === 'system' && $sysKey === 'admin')) ? 1 : 0;
        $visible[] = [
            'id'         => isset($r['id']) ? (int)$r['id'] : 0,
            'type'       => (string)($r['type'] ?? 'link'),
            'system_key' => $sysKey,
            'label'      => $label,
            'url'        => $r['url'] ?? null,
            'icon'       => $r['icon'] ?? null,
            'admin_only' => $adminOnly,
        ];
    }
    return $visible;
}

/**
 * Full initial state payload embedded as `#ac-bootstrap` and returned by `GET /api/v1/site/bootstrap`.
 *
 * @return array<string, mixed>
 */
function spaSiteBootstrapPayload(bool $consumeFlash = true, ?bool $isAdminOverride = null): array
{
    $kcMode  = defined('KC_URL') && KC_URL !== '';
    $userId  = kcCurrentUserId();
    $isAdmin = $isAdminOverride ?? (
        function_exists('canViewAdminPanelEffective')
            ? canViewAdminPanelEffective()
            : canViewAdminPanel()
    );
    $user = null;
    if ($userId > 0) {
        $u    = kcUser();
        $user = [
            'id'       => $userId,
            'username' => (string)($u['username'] ?? ''),
            'email'    => ($u['email'] ?? '') !== '' ? (string)$u['email'] : null,
            'sub'      => ($u['sub'] ?? '') !== '' ? (string)$u['sub'] : null,
            'isAdmin'  => $isAdmin,
        ];
    } elseif (function_exists('adminSessionIsValid') && adminSessionIsValid()) {
        $user = [
            'id'       => (int)($_SESSION['user_id'] ?? 0),
            'username' => (string)($_SESSION['admin_username'] ?? $_SESSION['local_username'] ?? 'admin'),
            'email'    => null,
            'sub'      => null,
            'isAdmin'  => $isAdmin,
        ];
    }

    $services = [
        'cards'        => spaPublicServiceUrl('CARDS_API'),
        // Intentionally falls back to the public read-only CardApi host when CARDAPI_URL /
        // CARDAPI_PUBLIC_URL are left empty (e.g. preprod/local dev without a local CardApi);
        // admin referential endpoints still require an explicit CARDAPI_URL + CARDAPI_ADMIN_KEY.
        'cardApi'      => spaPublicServiceUrl('CARDAPI') ?: 'https://cardapi.altered.re',
        'cdn'          => spaPublicServiceUrl('CDN'),
        'communityCdn' => spaPublicServiceUrl('COMMUNITY_CDN') ?: spaPublicServiceUrl('CDN'),
        'uniques'      => spaPublicServiceUrl('UNIQUES_API'),
    ];
    foreach (array_keys(spaProxyServices()) as $name) {
        if (!featureServiceAvailable($name)) {
            continue;
        }
        $services[$name] = BASE_URL . '/api/v1/services/' . $name;
    }

    $uiLang = getUiLang();
    $lang   = getLang();

    $policy               = FeaturePolicy::current($isAdmin);
    $spaHooks             = $policy->spaHooks();
    $disabledFeatures     = $policy->disabledFeatureIds();
    $disabledFeatureSlugs = array_values(array_keys($policy->disabledSlugSet()));
    $hiddenFeatureSlugs   = array_values(array_keys($policy->hiddenSlugSet()));

    $sidebar  = $policy->filterSidebarItems(getSidebarItems(), 'spaResolveNavUrl');
    $userMenu = $policy->filterUserMenuItems(getUserMenuItems(), 'spaResolveNavUrl');

    $footerCols = [
        ['title' => '', 'content' => '', 'links' => []],
        ['title' => '', 'content' => '', 'links' => []],
        ['title' => '', 'content' => '', 'links' => []],
        ['title' => '', 'content' => '', 'links' => []],
    ];
    for ($col = 1; $col <= 4; $col++) {
        $footerCols[$col - 1]['title']   = (string)(getSetting('footer_col' . $col . '_title_' . $uiLang) ?: '');
        $colContent                      = (string)(getSetting('footer_col' . $col . '_content_' . $uiLang) ?: '');
        $footerCols[$col - 1]['content'] = $policy->sanitizeHtmlLinks($colContent);
    }
    foreach ($policy->filterFooterLinks(getFooterLinks()) as $fl) {
        $c = (int)($fl['column_num'] ?? 2);
        if ($c < 1 || $c > 4) {
            $c = 2;
        }
        $footerCols[$c - 1]['links'][] = [
            'id'     => (int)($fl['id'] ?? 0),
            'column' => $c,
            'label'  => (string)($fl['label'] ?? ''),
            'url'    => (string)($fl['url'] ?? ''),
            'icon'   => (string)($fl['icon'] ?? ''),
        ];
    }

    $consentDefault = $uiLang === 'fr'
        ? 'Ce site utilise des cookies nécessaires à son fonctionnement (session, préférence de langue). Aucun cookie de suivi ou publicitaire n\'est utilisé.'
        : 'This site uses cookies necessary for it to function (session, language preference). No tracking or advertising cookies are used.';
    $consentMsg = getSetting('cookie_consent_' . $lang);
    if ($consentMsg === '') {
        $consentMsg = $consentDefault;
    }

    $rightsDefault = $uiLang === 'fr' ? 'Tous droits réservés.' : 'All rights reserved.';
    $flash = $consumeFlash ? getFlash() : ($_SESSION['flash'] ?? null);
    $maint = function_exists('maintenanceContent')
        ? maintenanceContent($uiLang)
        : [
            'title' => $uiLang === 'fr' ? 'Maintenance en cours' : 'Under Maintenance',
            'text'  => $uiLang === 'fr'
                ? 'Le site est temporairement indisponible. Merci de revenir bientôt.'
                : 'The site is temporarily unavailable. Please come back soon.',
        ];

    $flagsBase = [
        'isAdmin'              => $isAdmin,
        'collectionMode'       => false,
        'showNewsletter'       => defined('SHOW_NEWSLETTER') && (bool)SHOW_NEWSLETTER,
        'hiddenFeatureSlugs'   => $hiddenFeatureSlugs,
        'disabledFeatures'     => $disabledFeatures,
        'disabledFeatureSlugs' => $disabledFeatureSlugs,
        'maintenanceEnabled'   => getSetting('maintenance_enabled') === '1',
        'maintenanceTitle'     => $maint['title'],
        'maintenanceText'      => $maint['text'],
        'codePageSlugs'        => spaCodePageSlugs($isAdmin),
    ];

    $rawLogoPath = getSetting('logo_path');
    $logoWidth   = null;
    $logoHeight  = null;
    if ($rawLogoPath !== '' && strpos($rawLogoPath, 'http://') !== 0 && strpos($rawLogoPath, 'https://') !== 0) {
        $safeLogoRel = spaShellSafePath(ltrim($rawLogoPath, '/'));
        $logoFile = $safeLogoRel !== null ? (dirname(__DIR__) . '/' . $safeLogoRel) : '';
        if ($logoFile !== '' && is_file($logoFile)) {
            $logoSize = @getimagesize($logoFile);
            if (is_array($logoSize) && !empty($logoSize[0]) && !empty($logoSize[1])) {
                $logoWidth  = (int)$logoSize[0];
                $logoHeight = (int)$logoSize[1];
            }
        }
    }

    $kcOrigin = null;
    if ($kcMode) {
        $kcParts = parse_url((string)KC_URL);
        if (is_array($kcParts) && !empty($kcParts['scheme']) && !empty($kcParts['host'])) {
            $kcOrigin = strtolower((string)$kcParts['scheme']) . '://' . (string)$kcParts['host']
                . (!empty($kcParts['port']) ? ':' . (int)$kcParts['port'] : '');
        }
    }
    $spriteMtime = @filemtime(dirname(__DIR__) . '/design-system/icons/sprite.svg');

    $payload = [
        'version'       => SPA_APP_CONTRACT_VERSION,
        'baseUrl'       => BASE_URL,
        'spriteVersion' => $spriteMtime !== false ? (string)$spriteMtime : '',
        'siteName'      => getSiteName(),
        'logoPath'      => $rawLogoPath ? assetUrl($rawLogoPath) : '',
        'logoWidth'     => $logoWidth,
        'logoHeight'    => $logoHeight,
        'lang'          => $lang,
        'uiLang'        => $uiLang,
        'user'          => $user,
        'csrf'          => csrfToken(),
        'auth'          => [
            'provider'       => $kcMode ? 'keycloak' : 'local',
            'loginUrl'       => $kcMode ? BASE_URL . '/auth/keycloak-login' : BASE_URL . '/pages/login',
            'logoutUrl'      => $kcMode ? BASE_URL . '/auth/keycloak-logout' : BASE_URL . '/auth/local-logout',
            'allowRegister'  => defined('LOCAL_ALLOW_REGISTER') && (bool)LOCAL_ALLOW_REGISTER,
            'keycloakOrigin' => $kcOrigin,
        ],
        'services'      => $services,
        'flags'         => array_merge($flagsBase, $spaHooks['flags']),
        'nav'                   => $policy->filterNavItems(getNavItems(), 'spaResolveNavUrl'),
        'sidebar'               => $sidebar,
        'userMenu'              => $userMenu,
        'footer'                => [
            'columns' => $footerCols,
            'rights'  => (string)(getSetting('footer_rights_' . $uiLang) ?: $rightsDefault),
        ],
        'cookieConsent'         => [
            'needed'  => empty($_COOKIE['alteredcore_consent']),
            'message' => $consentMsg,
        ],
        'flash'                 => $flash,
    ];

    return array_merge($payload, $spaHooks['bootstrap']);
}

/**
 * Expand configured hidden feature slugs with their canonical/legacy aliases into a lookup set.
 *
 * @param array<int, mixed> $rawSlugs
 * @param array<int, array<int, string>>|null $aliasGroups
 * @return array<string, true>
 */
function spaHiddenFeatureSlugSet(array $rawSlugs, ?array $aliasGroups = null): array
{
    return FeaturePolicy::expandSlugs($rawSlugs, $aliasGroups);
}

/**
 * @return array<int, string>
 */
function spaHiddenFeatureSlugsFromSettings(): array
{
    return FeaturePolicy::current()->hiddenPageSlugs();
}

/**
 * Pure route-metadata resolver used by `spaResolveRouteMeta()` and unit-tested directly with an injected context.
 *
 * @param array<string, mixed> $query
 * @param array{
 *   lang: string,
 *   uiLang: string,
 *   baseUrl: string,
 *   isAdmin: bool,
 *   maintenanceTitle?: string,
 *   featurePages: array<int, array<string, mixed>>,
 *   disabledFeatureSlugs?: array<int, string>,
 *   hiddenFeatureSlugs?: array<int, string>,
 *   slugAliasGroups?: array<int, array<int, string>>,
 *   subpathValidators?: array<string, callable(string): bool>,
 *   getBanner: callable(): array<string, mixed>,
 *   routeMetaResolvers?: array<int, callable(string, string, array<string, mixed>, string): ?array<string, mixed>>,
 *   getNews: callable(?string, int): ?array<string, mixed>,
 *   getContentPage: callable(string): ?array<string, mixed>,
 * } $ctx
 * @return array{status: int, title: string, ogTitle: string, description: string, image: string, themeColor: string, oembedUrl: string, preloadImage: string, robots: string}
 */
function spaResolveRouteMetaWith(string $requestPath, array $query, array $ctx): array
{
    $lang   = (string)$ctx['lang'];
    $uiLang = (string)$ctx['uiLang'];
    $meta   = [
        'status'       => 200,
        'title'        => '',
        'ogTitle'      => '',
        'description'  => '',
        'image'        => '',
        'themeColor'   => '',
        'oembedUrl'    => '',
        'preloadImage' => '',
        'robots'       => 'index, follow',
    ];

    $base = rtrim((string)$ctx['baseUrl'], '/');
    $rel  = '/' . ltrim(spaStripBaseUrl($requestPath, $base), '/');
    $relTrimmed = $rel === '/' ? '/' : rtrim($rel, '/');

    if ($relTrimmed === '/' || $relTrimmed === '/index.php' || $relTrimmed === '/pages/index' || $relTrimmed === '/pages/home') {
        $banner = ($ctx['getBanner'])();
        if (!empty($banner['bg_image'])) {
            $meta['preloadImage'] = $base . '/' . ltrim((string)$banner['bg_image'], '/');
        }
        return $meta;
    }

    if (!preg_match('#^/pages/([a-z0-9_-]+)(?:/(.*))?$#i', $relTrimmed, $m)) {
        $meta['status'] = 404;
        $meta['robots'] = 'noindex, nofollow';
        return $meta;
    }
    $slug    = strtolower($m[1]);
    $subPath = (string)($m[2] ?? '');

    $aliasGroups = array_key_exists('slugAliasGroups', $ctx) ? $ctx['slugAliasGroups'] : null;
    $disabledSet = spaHiddenFeatureSlugSet((array)($ctx['disabledFeatureSlugs'] ?? []), $aliasGroups);
    if (isset($disabledSet[$slug])) {
        $meta['status'] = 404;
        $meta['robots'] = 'noindex, nofollow';
        return $meta;
    }
    $hiddenSet   = spaHiddenFeatureSlugSet((array)($ctx['hiddenFeatureSlugs'] ?? []), $aliasGroups);
    if (isset($hiddenSet[$slug]) && empty($ctx['isAdmin'])) {
        $meta['status'] = 404;
        $meta['robots'] = 'noindex, nofollow';
        return $meta;
    }

    if ($subPath !== '') {
        $validators = array_key_exists('subpathValidators', $ctx)
            ? (array)$ctx['subpathValidators']
            : (FeaturePolicy::fromSnapshot([], [], !empty($ctx['isAdmin']))->spaHooks()['subpath_validators'] ?? []);
        $validator = $validators[$slug] ?? null;
        if (!is_callable($validator) || !$validator($subPath)) {
            $meta['status'] = 404;
            $meta['robots'] = 'noindex, nofollow';
            return $meta;
        }
    }

    foreach ((array)($ctx['routeMetaResolvers'] ?? []) as $resolver) {
        if (!is_callable($resolver)) {
            continue;
        }
        $rm = $resolver($slug, $subPath, $query, $lang);
        if (is_array($rm) && (trim((string)($rm['title'] ?? '')) !== '' || !empty($rm['image']))) {
            if (trim((string)($rm['title'] ?? '')) !== '') {
                $meta['title']   = (string)$rm['title'];
                $meta['ogTitle'] = (string)$rm['title'];
            }
            if (!empty($rm['image'])) {
                $meta['description'] = (string)($rm['description'] ?? '');
                $meta['image']       = (string)$rm['image'];
                $meta['themeColor']  = (string)($rm['themeColor'] ?? '');
                $meta['oembedUrl']   = (string)($rm['oembed'] ?? '');
            }
            if ($meta['title'] !== '') {
                return $meta;
            }
        }
    }

    if ($slug === 'news-detail') {
        $newsSlug = isset($query['slug']) && is_string($query['slug']) && $query['slug'] !== '' ? $query['slug'] : null;
        $newsId   = isset($query['id']) && is_scalar($query['id']) ? (int)$query['id'] : 0;
        $news     = ($ctx['getNews'])($newsSlug, $newsId);
        if (!$news) {
            $meta['status'] = 404;
            $meta['robots'] = 'noindex, nofollow';
            return $meta;
        }
        $meta['title']       = (string)($news['title_' . $lang] ?? $news['title_' . $uiLang] ?? $news['title_en'] ?? '');
        $meta['description'] = (string)($news['excerpt_' . $lang] ?? $news['excerpt_' . $uiLang] ?? $news['excerpt_en'] ?? '');
        if (!empty($news['image'])) {
            $img = (string)$news['image'];
            $meta['image'] = (strpos($img, 'http://') === 0 || strpos($img, 'https://') === 0)
                ? $img
                : $base . '/' . ltrim($img, '/');
        }
        return $meta;
    }

    // First pass: prefer exact slug match before falling back to alias groups.
    foreach ($ctx['featurePages'] as $fp) {
        $fpSlug = (string)($fp['slug'] ?? '');
        if ($fpSlug !== '' && $slug === $fpSlug) {
            $meta['title'] = (string)(($fp['title_' . $uiLang] ?? '') ?: ($fp['title_en'] ?? ''));
            return $meta;
        }
    }
    $slugCandidates = spaHiddenFeatureSlugSet([$slug], $aliasGroups);
    foreach ($ctx['featurePages'] as $fp) {
        $fpSlug = (string)($fp['slug'] ?? '');
        if ($fpSlug !== '' && isset($slugCandidates[$fpSlug])) {
            $meta['title'] = (string)(($fp['title_' . $uiLang] ?? '') ?: ($fp['title_en'] ?? ''));
            return $meta;
        }
    }

    if ($slug === 'maintenance') {
        $customTitle    = trim((string)($ctx['maintenanceTitle'] ?? ''));
        $meta['title']  = $customTitle !== '' ? $customTitle : ($uiLang === 'fr' ? 'Maintenance en cours' : 'Under Maintenance');
        $meta['robots'] = 'noindex, nofollow';
        return $meta;
    }

    static $coreTitles = [
        'home'          => ['fr' => 'Accueil', 'en' => 'Home'],
        'news'          => ['fr' => 'Actualités', 'en' => 'News'],
        'projects'      => ['fr' => 'Projets communautaires', 'en' => 'Community Projects'],
        'discover'      => ['fr' => 'Découvrir Altered', 'en' => 'Discover Altered'],
        'account'       => ['fr' => 'Mon compte', 'en' => 'Account'],
        'feedback'      => ['fr' => 'Feedback', 'en' => 'Feedback'],
        'login'         => ['fr' => 'Connexion', 'en' => 'Sign in'],
        'register'      => ['fr' => 'Créer un compte', 'en' => 'Register'],
        'privacy'       => ['fr' => 'Politique de confidentialité', 'en' => 'Privacy Policy'],
        'iframe'        => ['fr' => 'Contenu externe', 'en' => 'External content'],
        'design-system' => ['fr' => 'Design system', 'en' => 'Design system'],
    ];
    if (isset($coreTitles[$slug])) {
        $meta['title'] = $coreTitles[$slug][$uiLang] ?? $coreTitles[$slug]['en'];
        if (in_array($slug, ['design-system', 'login', 'register', 'account', 'feedback', 'iframe'], true)) {
            $meta['robots'] = 'noindex, nofollow';
        } elseif ($slug === 'discover') {
            $meta['description'] = $uiLang === 'fr'
                ? 'Un jeu de cartes, gratuit en ligne, maintenu par une communauté.'
                : 'A card game, free to play online, maintained by a community.';
        }
        return $meta;
    }

    try {
        $row = ($ctx['getContentPage'])($slug);
        if ($row) {
            $canViewDraftPages = array_key_exists('canViewDraftPages', $ctx)
                ? !empty($ctx['canViewDraftPages'])
                : !empty($ctx['isAdmin']);
            if ((int)($row['is_visible'] ?? 1) === 0 && !$canViewDraftPages) {
                $meta['status'] = 404;
                $meta['robots'] = 'noindex, nofollow';
                return $meta;
            }
            $meta['title'] = (string)(($row['title_' . $uiLang] ?? '') ?: ($row['title_en'] ?? ''));
            return $meta;
        }
        $meta['status'] = 404;
        $meta['robots'] = 'noindex, nofollow';
    } catch (Exception $e) {
        // DB unavailable: let SPA render fallback.
    }

    return $meta;
}

/**
 * Resolves initial HTTP status & SEO/OpenGraph metadata for a public route before rendering `spa-entry.php`.
 *
 * @param array<string, mixed> $query
 * @return array{status: int, title: string, ogTitle: string, description: string, image: string, themeColor: string, oembedUrl: string, preloadImage: string, robots: string}
 */
function spaResolveRouteMeta(string $requestPath, array $query, ?array $spaHooks = null, ?bool $isAdminOverride = null): array
{
    $isAdmin = $isAdminOverride ?? (
        function_exists('canViewAdminPanelEffective')
            ? canViewAdminPanelEffective()
            : (function_exists('canViewAdminPanel') && canViewAdminPanel())
    );
    $policy        = FeaturePolicy::current($isAdmin);
    $hooks         = $spaHooks ?? $policy->spaHooks();
    $uiLang        = getUiLang();
    $isNewsPreview = !empty($query['preview']) && $isAdminOverride !== false && function_exists('adminHasSection') && adminHasSection('news');
    $maintTitle    = function_exists('maintenanceContent') ? maintenanceContent($uiLang)['title'] : '';

    $canViewDraftPages = $isAdmin && (
        $isAdminOverride === true
        || !function_exists('adminHasSection')
        || adminHasSection('pages')
    );

    return spaResolveRouteMetaWith($requestPath, $query, [
        'lang'                 => getLang(),
        'uiLang'               => $uiLang,
        'baseUrl'              => defined('BASE_URL') ? (string)BASE_URL : '',
        'isAdmin'              => $isAdmin,
        'canViewDraftPages'    => $canViewDraftPages,
        'maintenanceTitle'     => $maintTitle,
        'featurePages'         => $policy->allPages(),
        'disabledFeatureSlugs' => $policy->disabledFeaturePageSlugsRaw(),
        'hiddenFeatureSlugs'   => $policy->hiddenPageSlugs(),
        'slugAliasGroups'      => $hooks['slug_aliases'] ?? [],
        'subpathValidators'    => $hooks['subpath_validators'] ?? [],
        'getBanner'            => static fn (): array => getBanner(),
        'routeMetaResolvers'   => $hooks['route_meta'] ?? [],
        'getNews'              => static fn (?string $slug, int $id): ?array => $slug !== null && $slug !== ''
            ? getNewsBySlug($slug, !$isNewsPreview)
            : ($id > 0 ? getNewsById($id, !$isNewsPreview) : null),
        'getContentPage' => static function (string $slug): ?array {
            $stmt = getDB()->prepare(q("SELECT title_en, title_fr, is_visible FROM {pages} WHERE slug = :slug AND type = 'content' LIMIT 1"));
            $stmt->execute([':slug' => $slug]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row ?: null;
        },
    ]);
}
