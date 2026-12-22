<?php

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
 * Blocks RFC 1918, loopback, link-local, RFC 6598 CGNAT (`100.64.0.0/10`), multicast,
 * reserved ranges, and IPv4-mapped IPv6 encodings (e.g. `::ffff:127.0.0.1`).
 */
function rssIsPublicIp(string $ip): bool
{
    $bin = @inet_pton($ip);
    if ($bin === false) {
        return false;
    }
    if (strlen($bin) === 16) {
        // Check IPv4-mapped (::ffff:a.b.c.d) and legacy IPv4-compatible (::a.b.c.d) forms.
        if (str_starts_with($bin, "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff")
            || (str_starts_with($bin, "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00") && $bin !== str_repeat("\x00", 16) && $bin !== str_repeat("\x00", 15) . "\x01")
        ) {
            $mapped = @inet_ntop(substr($bin, 12, 4));
            return is_string($mapped) && rssIsPublicIp($mapped);
        }
        return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
    }
    if (strlen($bin) !== 4) {
        return false;
    }
    $b0 = ord($bin[0]);
    $b1 = ord($bin[1]);
    // RFC 6598 Carrier-Grade NAT 100.64.0.0/10 (not excluded by PHP's NO_PRIV_RANGE | NO_RES_RANGE)
    if ($b0 === 100 && $b1 >= 64 && $b1 <= 127) {
        return false;
    }
    // RFC 2544 benchmarking 198.18.0.0/15, multicast/reserved >= 224.0.0.0, 0.0.0.0/8
    if ($b0 === 0 || ($b0 === 198 && ($b1 === 18 || $b1 === 19)) || $b0 >= 224) {
        return false;
    }
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
}

/**
 * Validate an RSS feed URL against SSRF and resolve its DNS addresses fail-closed.
 * Returns null if the scheme, host, port, or any resolved IP is disallowed or unresolvable.
 *
 * @param ?callable(string): string[] $dnsResolver Optional injectable resolver for tests.
 * @return ?array{url: string, host: string, port: int, ips: string[]}
 */
function rssResolveSafeUrl(string $url, ?callable $dnsResolver = null): ?array
{
    $url = trim($url);
    if ($url === '' || preg_match('/[\x00-\x1F\x7F\s]/', $url) === 1) {
        return null;
    }
    $parts = parse_url($url);
    if (!is_array($parts)) {
        return null;
    }
    $scheme = strtolower((string)($parts['scheme'] ?? ''));
    if ($scheme !== 'http' && $scheme !== 'https') {
        return null;
    }
    if (isset($parts['user']) || isset($parts['pass'])) {
        return null;
    }
    $rawHost = (string)($parts['host'] ?? '');
    if ($rawHost === '') {
        return null;
    }
    $host = strtolower(rtrim(trim($rawHost, '[]'), '.'));
    if ($host === '') {
        return null;
    }

    $port = isset($parts['port']) ? (int)$parts['port'] : ($scheme === 'https' ? 443 : 80);
    if ($port !== 80 && $port !== 443) {
        return null;
    }

    $isIp = filter_var($host, FILTER_VALIDATE_IP) !== false;
    if (!$isIp) {
        if ($host === 'localhost'
            || str_ends_with($host, '.localhost')
            || str_ends_with($host, '.local')
            || str_ends_with($host, '.internal')
            || str_ends_with($host, '.home.arpa')
            || strpos($host, '.') === false
        ) {
            return null;
        }
        if ($dnsResolver !== null) {
            $ips = array_values(array_filter(array_map('strval', $dnsResolver($host))));
        } else {
            $ips = [];
            $records = @dns_get_record($host, DNS_A | DNS_AAAA);
            if (is_array($records)) {
                foreach ($records as $rec) {
                    if (!empty($rec['ip']) && is_string($rec['ip'])) {
                        $ips[] = $rec['ip'];
                    } elseif (!empty($rec['ipv6']) && is_string($rec['ipv6'])) {
                        $ips[] = $rec['ipv6'];
                    }
                }
            }
            if ($ips === []) {
                $v4 = @gethostbynamel($host);
                if (is_array($v4)) {
                    $ips = $v4;
                }
            }
        }
    } else {
        $ips = [$host];
    }

    $ips = array_values(array_unique($ips));
    // Fail-closed: empty DNS result or ANY non-public resolved IP rejects the request.
    if ($ips === []) {
        return null;
    }
    foreach ($ips as $ip) {
        if (!rssIsPublicIp($ip)) {
            return null;
        }
    }

    return [
        'url'  => $url,
        'host' => $host,
        'port' => $port,
        'ips'  => $ips,
    ];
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
 * SSRF-safe RSS HTTP fetch with pinned DNS (`CURLOPT_RESOLVE`), no redirects,
 * HTTP 2xx check, and strict response byte cap (default 2 MiB).
 */
function rssSafeHttpFetch(string $url, int $maxBytes = 2097152, int $timeout = 10, ?callable $dnsResolver = null): ?string
{
    $resolved = rssResolveSafeUrl($url, $dnsResolver);
    if ($resolved === null || !function_exists('curl_init')) {
        return null;
    }

    // Prefer first IPv4 (else first IPv6) for broad libcurl CURLOPT_RESOLVE compatibility.
    $pinnedIp = $resolved['ips'][0];
    foreach ($resolved['ips'] as $candidate) {
        if (filter_var($candidate, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
            $pinnedIp = $candidate;
            break;
        }
    }
    $resolveIp = strpos($pinnedIp, ':') !== false ? '[' . $pinnedIp . ']' : $pinnedIp;
    $resolveEntry = $resolved['host'] . ':' . $resolved['port'] . ':' . $resolveIp;

    $ch = curl_init($resolved['url']);
    if ($ch === false) {
        return null;
    }

    $buffer = '';
    $tooLarge = false;
    curl_setopt_array($ch, [
        CURLOPT_HTTPGET        => true,
        CURLOPT_RETURNTRANSFER => false,
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS      => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_RESOLVE        => [$resolveEntry],
        CURLOPT_CONNECTTIMEOUT => min(5, max(1, $timeout)),
        CURLOPT_TIMEOUT        => max(1, $timeout),
        CURLOPT_ENCODING       => '',
        CURLOPT_USERAGENT      => 'alteredcore.org/rss-fetcher',
        CURLOPT_HTTPHEADER     => ['Accept: application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1'],
        CURLOPT_WRITEFUNCTION  => static function ($handle, string $chunk) use (&$buffer, &$tooLarge, $maxBytes): int {
            $len = strlen($chunk);
            if ((strlen($buffer) + $len) > $maxBytes) {
                $tooLarge = true;
                return 0;
            }
            $buffer .= $chunk;
            return $len;
        },
    ]);

    $ok = curl_exec($ch);
    $errno = curl_errno($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    unset($ch);

    if ($tooLarge || $ok === false || $errno !== 0 || $status < 200 || $status >= 300) {
        return null;
    }
    return trim($buffer) !== '' ? $buffer : null;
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
