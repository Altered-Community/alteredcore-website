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
    if ($code === 503) header('Retry-After: 60');
    echo $message;
    exit;
}

$lang = deckPreviewLang($_GET['lang'] ?? '');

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

$id      = (string)($_GET['id'] ?? '');
$version = preg_match('#^[0-9a-f]{10}$#', (string)($_GET['v'] ?? '')) ? (string)$_GET['v'] : null;
if (!deckPreviewValidId($id)) deckImageFail(404, 'Deck not found');

$siteUrl = deckImageSiteUrl();
$cached  = $version !== null ? deckImageCachePath($id, $lang, $version, $siteUrl) : null;
if ($cached !== null && is_file($cached)) {
    deckImageSend($cached, 'public, max-age=604800');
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
    in_array($status, [401, 403, 404], true) ? deckImageFail(404, 'Deck not found') : deckImageFail(503, 'Deck API unavailable');
}
$public = !empty($deck['isPublic']);
if (!$public && $serviceUser === null) deckImageFail(404, 'Deck not found');

$image = function_exists('imagecreatetruecolor') ? deckImageFile($deck, $lang, $siteUrl, $public) : null;
if ($image === null) deckImageFail(500, 'Image unavailable');
deckImageSend($image['file'], !$public ? 'private, no-store' : ($version !== null && !$image['temporary'] ? 'public, max-age=604800' : 'public, max-age=300'));
if ($image['temporary']) @unlink($image['file']);
