<?php
/**
 * POST /papi/card-referential/history-bulk
 *
 * Single-hop proxy for bulk draft history operations:
 * - action=discard_all -> POST /api/admin/history/drafts/discard-all
 * - action=reclassify  -> POST /api/admin/history/drafts/reclassify
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireAnySection(CR_HISTORY_READ_SECTIONS);

if (strtoupper($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    crProxyJsonError(405, 'method_not_allowed', 'Expected POST.');
}
if (!crProxyCanEditAnyCardrefSection()) {
    crProxyJsonError(403, 'forbidden', 'Edit permission required for bulk draft operations.');
}

$body = function_exists('apiJsonBody') ? apiJsonBody() : [];
if ($body === []) {
    crProxyJsonError(400, 'invalid_json', 'Expected a JSON body.');
}

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $body['csrf_token'] ?? null;
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}

$action = is_string($body['action'] ?? null) ? $body['action'] : '';
$capHeaders = crProxyCapabilityHeaders(includeEditable: true);

if ($action === 'discard_all') {
    $payload = json_encode([
        'dryRun' => ($body['dryRun'] ?? false) === true,
        'reason' => is_string($body['reason'] ?? null) ? trim($body['reason']) : null,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) {
        crProxyJsonError(400, 'invalid_json', 'Unable to encode payload.');
    }
    crProxyForwardJson('POST', '/api/admin/history/drafts/discard-all', [], $payload, $capHeaders);
}

if ($action === 'reclassify') {
    $ids = array_values(array_filter(
        is_array($body['changeIds'] ?? null) ? $body['changeIds'] : [],
        static fn($v) => is_int($v) && $v > 0
    ));
    $category = is_string($body['category'] ?? null) ? trim($body['category']) : '';
    if ($ids === [] || $category === '') {
        crProxyJsonError(400, 'invalid_payload', 'Expected non-empty changeIds and category.');
    }
    $payloadData = ['changeIds' => $ids, 'category' => $category];
    if (array_key_exists('reason', $body) && is_string($body['reason'])) {
        $payloadData['reason'] = $body['reason'];
    }
    $payload = json_encode($payloadData, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) {
        crProxyJsonError(400, 'invalid_json', 'Unable to encode payload.');
    }
    crProxyForwardJson('POST', '/api/admin/history/drafts/reclassify', [], $payload, $capHeaders);
}

crProxyJsonError(400, 'unknown_action', 'Expected action=discard_all or action=reclassify.');
