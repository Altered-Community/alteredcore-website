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
if (!preg_match('/^[A-Z][A-Z0-9]{1,23}$/', $reference)) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid set reference.');
}

$file = $_FILES['logo'] ?? $_FILES['file'] ?? null;
if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
    crProxyJsonError(422, 'upload_error', 'Logo file is required.');
}

$tmp = (string) $file['tmp_name'];
$size = @filesize($tmp);
if ($size === false || $size <= 0 || $size > 5 * 1024 * 1024) {
    crProxyJsonError(422, 'upload_error', 'Logo file must be non-empty and under 5 MiB.');
}
$finfo = finfo_open(FILEINFO_MIME_TYPE);
$mime = $finfo ? (string) finfo_file($finfo, $tmp) : '';
unset($finfo);

$content = (string) file_get_contents($tmp);
$validated = crProxyValidateLogoUpload($content, $mime, (string) ($file['name'] ?? ''));
if (!$validated['ok']) {
    crProxyJsonError(422, $validated['error'], $validated['detail']);
}
$sendMime = $validated['mime'];

$postFields = [
    'file' => new CURLFile($tmp, $sendMime, basename((string) $file['name'])),
];
if (isset($_POST['reason']) && !is_array($_POST['reason']) && trim((string) $_POST['reason']) !== '') {
    $postFields['reason'] = trim((string) $_POST['reason']);
}

crProxyForwardMultipart('/api/admin/sets/' . rawurlencode($reference) . '/logo', $postFields);
