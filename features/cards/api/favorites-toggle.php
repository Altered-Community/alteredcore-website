<?php
// Favorites toggle endpoint — POST /api/cards/favorites-toggle
// Body: card_ref, csrf_token (+ optional faction, rarity, card_set).
// Adds/removes a card from the signed-in user's favorites. The router already loaded core and verified auth.
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/favorites.php';

$userId = kcCurrentUserId();
$ref    = cacFavNormalizeRef(is_string($_POST['card_ref'] ?? null) ? $_POST['card_ref'] : '');

if ($userId <= 0 || $ref === '') {
    apiReply(400, ['ok' => false, 'error' => 'Invalid ref', 'code' => 'FT03']);
}

// Normalized card metadata codes supplied by the client for favorites SQL filtering.
$faction = cacFavNormalizeCode(is_string($_POST['faction']  ?? null) ? $_POST['faction']  : '', CAC_FAV_MAX_FACTION_LEN);
$rarity  = cacFavNormalizeCode(is_string($_POST['rarity']   ?? null) ? $_POST['rarity']   : '', CAC_FAV_MAX_CODE_LEN);
$cardSet = cacFavNormalizeCode(is_string($_POST['card_set'] ?? null) ? $_POST['card_set'] : '', CAC_FAV_MAX_CODE_LEN);

$favorited = cacFavToggle($userId, $ref, $faction, $rarity, $cardSet);
if ($favorited === null) {
    apiReply(500, ['ok' => false, 'error' => 'Unable to update favorite', 'code' => 'FT05']);
}

apiReply(200, ['ok' => true, 'favorited' => $favorited, 'ref' => $ref]);
