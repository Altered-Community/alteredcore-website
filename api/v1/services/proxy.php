<?php
// /api/v1/services/{service}/{path} — same-origin relay from front-end SPAs to the
// authenticated Altered services (decks, collection, ownership). Rewritten by .htaccess with
// ?_service=&_path= (the client's query string is read from REQUEST_URI).
//
// The browser never holds a Keycloak token: the relay reads the access token from the PHP
// session (kc_get_access_token refreshes it server-side) and adds `Authorization: Bearer`.
// Public services (cards, CDN) are called directly and are not relayed.
//
//   GET    /api/v1/services/decks/api/decks?itemsPerPage=10   → {DECKS_API_URL}/api/decks?itemsPerPage=10
//   PATCH  /api/v1/services/decks/api/decks/{id}               (header X-CSRF-Token required)
//
// Rules: only listed services; paths under `api/` made of [A-Za-z0-9._~-] segments; writes need the
// session's CSRF token; cookies are never forwarded; a guest is relayed without a token (public
// endpoints still answer). 404 unknown service · 400 bad path · 403 csrf · 413 body too large ·
// 502 service unreachable. Otherwise the service's status and body are returned as is.
// Direct-hit guard: only reachable via Apache rewrite rule (or CLI tests).
if (PHP_SAPI !== 'cli' && empty($_SERVER['REDIRECT_STATUS']) && empty($_SERVER['REDIRECT_AC_PROXY_SERVICE'])) {
    http_response_code(403);
    exit;
}

require_once dirname(__DIR__, 3) . '/config.php';
require_once dirname(__DIR__, 3) . '/includes/functions.php';

const SERVICE_PROXY_MAX_BODY = 1048576; // 1 MB: deck payloads are a few KB

header('Cache-Control: no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
// The upstream content type is passed through: if a service ever answers HTML, it must not run
// as a page of the site's origin (same-origin XSS with the user's session).
header("Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; sandbox");

$rawService = $_SERVER['REDIRECT_AC_PROXY_SERVICE'] ?? $_SERVER['AC_PROXY_SERVICE'] ?? null;
if (!is_string($rawService) || $rawService === '') {
    $rawService = is_string($_GET['_service'] ?? null) ? $_GET['_service'] : '';
}
$rawPath = $_SERVER['REDIRECT_AC_PROXY_PATH'] ?? $_SERVER['AC_PROXY_PATH'] ?? null;
if (!is_string($rawPath) || $rawPath === '') {
    $rawPath = is_string($_GET['_path'] ?? null) ? $_GET['_path'] : '';
}
$service    = preg_replace('/[^a-z0-9-]/', '', $rawService) ?? '';
$path       = $rawPath;
$services = spaProxyServices();
if (!isset($services[$service])) apiReply(404, ['error' => 'unknown_service']);
if (function_exists('featureServiceAvailable') && !featureServiceAvailable($service)) {
    apiReply(404, ['error' => 'feature_disabled']);
}

// Strict segments: letters, digits, `._~-` only, never `.` / `..`. No `%` either, so an
// (double-)encoded `..` or `/` cannot reach the service and be decoded there.
$segments = explode('/', $path);
$pathOk = $segments[0] === 'api' && count($segments) > 1;
foreach ($segments as $seg) {
    if (!preg_match('/^[A-Za-z0-9._~-]+$/', $seg) || $seg === '.' || $seg === '..') { $pathOk = false; break; }
}
if (!$pathOk || preg_match('#^api/(?:admin|internal|metrics|health)(?:/|$)#i', $path) === 1) {
    apiReply(400, ['error' => 'bad_path']);
}

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if (!in_array($method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], true)) {
    apiReply(405, ['error' => 'method_not_allowed'], ['Allow: GET, POST, PUT, PATCH, DELETE']);
}

if (session_status() === PHP_SESSION_NONE) session_start();
if (getSetting('maintenance_enabled') === '1' && !canViewAdminPanelEffective()) {
    session_write_close();
    apiReply(503, ['error' => 'Site is under maintenance'], ['Retry-After: 3600']);
}
if ($method !== 'GET' && !csrfValid($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) {
    session_write_close();
    apiReply(403, ['error' => 'csrf']);
}

$kcMode = defined('KC_URL') && KC_URL !== '';
$isLoggedIn = kcIsLoggedIn();
$userId = $isLoggedIn && $kcMode ? (int)($_SESSION['user_id'] ?? 0) : 0;
$authExpired = $kcMode && !$isLoggedIn;
$allowAnonymousFallback = acServiceProxyAllowsAnonymousFallback($service, $method, $path);
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

// Fail closed before reading request body or calling upstream on non-public routes.
if ($userId === 0 && !$allowAnonymousFallback) {
    apiReply(401, ['error' => 'unauthenticated'], $kcMode ? ['X-Ac-Auth-State: unauthenticated'] : []);
}

$body = $method === 'GET' ? '' : (string)file_get_contents('php://input', false, null, 0, SERVICE_PROXY_MAX_BODY + 1);
if (strlen($body) > SERVICE_PROXY_MAX_BODY) apiReply(413, ['error' => 'body_too_large']);

// The client's query string, untouched: rebuilding it from $_GET would rename top-level keys
// with dots or spaces (a.b → a_b) and keep only the last of repeated keys.
$query = (string)parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_QUERY);
$url = rtrim($services[$service], '/') . '/' . $path . ($query !== '' ? '?' . $query : '');

$forward = [];
foreach (['HTTP_ACCEPT' => 'Accept', 'CONTENT_TYPE' => 'Content-Type', 'HTTP_ACCEPT_LANGUAGE' => 'Accept-Language'] as $key => $name) {
    if (!empty($_SERVER[$key])) $forward[] = $name . ': ' . $_SERVER[$key];
}

// Public GET endpoints (public decks, formats, single deck lookup) allow anonymous fallback
// when a signed-in user has no valid KC token so public data still loads cleanly.
$req = new AcHttpRequest(
    $method,
    $url,
    $forward,
    $method === 'GET' ? null : $body,
    20,
    5,
    false,
    $userId > 0 ? $userId : null,
    null,
    true,
    true,
    $allowAnonymousFallback
);
$res = acServiceRequest($req);

if ($res->isUnreachable()) {
    if ($res->status === 401 && $res->authExpired) {
        // Signed-in user whose refresh token could not be renewed before calling upstream.
        apiAuthExpiredReply(['error' => 'unauthenticated']);
    }
    apiReply(502, ['error' => 'service_unreachable', 'service' => $service]);
}

// Signal expired/absent session on 401 only in Keycloak mode so local-auth users are never forcibly logged out.
if (acServiceProxyShouldSignalUnauthenticated($res->status, $kcMode, $authExpired, $res->authExpired)) {
    header('X-Ac-Auth-State: unauthenticated');
}
http_response_code($res->status);
if ($res->status === 204 || $res->status === 304) {
    exit;
}
require_once dirname(__DIR__, 3) . '/includes/json-gzip.php';
jsonGzipStart();
header('Content-Type: ' . ($res->contentType !== '' ? $res->contentType : 'application/json'));
echo (string)$res->body;
