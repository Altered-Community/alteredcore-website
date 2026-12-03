<?php
// Legacy compatibility relay — POST /api/ownership/boosters-open (and /papi/ownership/boosters-open).
// The Angular SPA calls /api/v1/services/ownership/api/boosters/{key}/open directly.

if (!defined('KC_URL') || KC_URL === '') {
    apiReply(401, ['error' => 'Unauthorized']);
}
$userId = kcCurrentUserId();
if ($userId <= 0) {
    apiAuthExpiredReply();
}

$body = apiJsonBody();
$boosterTypeKey = (string)($body['boosterTypeKey'] ?? '');
$quantity       = max(1, (int)($body['quantity'] ?? 1));
if ($boosterTypeKey === '') {
    apiReply(400, ['error' => 'Missing boosterTypeKey']);
}

$loc = is_string($body['locale'] ?? null) && $body['locale'] !== '' ? $body['locale'] : getUiLang();
$url = apiServiceUrl('ownership') . '/api/boosters/' . rawurlencode($boosterTypeKey) . '/open?locale=' . rawurlencode($loc);
$res = acServiceRequest(AcHttpRequest::json('POST', $url, ['quantity' => $quantity], $userId));

apiRelayRaw($res, 'Ownership API error', [200]);
