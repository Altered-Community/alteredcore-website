<?php
/**
 * POST /papi/card-referential/upload-logo?reference=SET
 * Multipart proxy to CardApi POST /api/admin/sets/{reference}/logo (SVG or PNG).
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireSection('cardref-catalog');

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf_token'] ?? null;
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}
if (!crProxyHasWritePerm('cardref-catalog', false)) {
    crProxyJsonError(403, 'forbidden', 'You do not have permission to edit catalog sets.');
}

$reference = strtoupper(trim((string) ($_GET['reference'] ?? $_POST['reference'] ?? '')));
if (!preg_match('/^[A-Z][A-Z0-9]{1,23}$/', $reference)) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid set reference.');
}

$file = $_FILES['logo'] ?? $_FILES['file'] ?? null;
if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    crProxyJsonError(422, 'upload_error', 'Logo file is required.');
}

$tmp = (string) $file['tmp_name'];
$ext = strtolower(pathinfo((string) ($file['name'] ?? ''), PATHINFO_EXTENSION));
$finfo = finfo_open(FILEINFO_MIME_TYPE);
$mime = $finfo ? (string) finfo_file($finfo, $tmp) : '';
unset($finfo);

$isSvg = $ext === 'svg' || $mime === 'image/svg+xml' || ($mime === 'text/plain' && str_contains((string) file_get_contents($tmp, false, null, 0, 512), '<svg'));
$isPng = $ext === 'png' || $mime === 'image/png';

if ($isSvg) {
    $svgContent = (string) file_get_contents($tmp);
    if (!validateSvgUpload($svgContent)) {
        crProxyJsonError(422, 'unsafe_svg', 'SVG contains disallowed elements or attributes.');
    }
    $sendMime = 'image/svg+xml';
} elseif ($isPng) {
    $sendMime = 'image/png';
} else {
    crProxyJsonError(422, 'unsupported_format', 'Only SVG or PNG set logos are supported.');
}

$postFields = [
    'file' => new CURLFile($tmp, $sendMime, basename((string) $file['name'])),
];
if (isset($_POST['reason']) && !is_array($_POST['reason']) && trim((string) $_POST['reason']) !== '') {
    $postFields['reason'] = trim((string) $_POST['reason']);
}

crProxyForwardMultipart('/api/admin/sets/' . rawurlencode($reference) . '/logo', $postFields);
