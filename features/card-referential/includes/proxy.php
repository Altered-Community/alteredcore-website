<?php
/**
 * Server-side proxy helpers for the card-referential Angular admin SPA.
 *
 * Pure routing/auth-rule functions stay free of curl/session globals so they can be unit-tested
 * directly in tests/ProxyTest.php.
 */

require_once __DIR__ . '/client.php';

/**
 * Resolves a CardApi path + HTTP method into its authorization rule, or null when disallowed.
 *
 * @return array{section: string, write: bool, anyOfSections?: list<string>}|null
 */
function crProxyMatchRoute(string $method, string $path): ?array
{
    $method = strtoupper($method);
    if ($path === '' || $path[0] !== '/' || strpos($path, '..') !== false || strpos($path, "\0") !== false) {
        return null;
    }

    if ($method === 'GET') {
        $reads = [
            '#^/api/referentials$#'                               => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-history', 'cardref-releases']],
            '#^/api/artists$#'                                    => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-catalog', 'cardref-history']],
            '#^/api/families$#'                                   => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history']],
            '#^/api/families/\d+$#'                               => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history']],
            '#^/api/families/\d+/uniques$#'                       => ['section' => 'cardref-cards'],
            '#^/api/families/\d+/history$#'                       => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history']],
            '#^/api/cards/[A-Za-z0-9_-]+$#'                       => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases']],
            '#^/api/sets/[A-Za-z0-9]+/prints$#'                   => ['section' => 'cardref-cards'],
            '#^/api/admin/sets/[A-Za-z0-9]+/next-number$#'        => ['section' => 'cardref-cards'],
            '#^/api/admin/prints/stale$#'                         => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-releases']],
            '#^/api/admin/effect-fragments$#'                     => ['section' => 'cardref-effects', 'anyOfSections' => ['cardref-cards', 'cardref-effects']],
            '#^/api/admin/effect-fragments/-?\d+/usage$#'         => ['section' => 'cardref-effects', 'anyOfSections' => ['cardref-cards', 'cardref-effects']],
            '#^/api/admin/changes$#'                              => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-history']],
            '#^/api/admin/history$#'                              => ['section' => 'cardref-history', 'anyOfSections' => ['cardref-history', 'cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-releases']],
            '#^/api/admin/history/changes/\d+$#'                  => ['section' => 'cardref-history', 'anyOfSections' => ['cardref-history', 'cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-releases']],
            '#^/api/admin/history/batches/[0-9a-fA-F-]{36}$#'     => ['section' => 'cardref-history', 'anyOfSections' => ['cardref-history', 'cardref-cards', 'cardref-effects', 'cardref-catalog', 'cardref-releases']],
            '#^/api/admin/releases$#'                             => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases']],
            '#^/api/admin/releases/\d+$#'                         => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-history', 'cardref-releases']],
            '#^/api/admin/search-index$#'                         => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-index']],
            '#^/api/admin/search-index/\d+$#'                     => ['section' => 'cardref-cards', 'anyOfSections' => ['cardref-cards', 'cardref-index']],
        ];
        foreach ($reads as $pattern => $rule) {
            if (preg_match($pattern, $path) === 1) {
                return ['write' => false] + $rule;
            }
        }
        return null;
    }

    $writes = [
        ['POST',   '#^/api/admin/families$#',                             'cardref-cards'],
        ['PATCH',  '#^/api/admin/families/\d+$#',                         'cardref-cards'],
        ['POST',   '#^/api/admin/families/\d+/variants$#',                'cardref-cards'],
        ['PUT',    '#^/api/admin/families/\d+/variants/[A-Za-z0-9]+$#',   'cardref-cards'],
        ['POST',   '#^/api/admin/prints$#',                               'cardref-cards'],
        ['PATCH',  '#^/api/admin/prints/[A-Za-z0-9_-]+$#',                'cardref-cards'],
        ['PUT',    '#^/api/admin/prints/[A-Za-z0-9_-]+/effects$#',        'cardref-cards'],
        ['PATCH',  '#^/api/admin/effect-fragments/-?\d+$#',               'cardref-effects'],
        ['POST',   '#^/api/admin/organizations$#',                        'cardref-catalog'],
        ['PATCH',  '#^/api/admin/organizations/[A-Za-z0-9_]+$#',        'cardref-catalog'],
        ['POST',   '#^/api/admin/sets$#',                                 'cardref-catalog'],
        ['PATCH',  '#^/api/admin/sets/[A-Za-z0-9]+$#',                    'cardref-catalog'],
        ['POST',   '#^/api/admin/artists$#',                              'cardref-catalog'],
        ['PATCH',  '#^/api/admin/artists/\d+$#',                          'cardref-catalog'],
        ['POST',   '#^/api/admin/releases$#',                             'cardref-releases'],
        ['POST',   '#^/api/admin/search-index$#',                         'cardref-index'],
    ];
    foreach ($writes as [$m, $pattern, $section]) {
        if ($method === $m && preg_match($pattern, $path) === 1) {
            return ['section' => $section, 'write' => true];
        }
    }
    return null;
}

/**
 * True when a JSON write payload tries to set isPublic = true (requires adminCanPublish()).
 */
function crProxyRequestsPublish(array $payload): bool
{
    if (($payload['isPublic'] ?? null) === true) {
        return true;
    }
    if (is_array($payload['flags'] ?? null) && ($payload['flags']['isPublic'] ?? null) === true) {
        return true;
    }
    if (is_array($payload['initialPrint'] ?? null) && ($payload['initialPrint']['isPublic'] ?? null) === true) {
        return true;
    }
    return false;
}

/**
 * Pure permission evaluator for proxy write operations, mirroring includes/functions.php's
 * adminCanEdit()/adminCanPublish() (RAA-033 fail-closed on empty/unowned section) without
 * relying on global adminCurrentSection() state (which is empty on /api/ requests).
 *
 * @param array<string, mixed>|null $group
 */
function crProxyEvaluateWritePerm(?array $group, string $section, bool $publish = false): bool
{
    if ($group === null || empty($group['can_access_admin'])) {
        return false;
    }
    if ($section === '' || !in_array($section, (array) ($group['sections'] ?? []), true)) {
        return false;
    }
    return $publish ? !empty($group['can_publish']) : !empty($group['can_edit']);
}

/**
 * Checks whether the current admin session has edit or publish permission on $section.
 */
function crProxyHasWritePerm(string $section, bool $publish = false): bool
{
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) {
        return true;
    }
    return crProxyEvaluateWritePerm(adminGetUserGroup(), $section, $publish);
}

/**
 * Pure revert permission evaluator: the admin must be able to edit EVERY owning section of the
 * reverted change(s), plus publish on cardref-cards if the revert restores isPublic = true.
 * Returns null when allowed, or a structured error array when denied.
 *
 * @param array<string, mixed>|null $group
 * @param list<string>              $owningSections
 * @return array{code: string, detail: string}|null
 */
function crProxyEvaluateRevertPerms(?array $group, array $owningSections, bool $requiresPublishPerm): ?array
{
    if ($owningSections === []) {
        return ['code' => 'forbidden', 'detail' => 'No owning section resolved for revert target.'];
    }
    foreach ($owningSections as $sec) {
        if (!is_string($sec) || !crProxyEvaluateWritePerm($group, $sec, false)) {
            return ['code' => 'forbidden', 'detail' => 'Missing edit permission for section ' . (string) $sec];
        }
    }
    if ($requiresPublishPerm && !crProxyEvaluateWritePerm($group, 'cardref-cards', true)) {
        return ['code' => 'publish_forbidden', 'detail' => 'Restoring isPublic = true requires publish permission on cardref-cards.'];
    }
    return null;
}

/**
 * Checks revert permissions for the current admin session.
 *
 * @param list<string> $owningSections
 * @return array{code: string, detail: string}|null
 */
function crProxyCheckRevertPerms(array $owningSections, bool $requiresPublishPerm): ?array
{
    if (session_status() === PHP_SESSION_NONE) session_start();
    if (adminSessionIsValid() && !saIsPreviewingGroup()) {
        return null;
    }
    return crProxyEvaluateRevertPerms(adminGetUserGroup(), $owningSections, $requiresPublishPerm);
}

/**
 * Executes a JSON HTTP request to CardApi and returns status + raw/decoded payload without exiting.
 *
 * @return array{status: int, raw: string, data: array<string, mixed>|null, error: string}
 */
function crProxyCallJson(string $method, string $path, array $query = [], ?string $rawBody = null): array
{
    crProxyRequireConfigured();
    if (session_status() === PHP_SESSION_NONE) session_start();

    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        crActorHeaders($_SESSION)
    );
    $ch = curl_init();
    $options = [
        CURLOPT_URL            => crUrl($path, $query),
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 30,
    ];
    if ($rawBody !== null && $rawBody !== '') {
        $headers[] = 'Content-Type: application/json';
        $options[CURLOPT_POSTFIELDS] = $rawBody;
    }
    $options[CURLOPT_HTTPHEADER] = $headers;
    curl_setopt_array($ch, $options);

    $response = curl_exec($ch);
    $status   = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    unset($ch);

    $raw = is_string($response) ? $response : '';
    $decoded = $raw !== '' ? json_decode($raw, true) : null;
    return [
        'status' => $status,
        'raw'    => $raw,
        'data'   => is_array($decoded) ? $decoded : null,
        'error'  => $curlErr,
    ];
}

function crProxyJsonError(int $status, string $error, ?string $detail = null): never
{
    http_response_code($status);
    $body = ['error' => $error];
    if ($detail !== null && $detail !== '') {
        $body['detail'] = $detail;
    }
    echo json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function crProxyRequireAdminSession(): void
{
    if (!canViewAdminPanel()) {
        $loggedIn = function_exists('kcIsLoggedIn') && kcIsLoggedIn();
        crProxyJsonError($loggedIn ? 403 : 401, $loggedIn ? 'forbidden' : 'unauthenticated');
    }
}

function crProxyRequireSection(string $section): void
{
    if (!adminHasSection($section)) {
        crProxyJsonError(403, 'forbidden', 'Missing permission for section ' . $section);
    }
}

function crProxyRequireAnySection(array $sections): void
{
    foreach ($sections as $s) {
        if (adminHasSection($s)) return;
    }
    crProxyJsonError(403, 'forbidden', 'Missing section permission');
}

function crProxyRequireConfigured(): void
{
    if (!crConfigured()) {
        crProxyJsonError(503, 'cardapi_not_configured', 'CARDAPI_URL and CARDAPI_ADMIN_KEY are not configured.');
    }
}

/**
 * Forwards a raw JSON or empty-body HTTP request to CardApi and relays its status + JSON body.
 */
function crProxyForwardJson(string $method, string $path, array $query = [], ?string $rawBody = null): never
{
    crProxyRequireConfigured();
    if (session_status() === PHP_SESSION_NONE) session_start();

    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        crActorHeaders($_SESSION)
    );
    $ch = curl_init();
    $options = [
        CURLOPT_URL            => crUrl($path, $query),
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 30,
    ];
    if ($rawBody !== null && $rawBody !== '') {
        $headers[] = 'Content-Type: application/json';
        $options[CURLOPT_POSTFIELDS] = $rawBody;
    }
    $options[CURLOPT_HTTPHEADER] = $headers;
    curl_setopt_array($ch, $options);

    $response = curl_exec($ch);
    $status   = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    unset($ch);

    if ($status === 0) {
        crProxyJsonError(502, 'cardapi_unreachable', $curlErr !== '' ? $curlErr : 'Unable to reach CardApi.');
    }
    http_response_code($status);
    if ($status === 204 || $response === '' || $response === false) {
        exit;
    }
    echo $response;
    exit;
}

/**
 * Forwards a multipart/form-data POST request with uploaded files and scalar fields to CardApi.
 *
 * @param array<string, CURLFile|string> $postFields
 */
function crProxyForwardMultipart(string $path, array $postFields): never
{
    crProxyRequireConfigured();
    if (session_status() === PHP_SESSION_NONE) session_start();

    $headers = array_merge(
        ['Accept: application/json', 'X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
        crActorHeaders($_SESSION)
    );
    $ch = curl_init();
    curl_setopt_array($ch, [
        CURLOPT_URL            => crUrl($path),
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => $postFields,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT        => 60,
    ]);

    $response = curl_exec($ch);
    $status   = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlErr  = curl_error($ch);
    unset($ch);

    if ($status === 0) {
        crProxyJsonError(502, 'cardapi_unreachable', $curlErr !== '' ? $curlErr : 'Unable to reach CardApi.');
    }
    http_response_code($status);
    if ($response !== '' && $response !== false) {
        echo $response;
    }
    exit;
}
