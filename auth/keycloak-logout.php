<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/db.php';
require_once dirname(__DIR__) . '/includes/functions.php';
require_once dirname(__DIR__) . '/includes/func.keycloak.php';
require_once __DIR__ . '/_local-helpers.php';
if (session_status() === PHP_SESSION_NONE) session_start();

$wantsJson = localAuthWantsJson();
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    header('Allow: POST');
    if ($wantsJson) {
        localAuthJson(405, ['ok' => false, 'error' => 'Method not allowed.']);
    }
    http_response_code(405);
    exit;
}

if (!defined('KC_URL') || KC_URL === '') {
    localAuthFail($wantsJson, 404, 'Keycloak authentication is not enabled.', '/');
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

// Signal logout to all installations on the same domain
$secure = request_is_https();
setcookie('ac_global_logout', (string)time(), [
    'expires'  => time() + 30 * 86400,
    'path'     => '/',
    'secure'   => $secure,
    'httponly' => true,
    'samesite' => 'Lax',
]);

$idToken = $_SESSION['kc_id_token'] ?? '';
$userId  = (int)($_SESSION['user_id'] ?? 0);
$recoveredRtf = null;

// If the PHP session was GC'd, recover userId from an authenticated v2 remember cookie
// so the DB refresh token can still be nulled below (only if its fingerprint still matches).
if ($userId === 0 && !empty($_COOKIE['kc_remember']) && is_string($_COOKIE['kc_remember'])) {
    $decoded = kc_decrypt($_COOKIE['kc_remember'], false);
    if ($decoded) {
        $cookieData = json_decode($decoded, true);
        if (!empty($cookieData['uid']) && is_string($cookieData['rtf'] ?? null) && $cookieData['rtf'] !== '') {
            $userId = (int)$cookieData['uid'];
            $recoveredRtf = $cookieData['rtf'];
        }
    }
}

// Destroy PHP session and expire its browser cookie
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

// Clear the remember cookie (both root '/' and installation base path when on a subdirectory)
$_rememberBasePath = (defined('BASE_URL') && BASE_URL !== '') ? '/' . trim(BASE_URL, '/') . '/' : '/';
foreach (array_unique(['/', $_rememberBasePath]) as $_p) {
    setcookie('kc_remember', '', [
        'expires'  => time() - 3600,
        'path'     => $_p,
        'secure'   => $secure,
        'httponly' => true,
        'samesite' => 'Lax',
    ]);
}

// Null the refresh token in DB so kc_restore_session() cannot silently re-login.
// kcIsLoggedIn() checks this field on every request — nulling it invalidates all
// concurrent sessions for this user immediately.
// Fresh PDO inside try/catch so a DB failure never aborts the logout flow above.
if ($userId > 0) {
    try {
        $db = getDB();
        $allowDrop = true;
        if ($recoveredRtf !== null) {
            $rtStmt = $db->prepare(q("SELECT kc_refresh_token FROM {users} WHERE id = :id LIMIT 1"));
            $rtStmt->execute([':id' => $userId]);
            $storedRt = $rtStmt->fetchColumn();
            $actualRtf = is_string($storedRt) && $storedRt !== ''
                ? AuthSessionManager::default()->rememberTokenFingerprint($storedRt)
                : '';
            $allowDrop = $actualRtf !== '' && hash_equals($actualRtf, $recoveredRtf);
        }
        if ($allowDrop) {
            $db->prepare(q("UPDATE {users} SET kc_refresh_token = NULL, kc_token_expiry = 0 WHERE id = :id"))
               ->execute([':id' => $userId]);
        }
    } catch (Throwable $e) {
        error_log('[keycloak-logout] failed to clear refresh token for user ' . $userId . ': ' . $e->getMessage());
    }
}

$scheme     = $secure ? 'https' : 'http';
$postLogout = $scheme . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . BASE_URL . '/';

$params = http_build_query([
    'post_logout_redirect_uri' => $postLogout,
    'client_id'                => KC_CLIENT_ID,
]);
if ($idToken) {
    $params .= '&id_token_hint=' . urlencode($idToken);
}

header('Cache-Control: private, no-store');
header('Referrer-Policy: no-referrer');

$logoutUrl = KC_URL . '/realms/' . rawurlencode((string)KC_REALM) . '/protocol/openid-connect/logout?' . $params;
if ($wantsJson) {
    localAuthJson(200, ['ok' => true, 'redirectUrl' => $logoutUrl]);
}

header('Location: ' . $logoutUrl);
exit;
