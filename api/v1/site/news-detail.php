<?php
require_once dirname(__DIR__, 3) . '/includes/shortcodes.php';
initLang();

$slug = is_string($_GET['slug'] ?? null) ? trim($_GET['slug']) : '';
$rawId = $_GET['id'] ?? 0;
$id = is_scalar($rawId) ? (int)$rawId : 0;
$isPreview = !empty($_GET['preview']) && adminHasSection('news');
$lang = getLang();
$uiLang = getUiLang();
if (session_status() === PHP_SESSION_ACTIVE) {
    session_write_close();
}

$news = null;
if ($slug !== '') {
    $news = getNewsBySlug($slug, !$isPreview);
} elseif ($id > 0) {
    $news = getNewsById($id, !$isPreview);
}

if (!$news) {
    apiReply(404, ['error' => 'News article not found.']);
}

$title = ($news['title_' . $lang] ?? '') ?: ($news['title_en'] ?? '');
$excerpt = ($news['excerpt_' . $lang] ?? '') ?: ($news['excerpt_en'] ?? '');
$content = ($news['content_' . $lang] ?? '') ?: ($news['content_en'] ?? '');
$date = (string)($news['published_at'] ?? $news['created_at'] ?? '');
$authors = newsPeople($news['authors'] ?? null);
$translators = newsPeople($news['translators'] ?? null);

$img = (string)($news['image'] ?? '');
$imageUrl = $img !== ''
    ? (preg_match('#^https?://#i', $img) ? $img : assetUrl($img))
    : null;

apiReply(200, [
    'id'              => (int)($news['id'] ?? 0),
    'slug'            => (string)($news['slug'] ?? ''),
    'title'           => (string)$title,
    'excerpt'         => (string)$excerpt,
    'contentHtml'     => renderShortcodes((string)$content),
    'imageUrl'        => $imageUrl,
    'youtubeEmbedUrl' => !empty($news['youtube_url']) ? youtubeEmbedUrl((string)$news['youtube_url']) : null,
    'dateFormatted'   => formatDate($date),
    'dateIso'         => $date !== '' ? gmdate('c', strtotime($date) ?: time()) : '',
    'categoryId'      => !empty($news['category_id']) ? (int)$news['category_id'] : null,
    'categoryName'    => (string)($news['category_name'] ?? ''),
    'siteName'        => getSiteName(),
    'authors'         => $authors ? formatPeopleList($authors, $uiLang) : '',
    'translators'     => $translators ? formatPeopleList($translators, $uiLang) : '',
]);
