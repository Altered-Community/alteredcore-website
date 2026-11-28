<?php
// Favorites toggle endpoint — POST /api/cards/favorites-toggle
// Body: card_ref, csrf_token (+ optional faction, rarity, card_set). Ajoute/retire une carte des
// favoris de l'utilisateur connecté. Le routeur a déjà chargé le core et vérifié l'authentification.
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/favorites.php';

$userId = kcCurrentUserId();
$ref    = cacFavNormalizeRef($_POST['card_ref'] ?? '');

if ($userId <= 0 || $ref === '') {
    apiReply(400, ['ok' => false, 'error' => 'Invalid ref', 'code' => 'FT03']);
}

// Vrais codes fournis par le client (carte normalisée) — pour le filtrage SQL des favoris.
$faction = cacFavNormalizeCode($_POST['faction']  ?? '');
$rarity  = cacFavNormalizeCode($_POST['rarity']   ?? '');
$cardSet = cacFavNormalizeCode($_POST['card_set'] ?? '');

$favorited = cacFavToggle($userId, $ref, $faction, $rarity, $cardSet);

apiReply(200, ['ok' => true, 'favorited' => $favorited, 'ref' => $ref]);
