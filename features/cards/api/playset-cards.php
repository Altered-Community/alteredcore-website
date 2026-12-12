<?php
// Legacy compatibility relay — GET /api/cards/playset-cards (and /papi/core-altered-cards/playset-cards).
// The Angular SPA calls /api/v1/services/collection/api/collection/playset/cards directly.
require_once dirname(__DIR__) . '/includes/functions.php';

if (!defined('KC_URL') || KC_URL === '') {
    apiReply(401, ['error' => 'Unauthorized']);
}
$userId = kcCurrentUserId();
if ($userId <= 0) {
    apiAuthExpiredReply();
}

$loc     = is_string($_GET['locale'] ?? null) ? $_GET['locale'] : 'en';
$page    = max(1, (int)($_GET['page'] ?? 1));
$perPage = min(100, max(1, (int)($_GET['itemsPerPage'] ?? 30)));

$parts = [
    'locale=' . rawurlencode($loc),
    'page=' . $page,
    'itemsPerPage=' . $perPage,
];

foreach (['cardSet', 'faction', 'cardType', 'rarity', 'copies'] as $key) {
    if (!isset($_GET[$key])) {
        continue;
    }
    $vals = is_array($_GET[$key]) ? $_GET[$key] : [$_GET[$key]];
    foreach ($vals as $v) {
        if (is_string($v) && $v !== '') {
            $parts[] = $key . '[]=' . rawurlencode($v);
        }
    }
}
if (isset($_GET['name']) && is_string($_GET['name']) && $_GET['name'] !== '') {
    $parts[] = 'name=' . rawurlencode($_GET['name']);
}

$url = apiServiceUrl('collection') . '/api/collection/playset/cards?' . implode('&', $parts);
apiRelayJson(acServiceRequest(AcHttpRequest::json('GET', $url, null, $userId)), 'Collection API error');
