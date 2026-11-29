<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
require_once __DIR__ . '/_local-helpers.php';
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

$wantsJson = localAuthWantsJson();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    if ($wantsJson) {
        localAuthJson(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
}

$json = apiJsonBody();
$in = $json !== [] ? $json : $_POST;

$csrf = (string)($in['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (!csrfValid($csrf)) {
    localAuthFail($wantsJson, 403, 'Invalid form token.', '/pages/login');
}

$identifier = trim((string)($in['identifier'] ?? ''));
$password   = (string)($in['password'] ?? '');
$remember   = !empty($in['remember_me']);

if ($identifier === '' || $password === '') {
    localAuthFail($wantsJson, 422, 'Please fill in all fields.', '/pages/login');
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
    unset($_SESSION['kc_return_url']);
    localAuthEstablishSession((int)$adminUser['id'], $identifier, '', [
        'admin_logged_in'    => true,
        'admin_logged_in_at' => time(),
        'admin_username'     => $identifier,
    ]);
    localAuthRespondSuccess($wantsJson, (int)$adminUser['id'], $identifier, null, $returnUrl, canViewAdminPanel());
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
    localAuthFail($wantsJson, 401, 'Incorrect credentials.', '/pages/login');
}

if (password_needs_rehash($user['local_password_hash'], PASSWORD_BCRYPT)) {
    $db->prepare(q("UPDATE {users} SET local_password_hash = :h WHERE id = :id"))
       ->execute([':h' => password_hash($password, PASSWORD_BCRYPT), ':id' => $user['id']]);
}

$returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
unset($_SESSION['kc_return_url']);
localAuthEstablishSession(
    (int)$user['id'],
    (string)($user['username'] ?? ''),
    (string)($user['email'] ?? '')
);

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

localAuthRespondSuccess(
    $wantsJson,
    (int)$user['id'],
    (string)($user['username'] ?? ''),
    $user['email'] ?? null,
    $returnUrl,
    canViewAdminPanel()
);
