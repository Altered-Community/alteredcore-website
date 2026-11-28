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

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    if ($wantsJson) {
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code(405);
        echo json_encode(['ok' => false, 'error' => 'Method not allowed.']);
        exit;
    }
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
}

if (!defined('LOCAL_ALLOW_REGISTER') || !LOCAL_ALLOW_REGISTER) {
    if ($wantsJson) {
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Registration is currently disabled.']);
        exit;
    }
    flash('Registration is currently disabled.', 'danger');
    header('Location: ' . BASE_URL . '/pages/register');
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
    if ($wantsJson) {
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Invalid form token.']);
        exit;
    }
    flash('Invalid form token.', 'danger');
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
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
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code(422);
        echo json_encode(['ok' => false, 'error' => $errors[0], 'errors' => $errors], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        exit;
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
    if ($wantsJson) {
        header('Content-Type: application/json; charset=UTF-8');
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'Account creation failed. Please try again.']);
        exit;
    }
    flash('Account creation failed. Please try again.', 'danger');
    header('Location: ' . BASE_URL . '/pages/register');
    exit;
}

clearAuthSession();
session_regenerate_id(true);

$_SESSION['local_logged_in']    = true;
$_SESSION['local_logged_in_at'] = time();
$_SESSION['user_id']            = $newId;
$_SESSION['local_email']        = $email;
$_SESSION['local_username']     = $username;

if ($wantsJson) {
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode([
        'ok'        => true,
        'returnUrl' => BASE_URL . '/',
        'csrf'      => csrfToken(),
        'user'      => [
            'id'       => $newId,
            'username' => $username,
            'email'    => $email,
            'sub'      => null,
            'isAdmin'  => false,
        ],
    ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

header('Location: ' . BASE_URL . '/');
exit;
