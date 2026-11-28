<?php
// POST /api/ownership/alt-art-set-preference — proxies PUT /api/alt-arts/preferences on
// OWNERSHIP_API_URL. Mutating, so CSRF-checked with this site's own csrf_token, same as
// boosters-open.php.
require_once __DIR__ . '/../includes/functions.php';

$body = apiJsonBody();

if (!isset($body['familyId'], $body['faction'], $body['rarity'], $body['slotReferences'])
    || !is_array($body['slotReferences'])) {
    apiReply(400, ['error' => 'Missing familyId/faction/rarity/slotReferences']);
}

$userId = kcCurrentUserId();

$upstreamBody = [
    'familyId'       => (int)$body['familyId'],
    'faction'        => (string)$body['faction'],
    'rarity'         => (string)$body['rarity'],
    'slotReferences' => array_values($body['slotReferences']),
];

$url = apiServiceUrl('ownership') . '/api/alt-arts/preferences';
$res = acServiceRequest(AcHttpRequest::json('PUT', $url, $upstreamBody, $userId));

// 204 -> no body; 400 -> plain-text message; 409 -> JSON shortfall array. Relay as-is so
// js/alt-arts.js can tell the cases apart the same way it would from the real API.
apiRelayRaw($res, 'Ownership API error', [409]);
