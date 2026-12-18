<?php
/**
 * POST /papi/card-referential/revert
 *
 * Dedicated revert proxy that performs a server-side dryRun first to resolve every owning section
 * and whether reverting restores isPublic = true, enforces fine-grained edit/publish permissions
 * before executing, and relays conflict / validation responses verbatim.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireAnySection(CR_HISTORY_READ_SECTIONS);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    crProxyJsonError(405, 'method_not_allowed', 'Expected POST.');
}

// Fail fast before triggering upstream dryRun POST if the admin has no edit permission anywhere in cardref.
if (!crProxyCanEditAnyCardrefSection()) {
    crProxyJsonError(403, 'forbidden', 'Edit permission required to revert changes.');
}

$body = function_exists('apiJsonBody') ? apiJsonBody() : [];
if ($body === []) {
    crProxyJsonError(400, 'invalid_json', 'Expected a JSON body.');
}

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $body['csrf_token'] ?? null;
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}

$parsed = crProxyValidateRevertPayload($body);
if (!$parsed['ok']) {
    crProxyJsonError(400, $parsed['error'], $parsed['detail']);
}

$targetPath = $parsed['path'];
$dryRun     = $parsed['dryRun'];
$reason     = $parsed['reason'];

// 1. Always run server-side dryRun first to inspect owningSections & requiresPublishPerm (and surface 404/409/422 cleanly).
$dryPayload = json_encode(['dryRun' => true, 'reason' => $reason], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($dryPayload === false) {
    crProxyJsonError(400, 'invalid_json', 'Unable to encode revert payload.');
}
$dryRes = crProxyCallJson('POST', $targetPath, [], $dryPayload);
if ($dryRes['status'] === 0) {
    crProxyJsonError(502, 'cardapi_unreachable', $dryRes['error'] !== '' ? $dryRes['error'] : 'Unable to reach CardApi.');
}

// Relay non-2xx dryRun responses (404, 409 conflict with blockers, 422 published create protected) directly.
if ($dryRes['status'] < 200 || $dryRes['status'] >= 300) {
    crProxySendJsonHeaders();
    http_response_code($dryRes['status']);
    echo $dryRes['raw'];
    exit;
}

$dryData             = $dryRes['data'] ?? [];
$owningSections      = is_array($dryData['owningSections'] ?? null) ? array_values($dryData['owningSections']) : [];
$requiresPublishPerm = !empty($dryData['requiresPublishPerm']);

// 2. Enforce fine-grained permissions for EVERY impacted owning section (+ publish gate if needed).
if (($permErr = crProxyCheckRevertPerms($owningSections, $requiresPublishPerm)) !== null) {
    crProxyJsonError(403, $permErr['code'], $permErr['detail']);
}

if ($dryRun) {
    crProxySendJsonHeaders();
    http_response_code($dryRes['status']);
    echo $dryRes['raw'];
    exit;
}

// 3. Execute the real revert.
$execPayload = json_encode(['dryRun' => false, 'reason' => $reason], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
if ($execPayload === false) {
    crProxyJsonError(400, 'invalid_json', 'Unable to encode revert payload.');
}
crProxyForwardJson('POST', $targetPath, [], $execPayload);
