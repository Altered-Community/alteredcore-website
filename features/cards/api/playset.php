<?php
// Playset completion proxy endpoint — /api/cards/playset
// Fetches the user's physical-collection playset completion from the Altered
// Collection API (COLLECTION_API_URL) and returns it verbatim. The upstream
// GET /api/collection/playset aggregates the playset universe (COMMON / RARE /
// EXALTED, types CHARACTER / SPELL / PERMANENT — heroes and UNIQUE excluded)
// into quantity buckets (0 / 1 / 2 / 3+) by faction × set.
require_once dirname(__DIR__) . '/includes/functions.php';

$userId = kcCurrentUserId();
if (!defined('KC_URL') || KC_URL === '' || $userId <= 0) {
    apiAuthExpiredReply();
}

$loc   = is_string($_GET['locale'] ?? null) ? $_GET['locale'] : 'en';
$parts = ['locale=' . rawurlencode($loc)];

// Optional rarity filter (playset supports COMMON / RARE / EXALTED). Omitting it
// upstream returns all rarities.
if (isset($_GET['rarity'])) {
    $vals    = is_array($_GET['rarity']) ? $_GET['rarity'] : [$_GET['rarity']];
    $allowed = ['COMMON', 'RARE', 'EXALTED'];
    foreach ($vals as $v) {
        if (in_array($v, $allowed, true)) $parts[] = 'rarity[]=' . rawurlencode($v);
    }
}

$url = apiServiceUrl('collection') . '/api/collection/playset?' . implode('&', $parts);
apiRelayJson(acServiceRequest(AcHttpRequest::json('GET', $url, null, $userId)), 'Collection API error');
