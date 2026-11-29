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
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
}

if (!defined('LOCAL_ALLOW_REGISTER') || !LOCAL_ALLOW_REGISTER) {
    localAuthFail($wantsJson, 403, 'Registration is currently disabled.', '/pages/register');
}

$json = apiJsonBody();
$in = $json !== [] ? $json : $_POST;

$csrf = (string)($in['csrf_token'] ?? $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '');
if (!csrfValid($csrf)) {
    localAuthFail($wantsJson, 403, 'Invalid form token.', '/pages/register');
}

$username = trim((string)($in['username'] ?? ''));
$email    = trim((string)($in['email']    ?? ''));
$password = (string)($in['password']         ?? '');
$confirm  = (string)($in['password_confirm'] ?? '');

$errors = [];

if ($username === '' || $email === '' || $password === '') {
    $errors[] = 'All fields are required.';
}
if ($username !== '' && !preg_match('/^[a-zA-Z0-9_.\\-]{3,50}$/', $username)) {
    $errors[] = 'Username must be 3–50 characters (letters, numbers, _ . - only).';
}
if ($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    $errors[] = 'Invalid email address.';
}
if (strlen($password) < 8) {
    $errors[] = 'Password must be at least 8 characters.';
}
if ($password !== $confirm) {
    $errors[] = 'Passwords do not match.';
}

if (!$errors) {
    $db   = getDB();
    $stmt = $db->prepare(q("SELECT COUNT(*) FROM {users} WHERE username = :u"));
    $stmt->execute([':u' => $username]);
    if ((int)$stmt->fetchColumn() > 0) {
        $errors[] = 'This username is already taken.';
    }

    $stmt = $db->prepare(q("SELECT COUNT(*) FROM {users} WHERE email = :e"));
    $stmt->execute([':e' => $email]);
    if ((int)$stmt->fetchColumn() > 0) {
        $errors[] = 'This email address is already registered.';
    }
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
$db->prepare(q(
    "INSERT INTO {users} (username, email, local_password_hash) VALUES (:u, :e, :h)"
))->execute([':u' => $username, ':e' => $email, ':h' => password_hash($password, PASSWORD_BCRYPT)]);

// Fetch the new user ID by email — never rely on lastInsertId() across concurrent inserts
$stmt = $db->prepare(q("SELECT id FROM {users} WHERE email = :e LIMIT 1"));
$stmt->execute([':e' => $email]);
$newId = (int)$stmt->fetchColumn();

if (!$newId) {
    localAuthFail($wantsJson, 500, 'Account creation failed. Please try again.', '/pages/register');
}

localAuthEstablishSession($newId, $username, $email);
localAuthRespondSuccess($wantsJson, $newId, $username, $email, BASE_URL . '/');
