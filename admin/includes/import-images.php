<?php
/**
 * Copies the images of a rich-text field that live outside the site into
 * uploads/editor/ and points the <img> at the copy — applied to news content
 * before saving (admin/news-edit.php).
 *
 * Why: content pasted from Google Docs keeps its images on googleusercontent.com,
 * whose URLs expire; the news page and the newsletter e-mails generated from it
 * (includes/newsletter_email.php) would then lose them. data: images (pasted
 * inline) are saved as files too, Gmail blocks them in e-mails.
 *
 * Copies go through the same checks and WebP conversion as an editor upload
 * (admin/upload-image.php). Downloads only reach public addresses (no private
 * or reserved IP, every redirect checked), within UPLOAD_MAX_SIZE. An image that
 * cannot be copied keeps its original src and is counted in $failed.
 */

require_once dirname(__DIR__, 2) . '/includes/safe-url.php';
require_once dirname(__DIR__, 2) . '/includes/service-client.php';

const IMPORT_IMAGES_MAX_REDIRECTS   = 3;
const IMPORT_IMAGES_MAX_PER_REQUEST = 25;

function importExternalImages(string $html, int &$failed): string
{
    // One import per URL for the request: the EN and FR contents share images.
    static $done      = [];
    static $attempted = 0;

    return preg_replace_callback('/(<img\b[^>]*?(?<![-\w])src\s*=\s*)(["\'])(.*?)\2/is', function ($m) use (&$done, &$attempted, &$failed) {
        $src = html_entity_decode($m[3], ENT_QUOTES | ENT_HTML5, 'UTF-8');
        if (!importImageIsExternal($src)) {
            return $m[0];
        }
        if (!array_key_exists($src, $done)) {
            if ($attempted >= IMPORT_IMAGES_MAX_PER_REQUEST) {
                $done[$src] = null;
            } else {
                $attempted++;
                $done[$src] = importImageSave($src);
            }
        }
        if ($done[$src] === null) {
            $failed++;
            return $m[0];
        }
        return $m[1] . $m[2] . h($done[$src]) . $m[2];
    }, $html) ?? $html;
}

/** True for a data: image or an http(s) URL on another host than the site. */
function importImageIsExternal(string $src): bool
{
    if (preg_match('#^data:image/#i', $src)) {
        return true;
    }
    if (!preg_match('#^(https?:)?//#i', $src)) {
        return false;
    }
    $host  = strtolower((string)parse_url(strpos($src, '//') === 0 ? 'https:' . $src : $src, PHP_URL_HOST));
    $own   = [strtolower(preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? ''))];
    if (defined('NEWSLETTER_SITE_URL') && NEWSLETTER_SITE_URL !== '') {
        $own[] = strtolower((string)parse_url(NEWSLETTER_SITE_URL, PHP_URL_HOST));
    }
    return $host !== '' && !in_array($host, $own, true);
}

/** Saves the image at $src in uploads/editor/; its site URL, or null on failure. */
function importImageSave(string $src): ?string
{
    $maxSize = defined('UPLOAD_MAX_SIZE') ? UPLOAD_MAX_SIZE : 5 * 1024 * 1024;
    $tmp     = tempnam(sys_get_temp_dir(), 'img');
    if ($tmp === false) {
        return null;
    }
    try {
        if (preg_match('#^data:image/[a-z0-9.+-]+;base64,(.*)$#is', $src, $m)) {
            $b64 = preg_replace('/\s+/', '', $m[1]);
            if ($b64 === null || strlen($b64) > (int)ceil($maxSize * 4 / 3) + 4) {
                return null;
            }
            $data = base64_decode($b64, true);
            if ($data === false || strlen($data) > $maxSize || file_put_contents($tmp, $data) === false) {
                return null;
            }
        } elseif (!importImageDownload(strpos($src, '//') === 0 ? 'https:' . $src : $src, $tmp, $maxSize)) {
            return null;
        }

        $allowed = defined('UPLOAD_ALLOWED_MIME') ? UPLOAD_ALLOWED_MIME : ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
        $finfo   = finfo_open(FILEINFO_MIME_TYPE);
        $mime    = finfo_file($finfo, $tmp);
        if (!in_array($mime, $allowed, true) || !@getimagesize($tmp)) {
            return null;
        }

        $destDir = dirname(__DIR__, 2) . '/uploads/editor/';
        if (!is_dir($destDir)) mkdir($destDir, 0755, true);
        $basename = date('Ymd_His') . '_' . bin2hex(random_bytes(4));
        $filename = imageConvertToWebp($tmp, $destDir, $basename);
        if ($filename === false) {
            $filename = $basename . '.' . imageExtFromMime($tmp);
            if (!copy($tmp, $destDir . $filename)) {
                return null;
            }
        }
        return BASE_URL . '/uploads/editor/' . $filename;
    } finally {
        @unlink($tmp);
    }
}

/**
 * GET $url into $dest via AcServiceClient, following redirects only to public
 * addresses with DNS pinning (CURLOPT_RESOLVE) and bounded response size.
 */
function importImageDownload(string $url, string $dest, int $maxSize): bool
{
    for ($hop = 0; $hop <= IMPORT_IMAGES_MAX_REDIRECTS; $hop++) {
        $resolved = acResolveSafeUrl($url, ['http', 'https'], [80, 443], false);
        if ($resolved === null) {
            return false;
        }

        $req = new AcHttpRequest(
            'GET',
            $resolved['url'],
            ['User-Agent: AlteredCore image import'],
            null,
            15,
            5,
            false,
            null,
            null,
            false,
            true,
            false,
            max(1, $maxSize),
            $resolved['resolvePins']
        );
        $res = AcServiceClient::default()->send($req);

        if ($res->curlError === '' && $res->status >= 300 && $res->status < 400 && $res->redirectUrl !== '') {
            $url = $res->redirectUrl;
            continue;
        }
        if ($res->curlError !== '' || $res->status !== 200 || $res->body === null) {
            $safeUrl = preg_replace('/[\x00-\x1F\x7F]+/', ' ', $url) ?? '';
            error_log('import-images: ' . substr($safeUrl, 0, 512) . " failed ({$res->status})");
            return false;
        }
        return file_put_contents($dest, $res->body, LOCK_EX) !== false;
    }
    return false;
}

/** True when $ip is a globally routable public IP (delegates to shared SSRF validator). */
function importImageIsPublicIp(string $ip): bool
{
    return acIsPublicIp($ip);
}

/** First resolved public IP of $host (checking both A and AAAA records), else null. */
function importImagePublicIp(string $host): ?string
{
    $ips = acResolvePublicHostIps($host);
    return $ips !== null ? ($ips[0] ?? null) : null;
}
