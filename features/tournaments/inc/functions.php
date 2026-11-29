<?php
/**
 * Shared helpers for features/tournaments.
 *
 * Usage — include at the top of any page / admin file:
 *   require_once __DIR__ . '/../inc/functions.php';   // from pages/ or admin/
 *
 * Tournament data lives entirely on GameApi and is fetched live on every read
 * (GET /api/tournaments, GET /api/tournaments/{id}/players) — nothing about
 * it is cached or overridden locally.
 */

require_once __DIR__ . '/Deckfmt/Deckfmt.php';
require_once dirname(__DIR__, 2) . '/cards/includes/altered-catalog.php';
require_once dirname(__DIR__, 2) . '/cards/includes/deck-service.php';

use TournamentReports\Deckfmt\Deckfmt;

/* ── Settings ─────────────────────────────────────────────────────────────── */

/**
 * Return GameApi's base URL. Falls back to the TOURNAMENTS_API_URL constant,
 * then to a DB setting.
 */
function trGetApiUrl(): string
{
    if (defined('TOURNAMENTS_API_URL') && TOURNAMENTS_API_URL !== '') {
        return TOURNAMENTS_API_URL;
    }
    return getSetting('tr_api_url', '');
}

/**
 * Save GameApi's base URL.
 */
function trSaveApiUrl(string $url): void
{
    saveSetting('tr_api_url', rtrim(trim($url), '/'));
}

/**
 * Return GameApi's adjustment API key (the only thing this key is used for —
 * reads use the logged-in admin's own Keycloak session, not this key).
 * Falls back to the TOURNAMENTS_API_KEY constant, then to a DB setting.
 */
function trGetApiKey(): string
{
    if (defined('TOURNAMENTS_API_KEY') && TOURNAMENTS_API_KEY !== '') {
        return TOURNAMENTS_API_KEY;
    }
    return getSetting('tr_api_key', '');
}

/**
 * Save the adjustment API key.
 */
function trSaveApiKey(string $apiKey): void
{
    saveSetting('tr_api_key', trim($apiKey));
}

/* ── GameApi — live reads (no local storage) ─────────────────────────────── */

/**
 * GET a JSON document from GameApi, authenticated as the given user.
 *
 * @return array{ok: bool, data?: array, error?: string}
 */
function trGameApiGet(string $path, int $userId): array
{
    $apiUrl = trGetApiUrl();
    if ($apiUrl === '') {
        return ['ok' => false, 'error' => 'GameApi URL is not configured.'];
    }
    if (!$userId) {
        return ['ok' => false, 'error' => 'You must be logged in to view tournament reports.'];
    }

    $res = acServiceRequest(new AcHttpRequest('GET', $apiUrl . $path, ['Accept: application/json'], null, 15, 5, true, $userId));
    error_log('[tournament-reports] GET ' . $apiUrl . $path . ' -> HTTP ' . $res->status . ($res->curlError !== '' ? ' — ' . $res->curlError : ''));

    if ($res->status === 401 && $res->authExpired) {
        return ['ok' => false, 'error' => 'Unable to obtain an access token for your session.'];
    }
    if ($res->curlError !== '') {
        return ['ok' => false, 'error' => 'Connection error: ' . $res->curlError];
    }
    if (!$res->isOk()) {
        return ['ok' => false, 'error' => 'GameApi error (HTTP ' . $res->status . ').'];
    }
    $data = $res->json();
    if (!is_array($data)) {
        return ['ok' => false, 'error' => 'Invalid GameApi response.'];
    }
    return ['ok' => true, 'data' => $data];
}

/**
 * GET /api/tournaments — a page of tournaments GameApi knows about, live.
 *
 * @param array{mode?: string, minPlayers?: int, page?: int, pageSize?: int, tournamentParentId?: string} $params
 * @return array{ok: bool, data?: array{tournaments: array, totalCount: int, page: int, pageSize: int}, error?: string}
 */
function trFetchLiveTournamentIndex(int $userId, array $params = []): array
{
    $query = http_build_query(array_filter(
        $params,
        fn($v) => $v !== null && $v !== ''
    ));
    $path = '/api/tournaments' . ($query !== '' ? '?' . $query : '');
    return trGameApiGet($path, $userId);
}

/**
 * GET /api/tournaments/modes — every distinct tournament mode GameApi has
 * on record (Frontier, Sealed, All Uniques, ...), for populating a filter.
 *
 * @return array{ok: bool, data?: array{modes: string[]}, error?: string}
 */
function trFetchLiveTournamentModes(int $userId): array
{
    return trGameApiGet('/api/tournaments/modes', $userId);
}

/**
 * GET /api/tournaments/{id}/players — one tournament's player standings, live.
 *
 * @return array{ok: bool, data?: array, error?: string}
 */
function trFetchLiveTournamentPlayers(string $tournamentId, int $userId): array
{
    return trGameApiGet('/api/tournaments/' . rawurlencode($tournamentId) . '/players', $userId);
}

/**
 * Fetch one GameApi tournament's header (name/counts/mode/date, from the
 * index) and its player standings in one call. This is what a single
 * tournament report page needs — GameApi has no single-tournament-detail
 * route, only the index (filterable down to one id) + a players sub-resource.
 *
 * @return array{ok: bool, tournament_name?: string, total_games?: int, total_players?: int,
 *               mode?: ?string, last_game_at?: ?string, standings?: array, error?: string}
 */
function trFetchLiveTournament(string $tournamentId, int $userId): array
{
    $index = trFetchLiveTournamentIndex($userId, ['tournamentParentId' => $tournamentId, 'pageSize' => 1]);
    if (!$index['ok']) {
        return ['ok' => false, 'error' => $index['error'] ?? 'Unknown error'];
    }

    $tournaments = (array)($index['data']['tournaments'] ?? []);
    $entry = $tournaments[0] ?? null;
    if ($entry === null) {
        return ['ok' => false, 'error' => 'Tournament not found.'];
    }

    $playersResult = trFetchLiveTournamentPlayers($tournamentId, $userId);
    if (!$playersResult['ok']) {
        return ['ok' => false, 'error' => $playersResult['error'] ?? 'Unknown error'];
    }

    return [
        'ok'             => true,
        'tournament_name'=> (string)($entry['tournamentParentName'] ?? ''),
        'total_games'    => (int)($entry['totalGames'] ?? 0),
        'total_players'  => (int)($entry['totalPlayers'] ?? 0),
        'mode'           => $entry['mode'] ?? null,
        'last_game_at'   => $entry['lastGameAt'] ?? null,
        'localization'   => '',
        'description'    => '',
        'standings'      => trStandingsFromGameApiPlayers((array)($playersResult['data']['players'] ?? [])),
    ];
}

/* ── Mode display ─────────────────────────────────────────────────────────── */

/**
 * Raw GameApi tournament mode (Game.Format, as BGA sends it) -> display label
 * + badge dot color (a --ac-* token, design-system/tokens/tokens.css). Mirrors
 * features/cards' deckbuilder colors/labels (see features/cards/data/altered.json's "formats")
 * for every code that exists there, so a mode reads the same way across the
 * site; Demo/Sealed aren't deckbuilder formats, so they get colors of their
 * own here. Keyed uppercase since BGA's own casing isn't consistent
 * ("No_UNIQUE", "Standard", "FRONTIER", "SANDBOX", "DEMO", "SEALED").
 */
define('TR_MODE_DISPLAY', [
    'STANDARD'             => ['en' => 'Standard All Uniques',  'fr' => 'Standard All Uniques',  'color' => 'var(--ac-color-primary)'],
    'FRONTIER'             => ['en' => 'Frontier',               'fr' => 'Frontier',               'color' => 'var(--ac-tournaments-mode-frontier)'],
    'NO_UNIQUE'            => ['en' => 'Standard No Unique',    'fr' => 'Standard No Unique',    'color' => 'var(--ac-tournaments-mode-no-unique)'],
    'SINGLETON'            => ['en' => 'Singleton',              'fr' => 'Singleton',              'color' => 'var(--ac-tournaments-mode-singleton)'],
    'SINGLETON_NO_UNIQUE'  => ['en' => 'Singleton No Unique',   'fr' => 'Singleton No Unique',   'color' => 'var(--ac-tournaments-mode-singleton)'],
    'SANDBOX'              => ['en' => 'Sandbox',                'fr' => 'Sandbox',                'color' => 'var(--ac-tournaments-mode-sandbox)'],
    'TEST'                 => ['en' => 'Test',                   'fr' => 'Test',                   'color' => 'var(--ac-tournaments-mode-sandbox)'],
    'SEALED'               => ['en' => 'Sealed',                 'fr' => 'Scellé',                 'color' => 'var(--ac-tournaments-mode-sealed)'],
    'DEMO'                 => ['en' => 'Demo',                   'fr' => 'Démo',                   'color' => 'var(--ac-tournaments-mode-demo)'],
]);

/**
 * @return array{label: string, color: string}
 */
function trModeDisplay(?string $mode, string $uiLang): array
{
    if ($mode === null || trim($mode) === '') {
        return ['label' => '', 'color' => 'var(--ac-color-text-muted)'];
    }

    $entry = TR_MODE_DISPLAY[strtoupper($mode)] ?? null;
    if ($entry === null) {
        return ['label' => $mode, 'color' => 'var(--ac-color-text-muted)'];
    }

    return ['label' => $entry[$uiLang] ?? $entry['en'], 'color' => $entry['color']];
}

/* ── Standings ────────────────────────────────────────────────────────────── */

/**
 * Map GameApi's player summaries to the standings render contract, sorted
 * wins desc, games played desc, losses desc. This is now the only ranking —
 * there is no manual reordering anymore; the only way to change it is the
 * win/loss "adjustment" GameApi exposes (see trSubmitAdjustment()).
 *
 * @return array<int, array{id: string, name: string, faction: string, hero: string,
 *   main_deck: ?string, decks: array<int, array{deck: string, games: int}>, games_played: int,
 *   wins: int, losses: int, ratio: string,
 *   admin_wins_adjustment: int, admin_losses_adjustment: int, admin_adjustment_note: ?string}>
 */
function trStandingsFromGameApiPlayers(array $players): array
{
    $standings = [];
    foreach ($players as $p) {
        $winsAdj   = (int)($p['adminWinsAdjustment'] ?? 0);
        $lossesAdj = (int)($p['adminLossesAdjustment'] ?? 0);
        $wins      = (int)($p['wins'] ?? 0) + $winsAdj;
        $losses    = (int)($p['losses'] ?? 0) + $lossesAdj;
        $decks     = (array)($p['decks'] ?? []);
        $standings[] = [
            'id'                       => (string)($p['bgaUserId'] ?? ''),
            'name'                     => (string)($p['bgaName'] ?? '') ?: (string)($p['bgaUserId'] ?? ''),
            'faction'                  => (string)($p['faction'] ?? ''),
            'hero'                     => (string)($p['hero'] ?? ''),
            'main_deck'                => $p['mainDeck'] ?? null,
            'decks'                    => $decks,
            // Actual total games across every deck, not the distinct-deck
            // count GameApi's decksPlayed field holds — this is what the
            // "games played desc" sort below is meant to compare on.
            'games_played'             => array_sum(array_column($decks, 'games')),
            'wins'                     => $wins,
            'losses'                   => $losses,
            'ratio'                    => $wins . '-' . $losses,
            'admin_wins_adjustment'    => $winsAdj,
            'admin_losses_adjustment'  => $lossesAdj,
            'admin_adjustment_note'    => $p['adminAdjustmentNote'] ?? null,
        ];
    }

    usort($standings, function ($a, $b) {
        if ($b['wins'] !== $a['wins']) return $b['wins'] <=> $a['wins'];
        if ($b['games_played'] !== $a['games_played']) return $b['games_played'] <=> $a['games_played'];
        return $b['losses'] <=> $a['losses'];
    });

    return $standings;
}

/* ── GameApi — result correction (the one write) ─────────────────────────── */

/**
 * POST a win/loss correction for one player of a GameApi tournament.
 * Additive on top of GameApi's computed wins/losses; GameApi requires a
 * non-empty note (it's the whole point of the field — an unexplained
 * correction isn't auditable).
 *
 * @return array{ok: bool, data?: array, error?: string}
 */
function trSubmitAdjustment(string $tournamentId, string $bgaUserId, int $winsAdjustment, int $lossesAdjustment, string $note): array
{
    $note = trim($note);
    if ($note === '') {
        return ['ok' => false, 'error' => 'A note is required.'];
    }

    $apiUrl = trGetApiUrl();
    if ($apiUrl === '') {
        return ['ok' => false, 'error' => 'GameApi URL is not configured.'];
    }
    $apiKey = trGetApiKey();
    if ($apiKey === '') {
        return ['ok' => false, 'error' => 'GameApi adjustment key is not configured.'];
    }

    $url = $apiUrl . '/api/tournaments/' . rawurlencode($tournamentId) . '/players/' . rawurlencode($bgaUserId) . '/adjustment';
    $res = acServiceRequest(AcHttpRequest::json(
        'POST',
        $url,
        [
            'winsAdjustment'   => $winsAdjustment,
            'lossesAdjustment' => $lossesAdjustment,
            'note'             => $note,
        ],
        null,
        'application/json',
        [],
        15,
        $apiKey
    ));

    if ($res->curlError !== '') {
        return ['ok' => false, 'error' => 'Connection error: ' . $res->curlError];
    }
    if (!$res->isOk()) {
        return ['ok' => false, 'error' => 'GameApi error (HTTP ' . $res->status . ').'];
    }
    $data = $res->json();
    if (!is_array($data)) {
        return ['ok' => false, 'error' => 'Invalid GameApi response.'];
    }
    return ['ok' => true, 'data' => $data];
}

/* ── Decklist decoding & duplication ─────────────────────────────────────── */

/**
 * Decode a GameApi player's Deckfmt-compressed main_deck into a card list.
 *
 * @return array{ok: bool, cards?: array<int, array{reference: string, quantity: int}>, error?: string}
 */
function trDecodeMainDeck(?string $mainDeck): array
{
    if ($mainDeck === null || trim($mainDeck) === '') {
        return ['ok' => false, 'error' => 'No deck recorded.'];
    }
    return Deckfmt::decode($mainDeck);
}

/**
 * Deckbuilder format key matching a raw GameApi tournament mode (via alteredFormatForGgMode()).
 */
function trDeckFormatForMode(?string $mode): string
{
    return alteredFormatForGgMode($mode);
}

/**
 * Duplicate a decoded decklist onto the logged-in user's own account, the
 * same way features/cards' "Dupliquer" action does for an existing deck
 * (features/cards/pages/deck.php) — a private, non-draft deck with
 * the same cards, in the tournament's deckbuilder format.
 *
 * @param array<int, array{reference: string, quantity: int}> $cards
 * @param string $format deckbuilder format key; anything unknown becomes 'standard'
 * @return array{ok: bool, id?: string, error?: string}
 */
function trDuplicateDeckToAccount(array $cards, string $name, string $format = 'standard'): array
{
    if (!array_key_exists($format, loadAlteredData('formats'))) {
        $format = 'standard';
    }

    $userId = kcCurrentUserId();
    if ($userId <= 0) {
        return ['ok' => false, 'error' => 'You must be logged in to duplicate a deck.'];
    }
    if (empty($cards)) {
        return ['ok' => false, 'error' => 'No cards to duplicate.'];
    }

    $deckCards = [];
    foreach ($cards as $c) {
        if (empty($c['reference'])) continue;
        $deckCards[] = ['cardReference' => $c['reference'], 'quantity' => (int)($c['quantity'] ?? 1)];
    }

    $payload = [
        'name'      => trim($name) !== '' ? trim($name) : 'Deck',
        'format'    => $format,
        'isPublic'  => false,
        'isDraft'   => false,
        'deckCards' => $deckCards,
    ];

    $res = (new DeckService())->create($payload, $userId);
    if ($res->status === 401 && $res->authExpired) {
        return ['ok' => false, 'error' => 'You must be logged in to duplicate a deck.'];
    }
    if ($res->curlError !== '') {
        return ['ok' => false, 'error' => 'Connection error: ' . $res->curlError];
    }
    if (!$res->isOk()) {
        return ['ok' => false, 'error' => 'Decks API error (HTTP ' . $res->status . ').'];
    }
    $data = $res->json();
    return ['ok' => true, 'id' => (string)($data['id'] ?? '')];
}

