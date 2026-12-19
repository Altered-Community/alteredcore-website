<?php
/**
 * GET /papi/card-referential/source-art?reference=REF
 * Same-origin image proxy for CardApi GET /api/admin/prints/{reference}/source-art
 * so browser canvas re-rendering never taints.
 */
require_once dirname(__DIR__) . '/includes/proxy.php';

crProxyRequireAdminSession();
crProxyRequireAnySection(['cardref-cards', 'cardref-releases']);
crProxyRequireConfigured();

$reference = trim((string) ($_GET['reference'] ?? ''));
if (preg_match('/^' . CR_PRINT_REF_PATTERN . '\z/', $reference) !== 1) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid print reference.');
}

$headers = crProxyBuildUpstreamHeaders([], acceptJson: false);
$res = crProxyCurlExec(
    'GET',
    crUrl('/api/admin/prints/' . rawurlencode($reference) . '/source-art'),
    $headers,
    [],
    CR_SOURCE_ART_MAX_BYTES
);

if ($res['tooLarge']) {
    crProxyJsonError(502, 'upstream_too_large', 'Upstream source-art response exceeded the maximum allowed size.');
}
if ($res['status'] === 0) {
    crProxyJsonError(502, 'cardapi_unreachable', $res['error'] !== '' ? $res['error'] : 'Unable to reach CardApi.');
}
if ($res['status'] < 200 || $res['status'] >= 300) {
    crProxySendJsonHeaders();
    http_response_code($res['status']);
    if ($res['body'] !== '' && crProxyIsJsonContentType($res['contentType'])) {
        echo $res['body'];
    } else {
        echo json_encode(['error' => 'HTTP ' . $res['status']], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }
    exit;
}

$safeMime = crProxyNormalizeSourceArtMime($res['contentType']);
if ($safeMime === null) {
    crProxyJsonError(502, 'invalid_upstream_media_type', 'Upstream source-art returned an unsupported Content-Type.');
}

$safeColorSpace = crProxyNormalizeSourceColorSpace($res['headers']['x-source-color-space'] ?? '');

header('Content-Type: ' . $safeMime);
if ($safeColorSpace !== null) {
    header('X-Source-Color-Space: ' . $safeColorSpace);
}
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
echo $res['body'];
exit;
