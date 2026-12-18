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
crProxyRequireAnySection(['cardref-history', 'cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-releases']);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    crProxyJsonError(405, 'method_not_allowed', 'Expected POST.');
}

$body = function_exists('apiJsonBody') ? apiJsonBody() : [];
if ($body === []) {
    $rawInput = (string) file_get_contents('php://input');
    $decoded  = $rawInput !== '' ? json_decode($rawInput, true) : null;
    if (is_array($decoded)) {
        $body = $decoded;
    }
}
if ($body === []) {
    crProxyJsonError(400, 'invalid_json', 'Expected a JSON body.');
}

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $body['csrf_token'] ?? null;
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}

$kind   = isset($body['kind']) ? (string) $body['kind'] : '';
$id     = isset($body['id']) ? trim((string) $body['id']) : '';
$dryRun = !empty($body['dryRun']);
$reason = isset($body['reason']) && is_string($body['reason']) ? trim($body['reason']) : null;

if ($kind === 'change' && preg_match('/^\d+$/', $id) === 1) {
    $targetPath = '/api/admin/history/changes/' . $id . '/revert';
} elseif ($kind === 'batch' && preg_match('/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/', $id) === 1) {
    $targetPath = '/api/admin/history/batches/' . $id . '/revert';
} else {
    crProxyJsonError(400, 'invalid_target', 'Expected kind=change with numeric id or kind=batch with UUID id.');
}

// 1. Always run server-side dryRun first to inspect owningSections & requiresPublishPerm (and surface 404/409/422 cleanly).
$dryPayload = json_encode(['dryRun' => true, 'reason' => $reason], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
$dryRes     = crProxyCallJson('POST', $targetPath, [], $dryPayload ?: '{"dryRun":true}');
if ($dryRes['status'] === 0) {
    crProxyJsonError(502, 'cardapi_unreachable', $dryRes['error'] !== '' ? $dryRes['error'] : 'Unable to reach CardApi.');
}

// Relay non-2xx dryRun responses (404, 409 conflict with blockers, 422 published create protected) directly.
if ($dryRes['status'] < 200 || $dryRes['status'] >= 300) {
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
    http_response_code($dryRes['status']);
    echo $dryRes['raw'];
    exit;
}

// 3. Execute the real revert.
$execPayload = json_encode(['dryRun' => false, 'reason' => $reason], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
crProxyForwardJson('POST', $targetPath, [], $execPayload ?: '{"dryRun":false}');
