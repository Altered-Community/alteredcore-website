<?php
/**
 * Shared SSRF URL validation and DNS-pinning helper.
 *
 * Consolidates binary IPv4/IPv6 public-address checks and fail-closed A+AAAA
 * DNS resolution returning CURLOPT_RESOLVE entries so HTTP callers using
 * AcServiceClient are immune to DNS rebinding TOCTOU.
 */

/**
 * True only when `$ip` is a globally routable public IPv4 or IPv6 address.
 *
 * Blocks:
 * - IPv4: 0.0.0.0/8, 10.0.0.0/8, 100.64.0.0/10 (CGNAT), 127.0.0.0/8,
 *   169.254.0.0/16, 172.16.0.0/12, 192.0.0.0/24, 192.168.0.0/16,
 *   198.18.0.0/15 (RFC 2544 benchmarking), >= 224.0.0.0 (multicast/reserved).
 * - IPv6: ::/128, ::1/128, ::ffff:0:0/96 (both dotted-quad and hex forms,
 *   recursively validated against the embedded IPv4), legacy ::a.b.c.d,
 *   100::/64 (discard), 2001:db8::/32 (documentation), fc00::/7 (ULA),
 *   fe80::/10 (link-local), fec0::/10 (deprecated site-local), ff00::/8 (multicast).
 */
function acIsPublicIp(string $ip): bool
{
    $trimmed = trim($ip, '[]');
    $bin = @inet_pton($trimmed);
    if ($bin === false) {
        return false;
    }

    if (strlen($bin) === 16) {
        // IPv4-mapped IPv6 (::ffff:0:0/96) — inet_pton normalizes both hex and dotted-quad.
        if (str_starts_with($bin, "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\xff\xff")) {
            $mapped = @inet_ntop(substr($bin, 12, 4));
            return is_string($mapped) && acIsPublicIp($mapped);
        }
        // Unspecified (::) and loopback (::1)
        if ($bin === str_repeat("\x00", 16) || $bin === str_repeat("\x00", 15) . "\x01") {
            return false;
        }
        // Legacy IPv4-compatible (::a.b.c.d)
        if (str_starts_with($bin, "\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00\x00")) {
            $mapped = @inet_ntop(substr($bin, 12, 4));
            return is_string($mapped) && acIsPublicIp($mapped);
        }
        $b0 = ord($bin[0]);
        $b1 = ord($bin[1]);
        // NAT64 well-known prefix 64:ff9b::/96 — validate embedded IPv4
        if (str_starts_with($bin, "\x00\x64\xff\x9b\x00\x00\x00\x00\x00\x00\x00\x00")) {
            $mapped = @inet_ntop(substr($bin, 12, 4));
            return is_string($mapped) && acIsPublicIp($mapped);
        }
        // Discard-only 100::/64
        if (str_starts_with($bin, "\x01\x00\x00\x00\x00\x00\x00\x00")) {
            return false;
        }
        // Documentation 2001:db8::/32
        if ($b0 === 0x20 && $b1 === 0x01 && ord($bin[2]) === 0x0d && ord($bin[3]) === 0xb8) {
            return false;
        }
        // Unique local address (ULA) fc00::/7
        if (($b0 & 0xfe) === 0xfc) {
            return false;
        }
        // Link-local fe80::/10 and deprecated site-local fec0::/10
        if ($b0 === 0xfe && ($b1 & 0xc0) === 0x80) {
            return false;
        }
        if ($b0 === 0xfe && ($b1 & 0xc0) === 0xc0) {
            return false;
        }
        // Multicast ff00::/8
        if ($b0 === 0xff) {
            return false;
        }
        return filter_var($trimmed, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
    }

    if (strlen($bin) !== 4) {
        return false;
    }

    $b0 = ord($bin[0]);
    $b1 = ord($bin[1]);
    $b2 = ord($bin[2]);

    // 0.0.0.0/8 (this network), 10.0.0.0/8 (RFC 1918), 127.0.0.0/8 (loopback)
    if ($b0 === 0 || $b0 === 10 || $b0 === 127) {
        return false;
    }
    // RFC 6598 Carrier-Grade NAT 100.64.0.0/10
    if ($b0 === 100 && $b1 >= 64 && $b1 <= 127) {
        return false;
    }
    // Link-local 169.254.0.0/16
    if ($b0 === 169 && $b1 === 254) {
        return false;
    }
    // RFC 1918 172.16.0.0/12 and 192.168.0.0/16
    if (($b0 === 172 && $b1 >= 16 && $b1 <= 31) || ($b0 === 192 && $b1 === 168)) {
        return false;
    }
    // IETF protocol assignments 192.0.0.0/24
    if ($b0 === 192 && $b1 === 0 && $b2 === 0) {
        return false;
    }
    // RFC 2544 benchmarking 198.18.0.0/15
    if ($b0 === 198 && ($b1 === 18 || $b1 === 19)) {
        return false;
    }
    // Multicast, reserved, broadcast >= 224.0.0.0
    if ($b0 >= 224) {
        return false;
    }

    return filter_var($trimmed, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) !== false;
}

/**
 * True if `$host` is an obviously local/internal hostname that must never be fetched.
 */
function acIsDisallowedHostname(string $host): bool
{
    $host = strtolower(rtrim(trim($host, '[]'), '.'));
    if ($host === '') {
        return true;
    }
    if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
        return false;
    }
    return $host === 'localhost'
        || str_ends_with($host, '.localhost')
        || str_ends_with($host, '.local')
        || str_ends_with($host, '.internal')
        || str_ends_with($host, '.home.arpa')
        || strpos($host, '.') === false;
}

/**
 * Format validated public IPs into `CURLOPT_RESOLVE` entries (`host:port:ip[,ip...]`).
 * IPv4 addresses are placed first for broad libcurl compatibility.
 *
 * @param string[] $ips
 * @return string[]
 */
function acBuildResolvePins(string $host, int $port, array $ips): array
{
    $host = strtolower(rtrim(trim($host, '[]'), '.'));
    if ($host === '' || filter_var($host, FILTER_VALIDATE_IP) !== false) {
        return [];
    }
    $v4 = [];
    $v6 = [];
    foreach ($ips as $ip) {
        if (!is_string($ip) || !acIsPublicIp($ip)) {
            continue;
        }
        $clean = trim($ip, '[]');
        if (str_contains($clean, ':')) {
            $v6[] = '[' . $clean . ']';
        } else {
            $v4[] = $clean;
        }
    }
    $ordered = array_values(array_unique(array_merge($v4, $v6)));
    if ($ordered === []) {
        return [];
    }
    return [$host . ':' . $port . ':' . implode(',', $ordered)];
}

/**
 * Resolve `$host` via A and AAAA records and return unique public IP strings,
 * failing closed (returning null) if unresolvable or if ANY resolved address is non-public.
 *
 * @param ?callable(string): string[] $dnsResolver Optional injectable resolver for tests.
 * @return string[]|null
 */
function acResolvePublicHostIps(string $host, ?callable $dnsResolver = null): ?array
{
    $host = strtolower(rtrim(trim($host, '[]'), '.'));
    if ($host === '') {
        return null;
    }
    if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
        return acIsPublicIp($host) ? [$host] : null;
    }
    if (acIsDisallowedHostname($host)) {
        return null;
    }

    if ($dnsResolver !== null) {
        $ips = array_values(array_filter(array_map('strval', (array)$dnsResolver($host)), static fn(string $s): bool => $s !== ''));
    } else {
        $ips = [];
        $hasV4 = false;
        if (function_exists('dns_get_record')) {
            $records = @dns_get_record($host, DNS_A | DNS_AAAA);
            if (is_array($records)) {
                foreach ($records as $rec) {
                    if (!empty($rec['ip']) && is_string($rec['ip'])) {
                        $ips[] = $rec['ip'];
                        $hasV4 = true;
                    } elseif (!empty($rec['ipv6']) && is_string($rec['ipv6'])) {
                        $ips[] = $rec['ipv6'];
                    }
                }
            }
        }
        if (!$hasV4) {
            $v4 = @gethostbynamel($host);
            if (is_array($v4)) {
                foreach ($v4 as $addr) {
                    if (is_string($addr) && $addr !== '') {
                        $ips[] = $addr;
                    }
                }
            }
        }
    }

    $ips = array_values(array_unique($ips));
    if ($ips === []) {
        return null;
    }
    foreach ($ips as $ip) {
        if (!acIsPublicIp($ip)) {
            return null;
        }
    }
    return $ips;
}

/**
 * Validate a URL against SSRF rules and resolve its A+AAAA addresses fail-closed.
 *
 * Returns null if rejected or unresolvable, else:
 *   `['url' => string, 'host' => string, 'port' => int, 'ips' => string[], 'resolvePins' => string[]]`
 *
 * @param string[] $allowedSchemes Lowercase schemes allowed (default `['http', 'https']`).
 * @param int[] $allowedPorts Allowed TCP ports (default `[80, 443]`).
 * @param bool $forbidQueryOrFragment When true, rejects URLs containing `?query` or `#fragment`.
 * @param ?callable(string): string[] $dnsResolver Optional injectable resolver for tests.
 * @return ?array{url: string, host: string, port: int, ips: string[], resolvePins: string[]}
 */
function acResolveSafeUrl(
    string $url,
    array $allowedSchemes = ['http', 'https'],
    array $allowedPorts = [80, 443],
    bool $forbidQueryOrFragment = false,
    ?callable $dnsResolver = null
): ?array {
    $url = trim($url);
    if ($url === '' || preg_match('/[\x00-\x1F\x7F\s]/', $url) === 1) {
        return null;
    }
    $parts = parse_url($url);
    if (!is_array($parts)) {
        return null;
    }
    $scheme = strtolower((string)($parts['scheme'] ?? ''));
    if (!in_array($scheme, $allowedSchemes, true)) {
        return null;
    }
    if (isset($parts['user']) || isset($parts['pass'])) {
        return null;
    }
    if ($forbidQueryOrFragment && (isset($parts['query']) || isset($parts['fragment']))) {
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
    if ($allowedPorts !== [] && !in_array($port, $allowedPorts, true)) {
        return null;
    }

    $ips = acResolvePublicHostIps($host, $dnsResolver);
    if ($ips === null) {
        return null;
    }

    return [
        'url'         => $url,
        'host'        => $host,
        'port'        => $port,
        'ips'         => $ips,
        'resolvePins' => acBuildResolvePins($host, $port, $ips),
    ];
}
