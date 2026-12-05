<?php
// Server-side client of CardApi (the card referential, https://cardapi.altered.re). Every admin call sends
// X-Api-Key (CARDAPI_ADMIN_KEY, never exposed to the browser) and names the acting admin: X-Actor-Id (their
// Keycloak user id, stored with every change) and X-Actor (their pseudo, shown in the history).
// CardApi runs in production only: without CARDAPI_URL the admin pages say so and do nothing.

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
    if (session_status() === PHP_SESSION_NONE) session_start();
    $headers = crActorHeaders($_SESSION);
    if (session_status() === PHP_SESSION_ACTIVE && !headers_sent()) {
        session_write_close();
    }
    return $headers;
}

function crCurlHandle(string $method, string $path, array $query = [], mixed $body = null, ?array $actorHeaders = null) {
    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        $actorHeaders ?? crReadActorHeadersFromSession()
    );
    $ch = curl_init();
    $options = [
        CURLOPT_URL            => crUrl($path, $query),
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 3,
        CURLOPT_TIMEOUT        => 20,
    ];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        $options[CURLOPT_POSTFIELDS] = json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    $options[CURLOPT_HTTPHEADER] = $headers;
    curl_setopt_array($ch, $options);
    return $ch;
}

/** @return array{ok: bool, status: int, data: mixed, error: ?string} */
function crResult($ch, $response): array {
    $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $data   = is_string($response) && $response !== '' ? json_decode($response, true) : null;
    $ok     = $status >= 200 && $status < 300;
    return ['ok' => $ok, 'status' => $status, 'data' => $data, 'error' => $ok ? null : crProblem($status, $data, curl_error($ch))];
}

/** @return array{ok: bool, status: int, data: mixed, error: ?string} */
function crRequest(string $method, string $path, array $query = [], mixed $body = null): array {
    if (!crConfigured()) return ['ok' => false, 'status' => 0, 'data' => null, 'error' => 'CARDAPI_URL / CARDAPI_ADMIN_KEY not configured'];
    $ch = crCurlHandle($method, $path, $query, $body);
    $result = crResult($ch, curl_exec($ch));
    curl_close($ch);
    if (!$result['ok'] && $result['status'] !== 404) {
        error_log('[card-referential] ' . $method . ' ' . $path . ' failed: ' . $result['error']);
    }
    return $result;
}

function crGet(string $path, array $query = []): array {
    return crRequest('GET', $path, $query);
}

/**
 * Several GETs in parallel. $requests: key => [path, query]. Returns key => result (same shape as crRequest).
 */
function crGetMany(array $requests): array {
    if (!crConfigured()) {
        return array_map(static fn() => ['ok' => false, 'status' => 0, 'data' => null, 'error' => 'CARDAPI_URL / CARDAPI_ADMIN_KEY not configured'], $requests);
    }
    $actorHeaders = crReadActorHeadersFromSession();
    $multi        = curl_multi_init();
    $handles      = [];
    foreach ($requests as $key => [$path, $query]) {
        $handles[$key] = crCurlHandle('GET', $path, $query ?? [], null, $actorHeaders);
        curl_multi_add_handle($multi, $handles[$key]);
    }
    do {
        $status = curl_multi_exec($multi, $running);
        if ($running) curl_multi_select($multi, 1.0);
    } while ($running && $status === CURLM_OK);

    $results = [];
    foreach ($handles as $key => $ch) {
        $results[$key] = crResult($ch, curl_multi_getcontent($ch));
        curl_multi_remove_handle($multi, $ch);
        curl_close($ch);
    }
    curl_multi_close($multi);
    return $results;
}
