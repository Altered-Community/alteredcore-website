<?php
// GET /api/ownership/boosters-list — proxies GET /api/boosters on OWNERSHIP_API_URL.
require_once __DIR__ . '/../includes/functions.php';

$userId = kcCurrentUserId();
$res    = acServiceRequest(AcHttpRequest::json('GET', apiServiceUrl('ownership') . '/api/boosters', null, $userId));
if ($res->status === 401) {
    apiAuthExpiredReply();
}
if (!$res->isOk() || !is_array($data = $res->json())) {
    apiReply(502, ['error' => 'Ownership API error']);
}

// Booster cover art is mirrored locally (assets/boosters/) instead of hot-linking
// ownership.altered.re images cross-origin — rewrite the upstream relative path
// (e.g. "/img/boosters/unique-random-lyra.webp") to our own copy by filename. Falls
// back to null (generic icon, see js/boosters.js) if we don't have that file locally.
foreach ($data as &$booster) {
    $file = isset($booster['imagePath']) ? basename((string)$booster['imagePath']) : '';
    $local = $file !== '' ? __DIR__ . '/../assets/boosters/' . $file : '';
    $booster['imagePath'] = ($local !== '' && is_file($local))
        ? BASE_URL . '/features/ownership/assets/boosters/' . $file
        : null;
}
unset($booster);

apiReply(200, $data);
