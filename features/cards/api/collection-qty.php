<?php
// Physical collection quantities — /api/cards/collection-qty
// GET : { enabled, quantities: { ref: qty } } of the signed-in user (enabled false without COLLECTION_MODE).
// POST: csrf_token, ref, qty (0–99) → { ok, ref, qty }: sets the card's quantity (0 removes it), as the set_qty action of
//       pages/collection.php; the collection line is found server-side.
// Used by the card browser of Re:Builder (frontend/rebuilder, /pages/cards with « Beta Deckbuilder »).
require_once dirname(__DIR__) . '/includes/functions.php';

$userId  = kcCurrentUserId();
$enabled = defined('COLLECTION_MODE') && COLLECTION_MODE && defined('COLLECTION_API_URL') && COLLECTION_API_URL && $userId > 0;

if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    if (!$enabled) {
        apiReply(200, ['enabled' => false, 'quantities' => (object)[]]);
    }
    $coll = collGetUserCollection(COLLECTION_API_URL, $userId);
    apiReply(200, ['enabled' => true, 'quantities' => (object)$coll['collection']]);
}

if (!$enabled) {
    apiReply(403, ['ok' => false, 'error' => 'Collection disabled', 'code' => 'CQ03']);
}

$ref = strtoupper(trim((string)($_POST['ref'] ?? '')));
if (!preg_match('/^ALT_[A-Z0-9_]+$/', $ref)) {
    apiReply(400, ['ok' => false, 'error' => 'Invalid ref', 'code' => 'CQ04']);
}
$qty = max(0, min(99, (int)($_POST['qty'] ?? 0)));

$entries = collGetUserCollection(COLLECTION_API_URL, $userId)['entries'];
$result  = collSetQuantity(COLLECTION_API_URL, $userId, $ref, $qty, (int)($entries[$ref] ?? 0));

if (!$result['ok']) {
    apiReply(502, ['ok' => false, 'error' => 'Collection API error', 'code' => 'CQ05']);
}
apiReply(200, ['ok' => true, 'ref' => $ref, 'qty' => $result['qty']]);
