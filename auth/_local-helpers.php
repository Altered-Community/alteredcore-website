<?php
/**
 * Shared JSON/HTML response and session helpers for `auth/local-{login,register,logout}.php`.
 */

require_once dirname(__DIR__) . '/includes/api.php';

// Transitional fallbacks in PR 1 before PR 2 adds these helpers to includes/functions.php.
if (!function_exists('acScalarStr')) {
    function acScalarStr($value, string $default = ''): string
    {
        return is_string($value) ? $value : (is_int($value) || is_float($value) ? (string)$value : $default);
    }
}
if (!function_exists('canViewAdminPanelEffective')) {
    function canViewAdminPanelEffective(): bool
    {
        return function_exists('canViewAdminPanel') && canViewAdminPanel();
    }
}

function localAuthWantsJson(): bool
{
    return stripos((string)($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false
        || stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== false
        || ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') === 'fetch';
}

/**
 * @param array<string, mixed> $payload
 */
function localAuthJson(int $status, array $payload): void
{
    header('Cache-Control: private, no-store');
    header('X-Content-Type-Options: nosniff');
    header('Content-Type: application/json; charset=UTF-8');
    if ($status !== 200) {
        http_response_code($status);
    }
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}';
    exit;
}

/**
 * @param array<string, mixed> $extraJson
 */
function localAuthFail(bool $wantsJson, int $status, string $msg, string $redirectPath, array $extraJson = []): void
{
    if ($wantsJson) {
        localAuthJson($status, array_merge(['ok' => false, 'error' => $msg], $extraJson));
    }
    flash($msg, 'danger');
    header('Location: ' . BASE_URL . $redirectPath);
    exit;
}

/**
 * @param array<string, mixed> $extraSession
 */
function localAuthEstablishSession(int $userId, string $username, string $email = '', array $extraSession = []): void
{
    clearAuthSession();
    session_regenerate_id(true);
    $globalLogoutAt = is_scalar($_COOKIE['ac_global_logout'] ?? null) ? (int)$_COOKIE['ac_global_logout'] : 0;
    $_SESSION['local_logged_in']    = true;
    $_SESSION['local_logged_in_at'] = max(time(), $globalLogoutAt + 1);
    $_SESSION['user_id']            = $userId;
    foreach ($extraSession as $k => $v) {
        $_SESSION[$k] = $v;
    }
    $_SESSION['local_username'] = $username;
    if ($email !== '' || !array_key_exists('admin_logged_in', $extraSession)) {
        $_SESSION['local_email'] = $email;
    }
}

function localAuthRespondSuccess(
    bool $wantsJson,
    int $userId,
    string $username,
    ?string $email,
    string $returnUrl,
    bool $isAdmin = false
): void {
    if ($wantsJson) {
        localAuthJson(200, [
            'ok'        => true,
            'returnUrl' => $returnUrl,
            'csrf'      => csrfToken(),
            'user'      => [
                'id'       => $userId,
                'username' => $username,
                'email'    => ($email !== null && $email !== '') ? $email : null,
                'sub'      => null,
                'isAdmin'  => $isAdmin,
            ],
        ]);
    }
    header('Location: ' . $returnUrl);
    exit;
}

/**
 * Returns a SHA-256 hex digest of the direct client IP (`REMOTE_ADDR`) for
 * privacy-preserving rate limiting, or `''` when unavailable.
 * Intentionally ignores spoofable `X-Forwarded-For` headers.
 */
function localAuthClientIpHash(?string $remoteAddr = null): string
{
    $ip = $remoteAddr ?? (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '');
    $ip = trim($ip);
    if ($ip === '') {
        return '';
    }
    return hash('sha256', $ip);
}

/**
 * Checks IP-scoped failed login attempts in `{login_rate_limit}`.
 * Returns remaining `Retry-After` seconds (`> 0`) when blocked, or `0` when allowed.
 * Gracefully falls back to `0` (relying on session-scoped throttling) if the DB table
 * is unavailable (e.g. before `migration_019` runs or inside minimal unit-test stubs).
 */
function localAuthIpThrottleCheck(?object $db, string $ipHash, int $now, int $window = 300, int $max = 20): int
{
    if ($db === null || $ipHash === '' || !method_exists($db, 'prepare')) {
        return 0;
    }
    try {
        $stmt = $db->prepare(q(
            'SELECT attempts, window_start FROM {login_rate_limit} WHERE ip_hash = :ip LIMIT 1'
        ));
        $stmt->execute([':ip' => $ipHash]);
        $row = $stmt->fetch();
        if (!is_array($row)) {
            return 0;
        }
        $attempts    = (int)($row['attempts'] ?? 0);
        $windowStart = (int)($row['window_start'] ?? 0);
        if (($now - $windowStart) >= $window) {
            return 0;
        }
        if ($attempts >= $max) {
            return max(1, $window - ($now - $windowStart));
        }
    } catch (Throwable $e) {
        return 0;
    }
    return 0;
}

/**
 * Atomically records one failed login attempt for `$ipHash` in `{login_rate_limit}`.
 * Silently no-ops if the table is unavailable (graceful fallback to session throttle).
 */
function localAuthIpThrottleRecord(?object $db, string $ipHash, int $now, int $window = 300): void
{
    if ($db === null || $ipHash === '' || !method_exists($db, 'prepare')) {
        return;
    }
    try {
        $cutoff = $now - $window;
        $stmt = $db->prepare(q(
            'INSERT INTO {login_rate_limit} (ip_hash, attempts, window_start)
             VALUES (:ip, 1, :now_ins)
             ON DUPLICATE KEY UPDATE
               attempts     = IF(window_start <= :cutoff_att, 1, attempts + 1),
               window_start = IF(window_start <= :cutoff_win, :now_upd, window_start)'
        ));
        $stmt->execute([
            ':ip'         => $ipHash,
            ':now_ins'    => $now,
            ':cutoff_att' => $cutoff,
            ':cutoff_win' => $cutoff,
            ':now_upd'    => $now,
        ]);
    } catch (Throwable $e) {
        // Optional table before migration_019 or in unit-test stubs; session throttle remains active.
    }
}
