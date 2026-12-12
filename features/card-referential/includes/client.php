<?php
// Server-side client of CardApi (the card referential, https://cardapi.altered.re). Every admin call sends
// X-Api-Key (CARDAPI_ADMIN_KEY, never exposed to the browser) and names the acting admin: X-Actor-Id (their
// Keycloak user id, stored with every change) and X-Actor (their pseudo, shown in the history).
// CardApi runs in production only: without CARDAPI_URL the admin pages say so and do nothing.

require_once dirname(__DIR__, 3) . '/includes/service-client.php';

function crBaseUrl(): string {
    return defined('CARDAPI_URL') ? rtrim((string) CARDAPI_URL, '/') : '';
}

function crConfigured(): bool {
    return crBaseUrl() !== '' && defined('CARDAPI_ADMIN_KEY') && (string) CARDAPI_ADMIN_KEY !== '';
}

/** One header value: no line breaks (header injection), at most 100 characters (CardApi's limit). */
function crHeaderValue(string $value): string {
    $value = trim(preg_replace('/[\x00-\x1F\x7F]+/', ' ', $value) ?? '');
    return mb_substr($value, 0, 100);
}

/**
 * X-Actor-Id / X-Actor for the admin in $session: the Keycloak id and pseudo of a signed-in user, or a fixed name
 * for the local (non-Keycloak) admin login, which has no stable id.
 */
function crActorHeaders(array $session): array {
    $sub = crHeaderValue((string) ($session['kc_sub'] ?? ''));
    if ($sub !== '') {
        $pseudo = crHeaderValue((string) ($session['kc_username'] ?? ''));
        return ['X-Actor-Id: ' . $sub, 'X-Actor: ' . ($pseudo !== '' ? $pseudo : $sub)];
    }
    return !empty($session['admin_logged_in']) ? ['X-Actor: local-admin'] : [];
}

/** The Keycloak id of the current admin (filters "my changes"), '' for the local admin. */
function crActorId(): string {
    if (session_status() === PHP_SESSION_NONE) session_start();
    return crHeaderValue((string) ($_SESSION['kc_sub'] ?? ''));
}

/** Error text of a failed call: CardApi's problem detail when there is one. */
function crProblem(int $status, mixed $data, string $curlError): string {
    if (is_array($data)) {
        $detail = (string) ($data['detail'] ?? $data['title'] ?? '');
        if ($detail !== '') return $detail;
    }
    if ($status > 0) return 'HTTP ' . $status;
    return $curlError !== '' ? $curlError : 'no response';
}

function crUrl(string $path, array $query = []): string {
    $query = array_filter($query, static fn($v) => $v !== null && $v !== '');
    return crBaseUrl() . $path . ($query ? '?' . http_build_query($query) : '');
}

function crReadActorHeadersFromSession(): array {
    if (session_status() === PHP_SESSION_NONE && !headers_sent()) session_start();
    $headers = crActorHeaders(is_array($_SESSION ?? null) ? $_SESSION : []);
    if (session_status() === PHP_SESSION_ACTIVE && !headers_sent()) {
        session_write_close();
    }
    return $headers;
}

function crBuildHttpRequest(string $method, string $path, array $query = [], mixed $body = null, ?array $actorHeaders = null): AcHttpRequest {
    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        $actorHeaders ?? crReadActorHeadersFromSession()
    );
    $encodedBody = null;
    if ($body !== null) {
        $headers[]   = 'Content-Type: application/json';
        $encodedBody = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (!is_string($encodedBody)) {
            $encodedBody = 'null';
        }
    }
    // Session lock was already released by crReadActorHeadersFromSession().
    return new AcHttpRequest(
        method: $method,
        url: crUrl($path, $query),
        headers: $headers,
        body: $encodedBody,
        timeout: 20,
        connectTimeout: 3,
        followLocation: false,
        userId: null,
        bearerToken: null,
        retryOn401: false,
        releaseSessionLock: false
    );
}

/** @return array{ok: bool, status: int, data: mixed, error: ?string} */
function crFormatResponse(AcHttpResponse $res): array {
    $status = $res->status;
    $data   = is_string($res->body) && $res->body !== '' ? json_decode($res->body, true) : null;
    $ok     = $status >= 200 && $status < 300;
    return [
        'ok'     => $ok,
        'status' => $status,
        'data'   => $data,
        'error'  => $ok ? null : crProblem($status, $data, $res->curlError),
    ];
}

/** @return array{ok: bool, status: int, data: mixed, error: ?string} */
function crRequest(string $method, string $path, array $query = [], mixed $body = null): array {
    if (!crConfigured()) {
        return ['ok' => false, 'status' => 0, 'data' => null, 'error' => 'CARDAPI_URL / CARDAPI_ADMIN_KEY not configured'];
    }
    $res    = AcServiceClient::default()->send(crBuildHttpRequest($method, $path, $query, $body));
    $result = crFormatResponse($res);
    if (!$result['ok'] && $result['status'] !== 404) {
        error_log('[card-referential] ' . $method . ' ' . $path . ' failed: ' . $result['error']);
    }
    return $result;
}

function crGet(string $path, array $query = []): array {
    return crRequest('GET', $path, $query);
}

/**
 * Several GETs in parallel via AcServiceClient::sendMulti().
 * $requests: key => [path, query]. Returns key => result (same shape as crRequest).
 */
function crGetMany(array $requests): array {
    if (!crConfigured()) {
        return array_map(
            static fn() => ['ok' => false, 'status' => 0, 'data' => null, 'error' => 'CARDAPI_URL / CARDAPI_ADMIN_KEY not configured'],
            $requests
        );
    }
    if ($requests === []) {
        return [];
    }
    $actorHeaders = crReadActorHeadersFromSession();
    $httpReqs     = [];
    foreach ($requests as $key => [$path, $query]) {
        $httpReqs[$key] = crBuildHttpRequest('GET', $path, $query ?? [], null, $actorHeaders);
    }
    $responses = AcServiceClient::default()->sendMulti($httpReqs, null);
    $results   = [];
    foreach ($httpReqs as $key => $_) {
        $res = $responses[$key] ?? new AcHttpResponse(0, null, '', 'no response');
        $results[$key] = crFormatResponse($res);
    }
    return $results;
}
