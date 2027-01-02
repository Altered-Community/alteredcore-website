<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
require_once __DIR__ . '/_local-helpers.php';
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

$wantsJson = localAuthWantsJson();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    if ($wantsJson) {
        localAuthJson(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }
    http_response_code(405);
    exit;
}

$json = apiJsonBody();
$csrf = acScalarStr(
    ($json['csrf_token'] ?? null)
    ?? $_POST['csrf_token']
    ?? $_SERVER['HTTP_X_CSRF_TOKEN']
    ?? ''
);
if (!csrfValid($csrf)) {
    localAuthFail($wantsJson, 403, 'Invalid form token.', '/');
}

$secure = request_is_https();

// Signal logout to all installations on the same domain
setcookie('ac_global_logout', (string)time(), [
    'expires'  => time() + 30 * 86400,
    'path'     => '/',
    'secure'   => $secure,
    'httponly' => true,
    'samesite' => 'Lax',
]);

$userId = (int)($_SESSION['user_id'] ?? 0);
$rawRemember = is_string($_COOKIE['local_remember'] ?? null) ? $_COOKIE['local_remember'] : '';

// Destroy session: clear data, remove server-side file, expire browser cookie
session_unset();
$_params = session_get_cookie_params();
setcookie(session_name(), '', [
    'expires'  => time() - 3600,
    'path'     => $_params['path'],
    'domain'   => $_params['domain'] ?? '',
    'secure'   => $_params['secure'],
    'httponly' => $_params['httponly'],
    'samesite' => 'Lax',
]);
session_destroy();

// Expire the remember cookie in the browser (all possible paths)
$_rememberBasePath = (defined('BASE_URL') && BASE_URL !== '') ? '/' . trim(BASE_URL, '/') . '/' : '/';
foreach (array_unique(['/', $_rememberBasePath]) as $_p) {
    setcookie('local_remember', '', [
        'expires'  => time() - 3600,
        'path'     => $_p,
        'secure'   => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

// Null the remember token in DB so localRestoreSession() cannot re-login.
if ($userId > 0) {
    try {
        getDB()->prepare(q("UPDATE {users} SET local_remember_token = NULL, local_remember_expiry = NULL WHERE id = :id"))
               ->execute([':id' => $userId]);
    } catch (Throwable $e) {
    }
} elseif ($rawRemember !== '' && strlen($rawRemember) === 64 && ctype_xdigit($rawRemember)) {
    try {
        getDB()->prepare(q("UPDATE {users} SET local_remember_token = NULL, local_remember_expiry = NULL WHERE local_remember_token = :tok_hash"))
               ->execute([':tok_hash' => hash('sha256', $rawRemember)]);
    } catch (Throwable $e) {
    }
}

if ($wantsJson) {
    localAuthJson(200, ['ok' => true]);
}

header('Location: ' . BASE_URL . '/');
exit;
