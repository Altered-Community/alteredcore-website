<?php
// Playset exploration proxy — /api/cards/playset-cards
// Card-by-card "shopping list" view of the whole playset universe (including
// cards owned in 0 copies). Proxies GET /api/collection/playset/cards on the
// Altered Collection API (COLLECTION_API_URL). Filters (cardSet/faction/rarity/
// cardType/name/copies) are forwarded too, so the same endpoint serves the
// filtered view once the UI controls are added.
require_once dirname(__DIR__) . '/includes/functions.php';

$userId = kcCurrentUserId();
if (!defined('KC_URL') || KC_URL === '' || $userId <= 0) {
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

// Forward optional filters (bracketed arrays + scalar name). Values are passed
// through; the upstream validates them (400 on invalid rarity/copies).
foreach (['cardSet', 'faction', 'cardType', 'rarity', 'copies'] as $key) {
    if (!isset($_GET[$key])) continue;
    $vals = is_array($_GET[$key]) ? $_GET[$key] : [$_GET[$key]];
    foreach ($vals as $v) {
        if ($v !== '') $parts[] = $key . '[]=' . rawurlencode($v);
    }
}
if (isset($_GET['name']) && is_string($_GET['name']) && $_GET['name'] !== '') {
    $parts[] = 'name=' . rawurlencode($_GET['name']);
}

$url = apiServiceUrl('collection') . '/api/collection/playset/cards?' . implode('&', $parts);
apiRelayJson(acServiceRequest(AcHttpRequest::json('GET', $url, null, $userId)), 'Collection API error');
