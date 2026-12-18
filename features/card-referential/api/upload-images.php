<?php
/**
 * POST /papi/card-referential/upload-images?reference=REF
 * Multipart proxy to CardApi POST /api/admin/prints/{reference}/images.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireAnySection(['cardref-cards', 'cardref-releases']);

$token = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf_token'] ?? null;
if (!csrfValid(is_string($token) ? $token : null)) {
    crProxyJsonError(403, 'csrf', 'Invalid CSRF token.');
}
if (!crProxyHasWritePerm('cardref-cards', false) && !crProxyHasWritePerm('cardref-releases', false)) {
    crProxyJsonError(403, 'forbidden', 'You do not have permission to edit cards or publish releases.');
}

$reference = trim((string) ($_GET['reference'] ?? $_POST['reference'] ?? ''));
if (!preg_match('/^[A-Za-z0-9_-]{3,80}$/', $reference)) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid print reference.');
}

$isPublicRaw = strtolower(trim((string) ($_POST['isPublic'] ?? '')));
if (in_array($isPublicRaw, ['1', 'true', 'yes'], true) && !crProxyHasWritePerm('cardref-cards', true)) {
    crProxyJsonError(403, 'publish_forbidden', 'Publishing (isPublic = true) requires publish permission.');
}

$postFields = [];
$allowedFields = ['artConfig', 'zoom', 'x', 'y', 'flipX', 'reason', 'isPublic'];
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

$extraHeaders = [];
$batchHeader = $_SERVER['HTTP_X_BATCH_ID'] ?? '';
if (is_string($batchHeader) && preg_match('/^' . CR_UUID_PATTERN . '$/', trim($batchHeader)) === 1) {
    $extraHeaders[] = 'X-Batch-Id: ' . trim($batchHeader);
}

crProxyForwardMultipart('/api/admin/prints/' . rawurlencode($reference) . '/images', $postFields, $extraHeaders);
