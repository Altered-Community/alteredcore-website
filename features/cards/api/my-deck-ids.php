<?php
// GET /api/rebuilder/my-deck-ids → {"ids": ["…", …]}
// Ids of the signed-in user's decks, for the editor to tell whether the open deck is theirs (DeckStore.owned). The
// decks API only gives them through GET /api/decks, which sends every deck of the account with its stats, unpaginated
// (app/docs/api-limitations/decks-api.md): fetched here, server side, so that the browser downloads ids only.
// Route guard (includes/api.php): "auth": "user".
require_once dirname(__DIR__) . '/includes/deck-service.php';

if (!defined('KC_URL') || KC_URL === '') {
    apiReply(401, ['error' => 'unauthenticated']);
}
$userId = kcCurrentUserId();
if ($userId <= 0) {
    apiAuthExpiredReply(['error' => 'unauthenticated']);
}

$res = (new DeckService())->listMyDeckIds($userId, 20);
if ($res['ok']) {
    apiReply(200, ['ids' => $res['ids']]);
}
if ($res['unreachable']) {
    apiReply(502, ['error' => 'service_unreachable']);
}
if ($res['status'] === 401 && $res['authExpired']) {
    apiAuthExpiredReply(['error' => 'decks_api', 'status' => 401]);
}
apiReply($res['status'], ['error' => 'decks_api', 'status' => $res['status']]);
