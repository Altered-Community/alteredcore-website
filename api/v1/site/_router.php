<?php
/**
 * Unified PHP BFF Site API router (`/api/v1/site/{endpoint}`).
 */
require_once dirname(__DIR__, 3) . '/config.php';
require_once dirname(__DIR__, 3) . '/includes/functions.php';
require_once dirname(__DIR__, 3) . '/includes/spa-shell.php';

header('Content-Type: application/json; charset=UTF-8');
header('X-Content-Type-Options: nosniff');

$endpoint = preg_replace('/[^a-z0-9_-]/', '', (string)($_GET['_endpoint'] ?? ''));

$routes = [
    'bootstrap' => ['file' => 'bootstrap.php', 'methods' => ['GET'],          'auth' => null],
    'lang'      => ['file' => 'lang.php',      'methods' => ['POST'],         'auth' => null],
    'home'      => ['file' => 'home.php',      'methods' => ['GET'],          'auth' => null],
    'news'      => ['file' => 'news.php',      'methods' => ['GET'],          'auth' => null],
    'news-detail' => ['file' => 'news-detail.php', 'methods' => ['GET'],      'auth' => null],
    'projects'  => ['file' => 'projects.php',  'methods' => ['GET', 'POST'],  'auth' => null],
    'page'      => ['file' => 'page.php',      'methods' => ['GET'],          'auth' => null],
    'discover'  => ['file' => 'discover.php',  'methods' => ['GET'],          'auth' => null],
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

header('Cache-Control: private, no-store');

require_once dirname(__DIR__, 3) . '/includes/json-gzip.php';
jsonGzipStart();
include $absFile;
