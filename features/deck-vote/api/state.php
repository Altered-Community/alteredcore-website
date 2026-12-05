<?php
// GET /api/deck-vote/state — returns active community deck vote poll, candidates, and current user's ballot.
require_once dirname(__DIR__) . '/inc/functions.php';

$lang = getUiLang();
$userId = kcCurrentUserId();
$state = dcvState();
[$opens] = dcvWindow();

$policy = FeaturePolicy::current();
$decks  = [];
foreach (dcvFillMissingDecks(dcvDecks()) as $d) {
    $data   = json_decode((string)($d['data'] ?? ''), true)[$lang] ?? null;
    $rawUrl = (string)$d['url'];
    $url    = ($rawUrl !== '' && $policy->isUrlBlocked($rawUrl)) ? '' : $rawUrl;
    $decks[] = [
        'id'          => (string)$d['id'],
        'faction'     => (string)$d['faction'],
        'author'      => (string)$d['author'],
        'difficulty'  => (string)$d['difficulty'],
        'archetypes'  => dcvArchetypes($d['archetype']),
        'url'         => $url,
        'explanation' => (string)$d['explanation'],
        'hero'        => ($data['hero'] ?? '') !== '' ? (string)$data['hero'] : (string)$d['hero'],
        'heroRef'     => (string)($data['hero_ref'] ?? ''),
        'cards'       => (array)($data['cards'] ?? []),
    ];
}

$tierLabels = $lang === 'fr'
    ? ['S' => 'Je le veux', 'A' => 'Très bon', 'B' => 'Correct', 'C' => 'Bof', 'D' => 'Non']
    : ['S' => 'I want it', 'A' => 'Very good', 'B' => 'Fine', 'C' => 'Meh', 'D' => 'No'];

$tiers = [];
foreach (DCV_TIERS as $points => $letter) {
    $tiers[] = [
        'points' => (int)$points,
        'letter' => (string)$letter,
        'label'  => $tierLabels[(string)$letter] ?? '',
    ];
}

apiReply(200, [
    'loggedIn' => $userId > 0,
    'state'    => $state,
    'opensAt'  => $opens ? $opens->format('d/m/Y H:i') : null,
    'tiers'    => $tiers,
    'decks'    => $decks,
    'votes'    => $userId > 0 ? (object)dcvUserVotes($userId) : (object)[],
    'placed'   => $userId > 0 ? dcvPlacedCount($userId) : 0,
    'emoji'    => [
        'Easy'     => '🟩',
        'Medium'   => '🟧',
        'Complex'  => '🟥',
        'Combo'    => '⚙️',
        'Aggro'    => '🐺',
        'Balanced' => '⚖️',
        'Control'  => '🧠',
        'Buildup'  => '🏛️',
        'WIP'      => '🚧',
    ],
]);
