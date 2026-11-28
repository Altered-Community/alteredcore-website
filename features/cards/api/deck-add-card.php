<?php
// Add-one-card-to-deck endpoint — POST /api/cards/deck-add-card
// Body: deck_id, card_ref, csrf_token. Adds the card (or +1 quantity if already present)
// to one of the logged-in user's own decks. The deck API has no incremental "add card"
// operation, so this fetches the deck's current card list and PATCHes back the full
// deckCards array (and the deck's altArtOverrides), see cacDeckAddCardPatch().
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__, 3) . '/config.php';

$deckId  = trim($_POST['deck_id'] ?? '');
$cardRef = trim($_POST['card_ref'] ?? '');
if ($deckId === '' || !preg_match('/^[A-Za-z0-9_-]+$/', $cardRef)) {
    apiReply(400, ['ok' => false, 'error' => 'Invalid parameters', 'code' => 'DA03']);
}

$userId = kcCurrentUserId();
if ($userId <= 0) {
    apiAuthExpiredReply(['ok' => false, 'error' => 'Could not connect to the deck API.', 'code' => 'DA04']);
}

$result = (new DeckService())->addCard($deckId, $cardRef, $userId);
if ($result['ok']) {
    apiReply(200, ['ok' => true, 'deck_id' => $deckId, 'card_ref' => $cardRef]);
} elseif ($result['authExpired']) {
    apiAuthExpiredReply(['ok' => false, 'error' => 'Could not connect to the deck API.', 'code' => 'DA04']);
} elseif (($result['stage'] ?? '') === 'get') {
    apiReply($result['status'] ?: 502, ['ok' => false, 'error' => 'Could not load the deck.', 'code' => 'DA05']);
} else {
    apiReply($result['status'] ?: 502, ['ok' => false, 'error' => 'Could not save the deck.', 'code' => 'DA06']);
}
