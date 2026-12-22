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
if (!preg_match('/^[A-Za-z0-9_-]{3,80}$/', $reference)) {
    crProxyJsonError(422, 'invalid_reference', 'Invalid print reference.');
}

$headers = array_merge(
    ['X-Api-Key: ' . (string) CARDAPI_ADMIN_KEY],
    crReadActorHeadersFromSession()
);

$ch = curl_init();
$respContentType = 'application/octet-stream';
$respColorSpace  = '';
curl_setopt_array($ch, [
    CURLOPT_URL            => crUrl('/api/admin/prints/' . rawurlencode($reference) . '/source-art'),
    CURLOPT_HTTPGET        => true,
    CURLOPT_HTTPHEADER     => $headers,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT        => 30,
    CURLOPT_HEADERFUNCTION => static function ($ch, string $headerLine) use (&$respContentType, &$respColorSpace): int {
        if (stripos($headerLine, 'Content-Type:') === 0) {
            $respContentType = trim(substr($headerLine, strlen('Content-Type:')));
        } elseif (stripos($headerLine, 'X-Source-Color-Space:') === 0) {
            $respColorSpace = trim(substr($headerLine, strlen('X-Source-Color-Space:')));
        }
        return strlen($headerLine);
    },
]);

$body   = curl_exec($ch);
$status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
$err    = curl_error($ch);
unset($ch);

if ($status === 0) {
    crProxyJsonError(502, 'cardapi_unreachable', $err !== '' ? $err : 'Unable to reach CardApi.');
}
if ($status < 200 || $status >= 300) {
    crProxySendJsonHeaders();
    http_response_code($status);
    echo is_string($body) && $body !== '' ? $body : json_encode(['error' => 'HTTP ' . $status]);
    exit;
}

$safeMime = crProxyNormalizeSourceArtMime($respContentType);
if ($safeMime === null) {
    crProxyJsonError(502, 'invalid_upstream_media_type', 'Upstream source-art returned an unsupported Content-Type.');
}

$safeColorSpace = crProxyNormalizeSourceColorSpace($respColorSpace);

header('Content-Type: ' . $safeMime);
if ($safeColorSpace !== null) {
    header('X-Source-Color-Space: ' . $safeColorSpace);
}
header('X-Content-Type-Options: nosniff');
header('Cache-Control: no-store');
echo $body;
exit;
