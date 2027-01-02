<?php
/**
 * POST /papi/card-referential/upload-logo?reference=SET
 * Multipart proxy to CardApi POST /api/admin/sets/{reference}/logo (SVG or PNG).
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireSection('cardref-catalog');

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? (is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : null);
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}
if (!crProxyHasWritePerm('cardref-catalog', false)) {
    crProxyJsonError(403, 'forbidden', 'You do not have permission to edit catalog sets.');
}

$refRaw = $_GET['reference'] ?? $_POST['reference'] ?? '';
$reference = is_string($refRaw) ? strtoupper(trim($refRaw)) : '';
if (preg_match('/^' . CR_SET_REF_PATTERN . '\z/', $reference) !== 1) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid set reference.');
}

if (array_key_exists('reason', $_POST) && $_POST['reason'] !== null && !is_scalar($_POST['reason'])) {
    crProxyJsonError(422, 'invalid_field', 'reason must be a scalar string.');
}

$file = $_FILES['logo'] ?? $_FILES['file'] ?? null;
if (!is_array($file) || !is_int($file['error'] ?? null) || $file['error'] !== UPLOAD_ERR_OK) {
    crProxyJsonError(422, 'upload_error', 'Logo file is required.');
}
if (!is_string($file['tmp_name'] ?? null) || $file['tmp_name'] === '' || !is_string($file['name'] ?? null)) {
    crProxyJsonError(422, 'upload_error', 'Invalid logo upload payload.');
}

$tmp = $file['tmp_name'];
if (!is_uploaded_file($tmp)) {
    crProxyJsonError(422, 'upload_error', 'Invalid uploaded logo file.');
}
$maxSize = defined('UPLOAD_MAX_SIZE') ? (int) UPLOAD_MAX_SIZE : 5 * 1024 * 1024;
$size = @filesize($tmp);
if ($size === false || $size <= 0 || $size > $maxSize) {
    crProxyJsonError(422, 'upload_error', 'Logo file must be non-empty and under 5 MiB.');
}
$finfo = finfo_open(FILEINFO_MIME_TYPE);
$mime = $finfo ? (string) finfo_file($finfo, $tmp) : '';
unset($finfo);

$content = (string) file_get_contents($tmp);
$validated = crProxyValidateLogoUpload($content, $mime, $file['name']);
if (!$validated['ok']) {
    crProxyJsonError(422, $validated['error'], $validated['detail']);
}
$sendMime = $validated['mime'];

$postFields = [
    'file' => new CURLFile($tmp, $sendMime, basename($file['name'])),
];
if (isset($_POST['reason']) && trim((string) $_POST['reason']) !== '') {
    $postFields['reason'] = trim((string) $_POST['reason']);
}

crProxyForwardMultipart('/api/admin/sets/' . rawurlencode($reference) . '/logo', $postFields);
