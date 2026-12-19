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
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
}

if (defined('KC_URL') && KC_URL !== '') {
    localAuthFail($wantsJson, 403, 'Registration is disabled when Keycloak authentication is enabled.', '/pages/register');
}

if (!defined('LOCAL_ALLOW_REGISTER') || !LOCAL_ALLOW_REGISTER) {
    localAuthFail($wantsJson, 403, 'Registration is currently disabled.', '/pages/register');
}

if (getSetting('maintenance_enabled') === '1' && !canViewAdminPanelEffective()) {
    header('Retry-After: 3600');
    localAuthFail($wantsJson, 503, 'Site is currently under maintenance.', '/pages/maintenance');
}

$json = apiJsonBody();
$in = $json !== [] ? $json : $_POST;

$csrf = acScalarStr($in['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (!csrfValid($csrf)) {
    localAuthFail($wantsJson, 403, 'Invalid form token.', '/pages/register');
}

// Rate limit registration attempts: session-scoped (5 / 5 min) + IP-scoped DB table (10 / 5 min).
$now = time();
$regWindow = 300;
$regSessionMax = 5;
$regIpMax = 10;
$rawIpHash = localAuthClientIpHash();
$regIpKey = $rawIpHash !== '' ? hash('sha256', 'register:' . $rawIpHash) : '';
$recentReg = array_values(array_filter(
    is_array($_SESSION['_ac_reg_attempts'] ?? null) ? $_SESSION['_ac_reg_attempts'] : [],
    static fn($ts): bool => is_int($ts) && ($now - $ts) < $regWindow
));
$_SESSION['_ac_reg_attempts'] = $recentReg;
if (count($recentReg) >= $regSessionMax) {
    $retryAfter = max(1, $regWindow - ($now - $recentReg[0]));
    header('Retry-After: ' . $retryAfter);
    localAuthFail($wantsJson, 429, 'Too many registration attempts. Please try again shortly.', '/pages/register');
}

$db = getDB();
$ipRetryAfter = localAuthIpThrottleCheck($db, $regIpKey, $now, $regWindow, $regIpMax);
if ($ipRetryAfter > 0) {
    header('Retry-After: ' . $ipRetryAfter);
    localAuthFail($wantsJson, 429, 'Too many registration attempts. Please try again shortly.', '/pages/register');
}
$_SESSION['_ac_reg_attempts'][] = $now;
localAuthIpThrottleRecord($db, $regIpKey, $now, $regWindow);

$username = trim(acScalarStr($in['username'] ?? ''));
$email    = trim(acScalarStr($in['email']    ?? ''));
$password = acScalarStr($in['password']         ?? '');
$confirm  = acScalarStr($in['password_confirm'] ?? '');

$errors = [];

if ($username === '' || $email === '' || $password === '') {
    $errors[] = 'All fields are required.';
}
if ($username !== '' && !preg_match('/^[a-zA-Z0-9_.\\-]{3,50}$/', $username)) {
    $errors[] = 'Username must be 3–50 characters (letters, numbers, _ . - only).';
}
if ($email !== '' && (strlen($email) > 254 || !filter_var($email, FILTER_VALIDATE_EMAIL))) {
    $errors[] = 'Invalid email address.';
}
if (strlen($password) < 8) {
    $errors[] = 'Password must be at least 8 characters.';
} elseif (strlen($password) > 72) {
    $errors[] = 'Password must not exceed 72 bytes.';
}
if ($password !== $confirm) {
    $errors[] = 'Passwords do not match.';
}

if ($errors) {
    if ($wantsJson) {
        localAuthJson(422, ['ok' => false, 'error' => $errors[0], 'errors' => $errors]);
    }
    $_SESSION['register_errors'] = $errors;
    $_SESSION['register_old']    = ['username' => $username, 'email' => $email];
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
}

$db = $db ?? getDB();
$regLockAcquired = false;
$regLockName = 'ac_local_register';
$newId = 0;
$regConflict = false;
$regInsertFailed = false;
try {
    $lockStmt = $db->prepare("SELECT GET_LOCK(:name, 5)");
    $lockStmt->execute([':name' => $regLockName]);
    $regLockAcquired = (int)$lockStmt->fetchColumn() === 1;
    if (!$regLockAcquired) {
        localAuthFail($wantsJson, 503, 'Registration is busy. Please try again shortly.', '/pages/register');
    }

    $stmt = $db->prepare(q("SELECT COUNT(*) FROM {users} WHERE username = :u OR admin_username = :au OR email = :e"));
    $stmt->execute([':u' => $username, ':au' => $username, ':e' => $email]);
    if ((int)$stmt->fetchColumn() > 0) {
        $regConflict = true;
    } else {
        $db->prepare(q(
            "INSERT INTO {users} (username, email, local_password_hash) VALUES (:u, :e, :h)"
        ))->execute([':u' => $username, ':e' => $email, ':h' => password_hash($password, PASSWORD_BCRYPT)]);
        // MySQL/MariaDB LAST_INSERT_ID() is scoped per connection, so it uniquely identifies this insert.
        $newId = (int)$db->lastInsertId();
    }
} catch (PDOException $e) {
    if ($e->getCode() === '23000') {
        $regConflict = true;
    } else {
        error_log('[local-register] insert failed: ' . $e->getMessage());
        $regInsertFailed = true;
    }
} finally {
    if ($regLockAcquired) {
        try {
            $relStmt = $db->prepare("SELECT RELEASE_LOCK(:name)");
            $relStmt->execute([':name' => $regLockName]);
        } catch (Throwable $e) {
            // Connection dropped; lock is released automatically by MariaDB.
        }
    }
}

if ($regConflict) {
    $conflictMsg = 'This username or email address is already registered.';
    if ($wantsJson) {
        localAuthJson(409, ['ok' => false, 'error' => $conflictMsg, 'errors' => [$conflictMsg]]);
    }
    $_SESSION['register_errors'] = [$conflictMsg];
    $_SESSION['register_old']    = ['username' => $username, 'email' => $email];
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
}

if ($regInsertFailed || !$newId) {
    localAuthFail($wantsJson, 500, 'Account creation failed. Please try again.', '/pages/register');
}

localAuthEstablishSession($newId, $username, $email);
localAuthRespondSuccess($wantsJson, $newId, $username, $email, BASE_URL . '/');
