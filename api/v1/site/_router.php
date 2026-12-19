<?php
/**
 * Unified PHP BFF Site API router (`/api/v1/site/{endpoint}`).
 */
if (PHP_SAPI !== 'cli' && empty($_SERVER['REDIRECT_STATUS'])) {
    http_response_code(403);
    exit;
}
require_once dirname(__DIR__, 3) . '/config.php';
require_once dirname(__DIR__, 3) . '/includes/functions.php';
require_once dirname(__DIR__, 3) . '/includes/spa-shell.php';

header('Content-Type: application/json; charset=UTF-8');
header('X-Content-Type-Options: nosniff');
header('Cache-Control: private, no-store');

// Prefer Apache env var (set by .htaccess E=AC_SITE_ENDPOINT:$1) or REQUEST_URI over $_GET
// so [QSA] query-string pollution (e.g. ?_endpoint=account) cannot reroute the request.
$rawEndpoint = $_SERVER['REDIRECT_AC_SITE_ENDPOINT'] ?? $_SERVER['AC_SITE_ENDPOINT'] ?? null;
if (!is_string($rawEndpoint) || $rawEndpoint === '') {
    $reqPath = (string)parse_url((string)($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH);
    $basePath = defined('BASE_URL') ? rtrim((string)BASE_URL, '/') : '';
    if ($basePath !== '' && strpos($reqPath, $basePath . '/') === 0) {
        $reqPath = substr($reqPath, strlen($basePath));
    }
    if (preg_match('#^/api/v1/site/([a-z0-9_-]+)/?$#i', $reqPath, $m)) {
        $rawEndpoint = strtolower($m[1]);
    } elseif (is_string($_GET['_endpoint'] ?? null)) {
        $rawEndpoint = $_GET['_endpoint'];
    } else {
        $rawEndpoint = '';
    }
}
$endpoint = preg_replace('/[^a-z0-9_-]/', '', $rawEndpoint) ?? '';

$routes = [
    'bootstrap' => ['file' => 'bootstrap.php', 'methods' => ['GET'],          'auth' => null],
    'lang'      => ['file' => 'lang.php',      'methods' => ['POST'],         'auth' => null],
    'home'      => ['file' => 'home.php',      'methods' => ['GET'],          'auth' => null],
    'news'      => ['file' => 'news.php',      'methods' => ['GET'],          'auth' => null],
    'news-detail' => ['file' => 'news-detail.php', 'methods' => ['GET'],      'auth' => null],
    'projects'  => ['file' => 'projects.php',  'methods' => ['GET', 'POST'],  'auth' => null],
    'page'      => ['file' => 'page.php',      'methods' => ['GET'],          'auth' => null],
    'account'   => ['file' => 'account.php',   'methods' => ['GET', 'POST'],  'auth' => 'user'],
    'newsletter' => ['file' => 'newsletter.php', 'methods' => ['POST'],       'auth' => null],
    'feedback'  => ['file' => 'feedback.php',  'methods' => ['GET', 'POST'],  'auth' => 'user'],
];

if ($endpoint === '' || !isset($routes[$endpoint])) {
    apiReply(404, ['error' => 'Site API endpoint not found']);
}

$entry   = $routes[$endpoint];
$absFile = __DIR__ . DIRECTORY_SEPARATOR . $entry['file'];
if (!is_file($absFile)) {
    apiReply(404, ['error' => 'Site API endpoint not implemented']);
}

if (getSetting('maintenance_enabled') === '1' && !in_array($endpoint, ['bootstrap', 'lang'], true)) {
    if (session_status() === PHP_SESSION_NONE) {
        session_start();
    }
    if (!canViewAdminPanelEffective()) {
        session_write_close();
        apiReply(503, ['error' => 'Site is under maintenance'], ['Retry-After: 3600']);
    }
}

$denied = apiGuard([
    'methods'  => $entry['methods'],
    'auth'     => $entry['auth'],
    'service'  => null,
    'csrf'     => true,
    'no_store' => true,
]);
if ($denied !== null) {
    [$status, $error, $headers] = $denied;
    apiReply($status, ['error' => $error], $headers);
}

require_once dirname(__DIR__, 3) . '/includes/json-gzip.php';
jsonGzipStart();
include $absFile;
