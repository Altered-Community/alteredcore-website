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
if ($rule['write']) {
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf_token'] ?? apiJsonBody()['csrf_token'] ?? null;
    if (!csrfValid(is_string($token) ? $token : null)) {
        crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
    }
    if (!crProxyHasWritePerm($rule['section'], false)) {
        crProxyJsonError(403, 'forbidden', 'You do not have permission to edit this section.');
    }
    $rawBody = (string) file_get_contents('php://input');
    if ($rawBody !== '') {
        $decoded = json_decode($rawBody, true);
        if (is_array($decoded) && crProxyRequestsPublish($decoded) && !crProxyHasWritePerm($rule['section'], true)) {
            crProxyJsonError(403, 'publish_forbidden', 'Publishing (isPublic = true) requires publish permission.');
        }
    }
}

$extraHeaders = [];
if ($method === 'GET' && (str_starts_with($path, '/api/admin/history') || str_starts_with($path, '/api/admin/jobs'))) {
    $extraHeaders = crProxyCapabilityHeaders(includeEditable: false);
}

$query = $_GET;
unset($query['_domain'], $query['_plugin'], $query['_endpoint'], $query['path']);

crProxyForwardJson($method, $path, $query, $rawBody, $extraHeaders);
