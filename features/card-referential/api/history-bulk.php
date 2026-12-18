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

$parseReason = static function (array $src): array {
    if (!array_key_exists('reason', $src) || $src['reason'] === null) {
        return ['ok' => true, 'present' => false, 'value' => null];
    }
    if (!is_string($src['reason'])) {
        return ['ok' => false, 'detail' => 'Expected reason to be a string or null.'];
    }
    $trimmed = trim($src['reason']);
    if (mb_strlen($trimmed, 'UTF-8') > 500) {
        return ['ok' => false, 'detail' => 'Reason must not exceed 500 characters.'];
    }
    return ['ok' => true, 'present' => true, 'value' => $trimmed];
};

if ($action === 'discard_all') {
    $reasonRes = $parseReason($body);
    if (!$reasonRes['ok']) {
        crProxyJsonError(400, 'invalid_reason', $reasonRes['detail']);
    }
    $payload = json_encode([
        'dryRun' => ($body['dryRun'] ?? false) === true,
        'reason' => ($reasonRes['value'] !== null && $reasonRes['value'] !== '') ? $reasonRes['value'] : null,
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) {
        crProxyJsonError(400, 'invalid_json', 'Unable to encode payload.');
    }
    crProxyForwardJson('POST', '/api/admin/history/drafts/discard-all', [], $payload, $capHeaders);
}

if ($action === 'reclassify') {
    if (!is_array($body['changeIds'] ?? null) || $body['changeIds'] === []) {
        crProxyJsonError(400, 'invalid_payload', 'Expected a non-empty changeIds array.');
    }
    $ids = [];
    foreach ($body['changeIds'] as $v) {
        if (!is_int($v) || $v <= 0) {
            crProxyJsonError(400, 'invalid_payload', 'All changeIds must be positive integers.');
        }
        $ids[$v] = $v;
    }
    $ids = array_values($ids);
    if (count($ids) > 500) {
        crProxyJsonError(400, 'invalid_payload', 'At most 500 changeIds can be reclassified at once.');
    }

    $category = is_string($body['category'] ?? null) ? strtolower(trim($body['category'])) : '';
    if (!in_array($category, ['form', 'rewording', 'correction', 'balancing'], true)) {
        crProxyJsonError(400, 'invalid_category', 'Expected category to be form, rewording, correction, or balancing.');
    }

    $reasonRes = $parseReason($body);
    if (!$reasonRes['ok']) {
        crProxyJsonError(400, 'invalid_reason', $reasonRes['detail']);
    }

    $payloadData = ['changeIds' => $ids, 'category' => $category];
    if ($reasonRes['present']) {
        $payloadData['reason'] = $reasonRes['value'];
    }
    $payload = json_encode($payloadData, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($payload === false) {
        crProxyJsonError(400, 'invalid_json', 'Unable to encode payload.');
    }
    crProxyForwardJson('POST', '/api/admin/history/drafts/reclassify', [], $payload, $capHeaders);
}

crProxyJsonError(400, 'unknown_action', 'Expected action=discard_all or action=reclassify.');
