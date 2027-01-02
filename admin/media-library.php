<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/functions.php';
require_once __DIR__ . '/includes/security-helpers.php';

header('Content-Type: application/json');
header('X-Content-Type-Options: nosniff');

// Respect SA / authorized group preview mode (ADM-013).
if (!canViewAdminPanelEffective()) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Forbidden']);
    exit;
}

$rawAction = is_string($_GET['action'] ?? null)
    ? $_GET['action']
    : (is_string($_POST['action'] ?? null) ? $_POST['action'] : '');
$action = trim($rawAction);

// Authorize based on action:
// - list/list-folders: any media-capable section (read)
// - upload: any media-capable section (create or edit)
// - create-folder/delete (and unknown): media section explicitly
adminSetSection('media');
if ($action === 'list' || $action === 'list-folders') {
    if (!adminHasAnyMediaCapableSection(false)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Forbidden']);
        exit;
    }
} elseif ($action === 'upload') {
    if (!adminHasAnyMediaCapableSection(true)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Forbidden']);
        exit;
    }
} elseif (!adminHasSection('media')) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => 'Forbidden']);
    exit;
}

$rawFolder = is_string($_GET['folder'] ?? null)
    ? $_GET['folder']
    : (is_string($_POST['folder'] ?? null) ? $_POST['folder'] : '');
$folder = '';
if ($rawFolder !== '') {
    $cleaned = preg_replace('/[^a-z0-9_-]/', '', $rawFolder);
    if ($cleaned === null || $cleaned !== $rawFolder || strlen($cleaned) > 40) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid folder name']);
        exit;
    }
    $folder = $cleaned;
}

$csrfToken = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';

// list all upload folders (read-only media viewers allowed)
if ($action === 'list-folders') {
    $uploadsDir = dirname(__DIR__) . '/uploads/';
    $folders    = [];
    $entries    = is_dir($uploadsDir) ? scandir($uploadsDir) : false;
    if (is_array($entries)) {
        $exts = ADMIN_UPLOAD_IMAGE_EXTS;
        foreach ($entries as $item) {
            if ($item === '' || $item[0] === '.') continue;
            if (!is_dir($uploadsDir . $item)) continue;
            if (!preg_match('/^[a-z0-9_-]{1,40}$/', $item)) continue;
            $count    = 0;
            $subFiles = scandir($uploadsDir . $item);
            if (is_array($subFiles)) {
                foreach ($subFiles as $f) {
                    if ($f === '' || $f[0] === '.') continue;
                    if (!is_file($uploadsDir . $item . '/' . $f)) continue;
                    if (in_array(strtolower(pathinfo($f, PATHINFO_EXTENSION)), $exts, true)) $count++;
                }
            }
            $folders[] = ['name' => $item, 'count' => $count];
        }
    }
    echo json_encode(['ok' => true, 'folders' => $folders]);
    exit;
}

// create new folder
if ($action === 'create-folder') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        http_response_code(405);
        echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
        exit;
    }
    if (!adminCanCreate()) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Permission denied']);
        exit;
    }
    if (!csrfValid($csrfToken)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Invalid CSRF token']);
        exit;
    }
    if ($folder === '') {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid folder name']);
        exit;
    }
    $uploadsRoot = dirname(__DIR__) . '/uploads';
    if (!is_dir($uploadsRoot)) {
        @mkdir($uploadsRoot, 0755, true);
    }
    $realUploads = realpath($uploadsRoot);
    if ($realUploads === false) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'Uploads directory unavailable']);
        exit;
    }
    $newDir = $realUploads . DIRECTORY_SEPARATOR . $folder;
    if (strpos($newDir, $realUploads . DIRECTORY_SEPARATOR) !== 0) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid folder name']);
        exit;
    }
    if (is_dir($newDir)) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Folder already exists']);
        exit;
    }
    if (!mkdir($newDir, 0755, true)) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'Could not create folder']);
        exit;
    }
    echo json_encode(['ok' => true, 'folder' => $folder]);
    exit;
}

if ($folder === '') {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Missing folder']);
    exit;
}

$folderDir = dirname(__DIR__) . '/uploads/' . $folder . '/';
$folderUrl = BASE_URL . '/uploads/' . $folder . '/';

// list images in folder (read-only media viewers allowed)
if ($action === 'list') {
    $images  = [];
    $entries = is_dir($folderDir) ? scandir($folderDir) : false;
    if (is_array($entries)) {
        $files = array_diff($entries, ['.', '..']);
        rsort($files);
        $exts = ADMIN_UPLOAD_IMAGE_EXTS;
        foreach ($files as $file) {
            if ($file === '' || $file[0] === '.') continue;
            if (!is_file($folderDir . $file)) continue;
            if (!in_array(strtolower(pathinfo($file, PATHINFO_EXTENSION)), $exts, true)) continue;
            $images[] = [
                'path' => 'uploads/' . $folder . '/' . $file,
                'url'  => $folderUrl . rawurlencode($file),
                'name' => $file,
                'size' => filesize($folderDir . $file),
            ];
        }
    }
    echo json_encode(['ok' => true, 'images' => $images]);
    exit;
}

// delete image (strictly forbids hidden dotfiles and disallowed extensions — ADM-004)
if ($action === 'delete') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        http_response_code(405);
        echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
        exit;
    }
    if (!adminCanDelete()) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Permission denied']);
        exit;
    }
    if (!csrfValid($csrfToken)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Invalid CSRF token']);
        exit;
    }
    $rawFile = is_string($_POST['file'] ?? null) ? $_POST['file'] : '';
    if ($rawFile === '' || strpos($rawFile, '/') !== false || strpos($rawFile, '\\') !== false || strpos($rawFile, "\0") !== false) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid file name']);
        exit;
    }
    $filename = basename($rawFile);
    if ($filename === '' || $filename[0] === '.' || $filename !== $rawFile) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Hidden or invalid files cannot be deleted']);
        exit;
    }
    $relPath = 'uploads/' . $folder . '/' . $filename;
    if (adminValidateUploadPath($relPath, [$folder], ADMIN_UPLOAD_SAFE_EXTS, true) === null) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'Invalid path or file type']);
        exit;
    }
    if (!adminSafeUnlinkUpload($relPath, [$folder], ADMIN_UPLOAD_SAFE_EXTS)) {
        http_response_code(500);
        echo json_encode(['ok' => false, 'error' => 'Could not delete file']);
        exit;
    }
    echo json_encode(['ok' => true]);
    exit;
}

// upload new image
if ($action === 'upload') {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        http_response_code(405);
        echo json_encode(['ok' => false, 'error' => 'Method not allowed']);
        exit;
    }
    if (!adminHasAnyMediaCapableSection(true)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Permission denied']);
        exit;
    }
    if (!csrfValid($csrfToken)) {
        http_response_code(403);
        echo json_encode(['ok' => false, 'error' => 'Invalid CSRF token']);
        exit;
    }
    if (
        !isset($_FILES['file']) ||
        !is_array($_FILES['file']) ||
        !is_string($_FILES['file']['name'] ?? null) ||
        !is_string($_FILES['file']['tmp_name'] ?? null) ||
        !is_int($_FILES['file']['error'] ?? null) ||
        $_FILES['file']['error'] === UPLOAD_ERR_NO_FILE
    ) {
        http_response_code(400);
        echo json_encode(['ok' => false, 'error' => 'No file provided']);
        exit;
    }

    $file  = $_FILES['file'];
    $isSvg = strtolower(pathinfo($file['name'], PATHINFO_EXTENSION)) === 'svg';

    if ($isSvg) {
        if ($file['error'] !== UPLOAD_ERR_OK) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'Upload error (code ' . (int)$file['error'] . ')']);
            exit;
        }
        $svgMax = defined('UPLOAD_MAX_SIZE_SVG') ? UPLOAD_MAX_SIZE_SVG : 2 * 1024 * 1024;
        if (($file['size'] ?? 0) > $svgMax) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'SVG too large (max ' . round($svgMax / (1024 * 1024)) . ' MB)']);
            exit;
        }
        $svgContent = file_get_contents($file['tmp_name']);
        if ($svgContent === false || strlen($svgContent) > $svgMax || !validateSvgUpload($svgContent)) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => 'SVG rejected: file contains unsafe content']);
            exit;
        }
        $ext = 'svg';
    } else {
        $errMsg = validateImageUpload($file);
        if ($errMsg) {
            http_response_code(400);
            echo json_encode(['ok' => false, 'error' => $errMsg]);
            exit;
        }
        $ext = imageExtFromMime($file['tmp_name']);
    }

    if (!is_dir($folderDir)) {
        if (!adminHasSection('media') || !adminCanCreate()) {
            http_response_code(403);
            echo json_encode(['ok' => false, 'error' => 'Permission denied to create folder']);
            exit;
        }
        if (!mkdir($folderDir, 0755, true) && !is_dir($folderDir)) {
            http_response_code(500);
            echo json_encode(['ok' => false, 'error' => 'Could not create folder']);
            exit;
        }
    }
    $basename = date('Ymd_His') . '_' . bin2hex(random_bytes(4));

    if (!$isSvg) {
        $filename = imageConvertToWebp($file['tmp_name'], $folderDir, $basename);
        if ($filename === false) {
            $filename = $basename . '.' . $ext;
            if (!move_uploaded_file($file['tmp_name'], $folderDir . $filename)) {
                http_response_code(500);
                echo json_encode(['ok' => false, 'error' => 'Could not save file']);
                exit;
            }
        }
    } else {
        $filename = $basename . '.' . $ext;
        if (!move_uploaded_file($file['tmp_name'], $folderDir . $filename)) {
            http_response_code(500);
            echo json_encode(['ok' => false, 'error' => 'Could not save file']);
            exit;
        }
    }

    $path = 'uploads/' . $folder . '/' . $filename;
    echo json_encode([
        'ok'   => true,
        'path' => $path,
        'url'  => BASE_URL . '/' . $path,
        'name' => $filename,
    ]);
    exit;
}

http_response_code(400);
echo json_encode(['ok' => false, 'error' => 'Unknown action']);
