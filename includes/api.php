<?php
/**
 * Deep HTTP endpoint contract module for `/api/{domain}/{endpoint}` and `/api/v1/services/{service}`.
 *
 * Owns declarative route definitions, upstream service availability checks,
 * HTTP method/CSRF/auth guard evaluation, JSON body decoding, and uniform
 * JSON / raw upstream relay responses (`X-Ac-Auth-State`, `no-store`, `502`/`503`).
 */

require_once __DIR__ . '/service-client.php';

function apiServiceUrl(string $service): ?string
{
    $map   = acProxyServiceEnvMap();
    $const = $map[$service] ?? null;
    if ($const === null || !defined($const)) {
        return null;
    }
    $val = rtrim((string)constant($const), '/');
    return $val !== '' ? $val : null;
}

function apiServiceLabel(string $service): string
{
    static $labels = [
        'decks'      => 'Decks API',
        'collection' => 'Collection API',
        'ownership'  => 'Ownership API',
    ];
    return $labels[$service] ?? 'Upstream API';
}

/**
 * Static route table for `/api/{domain}/{endpoint}` endpoints.
 *
 * @return array<string, array<string, array<string, mixed>>>
 */
function featureApiRoutes(): array
{
    return [
        'cards' => [
            'collection-search' => ['file' => 'features/cards/api/collection-search.php', 'methods' => ['GET'],             'auth' => 'user', 'service' => 'collection'],
            'ownership-search'  => ['file' => 'features/cards/api/ownership-search.php',  'methods' => ['GET'],             'auth' => 'user', 'service' => 'ownership', 'requires_features' => ['ownership']],
            'favorites-search'  => ['file' => 'features/cards/api/favorites-search.php',  'methods' => ['GET'],             'auth' => 'user'],
            'favorites-toggle'  => ['file' => 'features/cards/api/favorites-toggle.php',  'methods' => ['POST'],            'auth' => 'user'],
            'deck-image'        => ['file' => 'features/cards/api/deck-image.php',        'methods' => ['GET', 'HEAD', 'POST'],    'auth' => null, 'requires_features' => ['rebuilder']],
            'deck-oembed'       => ['file' => 'features/cards/api/deck-oembed.php',       'methods' => ['GET', 'HEAD'],            'auth' => null, 'requires_features' => ['rebuilder']],
            'frontier-format'   => ['file' => 'features/cards/api/frontier-format.php',   'methods' => ['GET', 'HEAD', 'OPTIONS'], 'auth' => null],
            'playset'           => ['file' => 'features/cards/api/playset.php',           'methods' => ['GET'],                    'auth' => 'user', 'service' => 'collection'],
            'playset-cards'     => ['file' => 'features/cards/api/playset-cards.php',     'methods' => ['GET'],                    'auth' => 'user', 'service' => 'collection'],
        ],
        'ownership' => [
            'boosters-list'     => ['file' => 'features/ownership/api/boosters-list.php', 'methods' => ['GET'],  'auth' => 'user', 'service' => 'ownership'],
            'boosters-open'     => ['file' => 'features/ownership/api/boosters-open.php', 'methods' => ['POST'], 'auth' => 'user', 'service' => 'ownership'],
        ],
        'tournaments' => [
            'list'   => ['file' => 'features/tournaments/api/list.php',   'methods' => ['GET'], 'auth' => null, 'no_store' => true],
            'detail' => ['file' => 'features/tournaments/api/detail.php', 'methods' => ['GET'], 'auth' => null, 'no_store' => true],
        ],
        'rebuilder' => [
            'community-builders' => ['file' => 'features/cards/api/community-builders.php', 'methods' => ['GET'], 'auth' => null],
            'my-deck-ids'        => ['file' => 'features/cards/api/my-deck-ids.php',        'methods' => ['GET'], 'auth' => 'user', 'service' => 'decks'],
        ],
        'events' => [
            'state'  => ['file' => 'features/events/api/state.php', 'methods' => ['GET'],         'auth' => null],
            'events' => ['file' => 'features/events/api/data.php',  'methods' => ['GET', 'HEAD'], 'auth' => null],
        ],
        'deck-vote' => [
            'state' => ['file' => 'features/deck-vote/api/state.php', 'methods' => ['GET'],  'auth' => null, 'no_store' => true],
            'vote'  => ['file' => 'features/deck-vote/api/vote.php',  'methods' => ['POST'], 'auth' => 'user'],
        ],
        'card-referential' => [
            'context'       => ['file' => 'features/card-referential/api/context.php',       'methods' => ['GET'],                                    'auth' => 'admin'],
            'cardapi'       => ['file' => 'features/card-referential/api/cardapi.php',       'methods' => ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],  'auth' => 'admin'],
            'upload-images' => ['file' => 'features/card-referential/api/upload-images.php', 'methods' => ['POST'],                                   'auth' => 'admin'],
            'upload-logo'   => ['file' => 'features/card-referential/api/upload-logo.php',   'methods' => ['POST'],                                   'auth' => 'admin'],
            'source-art'    => ['file' => 'features/card-referential/api/source-art.php',    'methods' => ['GET'],                                    'auth' => 'admin'],
            'revert'        => ['file' => 'features/card-referential/api/revert.php',        'methods' => ['POST'],                                   'auth' => 'admin'],
            'history-bulk'  => ['file' => 'features/card-referential/api/history-bulk.php',  'methods' => ['POST'],                                   'auth' => 'admin'],
        ],
    ];
}

function featureFindApi(string $domain, string $endpoint): ?array
{
    static $legacyDomains = [
        'core-altered-cards'  => 'cards',
        'reunion-events'      => 'events',
        'deck-contest-vote'   => 'deck-vote',
        'tournament-reports'  => 'tournaments',
    ];
    $domain = $legacyDomains[$domain] ?? $domain;

    $routes = featureApiRoutes();
    $entry  = $routes[$domain][$endpoint] ?? null;
    if ($entry === null) {
        return null;
    }
    $abs = dirname(__DIR__) . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $entry['file']);
    if (!file_exists($abs)) {
        return null;
    }
    $auth = in_array($entry['auth'] ?? null, ['user', 'admin'], true) ? $entry['auth'] : null;
    $reqFeatures = array_values(array_filter(array_map('strval', (array)($entry['requires_features'] ?? []))));
    return [
        'domain'            => $domain,
        'endpoint'          => $endpoint,
        'abs_file'          => $abs,
        'methods'           => isset($entry['methods']) ? array_map('strtoupper', (array)$entry['methods']) : null,
        'auth'              => $auth,
        'service'           => $entry['service'] ?? null,
        'requires_features' => array_values(array_unique($reqFeatures)),
        'csrf'              => ($entry['csrf'] ?? true) !== false,
        'no_store'          => (bool)($entry['no_store'] ?? ($auth !== null)),
    ];
}

const API_JSON_MAX_BODY = 1048576; // 1 MiB default cap on JSON request payloads

/**
 * Pure bounded JSON decoder: returns `false` when `$raw` exceeds `$maxBytes`,
 * otherwise the decoded array (or `[]` when invalid/non-array).
 *
 * @return array<mixed>|false
 */
function apiDecodeJsonBody(string $raw, int $maxBytes = API_JSON_MAX_BODY)
{
    if ($maxBytes > 0 && strlen($raw) > $maxBytes) {
        return false;
    }
    $data = json_decode($raw, true);
    return is_array($data) ? $data : [];
}

/**
 * Decoded JSON body of the current API request ([] when absent or not JSON). Read once:
 * the router uses it for the CSRF check, endpoints call it instead of reading php://input.
 * Replies with HTTP 413 if the request body exceeds `$maxBytes` (default 1 MiB).
 *
 * @return array<mixed>
 */
function apiJsonBody(int $maxBytes = API_JSON_MAX_BODY): array
{
    static $body = null;
    if ($body === null) {
        $type = strtolower((string)($_SERVER['CONTENT_TYPE'] ?? ''));
        if (strpos($type, 'json') !== false) {
            $limit = max(1, $maxBytes);
            $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
            $decoded = apiDecodeJsonBody($raw !== false ? $raw : '', $limit);
            if ($decoded === false) {
                apiReply(413, ['error' => 'body_too_large']);
            }
            $body = $decoded;
        } else {
            $body = [];
        }
    }
    return $body;
}

/**
 * Pure, in-process evaluation of the API endpoint contract.
 * Returns null when allowed, else [status, errorMessage, extraHeaders].
 *
 * @param array<string, mixed> $api
 * @param array{
 *   method: string,
 *   csrfToken: ?string,
 *   csrfValid: callable(?string): bool,
 *   isLoggedIn: callable(): bool,
 *   isAdmin: callable(): bool,
 *   serviceConfigured: callable(string): bool
 * } $ctx
 * @return array{0: int, 1: string, 2: string[]}|null
 */
function apiEvaluateGuard(array $api, array $ctx): ?array
{
    if (isset($ctx['featureActive']) && is_callable($ctx['featureActive'])) {
        $required = [];
        $domain   = (string)($api['domain'] ?? '');
        if ($domain !== '') {
            $required[] = $domain;
        }
        foreach ((array)($api['requires_features'] ?? []) as $rf) {
            $rf = (string)$rf;
            if ($rf !== '') {
                $required[] = $rf;
            }
        }
        foreach (array_unique($required) as $featureId) {
            if (!($ctx['featureActive'])($featureId)) {
                return [404, 'feature_disabled', []];
            }
        }
    }
    $method = strtoupper((string)($ctx['method'] ?? 'GET'));
    if (($api['methods'] ?? null) !== null && !in_array($method, $api['methods'], true)) {
        return [405, 'method_not_allowed', ['Allow: ' . implode(', ', $api['methods'])]];
    }
    $service = $api['service'] ?? null;
    if (is_string($service) && $service !== '' && !($ctx['serviceConfigured'])($service)) {
        return [503, apiServiceLabel($service) . ' not configured', []];
    }
    if (!in_array($method, ['GET', 'HEAD', 'OPTIONS'], true) && ($api['csrf'] ?? true)) {
        if (!($ctx['csrfValid'])($ctx['csrfToken'] ?? null)) {
            return [403, 'csrf', []];
        }
    }
    $auth = $api['auth'] ?? null;
    if ($auth === 'user' && !($ctx['isLoggedIn'])()) {
        return [401, 'unauthenticated', ['X-Ac-Auth-State: unauthenticated']];
    }
    if ($auth === 'admin' && !($ctx['isAdmin'])()) {
        return ($ctx['isLoggedIn'])()
            ? [403, 'forbidden', []]
            : [401, 'unauthenticated', ['X-Ac-Auth-State: unauthenticated']];
    }
    return null;
}

/**
 * Live runtime guard applied by `_api_router.php` before executing a feature endpoint.
 *
 * @return array{0: int, 1: string, 2: string[]}|null
 */
function apiGuard(array $api): ?array
{
    $token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf_token'] ?? apiJsonBody()['csrf_token'] ?? null;
    return apiEvaluateGuard($api, [
        'method'            => (string)($_SERVER['REQUEST_METHOD'] ?? 'GET'),
        'csrfToken'         => is_string($token) ? $token : null,
        'csrfValid'         => static fn(?string $t): bool => csrfValid($t),
        'isLoggedIn'        => static fn(): bool => kcIsLoggedIn(),
        'isAdmin'           => static fn(): bool => isAdminUser() || canViewAdminPanel(),
        'serviceConfigured' => static fn(string $s): bool => apiServiceUrl($s) !== null,
        'featureActive'     => static fn(string $id): bool => !function_exists('featureIsActive') || featureIsActive($id),
    ]);
}

/**
 * Emit a JSON response and terminate execution.
 *
 * @param array<mixed> $body
 * @param string[] $headers
 */
function apiReply(int $status, array $body, array $headers = []): void
{
    if ($status >= 400) {
        header('Cache-Control: private, no-store');
    }
    foreach ($headers as $h) {
        header($h);
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}';
    exit;
}

/**
 * Emit a 401 response carrying `X-Ac-Auth-State: unauthenticated`.
 *
 * @param array<mixed> $body
 */
function apiAuthExpiredReply(array $body = ['error' => 'Unauthorized']): void
{
    apiReply(401, $body, ['X-Ac-Auth-State: unauthenticated']);
}

/**
 * Compute extra headers for an upstream 401 reply: emits `X-Ac-Auth-State: unauthenticated`
 * only in Keycloak mode when the session/token actually expired (never in local-auth mode).
 *
 * @return string[]
 */
function apiUpstreamUnauthorizedHeaders(bool $resAuthExpired, ?bool $kcModeOverride = null): array
{
    $kcMode = $kcModeOverride ?? (defined('KC_URL') && KC_URL !== '');
    return acServiceProxyShouldSignalUnauthenticated(401, $kcMode, false, $resAuthExpired)
        ? ['X-Ac-Auth-State: unauthenticated']
        : [];
}

/**
 * Relay a JSON upstream AcHttpResponse uniformly, translating 401 / optional 404 / 502.
 */
function apiRelayJson(AcHttpResponse $res, string $errorLabel = 'Upstream API error', bool $relayNotFound = false): void
{
    if ($res->status === 401) {
        apiReply(401, ['error' => 'Unauthorized'], apiUpstreamUnauthorizedHeaders($res->authExpired));
    }
    if ($relayNotFound && $res->status === 404) {
        apiReply(404, ['error' => 'Not found']);
    }
    $data = $res->isOk() ? $res->json() : null;
    if (!is_array($data)) {
        apiReply(502, ['error' => $errorLabel]);
    }
    apiReply(200, $data);
}

/**
 * Relay a raw upstream AcHttpResponse verbatim (for 204 or non-JSON error bodies like 400/409).
 *
 * @param int[] $jsonStatuses
 */
function apiRelayRaw(AcHttpResponse $res, string $errorLabel = 'Upstream API error', array $jsonStatuses = [200]): void
{
    if ($res->status === 401) {
        apiReply(401, ['error' => 'Unauthorized'], apiUpstreamUnauthorizedHeaders($res->authExpired));
    }
    if ($res->isUnreachable()) {
        apiReply(502, ['error' => $errorLabel]);
    }
    if ($res->status === 204) {
        http_response_code(204);
        exit;
    }
    http_response_code($res->status ?: 502);
    header(
        in_array($res->status, $jsonStatuses, true)
            ? 'Content-Type: application/json; charset=UTF-8'
            : 'Content-Type: text/plain; charset=UTF-8'
    );
    echo (string)$res->body;
    exit;
}
