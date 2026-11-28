<?php
// GET /api/tournaments/detail?id=... & POST deck duplication.
require_once __DIR__ . '/../inc/functions.php';
require_once __DIR__ . '/../config.php';

$userId = kcCurrentUserId();

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($userId <= 0) {
        apiAuthExpiredReply(['ok' => false, 'error' => 'Authentication required.']);
    }
    $body = apiJsonBody();
    $cards = $body['cards'] ?? [];
    if (!is_array($cards)) {
        $cards = [];
    }
    $name = trim((string)($body['name'] ?? ''));
    $format = trim((string)($body['format'] ?? ''));
    apiReply(200, trDuplicateDeckToAccount($cards, $name, $format));
}

$tournamentId = trim((string)($_GET['id'] ?? ''));
if ($tournamentId === '') {
    apiReply(400, ['error' => 'Missing tournament id']);
}

if (!$userId) {
    apiReply(200, [
        'loggedIn'     => false,
        'tournamentId' => $tournamentId,
        'error'        => null,
    ]);
}

$live = trFetchLiveTournament($tournamentId, $userId);
if (!$live['ok']) {
    apiReply(404, [
        'loggedIn'     => true,
        'tournamentId' => $tournamentId,
        'error'        => (string)($live['error'] ?? 'Tournament not found'),
    ]);
}

$players = [];
foreach ((array)($live['standings'] ?? []) as $idx => $s) {
    $decks = [];
    foreach ((array)($s['decks'] ?? []) as $v) {
        $decoded = trDecodeMainDeck($v['deck'] ?? null);
        if ($decoded['ok'] && !empty($decoded['cards'])) {
            $decks[] = [
                'cards' => $decoded['cards'],
                'games' => (int)($v['games'] ?? 0),
            ];
        }
    }
    $players[] = [
        'rank'    => (int)($s['rank'] ?? ($idx + 1)),
        'id'      => $s['id'],
        'name'    => (string)($s['name'] ?? ''),
        'faction' => (string)($s['faction'] ?? ''),
        'wins'    => (int)($s['wins'] ?? 0),
        'losses'  => (int)($s['losses'] ?? 0),
        'decks'   => $decks,
    ];
}

apiReply(200, [
    'loggedIn'       => true,
    'tournamentId'   => $tournamentId,
    'tournamentName' => (string)($live['tournament_name'] ?? ''),
    'localization'   => (string)($live['localization'] ?? ''),
    'description'    => (string)($live['description'] ?? ''),
    'totalGames'     => (int)($live['total_games'] ?? 0),
    'deckFormat'     => trDeckFormatForMode($live['mode'] ?? null),
    'mode'           => trModeDisplay($live['mode'] ?? null, getUiLang()),
    'bgaUrl'         => 'https://boardgamearena.com/tournament?id=' . rawurlencode($tournamentId),
    'players'        => $players,
    'error'          => null,
]);
