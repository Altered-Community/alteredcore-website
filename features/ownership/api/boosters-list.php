<?php
// Legacy compatibility relay — GET /api/ownership/boosters-list (and /papi/ownership/boosters-list).
// The Angular SPA calls /api/v1/services/ownership/api/boosters directly.

if (!defined('KC_URL') || KC_URL === '') {
    apiReply(401, ['error' => 'Unauthorized']);
}
$userId = kcCurrentUserId();
if ($userId <= 0) {
    apiAuthExpiredReply();
}

$res = acServiceRequest(AcHttpRequest::json('GET', apiServiceUrl('ownership') . '/api/boosters', null, $userId));
if ($res->status === 401) {
    if ($res->authExpired) {
        apiAuthExpiredReply();
    }
    apiReply(401, ['error' => 'Unauthorized']);
}
if ($res->status === 204) {
    apiReply(200, []);
}
if (!$res->isOk() || !is_array($data = $res->json())) {
    apiReply(502, ['error' => 'Ownership API error']);
}

foreach ($data as &$booster) {
    if (!is_array($booster)) {
        continue;
    }
    $rawPath = $booster['imagePath'] ?? null;
    $file    = is_string($rawPath) && $rawPath !== '' ? basename($rawPath) : '';
    $local   = $file !== '' ? __DIR__ . '/../assets/boosters/' . $file : '';
    $booster['imagePath'] = ($local !== '' && is_file($local))
        ? BASE_URL . '/features/ownership/assets/boosters/' . rawurlencode($file)
        : null;
}
unset($booster);

apiReply(200, $data);
