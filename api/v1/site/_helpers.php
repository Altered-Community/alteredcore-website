<?php
/**
 * Shared helpers for `/api/v1/site/*` BFF endpoints.
 */

/** @return array<string, mixed> */
function spaSiteReadInput(): array
{
    $json = apiJsonBody();
    return $json !== [] ? $json : $_POST;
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

/**
 * Emit a JSON response and, if any visible RSS feeds are stale, flush the
 * response to the client first (releasing the PHP session lock) and refresh
 * those feeds in the background before terminating.
 *
 * @param array<mixed> $payload
 */
function spaReplyAndRefreshRss(int $status, array $payload): never
{
    if (!function_exists('getRssFeedsNeedingRefresh') || !function_exists('fetchRssFeed')) {
        require_once dirname(__DIR__, 3) . '/includes/rss.php';
    }

    $rssQueue = getRssFeedsNeedingRefresh();
    if ($rssQueue === []) {
        apiReply($status, $payload);
        exit;
    }

    if (session_status() === PHP_SESSION_ACTIVE) {
        session_write_close();
    }

    $body = (string)json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    // Discard pending output buffers (e.g. jsonGzipHandler) so Content-Length matches the exact bytes sent.
    while (ob_get_level() > 0) {
        $prevLevel = ob_get_level();
        if (!@ob_end_clean() || ob_get_level() >= $prevLevel) {
            break;
        }
    }

    ignore_user_abort(true);
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    if (ob_get_level() === 0) {
        header('Content-Length: ' . strlen($body));
        header('Connection: close');
    }
    echo $body;

    if (function_exists('fastcgi_finish_request')) {
        fastcgi_finish_request();
    } else {
        if (ob_get_level() > 0) {
            @ob_end_flush();
        }
        flush();
    }

    foreach ($rssQueue as $feed) {
        if (!empty($feed['id'])) {
            try {
                fetchRssFeed((int)$feed['id']);
            } catch (\Throwable $e) {
                error_log('[rss-refresh] feed ' . (int)$feed['id'] . ' failed: ' . $e->getMessage());
            }
        }
    }

    exit;
}
