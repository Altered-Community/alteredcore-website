<?php
// Central page router — handles both core pages and feature pages.

// Load config first (it sets up the error_log destination — see ERROR_LOG_TARGET
// in config.local.php) before anything else runs, and register the shutdown
// handler right away, so fatals swallowed by ob_start() are still caught even if
// they happen while requiring functions.php below.
require_once dirname(__DIR__) . '/config.php';
register_shutdown_function(function () {
    $e = error_get_last();
    if ($e && in_array($e['type'], [E_ERROR, E_PARSE, E_CORE_ERROR, E_COMPILE_ERROR, E_USER_ERROR], true)) {
        $line = date('[Y-m-d H:i:s]') . ' FATAL ' . $e['type'] . ': ' . $e['message']
              . ' in ' . $e['file'] . ' on line ' . $e['line'];
        error_log($line);
        if (ob_get_level() > 0) ob_end_clean();
    }
});

require_once dirname(__DIR__) . '/includes/functions.php';

// /pages/{slug} or, for SPA pages only, /pages/{slug}/{sub/path} (client-side routes).
$_path    = (string)parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
$_slug    = '';
$_subPath = '';
if (preg_match('#/pages/([a-z0-9_-]+)(?:/(.*))?$#', $_path, $_m)) {
    $_slug    = $_m[1];
    $_subPath = trim($_m[2] ?? '', '/');
}

if ($_slug === '') {
    include __DIR__ . '/404.php';
    exit;
}

// Spoof PHP_SELF so included pages behave as if served directly
$_SERVER['PHP_SELF'] = '/pages/' . $_slug . '.php';

// Core page
$_corePath = __DIR__ . '/' . $_slug . '.php';
if ($_subPath === '' && file_exists($_corePath)) {
    include $_corePath;
    exit;
}

// Feature page
// Visibility setting (set in Admin → Pages)
$_hiddenFeatureSlugs = json_decode(getSetting('plugin_pages_hidden', '[]'), true);
if (!is_array($_hiddenFeatureSlugs)) $_hiddenFeatureSlugs = [];
// Beta mode (« Beta Deckbuilder »): an SPA page takes over the slugs of its `beta_slugs`, at the
// same URLs, unless it is hidden itself. The page it replaces keeps answering its own calls (?ajax=…, form posts).
$_featurePage = null;
if ($_subPath === '' && betaModeOn() && in_array($_SERVER['REQUEST_METHOD'] ?? 'GET', ['GET', 'HEAD'], true) && !isset($_GET['ajax'])) {
    $_featurePage = featureFindBetaPage($_slug);
    if ($_featurePage !== null && in_array($_featurePage['own_slug'], $_hiddenFeatureSlugs, true)) $_featurePage = null;
}
$_featurePage = $_featurePage ?? featureFindPage($_slug);
if ($_featurePage !== null && $_subPath !== '' && $_featurePage['type'] !== 'spa') {
    $_featurePage = null; // deep paths exist only for client-routed pages
}
if ($_featurePage !== null) {
    if (in_array($_slug, $_hiddenFeatureSlugs, true)) {
        include __DIR__ . '/404.php';
        exit;
    }
    acPageContext([
        'slug'        => $_slug,
        'is_feature'  => true,
        'feature_css' => $_featurePage['feature_css'],
        'feature_js'  => $_featurePage['feature_js'],
    ]);

    // Inject boilerplate so feature pages don't need to do it themselves.
    initLang();
    $db         = getDB();
    $isLoggedIn = kcIsLoggedIn();
    // Default title from feature definition; page can override by setting $pageTitle.
    $_lang     = getUiLang();
    $pageTitle = $_featurePage['title_' . $_lang] ?? $_featurePage['title_en'] ?? '';

    // Buffer output so requireLogin() / redirect() still work inside the feature page
    // (ob_start only buffers output — headers are not affected).
    ob_start();
    if ($_featurePage['type'] === 'spa') {
        $_featurePage['sub_path'] = $_subPath;
        $pageFullwidth = $_featurePage['fullwidth'] || in_array($_slug, $_featurePage['fullwidth_slugs'] ?? [], true);
        acPageContext(['render_expect' => spaFirstPaintId($_featurePage)]);
        // `meta`: title and link preview of the client route ($slug, $subPath), set before the header
        // (variables of includes/header.php).
        if (!empty($_featurePage['meta_file'])) {
            (function (string $slug, string $subPath) use (&$pageTitle, &$pageDescription, &$pageImage, &$pageOgTitle, &$pageThemeColor, &$pageOembedUrl, $_featurePage) {
                include $_featurePage['meta_file'];
            })($_slug, (string)$_subPath);
        }
        spaRenderPage($_featurePage);
    } else {
        include $_featurePage['abs_file'];
    }
    $_featureOutput = ob_get_clean();

    require_once dirname(__DIR__) . '/includes/header.php';
    acPageContext(['is_feature' => false]);
    echo $_featureOutput;
    require_once dirname(__DIR__) . '/includes/footer.php';
    exit;
}

// Content page (Admin → Pages) without its stub file in pages/, e.g. a database copied without
// the server's pages/ folder (docker/stack/mirror-prod.php).
if ($_subPath === '') {
    $_cpStmt = getDB()->prepare(q("SELECT 1 FROM {pages} WHERE slug = :slug AND type = 'content' LIMIT 1"));
    $_cpStmt->execute([':slug' => $_slug]);
    if ($_cpStmt->fetchColumn()) {
        include dirname(__DIR__) . '/includes/content-page.php';
        exit;
    }
}

// Not found
include __DIR__ . '/404.php';
