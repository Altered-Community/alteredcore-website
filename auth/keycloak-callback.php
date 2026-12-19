<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/func.keycloak.php';
require_once dirname(__DIR__) . '/includes/service-client.php';
if (session_status() === PHP_SESSION_NONE) session_start();

// Silent sign-in (auth/keycloak-login?silent=1, prompt=none): on any failure, back to the page as a guest,
// never an error page.
$silent = !empty($_SESSION['kc_silent']);
unset($_SESSION['kc_silent']);
$backAsGuest = static function (): never {
    if (session_status() !== PHP_SESSION_ACTIVE && !headers_sent()) {
        session_start();
    }
    $url = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
    unset($_SESSION['kc_return_url'], $_SESSION['kc_state']);
    header('Location: ' . $url);
    exit;
};

if (!defined('KC_URL') || KC_URL === '') {
    if ($silent) $backAsGuest();
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
}

$kcCallbackFail = static function (string $code, string $logMessage = '') use ($silent, $backAsGuest): never {
    if ($logMessage !== '') {
        error_log('[keycloak-callback] ' . $logMessage);
    }
    if ($silent) $backAsGuest();
    header('Location: ' . BASE_URL . '/pages/login?kc_error=' . rawurlencode(kcNormalizeCallbackError($code)));
    exit;
};

// Validate anti-CSRF state in constant time
$rawState = $_GET['state'] ?? null;
$expectedState = $_SESSION['kc_state'] ?? null;
if (!is_string($rawState) || $rawState === '' || !is_string($expectedState) || $expectedState === '' || !hash_equals($expectedState, $rawState)) {
    unset($_SESSION['kc_state']);
    $kcCallbackFail('invalid_state', 'Invalid or missing OAuth state parameter.');
}
unset($_SESSION['kc_state']);

// Error returned by KC (login_required, interaction_required… in silent mode) — strict allowlisted code otherwise
if (!empty($_GET['error'])) {
    $kcCallbackFail(is_string($_GET['error']) ? $_GET['error'] : 'auth_failed');
}

$code = is_string($_GET['code'] ?? null) ? $_GET['code'] : '';
if ($code === '') {
    if ($silent) $backAsGuest();
    header('Location: ' . BASE_URL . '/pages/login');
    exit;
}

$redirectUri = acCanonicalOrigin() . BASE_URL . '/auth/keycloak-callback.php';

// Release the PHP session lock before blocking Keycloak token/userinfo HTTP calls.
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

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
    $detail = $tokenRes->curlError !== '' ? $tokenRes->curlError : ('empty response, HTTP ' . $tokenRes->status);
    $kcCallbackFail('token_exchange_failed', 'Token exchange failed: ' . $detail);
}
$tokens = json_decode($tokenRes->body, true);

if (!is_array($tokens) || empty($tokens['access_token'])) {
    $err = is_array($tokens) ? (string)($tokens['error'] ?? 'no_access_token') : 'invalid_json';
    $kcCallbackFail('token_exchange_failed', 'Missing access token from Keycloak: ' . $err);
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

if (!is_array($userInfo) || empty($userInfo['sub'])) {
    $kcCallbackFail('userinfo_failed', 'Could not retrieve user info from Keycloak (HTTP ' . $userRes->status . ').');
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
    $kcCallbackFail('auth_failed', 'User record could not be found after upsert.');
}

// Re-open session before clearing and regenerating it after Keycloak HTTP calls.
if (session_status() !== PHP_SESSION_ACTIVE) {
    session_start();
}

// Read values to carry over BEFORE clearing and regenerating the session
$returnUrl = safeReturnUrl($_SESSION['kc_return_url'] ?? null, BASE_URL);
unset($_SESSION['kc_return_url']);

clearAuthSession();
session_regenerate_id(true);

// Persist tokens (encrypted refresh → DB, access → session) and remember cookie after session reset
kc_save_tokens($localUserId, $tokens);
kc_set_remember_cookie($localUserId);

$globalLogoutAt = is_scalar($_COOKIE['ac_global_logout'] ?? null) ? (int)$_COOKIE['ac_global_logout'] : 0;
$_SESSION['kc_logged_in']    = true;
$_SESSION['kc_logged_in_at'] = max(time(), $globalLogoutAt + 1);
$_SESSION['user_id']         = $localUserId;
$_SESSION['kc_sub']          = $sub;
$_SESSION['kc_email']        = $email;
$_SESSION['kc_username']     = $username;
$_SESSION['kc_id_token']     = $tokens['id_token'] ?? '';

syncSessionLangForUser($localUserId, $db);

header('Location: ' . $returnUrl);
exit;
