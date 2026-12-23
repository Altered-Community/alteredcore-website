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
if (preg_match('/^' . CR_PRINT_REF_PATTERN . '\z/', $reference) !== 1) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid print reference.');
}

$prepared = crProxyPrepareImageUploadFields($canEditCards, $_POST, $_FILES);
if (!$prepared['ok']) {
    crProxyJsonError($prepared['status'], $prepared['error'], $prepared['detail']);
}

crProxyForwardMultipart(
    '/api/admin/prints/' . rawurlencode($reference) . '/images',
    $prepared['fields'],
    crProxyCapabilityHeaders(true)
);
