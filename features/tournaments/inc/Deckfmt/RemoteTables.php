<?php

namespace TournamentReports\Deckfmt;

/**
 * The Deckfmt tables CardApi publishes in the formats bucket (deckfmt/manifest.json:
 * {latest, versions: [{version, revision, path, sha256}]}), so a new set decodes
 * without a deploy. The tables are cached in the feature's data/ directory and the
 * manifest is read again at most every REFRESH_SECONDS, from a page that decodes a
 * blob. A table is used when it is newer than the one in use, matches its sha256
 * and keeps every code of the revision it replaces (DeckfmtConfig::cannotReplace);
 * anything else is logged and the tables in use stay, the embedded ones at worst.
 *
 * DECKFMT_MANIFEST_URL (config.local.php) overrides the manifest URL; '' turns the
 * published tables off.
 */
final class RemoteTables
{
    public const DEFAULT_MANIFEST_URL = 'https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/deckfmt/manifest.json';
    public const REFRESH_SECONDS = 600;

    public static function manifestUrl(): string
    {
        return defined('DECKFMT_MANIFEST_URL') ? (string) DECKFMT_MANIFEST_URL : self::DEFAULT_MANIFEST_URL;
    }

    public static function cachePath(): string
    {
        return dirname(__DIR__, 2) . '/data/deckfmt-tables.json';
    }

    /**
     * $embedded (version => table) with the published tables, read from the cache, refreshed when it is stale.
     *
     * @return array<int, array>
     */
    public static function merge(array $embedded): array
    {
        $url = self::manifestUrl();
        if ($url === '') {
            return $embedded;
        }
        $cache = self::readCache();
        if ($cache === null || time() - $cache['fetchedAt'] >= self::REFRESH_SECONDS) {
            // Fetch outside the cache lock so slow upstream I/O never blocks other workers.
            $refreshedTables = self::refresh($url, $embedded, $cache['tables'] ?? []);
            $path = self::cachePath();
            $lockPath = rtrim(sys_get_temp_dir(), '/\\') . '/ac-lock-' . md5($path) . '.lock';
            $lock = @fopen($lockPath, 'c');
            if ($lock !== false && flock($lock, LOCK_EX)) {
                try {
                    // Re-read inside lock in case another worker just refreshed.
                    $fresh = self::readCache();
                    if ($fresh !== null && time() - $fresh['fetchedAt'] < self::REFRESH_SECONDS) {
                        $cache = $fresh;
                    } else {
                        // A failed refresh keeps the cached tables and waits REFRESH_SECONDS before the next try.
                        $cache = ['fetchedAt' => time(), 'tables' => self::apply($fresh['tables'] ?? [], $refreshedTables)];
                        self::writeCache($cache);
                    }
                } finally {
                    flock($lock, LOCK_UN);
                    fclose($lock);
                }
            } else {
                if ($lock !== false) {
                    fclose($lock);
                }
                $cache = ['fetchedAt' => time(), 'tables' => $refreshedTables];
            }
        }
        return self::apply($embedded, $cache['tables']);
    }

    /**
     * $tables plus the $candidates (version => table) that are newer than, and compatible with, the table they replace.
     *
     * @return array<int, array>
     */
    public static function apply(array $tables, array $candidates): array
    {
        ksort($candidates);
        foreach ($candidates as $version => $table) {
            if (!self::isTable($table) || (int) $table['version'] !== (int) $version) {
                continue;
            }
            $known = $tables[(int) $version] ?? null;
            if ($known !== null && ((int) $table['revision'] <= (int) ($known['revision'] ?? 1)
                    || DeckfmtConfig::cannotReplace($known, $table) !== null)) {
                continue;
            }
            $tables[(int) $version] = $table;
        }
        return $tables;
    }

    /** A Deckfmt table: version, revision and valid non-empty sets, factions and rarities. */
    public static function isTable(mixed $table): bool
    {
        if (!is_array($table) || !is_int($table['version'] ?? null) || $table['version'] < 1
            || !is_int($table['revision'] ?? null) || $table['revision'] < 1
            || !is_bool($table['instanceNumberAppliesToAllRarities'] ?? null)) {
            return false;
        }
        foreach (['sets', 'factions', 'rarities'] as $key) {
            if (!is_array($table[$key] ?? null) || $table[$key] === []) {
                return false;
            }
        }
        if (array_key_exists('products', $table) && !is_array($table['products'])) {
            return false;
        }
        foreach ($table['sets'] as $set) {
            if (!is_array($set)
                || !is_int($set['id'] ?? null) || $set['id'] < 0
                || !is_string($set['code'] ?? null) || preg_match('/^[A-Z0-9]{1,16}$/', $set['code']) !== 1
                || !is_int($set['numberInFactionBits'] ?? null) || $set['numberInFactionBits'] < 1 || $set['numberInFactionBits'] > 24
                || !is_bool($set['legacyRarityBits'] ?? null)) {
                return false;
            }
        }
        foreach (['factions', 'rarities', 'products'] as $key) {
            foreach ($table[$key] ?? [] as $entry) {
                if (!is_array($entry)
                    || !is_int($entry['id'] ?? null) || $entry['id'] < 0
                    || !is_string($entry['code'] ?? null) || preg_match('/^[A-Z0-9]{1,16}$/', $entry['code']) !== 1) {
                    return false;
                }
            }
        }
        return true;
    }

    /**
     * The published tables newer than the ones in use ($embedded with $cached applied), added to $cached.
     *
     * @return array<int, array>
     */
    private static function refresh(string $manifestUrl, array $embedded, array $cached): array
    {
        $manifest = json_decode((string) self::fetch($manifestUrl), true);
        if (!is_array($manifest) || !is_array($manifest['versions'] ?? null)) {
            error_log('[tournaments] Deckfmt manifest not read from ' . $manifestUrl . ': the tables in use stay');
            return $cached;
        }
        $slash = strrpos($manifestUrl, '/');
        if ($slash === false) {
            error_log('[tournaments] Deckfmt manifest URL has no path separator: ' . $manifestUrl);
            return $cached;
        }
        $base    = substr($manifestUrl, 0, $slash + 1);
        $current = self::apply($embedded, $cached);
        foreach ($manifest['versions'] as $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $version  = $entry['version'] ?? null;
            $revision = $entry['revision'] ?? null;
            $path     = (string) ($entry['path'] ?? '');
            if (!is_int($version) || !is_int($revision) || preg_match('/^v\d{1,4}\.r\d{1,4}\.json$/', $path) !== 1) {
                continue;
            }
            $known = $current[$version] ?? null;
            if ($known !== null && (int) ($known['revision'] ?? 1) >= $revision) {
                continue;
            }
            $raw = self::fetch($base . $path);
            if ($raw === null) {
                continue;
            }
            if (!hash_equals(strtolower((string) ($entry['sha256'] ?? '')), hash('sha256', $raw))) {
                error_log("[tournaments] Deckfmt table $path refused: sha256 does not match the manifest");
                continue;
            }
            $table = json_decode($raw, true);
            if (!self::isTable($table) || $table['version'] !== $version || $table['revision'] !== $revision) {
                error_log("[tournaments] Deckfmt table $path refused: not the table the manifest lists");
                continue;
            }
            if ($known !== null && ($why = DeckfmtConfig::cannotReplace($known, $table)) !== null) {
                error_log("[tournaments] Deckfmt table $path refused: $why");
                continue;
            }
            $cached[$version]  = $table;
            $current[$version] = $table;
        }
        return $cached;
    }

    private static function fetch(string $url): ?string
    {
        if (preg_match('#^https?://#i', $url) !== 1) {
            return null;
        }
        if (!class_exists(\AcServiceClient::class)) {
            $clientPath = dirname(__DIR__, 4) . '/includes/service-client.php';
            if (is_file($clientPath)) {
                require_once $clientPath;
            } else {
                return null;
            }
        }
        $res = \AcServiceClient::default()->send(new \AcHttpRequest(
            'GET',
            $url,
            ['Accept: application/json'],
            null,
            4,
            2,
            false
        ));
        return $res->curlError === '' && $res->status === 200 && is_string($res->body) ? $res->body : null;
    }

    /** @return array{fetchedAt: int, tables: array}|null */
    private static function readCache(): ?array
    {
        $raw = @file_get_contents(self::cachePath());
        $cache = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($cache) || !is_int($cache['fetchedAt'] ?? null) || !is_array($cache['tables'] ?? null)) {
            return null;
        }
        return $cache;
    }

    private static function writeCache(array $cache): void
    {
        $path = self::cachePath();
        if (!is_dir(dirname($path))) {
            @mkdir(dirname($path), 0775, true);
        }
        $json = json_encode($cache, JSON_UNESCAPED_SLASHES);
        $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
        if ($json === false || @file_put_contents($tmp, $json, LOCK_EX) === false || !@rename($tmp, $path)) {
            @unlink($tmp);
            error_log('[tournaments] Deckfmt tables cache not written to ' . $path);
        }
    }
}
