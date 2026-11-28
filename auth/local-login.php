<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

$wantsJson = stripos((string)($_SERVER['HTTP_ACCEPT'] ?? ''), 'application/json') !== false
    || stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== false
    || ($_SERVER['HTTP_X_REQUESTED_WITH'] ?? '') === 'fetch';

$respondError = static function (int $status, string $msg) use ($wantsJson): void {
    if ($wantsJson) {
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code($status);
        echo json_encode(['ok' => false, 'error' => $msg], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
    }
    flash($msg, 'danger');
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
};

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    if ($wantsJson) {
        $respondError(405, 'Method not allowed.');
    }
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
}

$in = $_POST;
if (stripos((string)($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== false) {
    $raw = json_decode((string)file_get_contents('php://input'), true);
    if (is_array($raw)) {
        $in = $raw;
    }
}

$csrf = (string)($in['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (!csrfValid($csrf)) {
    $respondError(403, 'Invalid form token.');
}

$identifier = trim((string)($in['identifier'] ?? ''));
$password   = (string)($in['password'] ?? '');
$remember   = !empty($in['remember_me']);

if ($identifier === '' || $password === '') {
    $respondError(422, 'Please fill in all fields.');
}

$db = getDB();

// Check super admin account first (admin_username + admin_password_hash)
$stmt = $db->prepare(q(
    "SELECT id, admin_password_hash FROM {users}
     WHERE admin_username = :id AND admin_password_hash IS NOT NULL
     LIMIT 1"
));
$stmt->execute([':id' => $identifier]);
$adminUser = $stmt->fetch();

if ($adminUser && password_verify($password, $adminUser['admin_password_hash'])) {
    if (password_needs_rehash($adminUser['admin_password_hash'], PASSWORD_BCRYPT)) {
        $db->prepare(q("UPDATE {users} SET admin_password_hash = :h WHERE id = :id"))
           ->execute([':h' => password_hash($password, PASSWORD_BCRYPT), ':id' => $adminUser['id']]);
    }
    $returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
    clearAuthSession();
    session_regenerate_id(true);
    $_SESSION['admin_logged_in']    = true;
    $_SESSION['admin_logged_in_at'] = time();
    $_SESSION['admin_username']     = $identifier;
    $_SESSION['local_logged_in']    = true;
    $_SESSION['local_logged_in_at'] = time();
    $_SESSION['user_id']            = (int)$adminUser['id'];
    if ($wantsJson) {
        header('Content-Type: application/json; charset=UTF-8');
        echo json_encode([
            'ok'        => true,
            'returnUrl' => $returnUrl,
            'csrf'      => csrfToken(),
            'user'      => [
                'id'       => (int)$adminUser['id'],
                'username' => $identifier,
                'email'    => null,
                'sub'      => null,
                'isAdmin'  => canViewAdminPanel(),
            ],
        ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
    }
    header('Location: ' . $returnUrl);
    exit;
}

// Check regular local account (email or username + local_password_hash)
$stmt = $db->prepare(q(
    "SELECT id, email, username, local_password_hash
     FROM {users}
     WHERE (email = :id1 OR username = :id2) AND local_password_hash IS NOT NULL
     LIMIT 1"
));
$stmt->execute([':id1' => $identifier, ':id2' => $identifier]);
$user = $stmt->fetch();

if (!$user || !password_verify($password, $user['local_password_hash'])) {
    $respondError(401, 'Incorrect credentials.');
}

if (password_needs_rehash($user['local_password_hash'], PASSWORD_BCRYPT)) {
    $db->prepare(q("UPDATE {users} SET local_password_hash = :h WHERE id = :id"))
       ->execute([':h' => password_hash($password, PASSWORD_BCRYPT), ':id' => $user['id']]);
}

if ($remember) {
    $token  = bin2hex(random_bytes(32));
    $expiry = time() + SESSION_LIFETIME_DAYS * 86400;
    $db->prepare(q("UPDATE {users} SET local_remember_token = :tok, local_remember_expiry = :exp WHERE id = :id"))
       ->execute([':tok' => $token, ':exp' => $expiry, ':id' => $user['id']]);
    $secure = request_is_https();
    setcookie('local_remember', $token, [
        'expires'  => $expiry,
        'path'     => '/',
        'secure'   => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

$returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
clearAuthSession();
session_regenerate_id(true);

$_SESSION['local_logged_in']    = true;
$_SESSION['local_logged_in_at'] = time();
$_SESSION['user_id']            = (int)$user['id'];
$_SESSION['local_email']        = $user['email']    ?? '';
$_SESSION['local_username']     = $user['username'] ?? '';

if ($wantsJson) {
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode([
        'ok'        => true,
        'returnUrl' => $returnUrl,
        'csrf'      => csrfToken(),
        'user'      => [
            'id'       => (int)$user['id'],
            'username' => (string)($user['username'] ?? ''),
            'email'    => ($user['email'] ?? '') !== '' ? (string)$user['email'] : null,
            'sub'      => null,
            'isAdmin'  => canViewAdminPanel(),
        ],
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

header('Location: ' . $returnUrl);
exit;
