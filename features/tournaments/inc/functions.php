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
require_once dirname(__DIR__, 3) . '/includes/safe-url.php';

use TournamentReports\Deckfmt\Deckfmt;

/* ── Settings ─────────────────────────────────────────────────────────────── */

/**
 * Whether GameApi's base URL is locked by the server-side TOURNAMENTS_API_URL constant.
 */
function trIsApiUrlManagedByConfig(): bool
{
    return defined('TOURNAMENTS_API_URL') && trim((string)TOURNAMENTS_API_URL) !== '';
}

/**
 * Whether GameApi's adjustment key is locked by the server-side TOURNAMENTS_API_KEY constant.
 */
function trIsApiKeyManagedByConfig(): bool
{
    return defined('TOURNAMENTS_API_KEY') && trim((string)TOURNAMENTS_API_KEY) !== '';
}

/**
 * Whether the site is running in Keycloak authentication mode.
 */
function trIsKeycloakMode(): bool
{
    return defined('KC_URL') && KC_URL !== '';
}

/**
 * Validate an upstream URL path identifier (tournament ID or BGA user ID), blocking `.` / `..` traversal.
 */
function trIsValidPathId(string $id): bool
{
    return preg_match('/^[A-Za-z0-9_-]{1,64}$/', $id) === 1;
}

/**
 * Format an ISO/date string from GameApi, returning null on missing or unparseable values.
 */
function trFormatApiDate(mixed $value, string $dateFormat): ?string
{
    if (!is_string($value) || trim($value) === '') {
        return null;
    }
    $ts = strtotime($value);
    return $ts !== false ? date($dateFormat, $ts) : null;
}

/**
 * Return true iff $ip is a valid public (non-private, non-reserved, non-loopback) IPv4/IPv6 address.
 */
function trIsPublicIp(string $ip): bool
{
    return acIsPublicIp($ip);
}

/**
 * Optional override for DNS hostname resolution in trValidateApiUrl() (used by unit tests).
 *
 * @param ?callable $resolver `fn(string $host): string[]` or null to restore system DNS.
 */
function trSetHostResolver(?callable $resolver): void
{
    $GLOBALS['__tr_host_resolver'] = $resolver;
}

/**
 * Validate a DB-configured GameApi base URL (blocks SSRF schemes, credentials, and private/reserved targets).
 * Fails closed when DNS resolves to no IP addresses.
 * Internal Docker/dev URLs should be configured via the server-side TOURNAMENTS_API_URL constant instead.
 *
 * @param ?callable $resolveHost Optional `fn(string $host): string[]` override for deterministic testing.
 * @param ?array<int, string> $resolvedIps Populated on success with validated public IP(s) for CURLOPT_RESOLVE pinning.
 * @return array{ok: bool, url?: string, error?: string}
 */
function trValidateApiUrl(string $url, ?callable $resolveHost = null, ?array &$resolvedIps = null): array
{
    $resolvedIps = null;
    $trimmed = rtrim(trim($url), '/');
    if ($trimmed === '') {
        return ['ok' => true, 'url' => ''];
    }
    if (filter_var($trimmed, FILTER_VALIDATE_URL) === false) {
        return ['ok' => false, 'error' => 'GameApi URL must be a valid URL.'];
    }
    $parts = parse_url($trimmed);
    if (!is_array($parts)) {
        return ['ok' => false, 'error' => 'GameApi URL must be a valid URL.'];
    }
    $scheme = strtolower((string)($parts['scheme'] ?? ''));
    if ($scheme !== 'https') {
        return ['ok' => false, 'error' => 'GameApi URL configured in admin settings must use https:// (use TOURNAMENTS_API_URL in config.local.php for local http:// URLs).'];
    }
    if (isset($parts['user']) || isset($parts['pass']) || isset($parts['query']) || isset($parts['fragment'])) {
        return ['ok' => false, 'error' => 'GameApi base URL must not contain credentials, query strings, or fragments.'];
    }
    $host = rtrim(strtolower(trim((string)($parts['host'] ?? ''), '[]')), '.');
    if ($host === '') {
        return ['ok' => false, 'error' => 'GameApi URL must include a host.'];
    }
    if (acIsDisallowedHostname($host)) {
        return ['ok' => false, 'error' => 'GameApi URL must not target a local or internal hostname.'];
    }

    $resolver = $resolveHost ?? (is_callable($GLOBALS['__tr_host_resolver'] ?? null) ? $GLOBALS['__tr_host_resolver'] : null);
    $resolved = acResolveSafeUrl($trimmed, ['https'], [443], true, $resolver);
    if ($resolved === null) {
        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            return ['ok' => false, 'error' => 'GameApi URL must not target a private, loopback, or reserved IP address.'];
        }
        return ['ok' => false, 'error' => 'GameApi URL hostname could not be resolved to a public IP address.'];
    }

    $resolvedIps = $resolved['ips'];
    return ['ok' => true, 'url' => $resolved['url']];
}

/**
 * Compute CURLOPT_RESOLVE entries pinning $apiUrl's host:port to validated public $resolvedIps.
 *
 * @param string[] $resolvedIps
 * @return string[]
 */
function trResolvePinsForUrl(string $apiUrl, array $resolvedIps): array
{
    $parts = parse_url($apiUrl);
    if (!is_array($parts)) {
        return [];
    }
    $host = (string)($parts['host'] ?? '');
    $port = isset($parts['port']) ? (int)$parts['port'] : 443;
    return acBuildResolvePins($host, $port, $resolvedIps);
}

/**
 * Return GameApi's base URL. Prefers the TOURNAMENTS_API_URL constant,
 * then falls back to the DB setting.
 */
function trGetApiUrl(): string
{
    if (trIsApiUrlManagedByConfig()) {
        return rtrim(trim((string)TOURNAMENTS_API_URL), '/');
    }
    return rtrim(trim(getSetting('tr_api_url', '')), '/');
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
 * Prefers the TOURNAMENTS_API_KEY constant, then falls back to the DB setting.
 */
function trGetApiKey(): string
{
    if (trIsApiKeyManagedByConfig()) {
        return trim((string)TOURNAMENTS_API_KEY);
    }
    return trim(getSetting('tr_api_key', ''));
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
 * @return array{ok: bool, data?: array, error?: string, status?: int, authExpired?: bool}
 */
function trGameApiGet(string $path, int $userId): array
{
    $apiUrl = trGetApiUrl();
    if ($apiUrl === '') {
        return ['ok' => false, 'status' => 503, 'error' => 'GameApi URL is not configured.'];
    }
    if (!$userId) {
        return ['ok' => false, 'status' => 401, 'authExpired' => true, 'error' => 'You must be logged in to view tournament reports.'];
    }

    $resolvedIps = null;
    if (!trIsApiUrlManagedByConfig()) {
        $check = trValidateApiUrl($apiUrl, null, $resolvedIps);
        if (!$check['ok']) {
            error_log('[tournaments] Refused unsafe DB GameApi URL: ' . (string)($check['error'] ?? 'invalid'));
            return ['ok' => false, 'status' => 503, 'error' => 'GameApi URL configuration is invalid.'];
        }
        $apiUrl = (string)$check['url'];
    }

    $resolvePins = is_array($resolvedIps) ? trResolvePinsForUrl($apiUrl, $resolvedIps) : [];
    $req = new AcHttpRequest(
        'GET',
        $apiUrl . $path,
        ['Accept: application/json'],
        null,
        15,
        5,
        false,
        $userId,
        null,
        true,
        true,
        false,
        AcHttpRequest::DEFAULT_MAX_RESPONSE_BYTES,
        $resolvePins
    );
    $res = acServiceRequest($req);
    if (!$res->isOk() || $res->curlError !== '') {
        $safeTarget = (string)preg_replace('/[\x00-\x1f\x7f]/', '', $apiUrl . $path);
        $safeErr    = (string)preg_replace('/[\x00-\x1f\x7f]/', '', $res->curlError);
        error_log('[tournaments] GET ' . $safeTarget . ' -> HTTP ' . $res->status . ($safeErr !== '' ? ' — ' . $safeErr : ''));
    }

    if ($res->status === 401 && $res->authExpired) {
        return ['ok' => false, 'status' => 401, 'authExpired' => true, 'error' => 'Unable to obtain an access token for your session.'];
    }
    if ($res->curlError !== '') {
        return ['ok' => false, 'status' => $res->status, 'error' => 'GameApi is currently unreachable.'];
    }
    if (!$res->isOk()) {
        return ['ok' => false, 'status' => $res->status, 'error' => 'GameApi error (HTTP ' . $res->status . ').'];
    }
    $data = $res->json();
    if (!is_array($data)) {
        return ['ok' => false, 'status' => 502, 'error' => 'Invalid GameApi response.'];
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
 * Fetch GET /api/tournaments/modes and GET /api/tournaments?... concurrently via acServiceMulti().
 *
 * @param array{mode?: string, minPlayers?: int, page?: int, pageSize?: int, tournamentParentId?: string} $params
 * @return array{0: array{ok: bool, data?: array, error?: string, status?: int, authExpired?: bool}, 1: array{ok: bool, data?: array, error?: string, status?: int, authExpired?: bool}}
 */
function trFetchLiveTournamentModesAndIndex(int $userId, array $params = []): array
{
    $apiUrl = trGetApiUrl();
    if ($apiUrl === '') {
        $err = ['ok' => false, 'status' => 503, 'error' => 'GameApi URL is not configured.'];
        return [$err, $err];
    }
    if (!$userId) {
        $err = ['ok' => false, 'status' => 401, 'authExpired' => true, 'error' => 'You must be logged in to view tournament reports.'];
        return [$err, $err];
    }

    $resolvedIps = null;
    if (!trIsApiUrlManagedByConfig()) {
        $check = trValidateApiUrl($apiUrl, null, $resolvedIps);
        if (!$check['ok']) {
            error_log('[tournaments] Refused unsafe DB GameApi URL: ' . (string)($check['error'] ?? 'invalid'));
            $err = ['ok' => false, 'status' => 503, 'error' => 'GameApi URL configuration is invalid.'];
            return [$err, $err];
        }
        $apiUrl = (string)$check['url'];
    }

    $resolvePins = is_array($resolvedIps) ? trResolvePinsForUrl($apiUrl, $resolvedIps) : [];
    $query = http_build_query(array_filter($params, fn($v) => $v !== null && $v !== ''));
    $indexPath = '/api/tournaments' . ($query !== '' ? '?' . $query : '');
    $modesPath = '/api/tournaments/modes';

    $responses = acServiceMulti([
        'modes' => new AcHttpRequest(
            'GET',
            $apiUrl . $modesPath,
            ['Accept: application/json'],
            null,
            15,
            5,
            false,
            $userId,
            null,
            true,
            true,
            false,
            AcHttpRequest::DEFAULT_MAX_RESPONSE_BYTES,
            $resolvePins
        ),
        'index' => new AcHttpRequest(
            'GET',
            $apiUrl . $indexPath,
            ['Accept: application/json'],
            null,
            15,
            5,
            false,
            $userId,
            null,
            true,
            true,
            false,
            AcHttpRequest::DEFAULT_MAX_RESPONSE_BYTES,
            $resolvePins
        ),
    ], $userId);

    $mapResponse = static function (AcHttpResponse $res, string $target): array {
        if (!$res->isOk() || $res->curlError !== '') {
            $safeTarget = (string)preg_replace('/[\x00-\x1f\x7f]/', '', $target);
            $safeErr    = (string)preg_replace('/[\x00-\x1f\x7f]/', '', $res->curlError);
            error_log('[tournaments] GET ' . $safeTarget . ' -> HTTP ' . $res->status . ($safeErr !== '' ? ' — ' . $safeErr : ''));
        }
        if ($res->status === 401 && $res->authExpired) {
            return ['ok' => false, 'status' => 401, 'authExpired' => true, 'error' => 'Unable to obtain an access token for your session.'];
        }
        if ($res->curlError !== '') {
            return ['ok' => false, 'status' => $res->status, 'error' => 'GameApi is currently unreachable.'];
        }
        if (!$res->isOk()) {
            return ['ok' => false, 'status' => $res->status, 'error' => 'GameApi error (HTTP ' . $res->status . ').'];
        }
        $data = $res->json();
        if (!is_array($data)) {
            return ['ok' => false, 'status' => 502, 'error' => 'Invalid GameApi response.'];
        }
        return ['ok' => true, 'data' => $data];
    };

    return [
        $mapResponse($responses['modes'], $apiUrl . $modesPath),
        $mapResponse($responses['index'], $apiUrl . $indexPath),
    ];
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
    if (!trIsValidPathId($tournamentId)) {
        return ['ok' => false, 'status' => 400, 'error' => 'Invalid tournament id.'];
    }
    return trGameApiGet('/api/tournaments/' . rawurlencode($tournamentId) . '/players', $userId);
}

/**
 * Fetch one GameApi tournament's header (name/counts/mode/date, from the
 * index) and its player standings in one call. This is what a single
 * tournament report page needs — GameApi has no single-tournament-detail
 * route, only the index (filterable down to one id) + a players sub-resource.
 *
 * @return array{ok: bool, tournament_name?: string, total_games?: int, total_players?: int,
 *               mode?: ?string, last_game_at?: ?string, standings?: array,
 *               error?: string, status?: ?int, authExpired?: bool}
 */
function trFetchLiveTournament(string $tournamentId, int $userId): array
{
    if (!trIsValidPathId($tournamentId)) {
        return ['ok' => false, 'status' => 400, 'error' => 'Invalid tournament id.'];
    }
    $index = trFetchLiveTournamentIndex($userId, ['tournamentParentId' => $tournamentId, 'pageSize' => 1]);
    if (!$index['ok']) {
        return [
            'ok'          => false,
            'error'       => $index['error'] ?? 'Unknown error',
            'status'      => $index['status'] ?? null,
            'authExpired' => !empty($index['authExpired']),
        ];
    }

    $tournaments = (array)($index['data']['tournaments'] ?? []);
    $entry = $tournaments[0] ?? null;
    if ($entry === null) {
        return ['ok' => false, 'status' => 404, 'error' => 'Tournament not found.'];
    }

    $playersResult = trFetchLiveTournamentPlayers($tournamentId, $userId);
    if (!$playersResult['ok']) {
        return [
            'ok'          => false,
            'error'       => $playersResult['error'] ?? 'Unknown error',
            'status'      => $playersResult['status'] ?? null,
            'authExpired' => !empty($playersResult['authExpired']),
        ];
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
    if (!trIsValidPathId($tournamentId) || !trIsValidPathId($bgaUserId)) {
        return ['ok' => false, 'error' => 'Invalid tournament or player identifier.'];
    }
    $note = trim($note);
    if ($note === '') {
        return ['ok' => false, 'error' => 'A note is required.'];
    }

    $apiUrl = trGetApiUrl();
    if ($apiUrl === '') {
        return ['ok' => false, 'error' => 'GameApi URL is not configured.'];
    }
    $resolvedIps = null;
    if (!trIsApiUrlManagedByConfig()) {
        $check = trValidateApiUrl($apiUrl, null, $resolvedIps);
        if (!$check['ok']) {
            error_log('[tournaments] Refused unsafe DB GameApi URL on adjustment: ' . (string)($check['error'] ?? 'invalid'));
            return ['ok' => false, 'error' => 'GameApi URL configuration is invalid.'];
        }
        $apiUrl = (string)$check['url'];
    }
    $apiKey = (string)preg_replace('/[\x00-\x1f\x7f]/', '', trGetApiKey());
    if ($apiKey === '') {
        return ['ok' => false, 'error' => 'GameApi adjustment key is not configured.'];
    }

    $url = $apiUrl . '/api/tournaments/' . rawurlencode($tournamentId) . '/players/' . rawurlencode($bgaUserId) . '/adjustment';
    $resolvePins = is_array($resolvedIps) ? trResolvePinsForUrl($apiUrl, $resolvedIps) : [];
    $encoded = json_encode([
        'winsAdjustment'   => $winsAdjustment,
        'lossesAdjustment' => $lossesAdjustment,
        'note'             => $note,
    ], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
    $req = new AcHttpRequest(
        'POST',
        $url,
        ['Accept: application/json', 'Content-Type: application/json'],
        is_string($encoded) ? $encoded : '{}',
        15,
        5,
        false,
        null,
        $apiKey,
        true,
        true,
        false,
        AcHttpRequest::DEFAULT_MAX_RESPONSE_BYTES,
        $resolvePins
    );
    $res = acServiceRequest($req);

    if ($res->curlError !== '') {
        $safeErr = (string)preg_replace('/[\x00-\x1f\x7f]/', '', $res->curlError);
        error_log('[tournaments] POST adjustment failed — ' . $safeErr);
        return ['ok' => false, 'error' => 'GameApi is currently unreachable.'];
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

