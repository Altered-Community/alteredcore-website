<?php
/**
 * Shared JSON/HTML response and session helpers for `auth/local-{login,register,logout}.php`.
 */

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
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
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
