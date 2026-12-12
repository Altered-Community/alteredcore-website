<?php
/**
 * Shared helpers for `/api/v1/site/*` BFF endpoints.
 */

/** Safely coerce a scalar request value to string; arrays/objects/null return $default. */
function spaSiteStr(mixed $value, string $default = ''): string
{
    return is_scalar($value) ? (string)$value : $default;
}

/**
 * Seconds remaining on a session-scoped cooldown bucket (0 when inactive or no active session).
 */
function spaSiteCooldownRemaining(string $bucket, int $windowSecs): int
{
    if ($windowSecs <= 0 || session_status() !== PHP_SESSION_ACTIVE) {
        return 0;
    }
    $raw = $_SESSION['_ac_rl'][$bucket] ?? 0;
    $lastAt = is_int($raw) ? $raw : (is_numeric($raw) ? (int)$raw : 0);
    if ($lastAt <= 0) {
        return 0;
    }
    $elapsed = time() - $lastAt;
    return ($elapsed >= 0 && $elapsed < $windowSecs) ? ($windowSecs - $elapsed) : 0;
}

/** Record the current timestamp for a session-scoped cooldown bucket. */
function spaSiteMarkCooldown(string $bucket): void
{
    if (session_status() !== PHP_SESSION_ACTIVE) {
        return;
    }
    if (!isset($_SESSION['_ac_rl']) || !is_array($_SESSION['_ac_rl'])) {
        $_SESSION['_ac_rl'] = [];
    }
    $_SESSION['_ac_rl'][$bucket] = time();
}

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
        ? (preg_match('#^https?://#i', $img) ? $img : assetUrl($img))
        : null;
    $youtubeUrl = !$isRss && !empty($news['youtube_url'])
        ? youtubeEmbedUrl((string)$news['youtube_url'])
        : null;

    $rawRssLink = $isRss ? trim((string)($news['rss_link'] ?? '')) : '';
    $safeRssLink = ($isRss && preg_match('#^https?://#i', $rawRssLink) === 1) ? $rawRssLink : '#';

    return [
        'id'              => (int)($news['id'] ?? 0),
        'slug'            => (string)($news['slug'] ?? ''),
        'title'           => (string)($news['title'] ?? ''),
        'excerpt'         => (string)($news['excerpt'] ?? ''),
        'dateFormatted'   => formatDate($date),
        'dateIso'         => $date !== '' ? gmdate('c', strtotime($date) ?: time()) : '',
        'isPinned'        => !empty($news['is_pinned']),
        'isRss'           => $isRss,
        'rssLink'         => $isRss ? $safeRssLink : null,
        'url'             => $isRss ? $safeRssLink : newsUrl($news),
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

    $body = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE) ?: '{}';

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

    // Non-blocking queue lock prevents concurrent workers from piling up on stale RSS feeds.
    $lockPrefix = defined('DB_PREFIX') ? (string)DB_PREFIX : '';
    $lockPath = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'ac-rss-queue-' . md5($lockPrefix) . '.lock';
    $lockFp = @fopen($lockPath, 'c');
    if ($lockFp !== false && !@flock($lockFp, LOCK_EX | LOCK_NB)) {
        @fclose($lockFp);
        exit;
    }

    try {
        foreach ($rssQueue as $feed) {
            if (!empty($feed['id'])) {
                try {
                    fetchRssFeed((int)$feed['id']);
                } catch (\Throwable $e) {
                    error_log('[rss-refresh] feed ' . (int)$feed['id'] . ' failed: ' . $e->getMessage());
                }
            }
        }
    } finally {
        if ($lockFp !== false) {
            @flock($lockFp, LOCK_UN);
            @fclose($lockFp);
        }
    }

    exit;
}
