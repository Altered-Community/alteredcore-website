<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/functions.php';

header('Content-Type: application/json');
header('X-Content-Type-Options: nosniff');

if (!canViewAdminPanelEffective()) {
    http_response_code(403);
    echo json_encode(['error' => 'Forbidden']);
    exit;
}

// Allow editors with create or edit permission on at least one rich-text / appearance section (ADM-014).
$_canUpload = false;
foreach (['news', 'pages', 'homepage', 'banner', 'logo', 'footer', 'privacy'] as $_s) {
    if (adminHasSection($_s)) {
        adminSetSection($_s);
        if (adminCanCreate() || adminCanEdit()) {
            $_canUpload = true;
            break;
        }
    }
}
if (!$_canUpload) {
    http_response_code(403);
    echo json_encode(['error' => 'Forbidden']);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['error' => 'Method not allowed']);
    exit;
}

if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
    http_response_code(403);
    echo json_encode(['error' => 'Invalid CSRF token']);
    exit;
}

if (
    empty($_FILES['file']) ||
    !is_array($_FILES['file']) ||
    !is_string($_FILES['file']['name'] ?? null) ||
    !is_string($_FILES['file']['tmp_name'] ?? null) ||
    !is_int($_FILES['file']['error'] ?? null)
) {
    http_response_code(400);
    echo json_encode(['error' => 'No file provided']);
    exit;
}

$file   = $_FILES['file'];
$errMsg = validateImageUpload($file);
if ($errMsg) {
    http_response_code(400);
    echo json_encode(['error' => $errMsg]);
    exit;
}

$destDir = dirname(__DIR__) . '/uploads/editor/';
if (!is_dir($destDir) && !mkdir($destDir, 0755, true) && !is_dir($destDir)) {
    http_response_code(500);
    echo json_encode(['error' => 'Could not create upload directory']);
    exit;
}

$basename = date('Ymd_His') . '_' . bin2hex(random_bytes(4));
$filename = imageConvertToWebp($file['tmp_name'], $destDir, $basename);
if ($filename === false) {
    $ext      = imageExtFromMime($file['tmp_name']);
    $filename = $basename . '.' . $ext;
    if (!move_uploaded_file($file['tmp_name'], $destDir . $filename)) {
        http_response_code(500);
        echo json_encode(['error' => 'Could not save file']);
        exit;
    }
}

echo json_encode(['location' => BASE_URL . '/uploads/editor/' . $filename]);
