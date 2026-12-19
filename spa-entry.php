<?php
/**
 * Unified Angular 22 Full-SPA HTML entry point.
 * Serves initial HTML with server-side SEO/OG metadata, design-system tokens/CSS,
 * anti-FOUC theme/density scripts, preload hints, and `#ac-bootstrap` JSON state.
 */
require_once __DIR__ . '/config.php';
require_once __DIR__ . '/includes/functions.php';
require_once __DIR__ . '/includes/spa-shell.php';

initLang();
kcSilentSsoRedirect();
header('Cache-Control: private, no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('X-Frame-Options: SAMEORIGIN');

$uiLang      = getUiLang();
$lang        = getLang();
$siteName    = getSiteName();
$isAdmin     = canViewAdminPanelEffective();
$requestPath = (string)parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);

// Maintenance mode check: 503 for non-admins except login so admins can sign in.
$isMaintenance        = getSetting('maintenance_enabled') === '1';
$maintenanceEnforced  = $isMaintenance && !$isAdmin && !spaIsMaintenanceAuthBypassPath($requestPath, BASE_URL);
if ($maintenanceEnforced) {
    http_response_code(503);
    header('Retry-After: 3600');
}

// Capture session-backed values BEFORE any upstream HTTP calls in spaResolveRouteMeta().
$initialCsrf  = csrfToken();
$initialFlash = $maintenanceEnforced ? null : getFlash();
$maintContent = $maintenanceEnforced ? maintenanceContent($uiLang) : null;

if ($maintenanceEnforced) {
    $routeMeta = [
        'status'       => 503,
        'title'        => $maintContent['title'],
        'ogTitle'      => '',
        'description'  => '',
        'image'        => '',
        'themeColor'   => '',
        'oembedUrl'    => '',
        'preloadImage' => '',
        'robots'       => 'noindex, nofollow',
    ];
    $spaHooks = null;
} else {
    $policy    = FeaturePolicy::current($isAdmin);
    $spaHooks  = $policy->spaHooks();
    $routeMeta = spaResolveRouteMeta($requestPath, $_GET, $spaHooks, $isAdmin);
}

if (!$maintenanceEnforced) {
    $trackedSlug = ($routeMeta['status'] ?? 200) === 404
        ? '404'
        : spaExtractTrackedPageSlug($requestPath, BASE_URL);
    trackPageView($trackedSlug);
}

// Run hidden-page / disabled-feature 404 check BEFORE redirect hooks so hidden/disabled pages return 404 (not 302).
// Also skip redirects completely when maintenance 503 is enforced.
if (!$maintenanceEnforced && $routeMeta['status'] !== 404) {
    foreach ($spaHooks['redirects'] as $redirectHook) {
        $targetUrl = $redirectHook($requestPath, $_GET);
        if (is_string($targetUrl) && $targetUrl !== '') {
            redirect($targetUrl);
        }
    }
}

$httpStatus = $maintenanceEnforced ? 503 : (int)($routeMeta['status'] ?? 200);
if (!$maintenanceEnforced && $httpStatus === 404) {
    http_response_code(404);
}
if (($routeMeta['robots'] ?? '') === 'noindex, nofollow') {
    header('X-Robots-Tag: noindex, nofollow');
}

$manifest = spaReadAppManifest();
if ($maintenanceEnforced) {
    $kcMode = defined('KC_URL') && KC_URL !== '';
    $kcOrigin = null;
    if ($kcMode) {
        $kcParts = parse_url((string)KC_URL);
        if (is_array($kcParts) && !empty($kcParts['scheme']) && !empty($kcParts['host'])) {
            $kcOrigin = strtolower((string)$kcParts['scheme']) . '://' . (string)$kcParts['host']
                . (!empty($kcParts['port']) ? ':' . (int)$kcParts['port'] : '');
        }
    }
    $rawLogoPath = getSetting('logo_path');
    $spriteMtime = @filemtime(__DIR__ . '/design-system/icons/sprite.svg');
    $bootstrap = [
        'version'       => SPA_APP_CONTRACT_VERSION,
        'baseUrl'       => BASE_URL,
        'spriteVersion' => $spriteMtime !== false ? (string)$spriteMtime : '',
        'siteName'      => $siteName,
        'logoPath'      => $rawLogoPath ? assetUrl($rawLogoPath) : '',
        'logoWidth'     => null,
        'logoHeight'    => null,
        'lang'          => $lang,
        'uiLang'        => $uiLang,
        'user'          => null,
        'csrf'          => $initialCsrf,
        'auth'          => [
            'provider'       => $kcMode ? 'keycloak' : 'local',
            'loginUrl'       => $kcMode ? BASE_URL . '/auth/keycloak-login' : BASE_URL . '/pages/login',
            'logoutUrl'      => $kcMode ? BASE_URL . '/auth/keycloak-logout' : BASE_URL . '/auth/local-logout',
            'allowRegister'  => defined('LOCAL_ALLOW_REGISTER') && (bool)LOCAL_ALLOW_REGISTER,
            'keycloakOrigin' => $kcOrigin,
        ],
        'services'      => [],
        'flags'         => [
            'isAdmin'              => false,
            'collectionMode'       => false,
            'showNewsletter'       => false,
            'hiddenFeatureSlugs'   => [],
            'disabledFeatures'     => [],
            'disabledFeatureSlugs' => [],
            'maintenanceEnabled'   => true,
            'maintenanceTitle'     => $maintContent['title'],
            'maintenanceText'      => $maintContent['text'],
            'codePageSlugs'        => [],
        ],
        'nav'           => [],
        'sidebar'       => [],
        'userMenu'      => [],
        'footer'        => ['columns' => [], 'rights' => ''],
        'cookieConsent' => ['needed' => false, 'message' => ''],
        'flash'         => null,
    ];
} else {
    $bootstrap = spaSiteBootstrapPayload(false, $isAdmin);
    $bootstrap['csrf']  = $initialCsrf;
    $bootstrap['flash'] = $initialFlash;
}
$preloads  = spaShellPreloads($manifest, $uiLang);

$metaTitle   = $routeMeta['title'] !== '' ? $routeMeta['title'] . ' — ' . $siteName : $siteName;
$ogTitle     = $routeMeta['ogTitle'] !== '' ? $routeMeta['ogTitle'] : $metaTitle;
$descKey     = 'meta_description_' . $lang;
$defaultDesc = $lang === 'fr' ? SITE_DESCRIPTION_FR : SITE_DESCRIPTION_EN;
$metaDesc    = $routeMeta['description'] !== '' ? $routeMeta['description'] : (getSetting($descKey) ?: $defaultDesc);
$twHandle    = getSetting('twitter_handle') ?: '';
$metaAuthor  = getSetting('meta_author') ?: '';
$metaKw      = getSetting('meta_keywords') ?: '';
$themeColor  = $routeMeta['themeColor'] !== '' ? $routeMeta['themeColor'] : dsToken('--ac-header-bg');

$host            = acCanonicalOrigin();
$canonicalParams = ['slug', 'id', 'ref', 'card_lang', 'cat', 'page', 'nav'];
$qp              = [];
foreach ($canonicalParams as $k) {
    if (isset($_GET[$k]) && is_scalar($_GET[$k]) && (string)$_GET[$k] !== '') {
        $qp[$k] = (string)$_GET[$k];
    }
}
$canonicalUrl = $host . $requestPath . (empty($qp) ? '' : '?' . http_build_query($qp));
$sep          = empty($qp) ? '?' : '&';
$ogUrl        = $canonicalUrl;
$relSlug      = spaExtractTrackedPageSlug($requestPath, BASE_URL);
$ogType       = in_array($relSlug, ['news-detail', 'deck', 'card', 'tournament'], true) ? 'article' : 'website';

$ogRaw   = $routeMeta['image'] !== ''
    ? $routeMeta['image']
    : (getSetting('og_image') ? BASE_URL . '/' . ltrim(getSetting('og_image'), '/') : '');
$ogImage = $ogRaw !== ''
    ? (strpos($ogRaw, '//') !== false ? $ogRaw : $host . $ogRaw)
    : $host . BASE_URL . '/assets/favicon/web-app-manifest-512x512.png';

$bootstrapJson = json_encode(
    $bootstrap,
    JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT
) ?: '{}';
?>
<!DOCTYPE html>
<html lang="<?= h($lang) ?>">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5, viewport-fit=cover">
    <title><?= h($metaTitle) ?></title>
    <meta name="description" content="<?= h($metaDesc) ?>">
    <meta name="robots"      content="<?= h($routeMeta['robots']) ?>">
    <?php if ($metaKw !== ''): ?>
    <meta name="keywords"    content="<?= h($metaKw) ?>">
    <?php endif; ?>
    <?php if ($metaAuthor !== ''): ?>
    <meta name="author"      content="<?= h($metaAuthor) ?>">
    <?php endif; ?>

    <?php if ($httpStatus === 200): ?>
    <!-- Canonical + hreflang -->
    <link rel="canonical"  href="<?= h($canonicalUrl) ?>">
    <link rel="alternate"  hreflang="x-default" href="<?= h($canonicalUrl) ?>">
    <link rel="alternate"  hreflang="en"        href="<?= h($canonicalUrl . $sep . 'lang=en') ?>">
    <link rel="alternate"  hreflang="fr"        href="<?= h($canonicalUrl . $sep . 'lang=fr') ?>">
    <?php endif; ?>

    <!-- Open Graph -->
    <meta property="og:type"        content="<?= $ogType ?>">
    <meta property="og:site_name"   content="<?= h($siteName) ?>">
    <meta property="og:title"       content="<?= h($ogTitle) ?>">
    <meta property="og:description" content="<?= h($metaDesc) ?>">
    <meta property="og:url"         content="<?= h($ogUrl) ?>">
    <meta property="og:locale"      content="<?= $lang === 'fr' ? 'fr_FR' : 'en_US' ?>">
    <?php if ($ogImage): ?>
    <meta property="og:image"       content="<?= h($ogImage) ?>">
    <?php endif; ?>

    <?php if ($routeMeta['oembedUrl'] !== ''): ?>
    <link rel="alternate" type="application/json+oembed" href="<?= h(strpos($routeMeta['oembedUrl'], '//') !== false ? $routeMeta['oembedUrl'] : $host . $routeMeta['oembedUrl']) ?>">
    <?php endif; ?>

    <!-- Twitter Card -->
    <meta name="twitter:card"        content="<?= $ogImage ? 'summary_large_image' : 'summary' ?>">
    <meta name="twitter:title"       content="<?= h($ogTitle) ?>">
    <meta name="twitter:description" content="<?= h($metaDesc) ?>">
    <?php if ($ogImage): ?>
    <meta name="twitter:image"       content="<?= h($ogImage) ?>">
    <?php endif; ?>
    <?php if ($twHandle): ?>
    <meta name="twitter:site"        content="<?= h($twHandle) ?>">
    <?php endif; ?>

    <!-- Favicons -->
    <link rel="apple-touch-icon" sizes="180x180" href="<?= BASE_URL ?>/assets/favicon/apple-touch-icon.png">
    <link rel="icon" type="image/png" sizes="96x96" href="<?= BASE_URL ?>/assets/favicon/favicon-96x96.png">
    <link rel="icon" type="image/png" sizes="32x32" href="<?= BASE_URL ?>/assets/favicon/favicon-32x32.png">
    <link rel="icon" type="image/png" sizes="16x16" href="<?= BASE_URL ?>/assets/favicon/favicon-16x16.png">
    <link rel="manifest"      href="<?= BASE_URL ?>/assets/favicon/manifest.php?lang=<?= h($uiLang) ?>">
    <link rel="shortcut icon" href="<?= BASE_URL ?>/assets/favicon/favicon.ico">
    <meta name="apple-mobile-web-app-title"            content="<?= h($siteName) ?>">
    <meta name="apple-mobile-web-app-capable"          content="yes">
    <meta name="apple-mobile-web-app-status-bar-style" content="default">
    <meta name="mobile-web-app-capable"                content="yes">
    <meta name="application-name"                      content="<?= h($siteName) ?>">
    <meta name="theme-color"                           content="<?= h((string)$themeColor) ?>" data-ac-auto>

    <!-- Density and theme before first paint -->
    <script><?= dsDensityScript() ?></script>
    <script>(function(){var p=new URLSearchParams(location.search),u=p.get('theme'),v=(u==='dark'||u==='light')?u:null,s=null;try{s=localStorage.getItem('acTheme');}catch(e){}var t=v||s;if(u!==null){if(v){try{localStorage.setItem('acTheme',v);}catch(e){}}p.delete('theme');var qs=p.toString();history.replaceState(null,'',location.pathname+(qs?'?'+qs:'')+location.hash);}if(t==='dark')document.documentElement.setAttribute('data-theme','dark');}());</script>

    <?php if ($routeMeta['preloadImage'] !== ''): ?>
    <link rel="preload" as="image" fetchpriority="high" href="<?= h($routeMeta['preloadImage']) ?>">
    <?php endif; ?>

    <!-- Design system & fonts -->
    <link rel="preload" href="<?= BASE_URL ?>/design-system/fonts/figtree/figtree-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
    <?php foreach (spaShellDocumentStylesheets() as $dsCss): ?>
    <link rel="stylesheet" href="<?= h(dsUrl($dsCss)) ?>">
    <?php endforeach; ?>
    <?php $siteStylePath = __DIR__ . '/css/style.css'; ?>
    <link rel="stylesheet" href="<?= h(BASE_URL . '/css/style.css' . (is_file($siteStylePath) ? '?v=' . filemtime($siteStylePath) : '')) ?>">
    <?php $alteredIconsPath = __DIR__ . '/assets/font/alteredicons.css'; ?>
    <link rel="stylesheet" href="<?= h(BASE_URL . '/assets/font/alteredicons.css' . (is_file($alteredIconsPath) ? '?v=' . filemtime($alteredIconsPath) : '')) ?>">

    <?php foreach ($manifest['css'] as $cssHref): ?>
    <link rel="stylesheet" href="<?= h($cssHref) ?>">
    <?php endforeach; ?>
    <?php foreach ($manifest['card_fonts_css'] as $cfHref): ?>
    <link rel="preload" href="<?= h($cfHref) ?>" as="style" onload="this.onload=null;this.rel='stylesheet'">
    <noscript><link rel="stylesheet" href="<?= h($cfHref) ?>"></noscript>
    <?php endforeach; ?>
    <?php foreach ($preloads as $p): ?>
    <?php if ($p['as'] === 'module'): ?>
    <link rel="modulepreload" href="<?= h($p['href']) ?>">
    <?php endif; ?>
    <?php endforeach; ?>
</head>
<body>
    <ac-root></ac-root>
    <noscript>
        <div class="ac-page">
            <div class="ac-notice ac-notice--warning"><?= h($uiLang === 'fr' ? 'Cette application nécessite JavaScript.' : 'This application requires JavaScript.') ?></div>
        </div>
    </noscript>
    <script type="application/json" id="ac-bootstrap"><?= $bootstrapJson ?></script>
    <?php if ($manifest['error'] !== null): ?>
    <div class="ac-page">
        <div class="ac-notice ac-notice--warning" role="alert">
            <?= h($uiLang === 'fr' ? 'Le front-end n’est pas encore compilé.' : 'The front-end bundle has not been built yet.') ?>
            <?php if ($isAdmin): ?>
            <br><small><?= h($manifest['error']) ?></small>
            <?php endif; ?>
        </div>
    </div>
    <?php else: ?>
    <?php foreach ($manifest['js'] as $src): ?>
    <script type="module" src="<?= h($src) ?>"></script>
    <?php endforeach; ?>
    <?php endif; ?>
</body>
</html>
