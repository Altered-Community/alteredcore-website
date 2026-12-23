<?php
// GET /api/cards/deck-oembed?id={deck}&lang={lang} — oEmbed of a public deck's page, linked from
// its <head> (includes/deck-preview/preview.php). Discord shows `author_name` above the embed's title and
// `provider_name` above it.
require_once dirname(__DIR__) . '/includes/deck-preview/preview.php';
require_once dirname(__DIR__, 3) . '/includes/api.php';

header('Content-Type: application/json; charset=UTF-8');

$id   = is_string($_GET['id'] ?? null) ? $_GET['id'] : '';
$lang = deckPreviewLang(is_string($_GET['lang'] ?? null) ? $_GET['lang'] : '');
$deck = deckPreviewFetch($id, $lang);
if ($deck === null || empty($deck['isPublic'])) {
    apiReply(404, ['error' => 'Deck not found']);
}

$hasConfiguredSiteUrl = defined('SITE_URL') && SITE_URL !== '';
$siteUrl              = deckPreviewSiteUrl();
$out                  = [
    'version'       => '1.0',
    'type'          => 'link',
    'title'         => trim((string)($deck['name'] ?? '')),
    'provider_name' => getSiteName(),
    'provider_url'  => ($siteUrl !== '' ? $siteUrl : '') . BASE_URL . '/',
];
$byLine = deckPreviewByLine($deck, $lang);
if ($byLine !== null) $out['author_name'] = $byLine;

if ($hasConfiguredSiteUrl) {
    header('Cache-Control: public, max-age=3600');
} elseif ($siteUrl !== '') {
    header('Vary: Host');
    header('Cache-Control: public, max-age=3600');
} else {
    header('Cache-Control: private, no-store');
}
echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
