<?php
// GET /api/ownership/history-list — proxies GET /api/history on OWNERSHIP_API_URL.
require_once __DIR__ . '/../includes/functions.php';

$userId = kcCurrentUserId();
$loc    = is_string($_GET['locale'] ?? null) && $_GET['locale'] !== '' ? $_GET['locale'] : getUiLang();
$url    = apiServiceUrl('ownership') . '/api/history?locale=' . rawurlencode($loc);
apiRelayJson(acServiceRequest(AcHttpRequest::json('GET', $url, null, $userId)), 'Ownership API error');
