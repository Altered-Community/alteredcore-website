<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/func.keycloak.php';
require_once dirname(__DIR__) . '/includes/service-client.php';
if (session_status() === PHP_SESSION_NONE) session_start();

// Validate anti-CSRF state
if (empty($_GET['state']) || !isset($_SESSION['kc_state']) || $_GET['state'] !== $_SESSION['kc_state']) {
    die('Invalid state parameter.');
}
unset($_SESSION['kc_state']);

// Error returned by KC — redirect with a strict allowlisted error code (never reflect raw description text)
if (!empty($_GET['error'])) {
    $errCode = kcNormalizeCallbackError(is_string($_GET['error']) ? $_GET['error'] : null);
    header('Location: ' . BASE_URL . '/pages/login?kc_error=' . rawurlencode($errCode));
    exit;
}

$code = $_GET['code'] ?? '';
if (!$code) {
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
}

$redirectUri = request_scheme() . '://' . $_SERVER['HTTP_HOST'] . BASE_URL . '/auth/keycloak-callback.php';

// Exchange authorisation code for tokens
$tokenRes = acServiceRequest(new AcHttpRequest(
    'POST',
    KC_URL . '/realms/' . KC_REALM . '/protocol/openid-connect/token',
    ['Content-Type: application/x-www-form-urlencoded'],
    http_build_query([
        'grant_type'    => 'authorization_code',
        'code'          => $code,
        'redirect_uri'  => $redirectUri,
        'client_id'     => KC_CLIENT_ID,
        'client_secret' => KC_CLIENT_SECRET,
    ]),
    10,
    5,
    false,
    null,
    null,
    false,
    false
));

if ($tokenRes->curlError !== '' || $tokenRes->body === null || $tokenRes->body === '') {
    die('Token exchange failed: ' . htmlspecialchars($tokenRes->curlError));
}
$tokens = json_decode($tokenRes->body, true);

if (empty($tokens['access_token'])) {
    $err = $tokens['error_description'] ?? $tokens['error'] ?? 'No access token';
    die(htmlspecialchars($err));
}

// Fetch user identity from KC
$userRes = acServiceRequest(new AcHttpRequest(
    'GET',
    KC_URL . '/realms/' . KC_REALM . '/protocol/openid-connect/userinfo',
    [],
    null,
    10,
    5,
    false,
    null,
    (string)$tokens['access_token'],
    false,
    false
));
$userInfo = $userRes->body !== null ? json_decode($userRes->body, true) : null;

if (empty($userInfo['sub'])) {
    die('Could not retrieve user info from Keycloak.');
}

$sub      = $userInfo['sub'];
$email    = $userInfo['email'] ?? '';
$username = $userInfo['pseudo']
         ?? $userInfo['preferred_username']
         ?? $userInfo['name']
         ?? explode('@', $email ?: 'user@x')[0];

// Upsert local user record
$db = getDB();
if (STORE_KC_USER_DATA) {
    $db->prepare(q(
        "INSERT INTO {users} (kc_sub, email, username)
         VALUES (:sub, :email, :username)
         ON DUPLICATE KEY UPDATE email = VALUES(email), username = VALUES(username)"
    ))->execute([':sub' => $sub, ':email' => $email, ':username' => $username]);
} else {
    $db->prepare(q(
        "INSERT IGNORE INTO {users} (kc_sub) VALUES (:sub)"
    ))->execute([':sub' => $sub]);
}

// Fetch the local user ID by kc_sub — never rely on lastInsertId() after an upsert
$stmt = $db->prepare(q("SELECT id FROM {users} WHERE kc_sub = :sub LIMIT 1"));
$stmt->execute([':sub' => $sub]);
$localUserId = (int)$stmt->fetchColumn();
if (!$localUserId) {
    die('User record could not be found after upsert.');
}

// Read values to carry over BEFORE clearing and regenerating the session
$returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
unset($_SESSION['kc_return_url']);

clearAuthSession();
session_regenerate_id(true);

// Persist tokens (encrypted refresh → DB, access → session) and remember cookie after session reset
kc_save_tokens($localUserId, $tokens);
kc_set_remember_cookie($localUserId);

$_SESSION['kc_logged_in']    = true;
$_SESSION['kc_logged_in_at'] = time();
$_SESSION['user_id']         = $localUserId;
$_SESSION['kc_sub']          = $sub;
$_SESSION['kc_email']        = $email;
$_SESSION['kc_username']     = $username;
$_SESSION['kc_id_token']     = $tokens['id_token'] ?? '';

header('Location: ' . $returnUrl);
exit;
