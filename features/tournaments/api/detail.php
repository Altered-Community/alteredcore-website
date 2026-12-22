<?php
// GET /api/tournaments/detail?id=... — live GameApi tournament report with decoded decklists.
require_once __DIR__ . '/../inc/functions.php';
require_once __DIR__ . '/../config.php';

$userId = kcCurrentUserId();

$tournamentId = is_string($_GET['id'] ?? null) ? trim($_GET['id']) : '';
if ($tournamentId === '') {
    apiReply(400, ['error' => 'Missing tournament id']);
}
if (!trIsValidPathId($tournamentId)) {
    apiReply(400, ['error' => 'Invalid tournament id']);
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
    if (!empty($live['authExpired'])) {
        $kcMode  = trIsKeycloakMode();
        $payload = [
            'loggedIn'     => !$kcMode,
            'tournamentId' => $tournamentId,
            'error'        => (string)($live['error'] ?? 'Unauthorized'),
        ];
        if ($kcMode) {
            apiAuthExpiredReply($payload);
        }
        apiReply(401, $payload);
    }
    $errStatus = ($live['status'] ?? null) === 404
        ? 404
        : (($live['status'] ?? null) === 503 ? 503 : 502);
    $uiLang = getUiLang();
    $errMsg = (string)($live['error'] ?? '');
    if ($errMsg === 'GameApi URL is not configured.') {
        $errMsg = $uiLang === 'fr'
            ? 'Le service de tournois n’est pas configuré.'
            : 'The tournaments service is not configured.';
    } elseif ($errMsg === 'GameApi URL configuration is invalid.') {
        $errMsg = $uiLang === 'fr'
            ? 'La configuration du service de tournois est invalide.'
            : 'The tournaments service configuration is invalid.';
    } elseif ($errMsg === '') {
        $errMsg = $uiLang === 'fr' ? 'Tournoi introuvable.' : 'Tournament not found.';
    }
    apiReply($errStatus, [
        'loggedIn'     => true,
        'tournamentId' => $tournamentId,
        'error'        => $errMsg,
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
        'hero'    => $s['hero'] ?? null,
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
