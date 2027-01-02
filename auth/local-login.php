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
        header('Allow: POST');
        localAuthJson(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
}

$json = apiJsonBody();
$in = $json !== [] ? $json : $_POST;

$csrf = acScalarStr($in['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (!csrfValid($csrf)) {
    localAuthFail($wantsJson, 403, 'Invalid form token.', '/pages/login');
}

// Lightweight brute-force throttle: session-scoped (10 / 5 min) + IP (60 / 5 min) + IP+identifier (20 / 5 min).
$now = time();
$failWindow = 300;
$failMax = 10;
$ipFailMax = 60;
$idFailMax = 20;
$ipHash = localAuthClientIpHash();
$recentFails = array_values(array_filter(
    is_array($_SESSION['_ac_login_fails'] ?? null) ? $_SESSION['_ac_login_fails'] : [],
    static fn($ts): bool => is_int($ts) && ($now - $ts) < $failWindow
));
$_SESSION['_ac_login_fails'] = $recentFails;
if (count($recentFails) >= $failMax) {
    $retryAfter = max(1, $failWindow - ($now - $recentFails[0]));
    header('Retry-After: ' . $retryAfter);
    localAuthFail($wantsJson, 429, 'Too many login attempts. Please try again shortly.', '/pages/login');
}

$identifier = trim(acScalarStr($in['identifier'] ?? ''));
$password   = acScalarStr($in['password'] ?? '');
$remember   = !empty($in['remember_me']);

if ($identifier === '' || $password === '') {
    localAuthFail($wantsJson, 422, 'Please fill in all fields.', '/pages/login');
}

$db = getDB();
$idThrottleKey = localAuthIdentifierThrottleKey($ipHash, $identifier);
$ipRetryAfter = max(
    localAuthIpThrottleCheck($db, $ipHash, $now, $failWindow, $ipFailMax),
    localAuthIpThrottleCheck($db, $idThrottleKey, $now, $failWindow, $idFailMax)
);
if ($ipRetryAfter > 0) {
    header('Retry-After: ' . $ipRetryAfter);
    localAuthFail($wantsJson, 429, 'Too many login attempts. Please try again shortly.', '/pages/login');
}

$recordLoginFail = static function () use ($db, $ipHash, $idThrottleKey, $now, $failWindow): void {
    $_SESSION['_ac_login_fails'][] = $now;
    localAuthIpThrottleRecord($db, $ipHash, $now, $failWindow);
    localAuthIpThrottleRecord($db, $idThrottleKey, $now, $failWindow);
};

if (strlen($identifier) > 254 || strlen($password) > 256) {
    $recordLoginFail();
    localAuthFail($wantsJson, 401, 'Incorrect credentials.', '/pages/login');
}

// Check super admin account first (admin_username + admin_password_hash, must still have is_admin = 1)
$stmt = $db->prepare(q(
    "SELECT id, admin_password_hash FROM {users}
     WHERE admin_username = :id AND is_admin = 1 AND admin_password_hash IS NOT NULL
     LIMIT 1"
));
$stmt->execute([':id' => $identifier]);
$adminUser = $stmt->fetch();

if ($adminUser && password_verify($password, $adminUser['admin_password_hash'])) {
    $currentAdminHash = (string)$adminUser['admin_password_hash'];
    if (password_needs_rehash($currentAdminHash, PASSWORD_BCRYPT)) {
        $currentAdminHash = password_hash($password, PASSWORD_BCRYPT);
        $db->prepare(q("UPDATE {users} SET admin_password_hash = :h WHERE id = :id"))
           ->execute([':h' => $currentAdminHash, ':id' => $adminUser['id']]);
    }
    $returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
    unset($_SESSION['kc_return_url'], $_SESSION['_ac_login_fails']);
    $globalLogoutAt = is_scalar($_COOKIE['ac_global_logout'] ?? null) ? (int)$_COOKIE['ac_global_logout'] : 0;
    localAuthEstablishSession((int)$adminUser['id'], $identifier, '', [
        'admin_logged_in'    => true,
        'admin_logged_in_at' => max(time(), $globalLogoutAt + 1),
        'admin_username'     => $identifier,
        'admin_pw_fp'        => substr(hash('sha256', $currentAdminHash), 0, 16),
    ]);
    localAuthRespondSuccess($wantsJson, (int)$adminUser['id'], $identifier, null, $returnUrl, canViewAdminPanel());
}

// In Keycloak mode, only break-glass super-admin accounts (`admin_username`) may sign in here.
if (defined('KC_URL') && KC_URL !== '') {
    $recordLoginFail();
    localAuthFail($wantsJson, 401, 'Incorrect credentials.', '/pages/login');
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
    $recordLoginFail();
    localAuthFail($wantsJson, 401, 'Incorrect credentials.', '/pages/login');
}

if (password_needs_rehash($user['local_password_hash'], PASSWORD_BCRYPT)) {
    $db->prepare(q("UPDATE {users} SET local_password_hash = :h WHERE id = :id"))
       ->execute([':h' => password_hash($password, PASSWORD_BCRYPT), ':id' => $user['id']]);
}

$returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
unset($_SESSION['kc_return_url'], $_SESSION['_ac_login_fails']);
localAuthEstablishSession(
    (int)$user['id'],
    (string)($user['username'] ?? ''),
    (string)($user['email'] ?? '')
);

if ($remember) {
    $token  = bin2hex(random_bytes(32));
    $globalLogoutAt = is_scalar($_COOKIE['ac_global_logout'] ?? null) ? (int)$_COOKIE['ac_global_logout'] : 0;
    $expiry = max(time(), $globalLogoutAt + 1) + SESSION_LIFETIME_DAYS * 86400;
    $db->prepare(q("UPDATE {users} SET local_remember_token = :tok, local_remember_expiry = :exp WHERE id = :id"))
       ->execute([':tok' => hash('sha256', $token), ':exp' => $expiry, ':id' => $user['id']]);
    $secure = request_is_https();
    $cookiePath = class_exists('AuthSessionManager')
        ? AuthSessionManager::default()->rememberCookiePath()
        : '/';
    setcookie('local_remember', $token, [
        'expires'  => $expiry,
        'path'     => $cookiePath,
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
