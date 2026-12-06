<?php
// GET /api/cards/deck-image?id={deck}&lang={lang}&v={version} — decklist image of a public deck's
// link preview (og:image, includes/deck-preview/preview.php), drawn by includes/deck-preview/image.php. `v` changes with each edit of the deck
// so that Discord and browsers fetch the new image; the drawn image is cached per deck version, and a cached
// version is served without asking the decks API.
//
// Re:Builder's « Copier en image » also asks for the signed-in user's private decks: fetched with the session's token
// (as Re:Builder's meta.php), drawn for that request only, never cached.
//
// POST /api/cards/deck-image?lang={lang}, body the guest deck as JSON (deckImageGuestDeck): Re:Builder's
// guest decks, kept in the browser. Drawn without a QR code (the deck has no page), never cached.
require_once dirname(__DIR__) . '/includes/deck-preview/image.php';

function deckImageSend(string $file, string $cacheControl): void {
    header('Content-Type: image/jpeg');
    header('Content-Length: ' . filesize($file));
    header('Cache-Control: ' . $cacheControl);
    readfile($file);
}

function deckImageFail(int $code, string $message): void {
    http_response_code($code);
    header('Content-Type: text/plain; charset=UTF-8');
    header('Cache-Control: private, no-store');
    if ($code === 503) header('Retry-After: 60');
    echo $message;
    exit;
}

$lang = deckPreviewLang(is_string($_GET['lang'] ?? null) ? $_GET['lang'] : '');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
    if (session_status() === PHP_SESSION_ACTIVE) session_write_close();
    $body = (string)file_get_contents('php://input', false, null, 0, 65536);
    $deck = deckImageGuestDeck(json_decode($body, true), $lang);
    if ($deck === null) deckImageFail(400, 'Invalid deck');
    $image = function_exists('imagecreatetruecolor') ? deckImageFile($deck, $lang, deckImageSiteUrl(), false) : null;
    if ($image === null) deckImageFail(500, 'Image unavailable');
    deckImageSend($image['file'], 'private, no-store');
    @unlink($image['file']);
    exit;
}

$id      = is_string($_GET['id'] ?? null) ? $_GET['id'] : '';
$rawVer  = is_string($_GET['v'] ?? null) ? $_GET['v'] : '';
$version = preg_match('#^[0-9a-f]{10}$#', $rawVer) ? $rawVer : null;
if (!deckPreviewValidId($id)) deckImageFail(404, 'Deck not found');

$siteUrl   = deckImageSiteUrl();
$cacheTtl  = deckImageCacheTtl();
$cached    = $version !== null ? deckImageCachePath($id, $lang, $version, $siteUrl) : null;
$httpMaxAge = $cacheTtl > 0 ? min(604800, max(60, $cacheTtl)) : 0;
if ($cached !== null && deckImageCacheIsFresh($cached, $cacheTtl)) {
    deckImageSend($cached, 'public, max-age=' . $httpMaxAge);
    exit;
}

$userId      = kcCurrentUserId();
$serviceUser = $userId > 0 && defined('KC_URL') && KC_URL !== '' ? $userId : null;
$status      = 0;
$deck        = deckPreviewFetch($id, $lang, null, 4, $status, $serviceUser);
if ($deck === null && $serviceUser !== null && $status === 401) {
    // Signed-in user lacks a valid KC token: retry anonymously so public deck images still render.
    $serviceUser = null;
    $deck        = deckPreviewFetch($id, $lang, null, 4, $status, null);
}
if ($deck === null) {
    if (in_array($status, [401, 403, 404], true)) {
        // Deck was deleted or is no longer accessible: remove any expired cached images.
        deckImagePurgeDeckCache($id, $lang, $siteUrl);
        deckImageFail(404, 'Deck not found');
    }
    deckImageFail(503, 'Deck API unavailable');
}
$public = !empty($deck['isPublic']);
if (!$public) {
    // Switched from public to private: drop stale cached JPEGs immediately.
    deckImagePurgeDeckCache($id, $lang, $siteUrl);
    if ($serviceUser === null) deckImageFail(404, 'Deck not found');
}

// Revalidation fast-path: expired cached file still matches the live public deck version.
if ($public && $cacheTtl > 0 && $cached !== null && is_file($cached) && deckPreviewVersion($deck) === $version) {
    @touch($cached);
    deckImagePurgeStaleFiles(dirname($cached), $cacheTtl);
    deckImageSend($cached, 'public, max-age=' . $httpMaxAge);
    exit;
}

$image = function_exists('imagecreatetruecolor') ? deckImageFile($deck, $lang, $siteUrl, $public && $cacheTtl > 0) : null;
if ($image === null) deckImageFail(500, 'Image unavailable');
$cacheHeader = !$public
    ? 'private, no-store'
    : ($version !== null && !$image['temporary'] && $httpMaxAge > 0 ? 'public, max-age=' . $httpMaxAge : 'public, max-age=300');
deckImageSend($image['file'], $cacheHeader);
if ($image['temporary']) @unlink($image['file']);
