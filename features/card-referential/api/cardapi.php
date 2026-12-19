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

if ($method === 'POST' && preg_match('#^/api/admin/formats/frontier/seasons/[A-Za-z0-9_-]{1,40}/activate$#', $path) === 1) {
    $res = crProxyCallJson($method, $path, $query, $rawBody, $extraHeaders);
    if ($res['status'] === 0) {
        crProxyJsonError(502, 'cardapi_unreachable', $res['error'] !== '' ? $res['error'] : 'Unable to reach CardApi.');
    }
    if ($res['status'] >= 200 && $res['status'] < 300 && is_array($res['data'])) {
        // Keep the site's Frontier filter aligned immediately instead of waiting for the next CardApi sync.
        $pool = (string) ($res['data']['allowlistId'] ?? '');
        if ($pool !== '' && function_exists('isUniquesFormatId') && isUniquesFormatId($pool) && function_exists('saveSetting')) {
            saveSetting('uniques_frontier_format', $pool);
            saveSetting('uniques_frontier_format_synced_at', (string) time());
        }
    }
    crProxySendJsonHeaders();
    http_response_code($res['status']);
    if ($res['status'] !== 204 && $res['raw'] !== '') {
        echo $res['raw'];
    }
    exit;
}

crProxyForwardJson($method, $path, $query, $rawBody, $extraHeaders);
