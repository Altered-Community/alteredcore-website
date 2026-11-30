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
        ['icons/fa-shim.css', 'css/bridges/legacy.css']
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
    if ($base !== '' && $resolved[0] === '/' && strpos($resolved, $base . '/') !== 0 && $resolved !== $base) {
        return $base . $resolved;
    }
    return $resolved;
}

/** @return array<int, array<string, mixed>> */
function spaSerializeNavItems(array $items): array
{
    $out = [];
    foreach ($items as $item) {
        $id       = (int)($item['id'] ?? 0);
        $isIframe = !empty($item['is_iframe']);
        $entry = [
            'id'              => $id,
            'label'           => (string)($item['label'] ?? ''),
            'description'     => (string)($item['description'] ?? ''),
            'url'             => spaResolveNavUrl((string)($item['url'] ?? ''), $id, $isIframe),
            'icon'            => (string)($item['icon'] ?? ''),
            'hideLabel'       => !empty($item['hide_label']),
            'isBlank'         => !empty($item['is_blank']),
            'isIframe'        => $isIframe,
            'isFullwidth'     => !empty($item['is_fullwidth']),
            'isSidebarToggle' => !empty($item['is_sidebar_toggle']),
            'isSectionHeader' => !empty($item['is_section_header']),
            'isSeparator'     => !empty($item['is_separator']),
        ];
        if (!empty($item['children'])) {
            $entry['children'] = spaSerializeNavItems($item['children']);
        }
        $out[] = $entry;
    }
    return $out;
}

/**
 * Full initial state payload embedded as `#ac-bootstrap` and returned by `GET /api/v1/site/bootstrap`.
 *
 * @return array<string, mixed>
 */
function spaSiteBootstrapPayload(bool $consumeFlash = true): array
{
    $kcMode = defined('KC_URL') && KC_URL !== '';
    $userId = kcCurrentUserId();
    $user   = null;
    if ($userId > 0) {
        $u    = kcUser();
        $user = [
            'id'       => $userId,
            'username' => (string)($u['username'] ?? ''),
            'email'    => ($u['email'] ?? '') !== '' ? (string)$u['email'] : null,
            'sub'      => ($u['sub'] ?? '') !== '' ? (string)$u['sub'] : null,
            'isAdmin'  => canViewAdminPanel(),
        ];
    }

    $services = [
        'cards'   => spaPublicServiceUrl('CARDS_API'),
        'cdn'     => spaPublicServiceUrl('CDN'),
        'uniques' => spaPublicServiceUrl('UNIQUES_API'),
    ];
    foreach (array_keys(spaProxyServices()) as $name) {
        if (!featureServiceAvailable($name)) {
            continue;
        }
        $services[$name] = BASE_URL . '/api/v1/services/' . $name;
    }

    $uiLang = getUiLang();
    $lang   = getLang();

    $spaHooks             = featureSpaHooks();
    $disabledFeatures     = featureDisabledIds();
    $disabledFeatureSlugs = array_values(array_keys(
        spaHiddenFeatureSlugSet(featureDisabledPageSlugs($disabledFeatures), $spaHooks['slug_aliases'])
    ));
    $hiddenFeatureSlugs   = array_values(array_keys(
        spaHiddenFeatureSlugSet(spaHiddenFeatureSlugsFromSettings(), $spaHooks['slug_aliases'])
    ));

    $sidebar = [];
    foreach (getSidebarItems() as $si) {
        $rawSidebarUrl = (string)($si['url'] ?? '');
        $sidebar[] = [
            'id'              => (int)($si['id'] ?? 0),
            'label'           => (string)($si['label'] ?? ''),
            'url'             => $rawSidebarUrl !== '' ? spaResolveNavUrl($rawSidebarUrl, 0, false) : '#',
            'icon'            => (string)($si['icon'] ?? ''),
            'isBlank'         => !empty($si['is_blank']),
            'isSectionHeader' => !empty($si['is_section_header']),
            'isSeparator'     => !empty($si['is_separator']),
        ];
    }

    $userMenu = [];
    foreach (getUserMenuItems() as $mi) {
        $type = (string)($mi['type'] ?? 'link');
        if ($type !== 'system' && $type !== 'link') {
            continue;
        }
        $rawMenuUrl = (string)($mi['url'] ?? '');
        $userMenu[] = [
            'type'      => $type,
            'systemKey' => $mi['system_key'] ?? null,
            'label'     => (string)($mi['label'] ?? ''),
            'url'       => $rawMenuUrl !== '' ? spaResolveNavUrl($rawMenuUrl, 0, false) : '#',
            'icon'      => (string)($mi['icon'] ?? ''),
        ];
    }

    $footerCols = [
        ['title' => '', 'content' => '', 'links' => []],
        ['title' => '', 'content' => '', 'links' => []],
        ['title' => '', 'content' => '', 'links' => []],
        ['title' => '', 'content' => '', 'links' => []],
    ];
    for ($col = 1; $col <= 4; $col++) {
        $footerCols[$col - 1]['title']   = (string)(getSetting('footer_col' . $col . '_title_' . $uiLang) ?: '');
        $footerCols[$col - 1]['content'] = (string)(getSetting('footer_col' . $col . '_content_' . $uiLang) ?: '');
    }
    foreach (getFooterLinks() as $fl) {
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

    $flagsBase = [
        'collectionMode'       => defined('COLLECTION_MODE') && (bool)COLLECTION_MODE,
        'showNewsletter'       => defined('SHOW_NEWSLETTER') && (bool)SHOW_NEWSLETTER,
        'hiddenFeatureSlugs'   => $hiddenFeatureSlugs,
        'disabledFeatures'     => $disabledFeatures,
        'disabledFeatureSlugs' => $disabledFeatureSlugs,
        'maintenanceEnabled'   => getSetting('maintenance_enabled') === '1',
    ];

    $payload = [
        'version'       => SPA_APP_CONTRACT_VERSION,
        'baseUrl'       => BASE_URL,
        'siteName'      => getSiteName(),
        'logoPath'      => getSetting('logo_path') ? assetUrl(getSetting('logo_path')) : '',
        'lang'          => $lang,
        'uiLang'        => $uiLang,
        'user'          => $user,
        'csrf'          => csrfToken(),
        'auth'          => [
            'provider'      => $kcMode ? 'keycloak' : 'local',
            'loginUrl'      => $kcMode ? BASE_URL . '/auth/keycloak-login' : BASE_URL . '/pages/login',
            'logoutUrl'     => $kcMode ? BASE_URL . '/auth/keycloak-logout' : BASE_URL . '/auth/local-logout',
            'allowRegister' => !defined('LOCAL_ALLOW_REGISTER') || (bool)LOCAL_ALLOW_REGISTER,
        ],
        'services'      => $services,
        'flags'         => array_merge($flagsBase, $spaHooks['flags']),
        'nav'                   => spaSerializeNavItems(getNavItems()),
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
 * Pure route-metadata resolver used by `spaResolveRouteMeta()` and unit-tested directly with an injected context.
 *
 * @param array<string, mixed> $query
 * @param array{
 *   lang: string,
 *   uiLang: string,
 *   baseUrl: string,
 *   isAdmin: bool,
 *   featurePages: array<int, array<string, mixed>>,
 *   getBanner: callable(): array<string, mixed>,
 *   fetchDeckMeta: callable(string, string): ?array<string, mixed>,
 *   getNews: callable(?string, int): ?array<string, mixed>,
 *   getContentPage: callable(string): ?array<string, mixed>,
 * } $ctx
 * @return array{status: int, title: string, ogTitle: string, description: string, image: string, themeColor: string, oembedUrl: string, preloadImage: string, robots: string}
 */
/**
 * Expand configured hidden feature slugs with their canonical/legacy aliases into a lookup set.
 *
 * @param array<int, mixed> $rawSlugs
 * @param array<int, array<int, string>>|null $aliasGroups
 * @return array<string, true>
 */
function spaHiddenFeatureSlugSet(array $rawSlugs, ?array $aliasGroups = null): array
{
    $set = [];
    foreach ($rawSlugs as $slug) {
        $s = (string)$slug;
        if ($s !== '') {
            $set[$s] = true;
        }
    }
    if ($set === []) {
        return [];
    }
    $groups = $aliasGroups ?? featureSpaHooks()['slug_aliases'];
    foreach ($groups as $group) {
        foreach ($group as $candidate) {
            if (isset($set[$candidate])) {
                foreach ($group as $alias) {
                    $set[$alias] = true;
                }
                break;
            }
        }
    }
    return $set;
}

/**
 * @return array<int, string>
 */
function spaHiddenFeatureSlugsFromSettings(): array
{
    $raw = json_decode(getSetting('plugin_pages_hidden', '[]'), true);
    return is_array($raw) ? array_values(array_map('strval', $raw)) : [];
}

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
    $rel  = $base !== '' && strpos($requestPath, $base) === 0
        ? substr($requestPath, strlen($base))
        : $requestPath;
    $rel = '/' . ltrim($rel, '/');

    if ($rel === '/' || $rel === '/index.php' || $rel === '/pages/index' || $rel === '/pages/home') {
        $banner = ($ctx['getBanner'])();
        if (!empty($banner['bg_image'])) {
            $meta['preloadImage'] = $base . '/' . ltrim((string)$banner['bg_image'], '/');
        }
        return $meta;
    }

    if (!preg_match('#^/pages/([a-z0-9_-]+)(?:/(.*))?$#', $rel, $m)) {
        return $meta;
    }
    $slug    = $m[1];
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

    foreach ((array)($ctx['routeMetaResolvers'] ?? []) as $resolver) {
        if (!is_callable($resolver)) {
            continue;
        }
        $rm = $resolver($slug, $subPath, $query, $lang);
        if (is_array($rm) && trim((string)($rm['title'] ?? '')) !== '') {
            $meta['title']   = (string)$rm['title'];
            $meta['ogTitle'] = (string)$rm['title'];
            if (!empty($rm['image'])) {
                $meta['description'] = (string)($rm['description'] ?? '');
                $meta['image']       = (string)$rm['image'];
                $meta['themeColor']  = (string)($rm['themeColor'] ?? '');
                $meta['oembedUrl']   = (string)($rm['oembed'] ?? '');
            }
            return $meta;
        }
    }

    if ($slug === 'news-detail') {
        $newsSlug = !empty($query['slug']) ? (string)$query['slug'] : null;
        $newsId   = !empty($query['id']) ? (int)$query['id'] : 0;
        $news     = ($ctx['getNews'])($newsSlug, $newsId);
        if ($news) {
            $meta['title']       = (string)($news['title_' . $lang] ?? $news['title_' . $uiLang] ?? $news['title_en'] ?? '');
            $meta['description'] = (string)($news['excerpt_' . $lang] ?? $news['excerpt_' . $uiLang] ?? $news['excerpt_en'] ?? '');
            if (!empty($news['image'])) {
                $img = (string)$news['image'];
                $meta['image'] = strpos($img, 'http') === 0 ? $img : assetUrl($img);
            }
        }
        return $meta;
    }

    $slugCandidates = spaHiddenFeatureSlugSet([$slug], $aliasGroups);
    foreach ($ctx['featurePages'] as $fp) {
        $fpSlug = (string)($fp['slug'] ?? '');
        if ($fpSlug !== '' && isset($slugCandidates[$fpSlug])) {
            $meta['title'] = (string)(($fp['title_' . $uiLang] ?? '') ?: ($fp['title_en'] ?? ''));
            return $meta;
        }
    }

    static $coreTitles = [
        'home'          => ['fr' => 'Accueil', 'en' => 'Home'],
        'news'          => ['fr' => 'Actualités', 'en' => 'News'],
        'news-detail'   => ['fr' => 'Article', 'en' => 'Article'],
        'projects'      => ['fr' => 'Projets communautaires', 'en' => 'Community Projects'],
        'discover'      => ['fr' => 'Découvrir Altered', 'en' => 'Discover Altered'],
        'account'       => ['fr' => 'Mon compte', 'en' => 'Account'],
        'feedback'      => ['fr' => 'Feedback', 'en' => 'Feedback'],
        'login'         => ['fr' => 'Connexion', 'en' => 'Sign in'],
        'register'      => ['fr' => 'Créer un compte', 'en' => 'Register'],
        'privacy'       => ['fr' => 'Politique de confidentialité', 'en' => 'Privacy Policy'],
        'iframe'        => ['fr' => 'Contenu externe', 'en' => 'External content'],
        'design-system' => ['fr' => 'Design system', 'en' => 'Design system'],
        'maintenance'   => ['fr' => 'Maintenance', 'en' => 'Maintenance'],
    ];
    if (isset($coreTitles[$slug])) {
        $meta['title'] = $coreTitles[$slug][$uiLang] ?? $coreTitles[$slug]['en'];
        return $meta;
    }

    try {
        $row = ($ctx['getContentPage'])($slug);
        if ($row) {
            if ((int)($row['is_visible'] ?? 1) === 0 && empty($ctx['isAdmin'])) {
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
function spaResolveRouteMeta(string $requestPath, array $query, ?array $spaHooks = null): array
{
    $hooks = $spaHooks ?? featureSpaHooks();

    return spaResolveRouteMetaWith($requestPath, $query, [
        'lang'               => getLang(),
        'uiLang'             => getUiLang(),
        'baseUrl'            => defined('BASE_URL') ? (string)BASE_URL : '',
        'isAdmin'            => function_exists('canViewAdminPanel') && canViewAdminPanel(),
        'featurePages'         => featureAllPages(),
        'disabledFeatureSlugs' => featureDisabledPageSlugs(),
        'hiddenFeatureSlugs'   => spaHiddenFeatureSlugsFromSettings(),
        'slugAliasGroups'    => $hooks['slug_aliases'] ?? [],
        'getBanner'          => static fn (): array => getBanner(),
        'routeMetaResolvers' => $hooks['route_meta'] ?? [],
        'getNews'        => static fn (?string $slug, int $id): ?array => $slug !== null && $slug !== ''
            ? getNewsBySlug($slug)
            : ($id > 0 ? getNewsById($id) : null),
        'getContentPage' => static function (string $slug): ?array {
            $stmt = getDB()->prepare(q("SELECT title_en, title_fr, is_visible FROM {pages} WHERE slug = :slug AND type = 'content' LIMIT 1"));
            $stmt->execute([':slug' => $slug]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);
            return $row ?: null;
        },
    ]);
}
