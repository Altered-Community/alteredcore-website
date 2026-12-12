<?php
// POST /api/hidden-creatures/find {"spot": "home"} → {"code": "…"|null[, "new": bool, "found": ["home", …]]}
// A click on a creature. It only counts for a spot whose page this session has shown (api/state.php marks it), so
// that collecting every find takes visiting every page. Signed in: the find is recorded (admin « Hidden creatures »
// checks a contest winner against it) and `found` lists the user's finds. The code is the spot's Gleam secret code.
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: private, no-store');
require_once dirname(__DIR__) . '/inc/functions.php';

$_hcUserId  = kcCurrentUserId();
$_hcSubject = $_hcUserId > 0
    ? ('u:' . $_hcUserId)
    : ('ip:' . (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : 'unknown'));
if (!hcFindRateLimitAllow($_hcSubject)) {
    http_response_code(429);
    header('Retry-After: 60');
    echo json_encode(['error' => 'rate_limited']);
    return;
}

$_hcSpot = apiJsonBody()['spot'] ?? '';
// Check hcSeen() before spot existence and return a uniform 409 so unknown vs unseen spot IDs cannot be enumerated.
if (!is_string($_hcSpot) || $_hcSpot === '' || !hcSeen($_hcSpot)
    || !in_array($_hcSpot, hcSpotIds(), true) || !hcSpotIsAccessible($_hcSpot)) {
    http_response_code(409);
    echo json_encode(['error' => 'not_seen']);
    return;
}

// Note: anonymous visitors receive `code` per hidden-creatures E2E contract (`features/hidden-creatures/e2e/hidden-creatures.spec.ts`).
$_hcReply  = ['code' => (hcSpotCodes()[$_hcSpot] ?? '') ?: null];
if ($_hcUserId > 0) {
    $_hcReply['new']   = hcRecordFind($_hcUserId, $_hcSpot);
    $_hcReply['found'] = array_keys(hcUserFinds($_hcUserId));
}
echo json_encode($_hcReply, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
