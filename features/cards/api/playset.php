<?php
// Legacy compatibility relay — GET /api/cards/playset (and /papi/core-altered-cards/playset).
// The Angular SPA calls /api/v1/services/collection/api/collection/playset directly.
require_once dirname(__DIR__) . '/includes/functions.php';

if (!defined('KC_URL') || KC_URL === '') {
    apiReply(401, ['error' => 'Unauthorized']);
}
$userId = kcCurrentUserId();
if ($userId <= 0) {
    apiAuthExpiredReply();
}

$loc   = is_string($_GET['locale'] ?? null) ? $_GET['locale'] : 'en';
$parts = ['locale=' . rawurlencode($loc)];

if (isset($_GET['rarity'])) {
    $vals    = is_array($_GET['rarity']) ? $_GET['rarity'] : [$_GET['rarity']];
    $allowed = ['COMMON', 'RARE', 'EXALTED'];
    foreach ($vals as $v) {
        if (in_array($v, $allowed, true)) {
            $parts[] = 'rarity[]=' . rawurlencode($v);
        }
    }
}

$url = apiServiceUrl('collection') . '/api/collection/playset?' . implode('&', $parts);
apiRelayJson(acServiceRequest(AcHttpRequest::json('GET', $url, null, $userId)), 'Collection API error');
