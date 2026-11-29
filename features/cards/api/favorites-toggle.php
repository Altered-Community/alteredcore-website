<?php
// Favorites toggle endpoint — POST /api/cards/favorites-toggle
// Body: card_ref, csrf_token (+ optional faction, rarity, card_set).
// Adds/removes a card from the signed-in user's favorites. The router already loaded core and verified auth.
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/favorites.php';

$userId = kcCurrentUserId();
$ref    = cacFavNormalizeRef($_POST['card_ref'] ?? '');

if ($userId <= 0 || $ref === '') {
    apiReply(400, ['ok' => false, 'error' => 'Invalid ref', 'code' => 'FT03']);
}

// Normalized card metadata codes supplied by the client for favorites SQL filtering.
$faction = cacFavNormalizeCode($_POST['faction']  ?? '');
$rarity  = cacFavNormalizeCode($_POST['rarity']   ?? '');
$cardSet = cacFavNormalizeCode($_POST['card_set'] ?? '');

$favorited = cacFavToggle($userId, $ref, $faction, $rarity, $cardSet);

apiReply(200, ['ok' => true, 'favorited' => $favorited, 'ref' => $ref]);
