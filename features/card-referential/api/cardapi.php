<?php
/**
 * /papi/card-referential/cardapi?path=/api/...
 * Secure server-side proxy to CardApi for the Angular admin SPA.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$path   = (string) ($_GET['path'] ?? '');
$rule   = crProxyMatchRoute($method, $path);
if ($rule === null) {
    crProxyJsonError(404, 'route_not_allowed', 'Unsupported CardApi proxy path or method.');
}

if (!empty($rule['anyOfSections'])) {
    crProxyRequireAnySection($rule['anyOfSections']);
} else {
    crProxyRequireSection($rule['section']);
}

$rawBody = null;
$extraHeaders = [];
if ($rule['write']) {
    $rawInput = (string) file_get_contents('php://input', false, null, 0, CR_PROXY_MAX_WRITE_BODY_BYTES + 1);
    if (strlen($rawInput) > CR_PROXY_MAX_WRITE_BODY_BYTES) {
        crProxyJsonError(413, 'payload_too_large', 'Request body exceeds the 1 MiB limit.');
    }
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? null;
    if (!is_string($token) && isset($_POST['csrf_token']) && is_string($_POST['csrf_token'])) {
        $token = $_POST['csrf_token'];
    }
    if (!is_string($token) && $rawInput !== '') {
        $decodedForCsrf = json_decode($rawInput, true, 64);
        if (is_array($decodedForCsrf) && is_string($decodedForCsrf['csrf_token'] ?? null)) {
            $token = $decodedForCsrf['csrf_token'];
        }
    }
    if (!csrfValid(is_string($token) ? $token : null)) {
        crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
    }
    // Shared, unit-tested gate (tests/ProxyTest.php): section edit permission + publish permission for
    // isPublic = true anywhere and for ANY isPublic change (publish or unpublish) on PATCH /api/admin/prints/*.
    $actor = crProxyCurrentActor();
    $auth = crProxyAuthorizeWrite($actor['group'], $actor['isSuper'], $method, $path, $rule, $rawInput);
    if (!$auth['ok']) {
        crProxyJsonError($auth['status'], $auth['error'], $auth['detail']);
    }
    $rawBody = $auth['json'];
    $extraHeaders = crProxyCapabilityHeaders(includeEditable: true);
} elseif ($method === 'GET' && str_starts_with($path, '/api/admin/history')) {
    $extraHeaders = crProxyCapabilityHeaders(includeEditable: false);
}

$query = $_GET;
unset($query['_domain'], $query['_plugin'], $query['_endpoint'], $query['path']);

crProxyForwardJson($method, $path, $query, $rawBody, $extraHeaders);
