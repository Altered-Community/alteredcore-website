<?php
// POST /api/ownership/boosters-open — proxies POST /api/boosters/{key}/open on
// OWNERSHIP_API_URL. Mutating (decrements the upstream inventory), so it is CSRF-checked
// with this site's own csrf_token — the AlteredOwnership endpoint no longer needs a
// cookie session for this call now that it runs under the read-collection scope.
require_once __DIR__ . '/../includes/functions.php';

$body = apiJsonBody();

$boosterTypeKey = (string)($body['boosterTypeKey'] ?? '');
$quantity       = max(1, (int)($body['quantity'] ?? 1));
if ($boosterTypeKey === '') {
    apiReply(400, ['error' => 'Missing boosterTypeKey']);
}

$userId = kcCurrentUserId();
$loc    = is_string($body['locale'] ?? null) && $body['locale'] !== '' ? $body['locale'] : getUiLang();

$url = apiServiceUrl('ownership') . '/api/boosters/' . rawurlencode($boosterTypeKey) . '/open?locale=' . rawurlencode($loc);
$res = acServiceRequest(AcHttpRequest::json('POST', $url, ['quantity' => $quantity], $userId));

// Relay the upstream status/body as-is: 200 -> JSON array of opened cards, 404/409 ->
// plain-text error message the UI shows verbatim (see js/boosters.js).
apiRelayRaw($res, 'Ownership API error', [200]);
