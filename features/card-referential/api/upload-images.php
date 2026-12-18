<?php
/**
 * POST /papi/card-referential/upload-images?reference=REF
 * Multipart proxy to CardApi POST /api/admin/prints/{reference}/images.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireAnySection(['cardref-cards', 'cardref-releases']);

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? (is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : null);
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}
$canEditCards = crProxyHasWritePerm('cardref-cards', false);
$canEditReleases = crProxyHasWritePerm('cardref-releases', false);
if (!$canEditCards && !$canEditReleases) {
    crProxyJsonError(403, 'forbidden', 'You do not have permission to edit cards or publish releases.');
}

$refRaw = $_GET['reference'] ?? $_POST['reference'] ?? '';
$reference = is_string($refRaw) ? trim($refRaw) : '';
if (!preg_match('/^[A-Za-z0-9_-]{3,80}$/', $reference)) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid print reference.');
}

if (
    !empty($_FILES['source'])
    && is_array($_FILES['source'])
    && ($_FILES['source']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE
    && !$canEditCards
) {
    crProxyJsonError(403, 'forbidden', 'Uploading raw source artwork requires cardref-cards edit permission.');
}

$postFields = [];
$allowedFields = ['artConfig', 'reason'];
foreach ($allowedFields as $field) {
    if (isset($_POST[$field]) && !is_array($_POST[$field])) {
        $postFields[$field] = (string) $_POST[$field];
    }
}

$allowedFileKeys = [
    'sd_en', 'sd_fr', 'sd_es', 'sd_de', 'sd_it',
    'hd_en', 'hd_fr', 'hd_es', 'hd_de', 'hd_it',
    'asset', 'hero', 'source',
];
foreach ($allowedFileKeys as $key) {
    if (empty($_FILES[$key]) || !is_array($_FILES[$key])) continue;
    $file = $_FILES[$key];
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) continue;
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        crProxyJsonError(422, 'upload_error', "Upload failed for {$key} (code {$file['error']}).");
    }
    $mime = mime_content_type($file['tmp_name']) ?: ($file['type'] ?: 'application/octet-stream');
    $postFields[$key] = new CURLFile($file['tmp_name'], $mime, basename((string) $file['name']));
}

if ($postFields === []) {
    crProxyJsonError(422, 'empty_upload', 'No files or artConfig supplied.');
}

crProxyForwardMultipart('/api/admin/prints/' . rawurlencode($reference) . '/images', $postFields);
