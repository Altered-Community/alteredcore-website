<?php
/**
 * Lightweight Design-System header shim for server-rendered PHP code pages
 * created via Admin -> Pages (pages/template_code.php).
 */
require_once __DIR__ . '/functions.php';
require_once __DIR__ . '/core-pages.php';
initLang();
checkMaintenance();
kcSilentSsoRedirect();

$currentPage      = basename((string)($_SERVER['SCRIPT_NAME'] ?? $_SERVER['PHP_SELF'] ?? 'index'), '.php');
$hasPathInfo      = isset($_SERVER['PATH_INFO']) && $_SERVER['PATH_INFO'] !== '';
$isEffectiveAdmin = canViewAdminPanelEffective();
$dbPageRow        = null;
$navAccessRows    = [];

// Non-public core templates are always blocked; otherwise check DB visibility and nav_items for non-admins.
if (!$hasPathInfo && !$isEffectiveAdmin && !isset($__corePages[$currentPage])) {
    try {
        $__pagesVisStmt = getDB()->prepare(q("SELECT is_visible FROM {pages} WHERE slug = :slug LIMIT 1"));
        $__pagesVisStmt->execute([':slug' => $currentPage]);
        $__fetched = $__pagesVisStmt->fetch(PDO::FETCH_ASSOC);
        if ($__fetched !== false) {
            $dbPageRow = $__fetched;
        } else {
            $navAccessRows = getDB()->query(q("SELECT id, url, is_visible, is_iframe FROM {nav_items}"))->fetchAll(PDO::FETCH_ASSOC);
        }
    } catch (Exception $_hpv) {
        // DB unavailable: treat as unregistered unless core page.
    }
}

$__iframeNavIdEarly = ($currentPage === 'iframe' && is_scalar($_GET['nav'] ?? null)) ? (int)$_GET['nav'] : 0;
if ($hasPathInfo || acEvaluateCodePageAccess($currentPage, $__corePages, $isEffectiveAdmin, $dbPageRow, $navAccessRows, $__iframeNavIdEarly) !== 'allow') {
    $uiLang   = getUiLang();
    $siteName = getSiteName();
    $theme    = in_array($_COOKIE['ac_theme'] ?? '', ['light', 'dark'], true) ? $_COOKIE['ac_theme'] : 'light';
    http_response_code(404);
    header('Cache-Control: private, no-store, max-age=0');
    ?>
<!DOCTYPE html>
<html lang="<?= h($uiLang) ?>"<?= $theme === 'dark' ? ' data-theme="dark"' : '' ?>>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>404 — <?= h($siteName) ?></title>
    <meta name="robots" content="noindex, nofollow">
    <script><?= dsDensityScript() ?></script>
    <script>(function(){try{var t=localStorage.getItem('acTheme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t);}catch(e){}}());</script>
    <?php foreach ((function_exists('spaShellDocumentStylesheets') ? spaShellDocumentStylesheets() : dsDocumentStylesheets()) as $_dsRel): ?>
    <link rel="stylesheet" href="<?= h(dsUrl($_dsRel)) ?>">
    <?php endforeach; ?>
</head>
<body>
    <main class="ac-page" style="padding-block: var(--ac-space-8); text-align: center;">
        <h1>404</h1>
        <p style="color: var(--ac-color-text-muted);"><?= h($uiLang === 'fr' ? 'Page introuvable.' : 'Page not found.') ?></p>
        <p><a class="ac-button" href="<?= h(BASE_URL . '/') ?>"><?= h($uiLang === 'fr' ? 'Retour à l’accueil' : 'Back to home') ?></a></p>
    </main>
</body>
</html>
    <?php
    exit;
}

trackPageView($currentPage);

$uiLang = function_exists('getUiLang') ? getUiLang() : 'en';
$siteName = function_exists('getSiteName') ? getSiteName() : 'Altered Core';
$titleText = isset($pageTitle) && $pageTitle !== '' ? ($pageTitle . ' — ' . $siteName) : $siteName;
$descText = isset($pageDescription) ? (string)$pageDescription : '';
$ogImage = isset($pageImage) ? (string)$pageImage : '';
$theme = in_array($_COOKIE['ac_theme'] ?? '', ['light', 'dark'], true) ? $_COOKIE['ac_theme'] : 'light';
?>
<!DOCTYPE html>
<html lang="<?= h($uiLang) ?>"<?= $theme === 'dark' ? ' data-theme="dark"' : '' ?>>
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title><?= h($titleText) ?></title>
    <?php if ($descText !== ''): ?>
    <meta name="description" content="<?= h($descText) ?>">
    <?php endif; ?>
    <?php if ($ogImage !== ''): ?>
    <meta property="og:image" content="<?= h($ogImage) ?>">
    <?php endif; ?>
    <script><?= dsDensityScript() ?></script>
    <script>(function(){try{var t=localStorage.getItem('acTheme');if(t==='dark'||t==='light')document.documentElement.setAttribute('data-theme',t);}catch(e){}}());</script>
    <?php foreach ((function_exists('spaShellDocumentStylesheets') ? spaShellDocumentStylesheets() : dsDocumentStylesheets()) as $_dsRel): ?>
    <link rel="stylesheet" href="<?= h(dsUrl($_dsRel)) ?>">
    <?php endforeach; ?>
</head>
<body>
<header class="ac-navbar" style="padding: var(--ac-space-3) var(--ac-space-4); border-bottom: 1px solid var(--ac-color-border);">
    <div class="ac-page" style="display:flex;align-items:center;justify-content:space-between;">
        <a href="<?= h(BASE_URL . '/') ?>" style="font-weight:700;text-decoration:none;color:var(--ac-color-text);">
            <?= h($siteName) ?>
        </a>
    </div>
</header>
<main class="ac-page" style="padding-block: var(--ac-space-6);">
