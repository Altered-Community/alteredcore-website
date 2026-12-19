<?php

require_once __DIR__ . '/safe-url.php';
require_once __DIR__ . '/service-client.php';

/**
 * Extract a named field from a SimpleXML RSS/Atom item.
 *
 * Supports:
 *  - Regular element text: 'title', 'description', 'pubDate', etc.
 *  - Atom <link href="...">: field name 'link' checks href attribute first
 *  - Standard enclosure: 'enclosure' reads the url attribute
 *  - Media namespace images: 'media:content' or 'media:thumbnail' reads url attribute
 *  - WordPress/content namespace: 'content:encoded' extracts first <img src> from HTML
 */
function extractRssField(\SimpleXMLElement $item, string $fieldName): ?string
{
    if ($fieldName === '') return null;

    // Atom <link href="..." rel="alternate"/> vs RSS <link>URL</link>
    if ($fieldName === 'link') {
        if (!isset($item->link)) return null;
        // Try all <link> elements for rel="alternate" or any href
        $found = null;
        foreach ($item->link as $linkEl) {
            $href = (string)($linkEl['href'] ?? '');
            if ($href === '') continue;
            $rel = (string)($linkEl['rel'] ?? 'alternate');
            if ($rel === 'alternate' || $rel === '') return $href;
            if ($found === null) $found = $href;
        }
        if ($found !== null) return $found;
        // RSS 2.0 plain-text <link>
        $text = trim((string)$item->link);
        return $text !== '' ? $text : null;
    }

    // <enclosure url="..." type="image/jpeg" length="..."/>
    if ($fieldName === 'enclosure') {
        if (!isset($item->enclosure)) return null;
        $url = (string)($item->enclosure['url'] ?? '');
        return $url !== '' ? $url : null;
    }

    // media:content or media:thumbnail (Yahoo Media RSS namespace)
    // XPath is more reliable than children() + isset() for namespaced elements in SimpleXML
    if (strpos($fieldName, 'media:') === 0) {
        $localName = substr($fieldName, 6);
        if (preg_match('/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/', $localName) !== 1) {
            return null;
        }
        $mediaUris = [
            'http://search.yahoo.com/mrss/',
            'http://search.yahoo.com/mrss',
            'http://video.search.yahoo.com/mrss/',
            'http://video.search.yahoo.com/mrss',
        ];
        foreach ($mediaUris as $uri) {
            $item->registerXPathNamespace('media', $uri);
            $results = $item->xpath('media:' . $localName);
            if ($results && isset($results[0])) {
                $url = (string)($results[0]['url'] ?? '');
                return $url !== '' ? $url : null;
            }
        }
        return null;
    }

    // content:encoded (WordPress content namespace) — extract first <img src> from HTML body
    if ($fieldName === 'content:encoded') {
        $item->registerXPathNamespace('content', 'http://purl.org/rss/1.0/modules/content/');
        $nodes = $item->xpath('content:encoded');
        if (!$nodes || !isset($nodes[0])) return null;
        $html = (string)$nodes[0];
        if (preg_match('/<img\b[^>]+\bsrc=["\']([^"\'>\s]+)["\']/', $html, $m)) {
            return $m[1] !== '' ? $m[1] : null;
        }
        return null;
    }

    // Regular text element — reject unexpected characters/expressions in map_* fields
    if (preg_match('/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/', $fieldName) !== 1) {
        return null;
    }
    if (!isset($item->$fieldName)) return null;
    $val = trim((string)$item->$fieldName);
    return $val !== '' ? $val : null;
}

/**
 * True only when `$ip` is a globally routable public IPv4 or IPv6 address.
 * Delegates to the shared SSRF helper in `includes/safe-url.php`.
 */
function rssIsPublicIp(string $ip): bool
{
    return acIsPublicIp($ip);
}

/**
 * Validate an RSS feed URL against SSRF and resolve its DNS addresses fail-closed.
 * Returns null if the scheme, host, port, or any resolved IP is disallowed or unresolvable.
 *
 * @param ?callable(string): string[] $dnsResolver Optional injectable resolver for tests.
 * @return ?array{url: string, host: string, port: int, ips: string[], resolvePins: string[]}
 */
function rssResolveSafeUrl(string $url, ?callable $dnsResolver = null): ?array
{
    return acResolveSafeUrl($url, ['http', 'https'], [80, 443], false, $dnsResolver);
}

/**
 * Validate an RSS item `link` or `image` URL to allow only `http://` and `https://`.
 */
function rssSanitizeItemUrl(?string $url): ?string
{
    if ($url === null) {
        return null;
    }
    $trimmed = trim($url);
    if ($trimmed === '' || preg_match('/[\x00-\x1F\x7F]/', $trimmed) === 1) {
        return null;
    }
    $scheme = strtolower((string)parse_url($trimmed, PHP_URL_SCHEME));
    if ($scheme !== 'http' && $scheme !== 'https') {
        return null;
    }
    return $trimmed;
}

/**
 * SSRF-safe RSS HTTP fetch via AcServiceClient with pinned DNS (`CURLOPT_RESOLVE`),
 * no redirects, HTTP 2xx check, and strict response byte cap (default 2 MiB).
 */
function rssSafeHttpFetch(string $url, int $maxBytes = 2097152, int $timeout = 10, ?callable $dnsResolver = null): ?string
{
    $resolved = rssResolveSafeUrl($url, $dnsResolver);
    if ($resolved === null) {
        return null;
    }

    $req = new AcHttpRequest(
        'GET',
        $resolved['url'],
        [
            'User-Agent: alteredcore.org/rss-fetcher',
            'Accept: application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
        ],
        null,
        max(1, $timeout),
        min(5, max(1, $timeout)),
        false,
        null,
        null,
        false,
        true,
        false,
        max(1, $maxBytes),
        $resolved['resolvePins']
    );

    $res = AcServiceClient::default()->send($req);
    if (!$res->isOk() || $res->body === null) {
        return null;
    }
    return trim($res->body) !== '' ? $res->body : null;
}

/**
 * Fetch and cache items from a single RSS feed by its DB id.
 * If url_fr is set, fetches both URLs and stores items tagged by lang ('en'/'fr').
 * If url_fr is not set, stores items with lang='' (language-neutral).
 * Returns true on success, false on error.
 */
function fetchRssFeed(int $feedId): bool
{
    $lockPrefix = defined('DB_PREFIX') ? (string)DB_PREFIX : '';
    $lockPath = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'ac-rss-feed-' . md5($lockPrefix . ':' . $feedId) . '.lock';
    $lockFp = @fopen($lockPath, 'c');
    if ($lockFp !== false && !@flock($lockFp, LOCK_EX | LOCK_NB)) {
        @fclose($lockFp);
        return false;
    }

    try {
        $db   = getDB();
        $stmt = $db->prepare(q("SELECT * FROM {rss_feeds} WHERE id = :id"));
        $stmt->execute([':id' => $feedId]);
        $feed = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$feed) return false;

        $hasLangUrls = !empty($feed['url_fr']);

        // When switching to language-specific URLs, remove old language-neutral cache rows
        if ($hasLangUrls) {
            $db->prepare(q("DELETE FROM {rss_cache} WHERE feed_id = :id AND lang = ''"))
               ->execute([':id' => $feedId]);
        }

        $urlsToFetch = $hasLangUrls
            ? ['en' => (string)$feed['url'], 'fr' => (string)$feed['url_fr']]
            : ['' => (string)$feed['url']];

        $insertStmt = $db->prepare(q(
            "INSERT INTO {rss_cache} (feed_id, lang, guid, guid_hash, title, link, description, image, published_at)
             VALUES (:feed_id, :lang, :guid, :guid_hash, :title, :link, :description, :image, :published_at)
             ON DUPLICATE KEY UPDATE
                 title = VALUES(title), link = VALUES(link),
                 description = VALUES(description), image = VALUES(image),
                 published_at = VALUES(published_at), fetched_at = NOW()"
        ));

        $success = false;
        foreach ($urlsToFetch as $lang => $url) {
            $raw = rssSafeHttpFetch($url);
            if ($raw === null) continue;
            if (preg_match('/<!\s*(?:DOCTYPE|ENTITY)\b/i', $raw) === 1) continue;

            $prevErrors = libxml_use_internal_errors(true);
            $xml = simplexml_load_string($raw, 'SimpleXMLElement', LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING);
            libxml_clear_errors();
            libxml_use_internal_errors($prevErrors);
            if ($xml === false) continue;

            // Collect items: RSS 2.0 uses channel/item, Atom uses entry at root
            $items = [];
            if (isset($xml->channel->item)) {
                foreach ($xml->channel->item as $item) $items[] = $item;
            } elseif (isset($xml->entry)) {
                foreach ($xml->entry as $item) $items[] = $item;
            }

            foreach ($items as $item) {
                // Use <guid> (RSS) or <id> (Atom) for deduplication, fall back to link
                $guid = trim((string)($item->guid ?? $item->id ?? ''));
                if ($guid === '') {
                    $guid = extractRssField($item, (string)$feed['map_link']) ?? '';
                }
                if ($guid === '') continue;

                $title       = extractRssField($item, (string)$feed['map_title']) ?? '';
                $link        = rssSanitizeItemUrl(extractRssField($item, (string)$feed['map_link'])) ?? '';
                $description = extractRssField($item, (string)$feed['map_description']);
                $image       = (string)$feed['map_image'] !== ''
                    ? rssSanitizeItemUrl(extractRssField($item, (string)$feed['map_image']))
                    : null;

                $dateStr = extractRssField($item, (string)$feed['map_date']);
                if ($dateStr) {
                    $ts = strtotime($dateStr);
                    $publishedAt = $ts ? date('Y-m-d H:i:s', $ts) : date('Y-m-d H:i:s');
                } else {
                    $publishedAt = date('Y-m-d H:i:s');
                }

                $cleanDesc = $description !== null
                    ? mb_substr(trim(html_entity_decode(strip_tags($description), ENT_QUOTES | ENT_HTML5, 'UTF-8')), 0, 1000)
                    : null;

                $insertStmt->execute([
                    ':feed_id'      => $feedId,
                    ':lang'         => $lang,
                    ':guid'         => mb_substr($guid, 0, 2048),
                    ':guid_hash'    => md5($guid),
                    ':title'        => mb_substr($title, 0, 500),
                    ':link'         => mb_substr($link, 0, 2048),
                    ':description'  => $cleanDesc,
                    ':image'        => $image !== null ? mb_substr($image, 0, 2048) : null,
                    ':published_at' => $publishedAt,
                ]);
            }
            $success = true;
        }

        if ($success) {
            $db->prepare(q("UPDATE {rss_feeds} SET last_fetched_at = NOW() WHERE id = :id"))
               ->execute([':id' => $feedId]);
        } else {
            // Back off failed feeds for 5 minutes (or full refresh_minutes if smaller) so a
            // broken upstream never stalls every incoming worker in a thundering herd.
            $refreshMins = max(1, (int)($feed['refresh_minutes'] ?? 30));
            $backoffOffset = max(0, $refreshMins - 5);
            $db->prepare(q("UPDATE {rss_feeds} SET last_fetched_at = DATE_SUB(NOW(), INTERVAL :off MINUTE) WHERE id = :id"))
               ->execute([':off' => $backoffOffset, ':id' => $feedId]);
        }

        return $success;
    } finally {
        if ($lockFp !== false) {
            @flock($lockFp, LOCK_UN);
            @fclose($lockFp);
        }
    }
}

/**
 * Return all visible feeds whose cache is stale (never fetched or past refresh interval).
 */
function getRssFeedsNeedingRefresh(): array
{
    try {
        $db   = getDB();
        $stmt = $db->query(q(
            "SELECT id FROM {rss_feeds}
             WHERE is_visible = 1
               AND (last_fetched_at IS NULL
                    OR last_fetched_at < DATE_SUB(NOW(), INTERVAL refresh_minutes MINUTE))"
        ));
        return $stmt->fetchAll(PDO::FETCH_ASSOC);
    } catch (\Exception $e) {
        return [];
    }
}
