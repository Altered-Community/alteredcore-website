<?php
// SPA pages (built front-ends mounted inside the shell) — loaded by includes/functions.php.
//
// A page declared `'type' => 'spa'` in includes/features.php ships a pre-built front-end
// (`npm run build`). The shell renders its own header/footer, publishes the host contract
// (window.AlteredCore, see js/altered-core-host.js) and mounts the bundle in a Shadow DOM
// so Bootstrap and css/style.css do not leak into it. Every URL under /pages/{slug}/… is
// served by the same page, so the SPA can use client-side routing with deep links.
//
// The page's `entry` points at a build manifest written by the SPA build:
//   {
//     "version": 1,
//     "base": "browser/",            directory of the files below, relative to the manifest
//     "js": ["main-HASH.js"],        ES modules, loaded in order
//     "css": ["embed-HASH.css"],     loaded inside the shadow root
//     "documentCss": ["doc-HASH.css"], loaded in <head> (@font-face does not work in a shadow root)
//     "preload": {                   optional: modules the page needs before it can draw, requested together
//       "*": ["chunk-HASH.js"],       (<link rel="modulepreload">) so the browser fetches them with the entry
//       "{slug}": [...],              modules instead of discovering them import after import: "*" on every
//       "lang:{en|fr}": [...]         page, "{slug}" on the page served at that slug, "lang:…" in that language
//     }
//   }

require_once __DIR__ . '/altered-catalog.php';

const SPA_HOST_CONTRACT_VERSION = 1;

/** Joins an SPA-relative path and rejects anything that escapes the module directory. */
function spaSafeRelPath(string $path): ?string {
    $path = str_replace('\\', '/', $path);
    if ($path === '' || $path[0] === '/' || strpos($path, '..') !== false || strpos($path, "\0") !== false) return null;
    return $path;
}

/** Reads and validates a build manifest. Returns null (and sets $error) when unusable. */
function spaReadBuildManifest(string $moduleDir, string $entry, ?string &$error = null): ?array {
    $rel = spaSafeRelPath($entry);
    if ($rel === null) { $error = 'invalid entry path'; return null; }
    $file = $moduleDir . '/' . $rel;
    if (!is_file($file)) { $error = "build manifest not found ({$rel}) — build the front-end first"; return null; }
    $m = json_decode((string)file_get_contents($file), true);
    if (!is_array($m) || empty($m['js']) || !is_array($m['js'])) { $error = "invalid build manifest ({$rel})"; return null; }

    $base = trim(str_replace('\\', '/', (string)($m['base'] ?? '')), '/');
    $dir  = trim(dirname($rel), '/.');
    $baseRel = trim(($dir !== '' ? $dir . '/' : '') . ($base !== '' ? $base . '/' : ''), '/');
    if ($baseRel !== '' && spaSafeRelPath($baseRel) === null) { $error = 'invalid base path'; return null; }

    $files = [];
    foreach (['js', 'css', 'documentCss'] as $key) {
        $files[$key] = [];
        foreach ((array)($m[$key] ?? []) as $f) {
            $f = is_string($f) ? spaSafeRelPath($f) : null;
            if ($f === null) { $error = "invalid file in build manifest ({$key})"; return null; }
            $files[$key][] = $f;
        }
    }
    // Preloads are hints: an unusable entry is dropped, never an error.
    $preload = [];
    foreach ((is_array($m['preload'] ?? null) ? $m['preload'] : []) as $key => $list) {
        if (!is_string($key) || !is_array($list)) continue;
        foreach ($list as $f) {
            $f = is_string($f) && substr($f, -3) === '.js' ? spaSafeRelPath($f) : null;
            if ($f !== null) $preload[$key][] = $f;
        }
    }
    return ['base' => $baseRel, 'files' => $files, 'preload' => $preload];
}

/**
 * featureFindPage() result for a `type: spa` page. Always returns an entry for a declared page:
 * a missing build shows an explanatory error in the shell instead of a 404.
 */
function spaResolvePage(array $module, array $page): array {
    $id    = $module['id'];
    $slug  = $page['slug'];
    $error = null;
    $build = !empty($page['entry']) ? spaReadBuildManifest($module['_dir'], (string)$page['entry'], $error) : null;
    if (empty($page['entry'])) $error = 'missing "entry" in SPA page definition';

    $spa = ['mount' => ($page['mount'] ?? 'shadow') === 'light' ? 'light' : 'shadow', 'error' => $error,
            'assets_url' => '', 'js' => [], 'css' => [], 'document_css' => [], 'preload' => []];
    if ($build !== null) {
        $assets = BASE_URL . '/frontend/' . rawurlencode($id) . '/' . ($build['base'] !== '' ? $build['base'] . '/' : '');
        $spa['assets_url']   = $assets;
        $spa['js']           = array_map(fn($f) => $assets . $f, $build['files']['js']);
        $spa['css']          = array_map(fn($f) => $assets . $f, $build['files']['css']);
        $spa['document_css'] = array_map(fn($f) => $assets . $f, $build['files']['documentCss']);
        $spa['preload']      = array_map(fn($list) => array_map(fn($f) => $assets . $f, $list), $build['preload']);
    }

    return [
        'slug'             => $slug,
        'type'             => 'spa',
        'feature_id'       => $id,
        'abs_file'         => null,
        'feature_css'      => $spa['document_css'],
        'feature_js'       => [],
        'title_en'         => $page['title_en'] ?? '',
        'title_fr'         => $page['title_fr'] ?? '',
        'fullwidth'        => !array_key_exists('fullwidth', $page) || !empty($page['fullwidth']),
        // Slugs served full-width whatever `fullwidth` says (rebuilder: the card search, the rest in the content width).
        'fullwidth_slugs'  => array_values(array_filter((array)($page['fullwidth_slugs'] ?? []), 'is_string')),
        'meta_file'        => spaMetaFile($module, $page),
        'placeholder_file' => spaModuleFile($module, $page['placeholder'] ?? null),
        // Base href of the client routes (featureFindBetaPage(): /pages/, the routes being the slugs it takes over)
        'base_path'        => BASE_URL . '/pages/' . $slug . '/',
        'spa'              => $spa,
    ];
}

/**
 * Absolute path of the page's `meta` file, or null when absent or outside the module. The router includes it
 * before the header, so a client route can set its title and link preview ($pageTitle, $pageDescription, $pageImage).
 */
function spaMetaFile(array $module, array $page): ?string {
    return spaModuleFile($module, $page['meta'] ?? null);
}

/** Absolute path of a file named by the SPA definition, relative to the module; null when absent or outside it. */
function spaModuleFile(array $module, $path): ?string {
    $rel = is_string($path) ? spaSafeRelPath($path) : null;
    if ($rel === null) return null;
    $abs = $module['_dir'] . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel);
    return is_file($abs) ? $abs : null;
}

/**
 * Browser-reachable URL of a public service: `{NAME}_PUBLIC_URL` when set (the server may use
 * an internal host, e.g. a container name), else `{NAME}_URL`. spaPublicServiceUrl('CARDS_API').
 */
function spaPublicServiceUrl(string $name): string {
    foreach ([$name . '_PUBLIC_URL', $name . '_URL'] as $const) {
        if (defined($const) && (string)constant($const) !== '') return rtrim((string)constant($const), '/');
    }
    return '';
}

/**
 * Services relayed by /api/v1/services/{name}/… (api/v1/services/proxy.php): the ones that need
 * the user's Keycloak token. Server-side URLs, never sent to the browser.
 */
function spaProxyServices(): array {
    $out = [];
    foreach (['decks' => 'DECKS_API_URL', 'collection' => 'COLLECTION_API_URL', 'ownership' => 'OWNERSHIP_API_URL'] as $name => $const) {
        if (defined($const) && (string)constant($const) !== '') $out[$name] = rtrim((string)constant($const), '/');
    }
    return $out;
}

/** The data half of window.AlteredCore (the methods live in js/altered-core-host.js). */
function spaHostConfig(array $page): array {
    $kcMode   = defined('KC_URL') && KC_URL !== '';
    $userId   = kcCurrentUserId();
    $user     = null;
    if ($userId > 0) {
        $u    = kcUser();
        $user = [
            'id'       => $userId,
            'username' => (string)($u['username'] ?? ''),
            'sub'      => ($u['sub'] ?? '') !== '' ? $u['sub'] : null,
        ];
    }
    $basePath = $page['base_path'];
    $services = [
        'cards'   => spaPublicServiceUrl('CARDS_API'),
        'cdn'     => spaPublicServiceUrl('CDN'),
        'uniques' => spaPublicServiceUrl('UNIQUES_API'),
    ];
    foreach (array_keys(spaProxyServices()) as $name) $services[$name] = BASE_URL . '/api/v1/services/' . $name;

    return [
        'version'  => SPA_HOST_CONTRACT_VERSION,
        'baseUrl'  => BASE_URL,
        'siteName' => getSiteName(),
        'lang'     => getUiLang(),
        'user'     => $user,
        'csrf'     => csrfToken(),
        'auth'     => [
            'provider' => $kcMode ? 'keycloak' : 'local',
            'loginUrl' => $kcMode ? BASE_URL . '/auth/keycloak-login' : BASE_URL . '/pages/login',
        ],
        // Public services are called directly; authenticated ones through the same-origin relay,
        // which adds the session's token server-side (the browser never sees it).
        'services' => $services,
        // Format id to send to services.uniques for the Frontier list.
        'uniquesFrontierFormat' => alteredUniquesFrontierFormat(),
        'page'     => [
            'feature'   => $page['feature_id'],
            'slug'      => $page['slug'],
            'basePath'  => $basePath,
            'subPath'   => $page['sub_path'] ?? '',
            'assetsUrl' => $page['spa']['assets_url'],
            // The feature's own PHP endpoints: {apiUrl}{endpoint}.
            'apiUrl'    => BASE_URL . '/api/' . $page['feature_id'] . '/',
            'mount'     => $page['spa']['mount'],
            'css'       => $page['spa']['css'],
        ],
        // Design system stylesheets the runtime injects into the SPA shadow root, before the
        // SPA's own CSS: base rules and ac-* components (tokens inherit from <html>).
        'designSystem' => [
            'css' => array_map('dsUrl', dsShadowStylesheets()),
        ],
    ];
}

/**
 * `placeholder`: what the page shows while its scripts load (a skeleton of the page), rendered by the server
 * inside the mount point with $slug (the requested page) and $subPath (client route) in scope, the query in $_GET. The
 * runtime keeps it until the SPA draws its first screen (js/altered-core-host.js). Without one, a generic skeleton.
 */
function spaRenderPlaceholder(array $page): void {
    $label = getUiLang() === 'fr' ? 'Chargement…' : 'Loading…';
    echo '<div class="ac-spa-placeholder" aria-busy="true"><span class="ac-sr-only" role="status">' . h($label) . '</span>';
    if (!empty($page['placeholder_file'])) {
        (function (string $slug, string $subPath) use ($page) {
            include $page['placeholder_file'];
        })($page['slug'], (string)($page['sub_path'] ?? ''));
    } else {
        echo '<div class="ac-stack" aria-hidden="true">'
            . '<span class="ac-skeleton ac-skeleton--title" style="--ac-skeleton-width: 30%"></span>'
            . '<span class="ac-skeleton ac-skeleton--text" style="--ac-skeleton-width: 60%"></span>'
            . '<span class="ac-skeleton ac-skeleton--panel" style="height: 50vh"></span>'
            . '</div>';
    }
    echo '</div>';
}

/**
 * What the page requests before the runtime or a module asks for it (spaRenderPage(), right after the placeholder): the
 * entry modules and the manifest's `preload` modules for this page (slug and language) as <link rel="modulepreload">,
 * the shadow root's stylesheets as <link rel="preload" as="style">.
 * Returns [['href' => …, 'as' => 'module' | 'style'], …], empty for a page that cannot render.
 */
function spaPreloads(array $page): array {
    $spa = $page['spa'];
    if ($spa['error'] !== null) return [];
    $modules = $spa['js'];
    foreach (['*', $page['slug'], 'lang:' . getUiLang()] as $key) {
        $modules = array_merge($modules, $spa['preload'][$key] ?? []);
    }
    $out = [];
    foreach (array_values(array_unique($modules)) as $href) $out[] = ['href' => $href, 'as' => 'module'];
    if ($spa['mount'] === 'shadow') {
        foreach ($spa['css'] as $href) $out[] = ['href' => $href, 'as' => 'style'];
    }
    return $out;
}

/** Id of the page's mount point (spaRenderPage()), which holds the server's placeholder; null for a page that cannot render. */
function spaMountId(array $page): ?string {
    return $page['spa']['error'] === null ? 'ac-spa-' . $page['feature_id'] : null;
}

/**
 * Id of an empty element right after the mount point (spaRenderPage()), named by the header's
 * <link rel="expect" blocking="render">: the browser paints nothing before it has parsed it, so the first frame is the
 * page's skeleton, not the site header over an empty page (the site's menus come first in the HTML). After the mount
 * point, not the mount point itself: Chromium paints as soon as the expected element is inserted, and the parser may
 * stop inside the placeholder (about 1 load in 25 showed the header alone). Null for a page that cannot render.
 */
function spaFirstPaintId(array $page): ?string {
    $mount = spaMountId($page);
    return $mount === null ? null : $mount . '-parsed';
}

/** Body of an SPA page: mount point, host contract, runtime and feature modules. */
function spaRenderPage(array $page): void {
    $spa   = $page['spa'];
    $lang  = getUiLang();
    $id    = $page['feature_id'];
    if ($spa['error'] !== null) {
        $msg = $lang === 'fr' ? 'Cette page n’est pas disponible pour le moment.' : 'This page is not available right now.';
        echo '<div class="container py-5"><div class="alert alert-warning" role="alert">' . h($msg);
        if (!empty($_SESSION['admin_logged_in'])) echo '<br><small class="text-muted">' . h($id . ': ' . $spa['error']) . '</small>';
        echo '</div></div>';
        return;
    }
    $json = json_encode(spaHostConfig($page), JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT);
    $runtime = dirname(__DIR__) . '/js/altered-core-host.js';
    $noscript = $lang === 'fr' ? 'Cette page nécessite JavaScript.' : 'This page requires JavaScript.';
    ?>
<div class="ac-spa-page" data-ac-page="<?= h($page['slug']) ?>">
    <div class="ac-spa-host" id="<?= h(spaMountId($page)) ?>" data-ac-spa="<?= h($id) ?>" data-ac-mount="<?= h($spa['mount']) ?>"><?php spaRenderPlaceholder($page); ?></div>
    <span id="<?= h(spaFirstPaintId($page)) ?>" hidden></span>
    <noscript><div class="container py-5"><div class="alert alert-warning"><?= h($noscript) ?></div></div></noscript>
</div>
<?php
    // The page's modules, all at once instead of one import after another. From an inline script after the
    // placeholder: it runs once the stylesheets above it have loaded (the page's and the placeholder's), so the
    // modules do not take the bandwidth of the skeleton's first paint.
    $preloads = spaPreloads($page);
    if ($preloads): ?>
<script>(<?= json_encode($preloads, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) ?>).forEach(function(p){var l=document.createElement('link');if(p.as==='module'){l.rel='modulepreload';}else{l.rel='preload';l.as=p.as;}l.href=p.href;document.head.appendChild(l);});</script>
<?php endif; ?>
<script type="application/json" id="ac-host-config"><?= $json ?></script>
<script src="<?= h(BASE_URL) ?>/js/altered-core-host.js?v=<?= is_file($runtime) ? filemtime($runtime) : 0 ?>"></script>
<?php foreach ($spa['js'] as $src): ?>
<script type="module" src="<?= h($src) ?>" data-ac-spa-module="<?= h($id) ?>"></script>
<?php endforeach;
}
