<?php
/**
 * Shared JSON/HTML response and session helpers for `auth/local-{login,register,logout}.php`.
 */
if (PHP_SAPI !== 'cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '') === __FILE__) {
    http_response_code(403);
    exit;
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
    if (function_exists('syncSessionLangForUser')) {
        syncSessionLangForUser($userId);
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
 * Matches `$ip` against exact IP or CIDR entries (standalone fallback when `functions.php` isn't loaded).
 *
 * @param array<int, string> $allowlist
 */
function localAuthIpInList(string $ip, array $allowlist): bool
{
    if (function_exists('acIpMatchesAllowlist')) {
        return acIpMatchesAllowlist($ip, $allowlist);
    }
    $ipBin = @inet_pton(trim($ip));
    if ($ipBin === false) {
        return false;
    }
    $ipLen = strlen($ipBin);
    foreach ($allowlist as $entry) {
        $entry = trim($entry);
        if ($entry === '') {
            continue;
        }
        if (strpos($entry, '/') === false) {
            $entryBin = @inet_pton($entry);
            if ($entryBin !== false && $entryBin === $ipBin) {
                return true;
            }
            continue;
        }
        [$net, $bitsStr] = explode('/', $entry, 2);
        if (!ctype_digit($bitsStr)) {
            continue;
        }
        $netBin = @inet_pton(trim($net));
        if ($netBin === false || strlen($netBin) !== $ipLen) {
            continue;
        }
        $bits = (int)$bitsStr;
        if ($bits < 0 || $bits > $ipLen * 8) {
            continue;
        }
        $fullBytes = intdiv($bits, 8);
        $remBits = $bits % 8;
        if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($netBin, 0, $fullBytes)) {
            continue;
        }
        if ($remBits > 0) {
            $mask = (0xFF << (8 - $remBits)) & 0xFF;
            if ((ord($ipBin[$fullBytes]) & $mask) !== (ord($netBin[$fullBytes]) & $mask)) {
                continue;
            }
        }
        return true;
    }
    return false;
}

/**
 * Returns the configured `TRUSTED_PROXIES` allowlist (or `[]` when unset/empty).
 *
 * @return array<int, string>
 */
function localAuthTrustedProxies(): array
{
    if (function_exists('acTrustedProxies')) {
        return acTrustedProxies();
    }
    if (!defined('TRUSTED_PROXIES')) {
        return [];
    }
    $raw = is_array(TRUSTED_PROXIES) ? TRUSTED_PROXIES : explode(',', (string)TRUSTED_PROXIES);
    $out = [];
    foreach ($raw as $entry) {
        $trimmed = trim((string)$entry);
        if ($trimmed !== '') {
            $out[] = $trimmed;
        }
    }
    return $out;
}

/**
 * Returns a SHA-256 hex digest of the client IP for privacy-preserving rate limiting,
 * or `''` when unavailable. Honors `X-Forwarded-For` ONLY when `TRUSTED_PROXIES` is
 * defined/non-empty and `REMOTE_ADDR` matches that allowlist.
 */
function localAuthClientIpHash(?string $remoteAddr = null, ?string $forwardedFor = null): string
{
    $ip = trim($remoteAddr ?? (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : ''));
    if ($ip === '') {
        return '';
    }
    $trusted = localAuthTrustedProxies();
    if ($trusted !== [] && localAuthIpInList($ip, $trusted)) {
        $xff = $forwardedFor ?? (is_string($_SERVER['HTTP_X_FORWARDED_FOR'] ?? null) ? $_SERVER['HTTP_X_FORWARDED_FOR'] : '');
        if ($xff !== '') {
            $hops = array_reverse(array_map('trim', explode(',', $xff)));
            foreach ($hops as $hop) {
                if (filter_var($hop, FILTER_VALIDATE_IP) === false) {
                    continue;
                }
                if (!localAuthIpInList($hop, $trusted)) {
                    $ip = $hop;
                    break;
                }
            }
        }
    }
    return hash('sha256', $ip);
}

/**
 * Derives a CHAR(64) SHA-256 bucket key scoped to `(ip_hash, normalized_identifier)`.
 */
function localAuthIdentifierThrottleKey(string $ipHash, string $identifier): string
{
    $norm = strtolower(trim($identifier));
    if ($ipHash === '' || $norm === '') {
        return '';
    }
    return hash('sha256', 'id:' . $ipHash . ':' . $norm);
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
        // Probabilistically prune expired rows (~1% of writes, bounded to 200) on real PDO connections.
        if ($db instanceof PDO && random_int(1, 100) === 1) {
            $prune = $db->prepare(q(
                'DELETE FROM {login_rate_limit} WHERE window_start <= :cutoff LIMIT 200'
            ));
            $prune->execute([':cutoff' => $cutoff]);
        }
    } catch (Throwable $e) {
        // Optional table before migration_019 or in unit-test stubs; session throttle remains active.
    }
}
