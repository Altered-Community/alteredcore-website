<?php
// Architectural guardrails for feature API auth:
// 1. Private API endpoints in cards & ownership must declare `'auth' => 'user'`
//    and explicit `'methods'` in featureApiRoutes() so _api_router.php enforces
//    session + auth before endpoint code runs.
// 2. Feature/frontend PHP code must use kcCurrentUserId() rather than reading
//    $_SESSION['user_id'] directly (which silently evaluates to 0 if session_start()
//    hasn't run yet).

$root = dirname(__DIR__);
if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
require_once $root . '/includes/features.php';

$routes = featureApiRoutes();

// 1. Static route table auth & method guard checks
$expectedAuth = [
    'cards' => [
        'collection-search' => ['auth' => 'user', 'methods' => ['GET']],
        'ownership-search'  => ['auth' => 'user', 'methods' => ['GET']],
        'favorites-search'  => ['auth' => 'user', 'methods' => ['GET']],
        'favorites-toggle'  => ['auth' => 'user', 'methods' => ['POST']],
        'deck-image'        => ['auth' => null,   'methods' => ['GET', 'HEAD', 'POST']],
        'deck-oembed'       => ['auth' => null,   'methods' => ['GET', 'HEAD']],
        'frontier-format'   => ['auth' => null,   'methods' => ['GET', 'HEAD', 'OPTIONS']],
        'playset'           => ['auth' => 'user', 'methods' => ['GET']],
        'playset-cards'     => ['auth' => 'user', 'methods' => ['GET']],
    ],
    'ownership' => [
        'boosters-list'     => ['auth' => 'user', 'methods' => ['GET']],
        'boosters-open'     => ['auth' => 'user', 'methods' => ['POST']],
    ],
    'rebuilder' => [
        'community-builders' => ['auth' => null,   'methods' => ['GET']],
        'my-deck-ids'        => ['auth' => 'user', 'methods' => ['GET']],
    ],
    'tournaments' => [
        'list'   => ['auth' => null, 'methods' => ['GET']],
        'detail' => ['auth' => null, 'methods' => ['GET']],
    ],
    'events' => [
        'state'  => ['auth' => null, 'methods' => ['GET']],
        'events' => ['auth' => null, 'methods' => ['GET', 'HEAD']],
    ],
    'deck-vote' => [
        'state' => ['auth' => null,   'methods' => ['GET']],
        'vote'  => ['auth' => 'user', 'methods' => ['POST']],
    ],
    'card-referential' => [
        'context'       => ['auth' => 'admin', 'methods' => ['GET']],
        'cardapi'       => ['auth' => 'admin', 'methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']],
        'upload-images' => ['auth' => 'admin', 'methods' => ['POST']],
        'upload-logo'   => ['auth' => 'admin', 'methods' => ['POST']],
        'source-art'    => ['auth' => 'admin', 'methods' => ['GET']],
        'revert'        => ['auth' => 'admin', 'methods' => ['POST']],
    ],
];

foreach ($expectedAuth as $domain => $endpoints) {
    assertSame(true, isset($routes[$domain]), "{$domain}: domain exists in featureApiRoutes()");
    $byEndpoint = $routes[$domain] ?? [];

    foreach ($endpoints as $ep => $rule) {
        assertSame(true, isset($byEndpoint[$ep]), "{$domain}: endpoint {$ep} exists in featureApiRoutes()");
        assertSame($rule['auth'], $byEndpoint[$ep]['auth'] ?? null, "{$domain}/{$ep}: route auth matches");
        assertSame($rule['methods'], $byEndpoint[$ep]['methods'] ?? null, "{$domain}/{$ep}: route methods match");
    }
}

foreach ($routes as $domain => $endpoints) {
    assertSame(true, isset($expectedAuth[$domain]), "{$domain}: domain is declared in FeatureAuthGuardsTest expectedAuth");
    foreach ($endpoints as $ep => $entry) {
        assertSame(true, isset($expectedAuth[$domain][$ep]), "{$domain}/{$ep}: endpoint is declared in FeatureAuthGuardsTest expectedAuth");
        assertSame(true, is_array($entry['methods'] ?? null) && !empty($entry['methods']), "{$domain}/{$ep}: explicit non-empty methods");
        $file = $root . '/' . ($entry['file'] ?? '');
        assertSame(true, is_file($file), "{$domain}/{$ep}: target file exists ({$entry['file']})");
    }
}

// 2. Static guardrail: no executable PHP under features/, frontend/, api/v1/site/, or pages/ may read $_SESSION['user_id'] directly.
$offenders = [];
foreach ([$root . '/features', $root . '/frontend', $root . '/api/v1/site', $root . '/pages'] as $scanDir) {
    if (!is_dir($scanDir)) {
        continue;
    }
    $inner = new RecursiveDirectoryIterator($scanDir, FilesystemIterator::SKIP_DOTS);
    $filter = new RecursiveCallbackFilterIterator($inner, static function (SplFileInfo $current): bool {
        if ($current->isDir() && in_array($current->getFilename(), ['tests', 'vendor', 'node_modules', 'dist', '.angular'], true)) {
            return false;
        }
        return true;
    });
    $it = new RecursiveIteratorIterator($filter);
    foreach ($it as $file) {
        if (!$file->isFile() || $file->getExtension() !== 'php') {
            continue;
        }
        $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
        if (str_contains($rel, '/tests/') || str_contains($rel, '/vendor/') || str_contains($rel, '/node_modules/')) {
            continue;
        }
        $tokens = token_get_all((string)file_get_contents($file->getPathname()));
        $n = count($tokens);
        for ($i = 0; $i < $n; $i++) {
            $tok = $tokens[$i];
            if (!is_array($tok) || $tok[0] !== T_VARIABLE || $tok[1] !== '$_SESSION') {
                continue;
            }
            $j = $i + 1;
            while ($j < $n && is_array($tokens[$j]) && $tokens[$j][0] === T_WHITESPACE) {
                $j++;
            }
            if ($j >= $n || $tokens[$j] !== '[') {
                continue;
            }
            $k = $j + 1;
            while ($k < $n && is_array($tokens[$k]) && $tokens[$k][0] === T_WHITESPACE) {
                $k++;
            }
            if ($k < $n && is_array($tokens[$k]) && $tokens[$k][0] === T_CONSTANT_ENCAPSED_STRING) {
                $key = trim($tokens[$k][1], "'\"");
                if ($key === 'user_id') {
                    $offenders[] = "{$rel}:{$tok[2]}";
                }
            }
        }
    }
}

assertSame([], $offenders, 'no feature/frontend/site/pages PHP file reads $_SESSION["user_id"] directly (use kcCurrentUserId())');

// 2b. Bi-directional api/v1/site/_router.php route table parity
$siteRouterPath = $root . '/api/v1/site/_router.php';
$siteRouterSrc  = (string)file_get_contents($siteRouterPath);
$siteRoutes = null;
if (preg_match('/^\$routes\s*=\s*(\[.*?\]);/ms', $siteRouterSrc, $siteRouteMatch)) {
    $siteRoutes = eval('return ' . $siteRouteMatch[1] . ';');
}
assertSame(true, is_array($siteRoutes) && $siteRoutes !== [], 'api/v1/site/_router.php defines a parseable non-empty $routes map');
$siteRegisteredFiles = [];
if (is_array($siteRoutes)) {
    foreach ($siteRoutes as $ep => $entry) {
        $f = (string)($entry['file'] ?? '');
        $siteRegisteredFiles[$f] = true;
        assertSame(true, is_file($root . '/api/v1/site/' . $f), "api/v1/site/{$ep}: target file exists ({$f})");
        assertSame(true, is_array($entry['methods'] ?? null) && $entry['methods'] !== [], "api/v1/site/{$ep}: explicit non-empty methods");
    }
}
foreach (glob($root . '/api/v1/site/*.php') ?: [] as $absSiteFile) {
    $baseSiteFile = basename($absSiteFile);
    if (str_starts_with($baseSiteFile, '_')) {
        continue;
    }
    assertSame(true, isset($siteRegisteredFiles[$baseSiteFile]), "api/v1/site/{$baseSiteFile} is registered in _router.php");
}

// 2c. Repo-wide curl_init guardrail with explicit shrinking allowlist
$curlAllowlist = [
    'includes/service-client.php',
    'features/card-referential/api/source-art.php',
    'features/card-referential/includes/proxy.php',
];
$curlOffenders = [];
$curlIt = new RecursiveIteratorIterator(new RecursiveCallbackFilterIterator(
    new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS),
    static function (SplFileInfo $current) use ($root): bool {
        if ($current->isDir()) {
            $name = $current->getFilename();
            if (in_array($name, ['tests', 'vendor', 'node_modules', 'dist', '.angular', '.git', 'docker', 'uploads'], true)) {
                return false;
            }
        }
        return true;
    }
));
foreach ($curlIt as $file) {
    if (!$file->isFile() || $file->getExtension() !== 'php') {
        continue;
    }
    $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
    if (in_array($rel, $curlAllowlist, true)) {
        continue;
    }
    $tokens = token_get_all((string)file_get_contents($file->getPathname()));
    $n = count($tokens);
    for ($i = 0; $i < $n; $i++) {
        $tok = $tokens[$i];
        if (!is_array($tok) || $tok[0] !== T_STRING || strtolower($tok[1]) !== 'curl_init') {
            continue;
        }
        $prev = $i - 1;
        while ($prev >= 0 && is_array($tokens[$prev]) && $tokens[$prev][0] === T_WHITESPACE) {
            $prev--;
        }
        if ($prev >= 0 && is_array($tokens[$prev]) && in_array($tokens[$prev][0], [T_OBJECT_OPERATOR, T_NULLSAFE_OBJECT_OPERATOR, T_DOUBLE_COLON, T_FUNCTION, T_NEW], true)) {
            continue;
        }
        $curlOffenders[] = "{$rel}:{$tok[2]}";
    }
}
assertSame([], $curlOffenders, 'no PHP file outside curl_init allowlist calls curl_init() directly (use AcServiceClient)');

// 3. Security & hygiene guardrails across auth/admin endpoints
$localLogoutSrc = (string)file_get_contents($root . '/auth/local-logout.php');
assertTrue(strpos($localLogoutSrc, "!== 'POST'") !== false && strpos($localLogoutSrc, 'csrfValid') !== false, 'auth/local-logout.php enforces POST + CSRF');

$kcLogoutSrc = (string)file_get_contents($root . '/auth/keycloak-logout.php');
assertTrue(strpos($kcLogoutSrc, "!== 'POST'") !== false && strpos($kcLogoutSrc, 'csrfValid') !== false, 'auth/keycloak-logout.php enforces POST + CSRF');
assertTrue(strpos($kcLogoutSrc, 'kc_decrypt($_COOKIE[\'kc_remember\'], false)') !== false, 'auth/keycloak-logout.php requires authenticated v2 kc_remember');

$adminLogoutSrc = (string)file_get_contents($root . '/admin/logout.php');
assertTrue(strpos($adminLogoutSrc, "!== 'POST'") !== false && strpos($adminLogoutSrc, 'csrfValid') !== false, 'admin/logout.php enforces POST + CSRF');
assertTrue(strpos($adminLogoutSrc, "require dirname(__DIR__) . '/auth/keycloak-logout.php'") !== false, 'admin/logout.php dispatches to keycloak-logout in-process without 302 POST->GET');

$adminLoginSrc = (string)file_get_contents($root . '/admin/login.php');
assertTrue(strpos($adminLoginSrc, 'session_start()') !== false && strpos($adminLoginSrc, '?redirect=') !== false, 'admin/login.php initializes session and forwards ?redirect=');

// Load AuthSessionManager standalone (without includes/functions.php -> db.php -> config.local.php)
// so unit tests remain runnable without config.local.php or MySQL and keep getSetting() undefined for FeatureContextTest.
require_once $root . '/includes/auth-session.php';
if (!function_exists('clearAuthSession')) {
    function clearAuthSession(): void
    {
        AuthSessionManager::default()->clearAuthSession();
    }
}
require_once $root . '/auth/_local-helpers.php';
$_SESSION = [];
if (!defined('KC_URL')) {
    define('KC_URL', '');
}
@localAuthEstablishSession(99, 'superadmin', '', ['admin_logged_in' => true]);
assertSame('superadmin', $_SESSION['local_username'] ?? null, 'localAuthEstablishSession always sets local_username even for admin without email');
$_SESSION = [];

$listmonkSrc = (string)file_get_contents($root . '/includes/listmonk.php');
$translateSrc = (string)file_get_contents($root . '/admin/translate.php');
assertTrue(strpos($listmonkSrc, 'curl_init') === false && strpos($listmonkSrc, 'AcServiceClient') !== false, 'includes/listmonk.php uses AcServiceClient');
$frontierSrc = (string)file_get_contents($root . '/includes/frontier.php');
assertTrue(strpos($translateSrc, 'curl_init') === false && strpos($translateSrc, 'AcServiceClient') !== false, 'admin/translate.php uses AcServiceClient');
assertTrue(strpos($frontierSrc, 'curl_init') === false && strpos($frontierSrc, 'AcServiceClient') !== false, 'includes/frontier.php uses AcServiceClient');
$crClientSrc = (string)file_get_contents($root . '/features/card-referential/includes/client.php');
assertTrue(strpos($crClientSrc, 'curl_init') === false && strpos($crClientSrc, 'AcServiceClient') !== false, 'features/card-referential/includes/client.php uses AcServiceClient (WPF-025)');
