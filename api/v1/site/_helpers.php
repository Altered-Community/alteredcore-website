<?php
/**
 * Shared helpers for `/api/v1/site/*` BFF endpoints.
 */

/** @return array<string, mixed> */
function spaSiteReadInput(): array
{
    $ct = (string)($_SERVER['CONTENT_TYPE'] ?? '');
    if (stripos($ct, 'application/json') !== false) {
        $raw = (string)file_get_contents('php://input');
        $decoded = json_decode($raw, true);
        if (is_array($decoded)) {
            return $decoded;
        }
    }
    return $_POST;
}

/** @return array<string, mixed> */
function spaSerializeNewsItem(array $news): array
{
    $isRss = ($news['source_type'] ?? 'native') === 'rss';
    $date = (string)($news['published_at'] ?? $news['created_at'] ?? '');
    $img = (string)($news['image'] ?? '');
    $imgUrl = $img !== ''
        ? (strpos($img, 'http') === 0 ? $img : assetUrl($img))
        : null;
    $youtubeUrl = !$isRss && !empty($news['youtube_url'])
        ? youtubeEmbedUrl((string)$news['youtube_url'])
        : null;

    return [
        'id'              => (int)($news['id'] ?? 0),
        'slug'            => (string)($news['slug'] ?? ''),
        'title'           => (string)($news['title'] ?? ''),
        'excerpt'         => (string)($news['excerpt'] ?? ''),
        'dateFormatted'   => formatDate($date),
        'dateIso'         => $date !== '' ? gmdate('c', strtotime($date) ?: time()) : '',
        'isPinned'        => !empty($news['is_pinned']),
        'isRss'           => $isRss,
        'rssLink'         => $isRss ? (string)($news['rss_link'] ?? '#') : null,
        'url'             => $isRss ? (string)($news['rss_link'] ?? '#') : newsUrl($news),
        'imageUrl'        => $imgUrl,
        'youtubeEmbedUrl' => $youtubeUrl,
        'categoryId'      => !empty($news['category_id']) ? (int)$news['category_id'] : null,
        'categoryName'    => (string)($news['category_name'] ?? ''),
        'sourceName'      => $isRss ? (string)($news['source_name'] ?? '') : getSiteName(),
    ];
}
