<?php
// GET /api/ownership/history-detail?id=123 — proxies GET /api/history/{id} on
// OWNERSHIP_API_URL.
require_once __DIR__ . '/../includes/functions.php';

$id = (int)($_GET['id'] ?? 0);
if ($id < 1) {
    apiReply(400, ['error' => 'Missing id']);
}

$userId = kcCurrentUserId();
$loc    = is_string($_GET['locale'] ?? null) && $_GET['locale'] !== '' ? $_GET['locale'] : getUiLang();
$url    = apiServiceUrl('ownership') . '/api/history/' . $id . '?locale=' . rawurlencode($loc);
apiRelayJson(acServiceRequest(AcHttpRequest::json('GET', $url, null, $userId)), 'Ownership API error', true);
