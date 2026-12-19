<?php
// Feature API router — blocked from direct access by includes/.htaccess.
if (PHP_SAPI !== 'cli' && empty($_SERVER['REDIRECT_STATUS'])) {
    http_response_code(403);
    exit;
}
// Reached via: /api/{domain}/{endpoint}
// Rewritten by .htaccess with ?_domain=&_endpoint= query params.
require_once __DIR__ . '/functions.php';

header('Content-Type: application/json; charset=UTF-8');
header('X-Content-Type-Options: nosniff');

// Prefer Apache rewrite env vars / REQUEST_URI path so client query params (?QSA) cannot override routing.
$_rawDomain   = $_SERVER['REDIRECT_AC_API_DOMAIN']   ?? $_SERVER['AC_API_DOMAIN']   ?? null;
$_rawEndpoint = $_SERVER['REDIRECT_AC_API_ENDPOINT'] ?? $_SERVER['AC_API_ENDPOINT'] ?? null;
if (!is_string($_rawDomain) || !is_string($_rawEndpoint)) {
    $_reqPath = (string)(parse_url((string)($_SERVER['REQUEST_URI'] ?? ''), PHP_URL_PATH) ?? '');
    $_relPath = '/' . ltrim(spaStripBaseUrl($_reqPath, defined('BASE_URL') ? (string)BASE_URL : ''), '/');
    if (preg_match('#^/(?:p)?api/([a-z0-9_-]+)/([a-z0-9_-]+)/?$#', $_relPath, $_rm)) {
        $_rawDomain   = $_rm[1];
        $_rawEndpoint = $_rm[2];
    } else {
        $_rawDomain   = is_string($_GET['_domain']   ?? null) ? $_GET['_domain']   : '';
        $_rawEndpoint = is_string($_GET['_endpoint'] ?? null) ? $_GET['_endpoint'] : '';
    }
}
$_domain   = (string)preg_replace('/[^a-z0-9_-]/', '', $_rawDomain);
$_endpoint = (string)preg_replace('/[^a-z0-9_-]/', '', $_rawEndpoint);

if ($_domain === '' || $_endpoint === '') {
    apiReply(400, ['error' => 'Bad request']);
}

$_apiEntry = featureFindApi($_domain, $_endpoint);
if ($_apiEntry === null) {
    apiReply(404, ['error' => 'API endpoint not found']);
}

if (!empty($_apiEntry['no_store'])) {
    header('Cache-Control: private, no-store');
}

if (getSetting('maintenance_enabled') === '1') {
    if (session_status() === PHP_SESSION_NONE) {
        session_start();
    }
    if (!canViewAdminPanelEffective()) {
        session_write_close();
        apiReply(503, ['error' => 'Site is under maintenance'], ['Retry-After: 3600']);
    }
}

$_denied = apiGuard($_apiEntry);
if ($_denied !== null) {
    [$_status, $_error, $_headers] = $_denied;
    apiReply($_status, ['error' => $_error], $_headers);
}

require_once __DIR__ . '/json-gzip.php';
jsonGzipStart();
include $_apiEntry['abs_file'];
