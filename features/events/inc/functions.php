<?php
/**
 * Feature shared helpers for Réunion Events.
 *
 * Usage — include at the top of any page / admin / api file:
 *   require_once __DIR__ . '/../inc/functions.php';   // from pages/, admin/, or api/
 */

require_once dirname(__DIR__, 3) . '/includes/service-client.php';

define('RE_API_BASE_URL',        'https://altered-tournament-tools.com/api/v1');
define('RE_TOURNAMENT_BASE_URL', 'https://altered-tournament-tools.com/tournaments/');
define('RE_BGA_TOURNAMENT_BASE_URL', 'https://boardgamearena.com/tournament?id=');

/** BGA statuses shown on the site (open registration, planned, in progress — not finished). */
define('RE_BGA_ALLOWED_STATUSES', ['register', 'future', 'progress']);

/** IANA timezone for naive start_datetime values in scrape JSON (BGA scrape = Europe/Paris, CEST/CET). */
define('RE_BGA_DATETIME_SOURCE_TZ', 'Europe/Paris');

/** Deck format choices for admin “add tournament” form. */
define('RE_BGA_ADMIN_DECK_FORMATS', [
    'Standard All Uniques',
    'Standard No Unique',
    'Singleton No Unique',
    'Sandbox',
]);

/** Pace choices for admin “add tournament” form. */
define('RE_BGA_ADMIN_PACE_OPTIONS', [
    'Turn-Based',
    'Real-Time',
]);

/** Default bar color for Frontier seasons. */
define('RE_FRONTIER_DEFAULT_COLOR', '#2f6fed');

function reGetBgaJsonPath(): string
{
    return dirname(__DIR__) . '/data/bga-tournaments.json';
}

function reGetPhysTzCacheSeedPath(): string
{
    return dirname(__DIR__) . '/data/phys-tz-cache.json';
}

function reGetPhysTzCachePath(): string
{
    return rtrim(sys_get_temp_dir(), '/\\') . '/alteredcore-events/phys-tz-cache.json';
}

/**
 * Return a setting value, or $default if the key does not exist.
 */
function reGetSetting(string $key, string $default = ''): string
{
    return getSetting('re_' . $key, $default);
}

/**
 * Upsert a feature setting (insert or update on duplicate key).
 */
function reSaveSetting(string $key, string $value): void
{
    saveSetting('re_' . $key, $value);
}

/**
 * Get the API key from settings.
 */
function reGetApiKey(): string
{
    return reGetSetting('api_key', '');
}

/**
 * Normalize one Frontier season row. Returns null if invalid.
 *
 * @param array $raw
 * @param bool  $generateId When true and id is missing, create a new id
 */
function reNormalizeFrontierSeason(array $raw, bool $generateId = true): ?array
{
    $name = trim((string)($raw['name'] ?? ''));
    if ($name === '') {
        return null;
    }

    $start = trim((string)($raw['start_date'] ?? ''));
    $end   = trim((string)($raw['end_date'] ?? ''));
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $start) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $end)) {
        return null;
    }
    if ($start > $end) {
        return null;
    }

    $color = trim((string)($raw['color'] ?? ''));
    if ($color === '') {
        $color = RE_FRONTIER_DEFAULT_COLOR;
    }
    if (!preg_match('/^#[0-9A-Fa-f]{6}$/', $color)) {
        return null;
    }
    $color = '#' . strtolower(substr($color, 1));

    $id = trim((string)($raw['id'] ?? ''));
    if ($id === '' || !preg_match('/^[a-zA-Z0-9_-]{4,64}$/', $id)) {
        if (!$generateId) {
            return null;
        }
        $id = bin2hex(random_bytes(8));
    }

    return [
        'id'         => $id,
        'name'       => $name,
        'start_date' => $start,
        'end_date'   => $end,
        'color'      => $color,
    ];
}

/**
 * Load and normalize Frontier seasons from settings.
 *
 * @return array<int, array{id:string,name:string,start_date:string,end_date:string,color:string}>
 */
function reLoadFrontierSeasons(): array
{
    $raw = reGetSetting('frontier_seasons', '[]');
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        return [];
    }

    $out = [];
    foreach ($decoded as $row) {
        if (!is_array($row)) {
            continue;
        }
        $season = reNormalizeFrontierSeason($row, false);
        if ($season === null) {
            // Allow legacy rows missing id by regenerating once on load path callers that save
            $season = reNormalizeFrontierSeason($row, true);
        }
        if ($season !== null) {
            $out[] = $season;
        }
    }

    usort($out, static function (array $a, array $b): int {
        if ($a['start_date'] === $b['start_date']) {
            return strcmp($a['name'], $b['name']);
        }
        return strcmp($a['start_date'], $b['start_date']);
    });

    return array_values($out);
}

/**
 * Frontier season covering a calendar date, or null if none (seasons do not overlap).
 *
 * @param string $date Y-m-d
 */
function reFrontierSeasonForDate(string $date, ?array $seasons = null): ?array
{
    $date = substr(trim($date), 0, 10);
    if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $date)) {
        return null;
    }
    foreach ($seasons ?? reLoadFrontierSeasons() as $season) {
        if (!is_array($season)) {
            continue;
        }
        $start = (string)($season['start_date'] ?? '');
        $end   = (string)($season['end_date'] ?? '');
        if ($start !== '' && $end !== '' && $date >= $start && $date <= $end) {
            return $season;
        }
    }
    return null;
}

/**
 * Persist Frontier seasons JSON to settings.
 *
 * @param array $seasons
 */
function reSaveFrontierSeasons(array $seasons): bool
{
    $normalized = [];
    foreach ($seasons as $row) {
        if (!is_array($row)) {
            continue;
        }
        $season = reNormalizeFrontierSeason($row, true);
        if ($season !== null) {
            $normalized[] = $season;
        }
    }

    usort($normalized, static function (array $a, array $b): int {
        if ($a['start_date'] === $b['start_date']) {
            return strcmp($a['name'], $b['name']);
        }
        return strcmp($a['start_date'], $b['start_date']);
    });

    $json = json_encode(array_values($normalized), JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        return false;
    }
    reSaveSetting('frontier_seasons', $json);
    return true;
}

/**
 * Upsert one Frontier season into the stored list.
 *
 * @param array $raw
 * @return array{ok:bool,error?:string,seasons?:array}
 */
function reUpsertFrontierSeason(array $raw): array
{
    $season = reNormalizeFrontierSeason($raw, empty($raw['id']));
    if ($season === null) {
        return ['ok' => false, 'error' => 'invalid'];
    }

    $seasons = reLoadFrontierSeasons();
    $found = false;
    foreach ($seasons as $i => $existing) {
        if ($existing['id'] === $season['id']) {
            $seasons[$i] = $season;
            $found = true;
            break;
        }
    }
    if (!$found) {
        $seasons[] = $season;
    }

    if (!reSaveFrontierSeasons($seasons)) {
        return ['ok' => false, 'error' => 'save_failed'];
    }

    return ['ok' => true, 'seasons' => reLoadFrontierSeasons()];
}

/**
 * Delete a Frontier season by id.
 *
 * @return array{ok:bool,error?:string,seasons?:array}
 */
function reDeleteFrontierSeason(string $id): array
{
    $id = trim($id);
    if ($id === '') {
        return ['ok' => false, 'error' => 'missing_id'];
    }

    $seasons = reLoadFrontierSeasons();
    $next = array_values(array_filter($seasons, static function (array $s) use ($id): bool {
        return $s['id'] !== $id;
    }));

    if (count($next) === count($seasons)) {
        return ['ok' => false, 'error' => 'not_found'];
    }

    if (!reSaveFrontierSeasons($next)) {
        return ['ok' => false, 'error' => 'save_failed'];
    }

    return ['ok' => true, 'seasons' => $next];
}

function reEventBrandUploadDir(): string
{
    // features/events/inc → site root
    return dirname(__DIR__, 3) . '/uploads/p_reunion-events/brands/';
}

function reCacheBustedUrl(string $absPath, string $relUrl): string
{
    $v = is_file($absPath) ? (int)filemtime($absPath) : time();

    return rtrim(BASE_URL, '/') . $relUrl . '?v=' . $v;
}

function reUploadedLogoUrl(string $filename): string
{
    $filename = basename($filename);

    return reCacheBustedUrl(
        reEventBrandUploadDir() . $filename,
        '/uploads/p_reunion-events/brands/' . rawurlencode($filename)
    );
}

function reEventBrandLogoUrl(array $brand): string
{
    $file = basename((string)($brand['logo_file'] ?? ''));
    if ($file !== '' && is_file(reEventBrandUploadDir() . $file)) {
        return reUploadedLogoUrl($file);
    }

    return '';
}

function reFrontierLogoUrl(): string
{
    $file = basename(reGetSetting('frontier_logo_file', ''));
    if ($file !== '' && is_file(reEventBrandUploadDir() . $file)) {
        return reUploadedLogoUrl($file);
    }

    return '';
}

function reDeleteUploadedLogoFile(?string $filename): void
{
    $filename = basename((string)$filename);
    if ($filename === '' || strpos($filename, '.') === false) {
        return;
    }
    $path = reEventBrandUploadDir() . $filename;
    if (is_file($path)) {
        @unlink($path);
    }
}

/**
 * Store an uploaded logo. Returns ['ok'=>true,'filename'=>...] or an error.
 *
 * @param array $file $_FILES entry
 */
function reStoreUploadedLogo(array $file, string $basename): array
{
    $uploadErr = $file['error'] ?? UPLOAD_ERR_NO_FILE;
    if ($uploadErr === UPLOAD_ERR_NO_FILE) {
        return ['ok' => false, 'error' => 'empty_file'];
    }
    $err = validateImageUpload($file);
    if ($err !== null) {
        return ['ok' => false, 'error' => 'invalid_image', 'message' => $err];
    }
    if (empty($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
        return ['ok' => false, 'error' => 'empty_file'];
    }

    $dir = reEventBrandUploadDir();
    if (!is_dir($dir) && !mkdir($dir, 0755, true) && !is_dir($dir)) {
        return ['ok' => false, 'error' => 'save_fail'];
    }

    $ext = imageExtFromMime($file['tmp_name']);
    $safeBase = preg_replace('/[^a-zA-Z0-9_-]/', '', $basename) ?: 'logo';
    $filename = $safeBase . '_' . bin2hex(random_bytes(3)) . '.' . $ext;
    if (!move_uploaded_file($file['tmp_name'], $dir . $filename)) {
        return ['ok' => false, 'error' => 'save_fail'];
    }

    return ['ok' => true, 'filename' => $filename];
}

/**
 * @return array{id:string,name:string,match_name:string,match_series:string,source:string,show_every_weekday:bool,logo_file:string}|null
 */
function reNormalizeEventBrand(array $raw, bool $generateId = true): ?array
{
    $name = trim((string)($raw['name'] ?? ''));
    if ($name === '') {
        return null;
    }

    $matchName   = trim((string)($raw['match_name'] ?? ''));
    $matchSeries = trim((string)($raw['match_series'] ?? ''));
    $showWeekday = !empty($raw['show_every_weekday']) || !empty($raw['show_every_monday']);
    if ($matchName === '' && $matchSeries === '' && !$showWeekday) {
        return null;
    }

    $source = trim((string)($raw['source'] ?? 'all'));
    if (!in_array($source, ['all', 'bga', 'physical'], true)) {
        $source = 'all';
    }

    $id = trim((string)($raw['id'] ?? ''));
    if ($id === '' || !preg_match('/^[a-zA-Z0-9_-]{2,64}$/', $id)) {
        if (!$generateId) {
            return null;
        }
        $id = 'b' . bin2hex(random_bytes(6));
    }

    $logoFile = basename(trim((string)($raw['logo_file'] ?? '')));
    if ($logoFile !== '' && !preg_match('/^[a-zA-Z0-9._-]+$/', $logoFile)) {
        $logoFile = '';
    }

    return [
        'id'                => $id,
        'name'              => mb_substr($name, 0, 120),
        'match_name'        => mb_substr($matchName, 0, 120),
        'match_series'      => mb_substr($matchSeries, 0, 120),
        'source'             => $source,
        'show_every_weekday' => $showWeekday,
        'logo_file'          => $logoFile,
    ];
}

function reHydrateEventBrand(array $brand): array
{
    $brand['logo_url'] = reEventBrandLogoUrl($brand);

    return $brand;
}

/**
 * @return array<int, array<string,mixed>>
 */
function reLoadEventBrands(): array
{
    $raw = reGetSetting('event_brands', '');
    $decoded = $raw === '' ? [] : json_decode($raw, true);
    $rows = [];
    if (is_array($decoded)) {
        foreach ($decoded as $row) {
            if (!is_array($row)) {
                continue;
            }
            $brand = reNormalizeEventBrand($row, false);
            if ($brand !== null) {
                $rows[] = $brand;
            }
        }
    }

    return array_map('reHydrateEventBrand', $rows);
}

/**
 * Public calendar payload for event-brand logos.
 *
 * @return array<int, array<string,mixed>>
 */
function reEventBrandsForJs(): array
{
    $out = [];
    foreach (reLoadEventBrands() as $brand) {
        if (empty($brand['logo_url'])) {
            continue;
        }
        $out[] = [
            'id'                => $brand['id'],
            'name'              => $brand['name'],
            'match_name'        => $brand['match_name'],
            'match_series'      => $brand['match_series'],
            'source'            => $brand['source'],
            'show_every_weekday' => !empty($brand['show_every_weekday']),
            'logo_url'           => $brand['logo_url'],
        ];
    }

    return $out;
}

function reSaveEventBrands(array $brands): bool
{
    $normalized = [];
    foreach ($brands as $row) {
        if (!is_array($row)) {
            continue;
        }
        $brand = reNormalizeEventBrand($row, true);
        if ($brand !== null) {
            $normalized[] = $brand;
        }
    }

    $persist = [];
    foreach ($normalized as $brand) {
        $persist[] = [
            'id'                => $brand['id'],
            'name'              => $brand['name'],
            'match_name'        => $brand['match_name'],
            'match_series'      => $brand['match_series'],
            'source'            => $brand['source'],
            'show_every_weekday' => $brand['show_every_weekday'] ? 1 : 0,
            'logo_file'         => $brand['logo_file'],
        ];
    }

    $json = json_encode(array_values($persist), JSON_UNESCAPED_UNICODE);
    if ($json === false) {
        return false;
    }
    reSaveSetting('event_brands', $json);

    return true;
}

/**
 * @param array $raw
 * @param array|null $file $_FILES entry or null
 * @return array{ok:bool,error?:string}
 */
function reUpsertEventBrand(array $raw, ?array $file = null): array
{
    $brands = reLoadEventBrands();
    $incomingId = trim((string)($raw['id'] ?? ''));
    $existing = null;
    foreach ($brands as $b) {
        if ($incomingId !== '' && $b['id'] === $incomingId) {
            $existing = $b;
            break;
        }
    }

    if ($existing !== null) {
        $raw['logo_file'] = $existing['logo_file'] ?? '';
        if (empty($raw['id'])) {
            $raw['id'] = $existing['id'];
        }
    }

    $hasNewFile = is_array($file)
        && (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE || !empty($file['tmp_name']));
    if ($existing === null && !$hasNewFile) {
        return ['ok' => false, 'error' => 'empty_file'];
    }

    $brand = reNormalizeEventBrand($raw, $existing === null);
    if ($brand === null) {
        return ['ok' => false, 'error' => 'invalid'];
    }
    if ($existing !== null) {
        $brand['id'] = $existing['id'];
        $brand['logo_file'] = $existing['logo_file'] ?? '';
    }

    $previousLogoFile = '';
    $newLogoFile      = '';
    if ($hasNewFile) {
        $stored = reStoreUploadedLogo($file, 'brand_' . $brand['id']);
        if (empty($stored['ok'])) {
            return ['ok' => false, 'error' => $stored['error'] ?? 'save_fail'];
        }
        $previousLogoFile   = $brand['logo_file'];
        $newLogoFile        = (string)$stored['filename'];
        $brand['logo_file'] = $newLogoFile;
    }

    $replaced = false;
    foreach ($brands as $i => $b) {
        if ($b['id'] === $brand['id']) {
            $brands[$i] = $brand;
            $replaced = true;
            break;
        }
    }
    if (!$replaced) {
        $brands[] = $brand;
    }

    if (!reSaveEventBrands($brands)) {
        if ($newLogoFile !== '' && $newLogoFile !== $previousLogoFile) {
            reDeleteUploadedLogoFile($newLogoFile);
        }
        return ['ok' => false, 'error' => 'save_fail'];
    }

    if ($previousLogoFile !== '' && $previousLogoFile !== $newLogoFile) {
        reDeleteUploadedLogoFile($previousLogoFile);
    }

    return ['ok' => true];
}

function reDeleteEventBrand(string $id): array
{
    $id = trim($id);
    if ($id === '') {
        return ['ok' => false, 'error' => 'not_found'];
    }

    $brands = reLoadEventBrands();
    $found = null;
    $next = [];
    foreach ($brands as $b) {
        if ($b['id'] === $id) {
            $found = $b;
            continue;
        }
        $next[] = $b;
    }
    if ($found === null) {
        return ['ok' => false, 'error' => 'not_found'];
    }

    if (!reSaveEventBrands($next)) {
        return ['ok' => false, 'error' => 'save_fail'];
    }
    reDeleteUploadedLogoFile($found['logo_file'] ?? '');

    return ['ok' => true];
}

function reSaveFrontierLogo(?array $file): array
{
    if (!is_array($file) || (($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE && empty($file['tmp_name']))) {
        return ['ok' => false, 'error' => 'empty_file'];
    }
    $stored = reStoreUploadedLogo($file, 'frontier');
    if (empty($stored['ok'])) {
        return ['ok' => false, 'error' => $stored['error'] ?? 'save_fail'];
    }
    $old = reGetSetting('frontier_logo_file', '');
    reSaveSetting('frontier_logo_file', $stored['filename']);
    if ($old !== '' && $old !== $stored['filename']) {
        reDeleteUploadedLogoFile($old);
    }

    return ['ok' => true];
}

function reRestoreFrontierLogo(): array
{
    $old = reGetSetting('frontier_logo_file', '');
    reSaveSetting('frontier_logo_file', '');
    reDeleteUploadedLogoFile($old);

    return ['ok' => true];
}

/**
 * Make an API request to Altered Tournament Tools.
 *
 * @param string $endpoint The API endpoint (e.g., 'tournaments/upcoming')
 * @param array $params Query parameters (GET) or request body (POST)
 * @param bool $post When true, sends a JSON POST request instead of GET
 * @return array|null The decoded JSON response, or null on error
 */
function reApiRequest(string $endpoint, array $params = [], bool $post = false, ?string $apiKeyOverride = null): ?array
{
    $url     = RE_API_BASE_URL . '/' . ltrim($endpoint, '/');
    $headers = [];
    $apiKey  = $apiKeyOverride !== null ? $apiKeyOverride : reGetApiKey();
    if (!empty($apiKey)) {
        $headers[] = 'X-API-Key: ' . $apiKey;
    }

    if ($post) {
        $res = acServiceRequest(AcHttpRequest::json('POST', $url, $params, null, 'application/json', $headers, 15));
    } else {
        if (!empty($params)) {
            $url .= '?' . http_build_query($params);
        }
        $res = acServiceRequest(new AcHttpRequest('GET', $url, array_merge(['Accept: application/json'], $headers), null, 15, 5));
    }

    return $res->status === 200 ? $res->json() : null;
}

const RE_NOMINATIM_USER_AGENT = 'AlteredCore/1.0 (+https://altered.re)';

/**
 * Instance-scoped tag preventing temp-cache collisions across installs on the same host.
 */
function reTempScopeHash(): string
{
    $prefix = defined('DB_PREFIX') ? (string)DB_PREFIX : '';
    return substr(hash('sha256', $prefix . '|' . __DIR__), 0, 12);
}

/**
 * Return the temp-file path for caching ATT upcoming tournaments responses.
 */
function reUpcomingCachePath(): string
{
    return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-re-upcoming-' . reTempScopeHash() . '.json';
}

/**
 * Fetch upcoming tournaments from the API (with short flock-protected temp cache).
 *
 * @param int $limit Maximum number of tournaments to fetch
 * @param int $offset Offset for pagination
 * @param int $cacheTtl Cache TTL in seconds (0 disables cache)
 * @return array|null The API response array, or null on error
 */
function reGetUpcomingTournaments(int $limit = 50, int $offset = 0, int $cacheTtl = 300): ?array
{
    $key = $limit . ':' . $offset;
    $path = reUpcomingCachePath();
    if ($cacheTtl > 0) {
        $cached = reReadExpiringTempCache($path);
        if (isset($cached[$key]['val']) && is_array($cached[$key]['val'])) {
            return $cached[$key]['val'];
        }
    }
    $result = reApiRequest('tournaments/upcoming', [
        'limit'  => $limit,
        'offset' => $offset,
    ]);
    if ($result !== null && $cacheTtl > 0) {
        reUpdateExpiringTempCache($path, static function (array $entries) use ($key, $result, $cacheTtl): array {
            $entries[$key] = ['exp' => time() + $cacheTtl, 'val' => $result];
            return $entries;
        }, 20);
    }
    return $result;
}

/**
 * Format a tournament date for display.
 *
 * @param string $dateStr ISO date string
 * @param string $lang Language code ('fr', 'en', 'de', 'es', 'it')
 * @return string Formatted date
 */
function reFormatDate(string $dateStr, string $lang = 'fr'): string
{
    try {
        $date = new DateTime($dateStr);
    } catch (Exception $e) {
        return $dateStr;
    }

    // Only show time if the source string actually contains a time component
    $hasTime = (bool) preg_match('/T\d{2}:\d{2}/', $dateStr);

    if (class_exists('IntlDateFormatter')) {
        $localeMap = ['fr' => 'fr_FR', 'de' => 'de_DE', 'es' => 'es_ES', 'it' => 'it_IT', 'en' => 'en_US'];
        $locale    = $localeMap[$lang] ?? 'en_US';
        $timeFmt   = $hasTime ? IntlDateFormatter::SHORT : IntlDateFormatter::NONE;
        $formatter = new IntlDateFormatter(
            $locale,
            IntlDateFormatter::LONG,
            $timeFmt,
            $date->getTimezone()
        );
        $formatted = $formatter->format($date);
        return is_string($formatted) ? $formatted : $dateStr;
    }

    $day   = (int) $date->format('j');
    $month = (int) $date->format('n');
    $year  = $date->format('Y');
    $time  = $date->format('H:i');

    if ($lang === 'fr') {
        $months = ['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
        $label  = $day . ' ' . $months[$month - 1] . ' ' . $year;
        return $hasTime ? "$label à $time" : $label;
    }

    if ($lang === 'de') {
        $months = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
        $label  = $day . '. ' . $months[$month - 1] . ' ' . $year;
        return $hasTime ? "$label um $time Uhr" : $label;
    }

    if ($lang === 'es') {
        $months = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
        $label  = $day . ' de ' . $months[$month - 1] . ' de ' . $year;
        return $hasTime ? "$label a las $time" : $label;
    }

    if ($lang === 'it') {
        $months = ['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
        $label  = $day . ' ' . $months[$month - 1] . ' ' . $year;
        return $hasTime ? "$label alle $time" : $label;
    }

    return $hasTime
        ? $date->format('F j, Y \a\t g:i A')
        : $date->format('F j, Y');
}

/**
 * Load the geocoded timezone cache from runtime temp storage (falling back to
 * the shipped seed file under features/events/data/ so git stays clean).
 *
 * @return array<string, string> Map of location string → IANA timezone
 */
function rePhysLoadTzCache(): array
{
    static $memoPath = null;
    static $memoSig  = null;
    static $memoData = [];

    $runtimePath = reGetPhysTzCachePath();
    $path = is_file($runtimePath) ? $runtimePath : reGetPhysTzCacheSeedPath();
    if (!file_exists($path)) {
        $memoPath = $path;
        $memoSig  = null;
        $memoData = [];
        return [];
    }
    $sig = ((string)@filemtime($path)) . ':' . ((string)@filesize($path));
    if ($memoPath === $path && $memoSig === $sig) {
        return $memoData;
    }
    $data = json_decode((string) file_get_contents($path), true);
    $memoPath = $path;
    $memoSig  = $sig;
    $memoData = is_array($data) ? $data : [];
    return $memoData;
}

/**
 * Atomically write contents to $path via a locked sibling temporary file + rename.
 */
function reWriteFileAtomic(string $path, string $contents): bool
{
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true)) {
        return false;
    }
    $tmp = $path . '.' . bin2hex(random_bytes(4)) . '.tmp';
    if (@file_put_contents($tmp, $contents, LOCK_EX) === false) {
        @unlink($tmp);
        return false;
    }
    if (!@rename($tmp, $path)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

/**
 * Buffer/flush helper for batching timezone cache writes across a loop (e.g. api/state.php).
 */
function rePhysTzCacheBatchBuffer(?array $merge = null, ?bool $setActive = null): array
{
    static $active = false;
    static $pending = [];
    if ($setActive !== null) {
        $active = $setActive;
        if ($active) {
            $pending = [];
        }
    }
    if ($merge !== null) {
        $pending = array_merge($pending, $merge);
    }
    return ['active' => $active, 'pending' => $pending];
}

function rePhysBeginTzCacheBatch(): void
{
    rePhysTzCacheBatchBuffer(null, true);
}

function rePhysFlushTzCacheBatch(): void
{
    $state = rePhysTzCacheBatchBuffer(null, false);
    if ($state['pending'] !== []) {
        rePhysSaveTzCache($state['pending'], 2000, true);
    }
}

/**
 * Persist the timezone cache to runtime temp storage under an exclusive flock() (bounded to $maxEntries).
 *
 * @param array<string, string> $cache
 */
function rePhysSaveTzCache(array $cache, int $maxEntries = 2000, bool $forceFlush = false): void
{
    if (!$forceFlush && rePhysTzCacheBatchBuffer()['active']) {
        rePhysTzCacheBatchBuffer($cache);
        return;
    }
    $path = reGetPhysTzCachePath();
    $dir  = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
        return;
    }
    $lock = @fopen($path . '.lock', 'c');
    if ($lock !== false) {
        flock($lock, LOCK_EX);
    }
    try {
        $diskPath = is_file($path) ? $path : reGetPhysTzCacheSeedPath();
        if (is_file($diskPath)) {
            $disk = json_decode((string)@file_get_contents($diskPath), true);
            if (is_array($disk)) {
                $cache = array_merge($disk, $cache);
            }
        }
        if (count($cache) > $maxEntries) {
            $cache = array_slice($cache, -$maxEntries, null, true);
        }
        $json = json_encode($cache, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE);
        if ($json !== false) {
            reWriteFileAtomic($path, $json);
        }
    } finally {
        if ($lock !== false) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}

/**
 * Return the temp-file path for negative Nominatim venue geocode caching.
 */
function rePhysTzNegativeCachePath(): string
{
    return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-re-tz-fail-' . reTempScopeHash() . '.json';
}

/**
 * Return the temp-file path for positive Nominatim city geocode caching.
 */
function reCityGeocodeCachePath(): string
{
    return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-re-city-geo-' . reTempScopeHash() . '.json';
}

/**
 * Return the temp-file path for negative Nominatim city geocode caching (separate from positive entries
 * so 200 valid cached cities never evict short-TTL negative entries).
 */
function reCityGeocodeNegativeCachePath(): string
{
    return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-re-city-geo-neg-' . reTempScopeHash() . '.json';
}

/**
 * Return the temp-file path for cross-request Nominatim rate-limit tracking.
 */
function reNominatimQuotaPath(): string
{
    return rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'alteredcore-re-nominatim-rl-' . reTempScopeHash() . '.json';
}

/**
 * Read an expiring JSON cache file, pruning expired entries.
 *
 * @return array<string, array<string, mixed>>
 */
function reReadExpiringTempCache(string $path, ?int $now = null): array
{
    $now = $now ?? time();
    if (!is_file($path)) {
        return [];
    }
    $raw = @file_get_contents($path);
    if (!is_string($raw) || $raw === '') {
        return [];
    }
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        return [];
    }
    $valid = [];
    foreach ($data as $k => $entry) {
        if (is_string($k) && is_array($entry) && isset($entry['exp']) && is_int($entry['exp']) && $entry['exp'] > $now) {
            $valid[$k] = $entry;
        }
    }
    return $valid;
}

/**
 * Write a bounded expiring JSON cache file atomically under an exclusive flock().
 *
 * @param array<string, array<string, mixed>> $entries
 */
function reWriteExpiringTempCache(string $path, array $entries, int $maxEntries = 200): void
{
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
        return;
    }
    $lock = @fopen($path . '.lock', 'c');
    if ($lock !== false) {
        flock($lock, LOCK_EX);
    }
    try {
        if (count($entries) > $maxEntries) {
            // Reverse before stable uasort so newly inserted entries win ties when `exp` timestamps match.
            $entries = array_reverse($entries, true);
            uasort($entries, static fn(array $a, array $b): int => ((int)($b['exp'] ?? 0)) <=> ((int)($a['exp'] ?? 0)));
            $entries = array_slice($entries, 0, $maxEntries, true);
        }
        $json = json_encode($entries, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json !== false) {
            reWriteFileAtomic($path, $json);
        }
    } finally {
        if ($lock !== false) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}

/**
 * Perform a locked read-modify-write update on a bounded expiring JSON cache file.
 *
 * @param callable(array<string, array<string, mixed>>): array<string, array<string, mixed>> $mutator
 */
function reUpdateExpiringTempCache(string $path, callable $mutator, int $maxEntries = 200, ?int $now = null): void
{
    $dir = dirname($path);
    if (!is_dir($dir) && !@mkdir($dir, 0755, true) && !is_dir($dir)) {
        return;
    }
    $lock = @fopen($path . '.lock', 'c');
    if ($lock !== false) {
        flock($lock, LOCK_EX);
    }
    try {
        $entries = reReadExpiringTempCache($path, $now);
        $entries = $mutator($entries);
        if (count($entries) > $maxEntries) {
            // Reverse before stable uasort so newly inserted entries win ties when `exp` timestamps match.
            $entries = array_reverse($entries, true);
            uasort($entries, static fn(array $a, array $b): int => ((int)($b['exp'] ?? 0)) <=> ((int)($a['exp'] ?? 0)));
            $entries = array_slice($entries, 0, $maxEntries, true);
        }
        $json = json_encode($entries, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json !== false) {
            reWriteFileAtomic($path, $json);
        }
    } finally {
        if ($lock !== false) {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}

/**
 * Per-request budget guard for outbound Nominatim lookups.
 */
function reNominatimConsumeBudget(int $maxPerRequest = 5, bool $reset = false): bool
{
    static $used = 0;
    if ($reset) {
        $used = 0;
        return true;
    }
    if ($used >= $maxPerRequest) {
        return false;
    }
    $used++;
    return true;
}

/**
 * Cross-request Nominatim rate-limit/quota (file-based atomic counter with flock):
 * enforces a per-IP per-minute cap, a global per-minute cap, and optional 1 req/s global spacing
 * per OpenStreetMap Nominatim Usage Policy.
 */
function reNominatimConsumeGlobalQuota(
    ?string $ip = null,
    int $maxPerIpPerMin = 10,
    int $maxGlobalPerMin = 30,
    int $minIntervalSec = 1,
    bool $reset = false,
    ?int $now = null,
    ?string $path = null
): bool {
    $file = $path ?? reNominatimQuotaPath();
    if ($reset) {
        @unlink($file);
        return true;
    }
    $dir = dirname($file);
    if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
        return true;
    }
    $now = $now ?? time();
    $fp = @fopen($file, 'c+');
    if ($fp === false) {
        return true;
    }
    try {
        if (!flock($fp, LOCK_EX)) {
            return true;
        }
        $raw = stream_get_contents($fp);
        $state = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        if (!is_array($state)) {
            $state = ['last' => 0, 'global' => [], 'ips' => []];
        }
        $cutoff = $now - 60;
        $last = is_int($state['last'] ?? null) ? $state['last'] : 0;
        if ($minIntervalSec > 0 && $last > 0 && ($now - $last) < $minIntervalSec) {
            return false;
        }
        $global = [];
        foreach (is_array($state['global'] ?? null) ? $state['global'] : [] as $ts) {
            if (is_int($ts) && $ts > $cutoff && $ts <= $now + 5) {
                $global[] = $ts;
            }
        }
        if ($maxGlobalPerMin > 0 && count($global) >= $maxGlobalPerMin) {
            return false;
        }
        $ipRaw = $ip ?? (is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : 'unknown');
        $ipKey = substr(hash('sha256', trim($ipRaw) !== '' ? trim($ipRaw) : 'unknown'), 0, 16);
        $ips = [];
        foreach (is_array($state['ips'] ?? null) ? $state['ips'] : [] as $k => $list) {
            if (!is_string($k) || !is_array($list)) {
                continue;
            }
            $kept = [];
            foreach ($list as $ts) {
                if (is_int($ts) && $ts > $cutoff && $ts <= $now + 5) {
                    $kept[] = $ts;
                }
            }
            if ($kept !== []) {
                $ips[$k] = $kept;
            }
        }
        $ipHits = $ips[$ipKey] ?? [];
        if ($maxPerIpPerMin > 0 && count($ipHits) >= $maxPerIpPerMin) {
            return false;
        }
        $global[] = $now;
        $ipHits[] = $now;
        $ips[$ipKey] = $ipHits;
        if (count($ips) > 256) {
            $ips = array_slice($ips, -256, null, true);
        }
        $encoded = json_encode(['last' => $now, 'global' => $global, 'ips' => $ips]);
        if ($encoded !== false) {
            ftruncate($fp, 0);
            rewind($fp);
            fwrite($fp, $encoded);
            fflush($fp);
        }
        return true;
    } finally {
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}

/**
 * Geocode a full address string via Nominatim, returning lat, lon and ISO country code.
 *
 * @return array{lat: float, lon: float, country_code: string}|null
 */
function rePhysGeocodeAddress(string $address): ?array
{
    $url = 'https://nominatim.openstreetmap.org/search?' . http_build_query([
        'q'              => $address,
        'format'         => 'json',
        'limit'          => 1,
        'addressdetails' => 1,
    ]);

    $res  = acServiceRequest(new AcHttpRequest('GET', $url, ['Accept: application/json', 'User-Agent: ' . RE_NOMINATIM_USER_AGENT], null, 10, 5));
    $data = $res->status === 200 ? $res->json() : null;
    if (!is_array($data) || empty($data[0])) {
        return null;
    }

    $item        = $data[0];
    $countryCode = $item['address']['country_code'] ?? null;
    if (!$countryCode) {
        return null;
    }

    return [
        'lat'          => (float) $item['lat'],
        'lon'          => (float) $item['lon'],
        'country_code' => strtoupper((string) $countryCode),
    ];
}

/**
 * Pick the IANA timezone identifier whose canonical location is closest
 * to the given coordinates, among all timezones for the given ISO country code.
 *
 * Uses only PHP built-ins: DateTimeZone::listIdentifiers() + getLocation().
 */
function rePhysTimezoneFromCoords(float $lat, float $lon, string $countryCode): string
{
    $identifiers = DateTimeZone::listIdentifiers(DateTimeZone::PER_COUNTRY, $countryCode);
    if (empty($identifiers)) {
        return 'UTC';
    }
    if (count($identifiers) === 1) {
        return $identifiers[0];
    }

    $best     = null;
    $bestDist = PHP_FLOAT_MAX;
    foreach ($identifiers as $id) {
        try {
            $loc = (new DateTimeZone($id))->getLocation();
            if (!is_array($loc)) {
                continue;
            }
            $dLat = $lat - (float)$loc['latitude'];
            $dLon = fmod(abs($lon - (float)$loc['longitude']), 360.0);
            if ($dLon > 180.0) {
                $dLon = 360.0 - $dLon;
            }
            $dist = $dLat ** 2 + ($dLon * cos(deg2rad($lat))) ** 2;
            if ($dist < $bestDist) {
                $bestDist = $dist;
                $best     = $id;
            }
        } catch (Exception $e) {
            continue;
        }
    }

    return $best ?? $identifiers[0];
}

/**
 * Resolve the IANA timezone for a physical tournament location string.
 *
 * Geocodes the address via Nominatim (one call, result cached in
 * data/phys-tz-cache.json) then picks the timezone closest to the
 * coordinates using PHP's built-in DateTimeZone data — no external
 * timezone API required.
 */
function rePhysLocationTimezone(string $location): string
{
    if (trim($location) === '') {
        return 'UTC';
    }

    $cache = rePhysLoadTzCache();
    if (isset($cache[$location])) {
        return $cache[$location];
    }

    $negPath  = rePhysTzNegativeCachePath();
    $negCache = reReadExpiringTempCache($negPath);
    if (isset($negCache[$location])) {
        return 'UTC';
    }

    $geo = null;
    $attempted = false;
    if (reNominatimConsumeBudget() && reNominatimConsumeGlobalQuota()) {
        $attempted = true;
        $geo = rePhysGeocodeAddress($location);
    }
    if (!$geo && $attempted) {
        // Fallback: try progressively shorter suffixes (strip leading segments, max 2 retries)
        // e.g. "Multiplayer, Palermo, Italy" → "Palermo, Italy" → "Italy"
        $segments = array_values(array_filter(array_map('trim', explode(',', $location)), static fn(string $s): bool => $s !== ''));
        $maxFallback = min(count($segments), 3);
        for ($i = 1; $i < $maxFallback; $i++) {
            if (!reNominatimConsumeBudget() || !reNominatimConsumeGlobalQuota()) {
                break;
            }
            $shorter = implode(', ', array_slice($segments, $i));
            $geo = rePhysGeocodeAddress($shorter);
            if ($geo) {
                break;
            }
        }
    }
    if (!$geo) {
        if ($attempted) {
            reUpdateExpiringTempCache($negPath, static function (array $entries) use ($location): array {
                $entries[$location] = ['exp' => time() + 3600];
                return $entries;
            });
        }
        return 'UTC';
    }

    $tz = rePhysTimezoneFromCoords($geo['lat'], $geo['lon'], $geo['country_code']);

    $cache[$location] = $tz;
    rePhysSaveTzCache($cache);

    return $tz;
}

/**
 * Convert a physical tournament date string to a UTC ISO instant.
 *
 * The API stores local venue time but labels the offset as +00:00 (known API bug).
 * We strip that incorrect offset, interpret the time in the venue's timezone
 * (inferred from the location string), and return a true UTC ISO-8601 string.
 */
function rePhysStartInstantIso(?string $dateStr, string $location = ''): ?string
{
    if ($dateStr === null || trim($dateStr) === '') {
        return null;
    }
    try {
        $naive = preg_replace('/(Z|[+-]\d{2}:?\d{2})$/', '', trim($dateStr));
        $tz    = rePhysLocationTimezone($location);
        $dt    = new DateTime($naive, new DateTimeZone($tz));
        $dt->setTimezone(new DateTimeZone('UTC'));
        return $dt->format('Y-m-d\TH:i:s\Z');
    } catch (Exception $e) {
        return null;
    }
}

/**
 * Whether a BGA date string includes a time component.
 */
function reBgaStartHasTime(string $dateStr): bool
{
    return (bool) preg_match('/T\d{2}:\d{2}/', $dateStr);
}

/**
 * Resolve source timezone for naive BGA datetimes (file-level or per-tournament override).
 */
function reResolveBgaDatetimeSourceTz(array $payload, ?array $row = null): string
{
    $candidates = [];
    if ($row !== null && !empty($row['start_timezone']) && is_string($row['start_timezone'])) {
        $candidates[] = trim($row['start_timezone']);
    }
    if (!empty($payload['datetime_timezone']) && is_string($payload['datetime_timezone'])) {
        $candidates[] = trim($payload['datetime_timezone']);
    }
    if (!empty($payload['timezone']) && is_string($payload['timezone'])) {
        $candidates[] = trim($payload['timezone']);
    }

    foreach ($candidates as $tz) {
        if ($tz !== '' && in_array($tz, DateTimeZone::listIdentifiers(), true)) {
            return $tz;
        }
    }

    return RE_BGA_DATETIME_SOURCE_TZ;
}

/**
 * Convert a BGA start value to an ISO-8601 UTC instant for client-side local display.
 */
function reBgaStartInstantIso(?string $datetime, string $sourceTz = 'UTC'): ?string
{
    if ($datetime === null || trim($datetime) === '') {
        return null;
    }

    $datetime = trim($datetime);

    try {
        if (preg_match('/(Z|[+-]\d{2}:?\d{2})$/i', $datetime)) {
            $dt = new DateTime($datetime);
        } elseif (preg_match('/^\d{4}-\d{2}-\d{2}$/', $datetime)) {
            $dt = new DateTime($datetime . 'T12:00:00', new DateTimeZone($sourceTz));
        } else {
            $dt = new DateTime($datetime, new DateTimeZone($sourceTz));
        }
        $dt->setTimezone(new DateTimeZone('UTC'));

        return $dt->format('Y-m-d\TH:i:s\Z');
    } catch (Exception $e) {
        return null;
    }
}

/**
 * Add UTC instant + has_time flags for browser timezone formatting.
 */
function reAugmentBgaStartInstant(array $tournament, string $sourceTz): array
{
    $raw = $tournament['start_datetime'] ?? $tournament['start_date'] ?? '';
    $raw = is_string($raw) ? trim($raw) : '';

    $tournament['start_has_time']    = $raw !== '' && reBgaStartHasTime($raw);
    $tournament['start_instant_iso'] = $raw !== '' ? reBgaStartInstantIso($raw, $sourceTz) : null;

    return $tournament;
}

/**
 * BGA tournament still upcoming (start not reached yet).
 */
function reIsBgaTournamentUpcoming(array $tournament): bool
{
    if (($tournament['status'] ?? '') === 'finished') {
        return false;
    }

    $iso = $tournament['start_instant_iso'] ?? null;
    if (is_string($iso) && $iso !== '') {
        try {
            $start = new DateTime($iso);
            $now   = new DateTime('now', new DateTimeZone('UTC'));

            return $start > $now;
        } catch (Exception $e) {
            return true;
        }
    }

    $startDate = $tournament['start_date'] ?? null;
    if (is_string($startDate) && $startDate !== '') {
        $today = (new DateTime('now', new DateTimeZone(RE_BGA_DATETIME_SOURCE_TZ)))->format('Y-m-d');

        return $startDate >= $today;
    }

    return true;
}

/**
 * Keep only BGA tournaments whose start is still in the future.
 *
 * @param array<int, array> $tournaments
 * @return array<int, array>
 */
function reFilterBgaUpcomingTournaments(array $tournaments): array
{
    return array_values(array_filter($tournaments, 'reIsBgaTournamentUpcoming'));
}

/**
 * Format a tournament format code for display.
 *
 * @param string $format Format code (e.g., 'constructed_standard')
 * @param string $lang   Language code ('fr', 'en', 'de', 'es', 'it')
 * @return string Human-readable format name
 */
function reFormatTournamentFormat(string $format, string $lang = 'fr'): string
{
    $formats = [
        'en' => [
            'constructed_standard' => 'Standard Constructed',
            'constructed_nuc'      => 'Standard No Unique',
            'draft'                => 'Draft',
            'sealed'               => 'Sealed',
        ],
        'fr' => [
            'constructed_standard' => 'Standard Construit',
            'constructed_nuc'      => 'Standard No Unique',
            'draft'                => 'Draft',
            'sealed'               => 'Scellé',
        ],
    ];

    $map = $formats[$lang] ?? $formats['en'];
    return $map[$format] ?? ucwords(str_replace('_', ' ', $format));
}

/**
 * Search tournaments via POST API.
 *
 * @param array $searchParams Search parameters (location, latitude, longitude, radius, dateFrom, dateTo, etc.)
 * @return array Array with 'tournaments', 'total', 'limit', 'offset' keys
 */
function reSearchTournaments(array $searchParams): array
{
    $result = reApiRequest('tournaments/search', $searchParams, true);
    if ($result === null) {
        return [
            'tournaments' => [],
            'total'       => 0,
            'limit'       => $searchParams['limit']  ?? 50,
            'offset'      => $searchParams['offset'] ?? 0,
            'error'       => true,
        ];
    }
    return $result;
}

/**
 * Geocode a city name to coordinates using Nominatim (OpenStreetMap).
 *
 * @param string $city City name
 * @return array|null Array with 'lat', 'lon', 'display_name' or null if not found
 */
function reGeocodeCity(string $city): ?array
{
    $trimmed = trim($city);
    $key = function_exists('mb_strtolower') ? mb_strtolower($trimmed, 'UTF-8') : strtolower($trimmed);
    $len = function_exists('mb_strlen') ? mb_strlen($key, 'UTF-8') : strlen($key);
    if ($len < 2 || preg_match('/\p{L}/u', $key) !== 1) {
        return null;
    }

    $posPath = reCityGeocodeCachePath();
    $posCache = reReadExpiringTempCache($posPath);
    if (isset($posCache[$key]) && is_array($posCache[$key]['val'] ?? null)) {
        return $posCache[$key]['val'];
    }

    $negPath = reCityGeocodeNegativeCachePath();
    $negCache = reReadExpiringTempCache($negPath);
    if (isset($negCache[$key])) {
        return null;
    }

    if (!reNominatimConsumeBudget() || !reNominatimConsumeGlobalQuota()) {
        return null;
    }

    $url = 'https://nominatim.openstreetmap.org/search?' . http_build_query([
        'q'      => $trimmed,
        'format' => 'json',
        'limit'  => 1,
    ]);

    $res  = acServiceRequest(new AcHttpRequest('GET', $url, ['Accept: application/json', 'User-Agent: ' . RE_NOMINATIM_USER_AGENT], null, 10, 5));
    $data = $res->status === 200 ? $res->json() : null;
    if (!is_array($data) || empty($data) || !is_array($data[0] ?? null)) {
        reUpdateExpiringTempCache($negPath, static function (array $entries) use ($key): array {
            $entries[$key] = ['exp' => time() + 600, 'val' => null];
            return $entries;
        }, 200);
        return null;
    }

    $coords = [
        'lat'          => (float)($data[0]['lat'] ?? 0),
        'lon'          => (float)($data[0]['lon'] ?? 0),
        'display_name' => is_string($data[0]['display_name'] ?? null) ? $data[0]['display_name'] : $trimmed,
    ];
    reUpdateExpiringTempCache($posPath, static function (array $entries) use ($key, $coords): array {
        $entries[$key] = ['exp' => time() + 86400, 'val' => $coords];
        return $entries;
    }, 200);

    return $coords;
}

/**
 * Safely coerce a scalar (string/int/float) JSON field to string; returns $default for arrays/objects/bools/null.
 */
function reScalarStr(mixed $value, string $default = ''): string
{
    if (is_string($value)) {
        return $value;
    }
    if (is_int($value) || is_float($value)) {
        return (string)$value;
    }
    return $default;
}

/**
 * Safely coerce a scalar JSON field to ?string; returns null for non-scalars or null.
 */
function reNullableScalarStr(mixed $value): ?string
{
    if (is_string($value)) {
        return $value;
    }
    if (is_int($value) || is_float($value)) {
        return (string)$value;
    }
    return null;
}

/**
 * Whether a JSON row uses the manual scrape format (series, players_registered, …).
 */
function reIsScrapedBgaRow(array $row): bool
{
    return isset($row['series'])
        || isset($row['deck_format_detail'])
        || isset($row['players_registered'])
        || isset($row['tournament_format']);
}

/**
 * Whether the full JSON file is a manual scrape export.
 */
function reIsScrapedBgaPayload(array $data): bool
{
    $first = null;
    if (!empty($data['tournaments'][0]) && is_array($data['tournaments'][0])) {
        $first = $data['tournaments'][0];
    } elseif (!empty($data['data']['list'][0]) && is_array($data['data']['list'][0])) {
        $first = $data['data']['list'][0];
    } elseif (!empty($data['list'][0]) && is_array($data['list'][0])) {
        $first = $data['list'][0];
    }

    if ($first === null) {
        return !empty($data['scraped_at']);
    }

    return reIsScrapedBgaRow($first) || !empty($data['scraped_at']);
}

/**
 * Map scraped status text to internal status + keep original label.
 *
 * @return array{status: string, status_label: string}
 */
function reMapScrapedBgaStatus(string $label): array
{
    $lower = function_exists('mb_strtolower') ? mb_strtolower(trim($label), 'UTF-8') : strtolower(trim($label));
    if (
        strpos($lower, 'finish') !== false
        || strpos($lower, 'complet') !== false
        || strpos($lower, 'ended') !== false
        || strpos($lower, 'termin') !== false
        || strpos($lower, 'cancel') !== false
        || strpos($lower, 'annul') !== false
    ) {
        return ['status' => 'finished', 'status_label' => $label];
    }
    if ($lower === 'full' || strpos($lower, 'registration') !== false || strpos($lower, 'inscription') !== false) {
        return ['status' => 'register', 'status_label' => $label];
    }
    if (strpos($lower, 'progress') !== false || strpos($lower, 'cours') !== false) {
        return ['status' => 'progress', 'status_label' => $label];
    }

    return ['status' => 'future', 'status_label' => $label];
}

/**
 * Return $url if it is a safe http(s) URL with a non-empty host, else $fallback.
 */
function reSanitizeHttpUrl(mixed $url, string $fallback): string
{
    if (!is_string($url)) {
        return $fallback;
    }
    $trimmed = trim($url);
    if ($trimmed === '' || preg_match('#^https?://[^\s\x00-\x1f<>"\']+$#i', $trimmed) !== 1) {
        return $fallback;
    }
    $host = parse_url($trimmed, PHP_URL_HOST);
    return is_string($host) && $host !== '' ? $trimmed : $fallback;
}

/**
 * Parse allow_undo from scrape (bool, null, int, or string like "player preference").
 */
function reParseScrapedAllowUndo(mixed $value): ?bool
{
    if (is_bool($value)) {
        return $value;
    }
    if ($value === null || $value === '' || !is_scalar($value)) {
        return null;
    }
    $s = strtolower(trim((string)$value));
    if ($s === 'false' || $s === '0' || $s === 'no') {
        return false;
    }
    if ($s === 'true' || $s === '1' || $s === 'yes') {
        return true;
    }

    return null;
}

/**
 * Normalize one row from the manual BGA scrape JSON.
 */
function reNormalizeScrapedBgaTournament(array $raw): array
{
    $id = isset($raw['id']) && is_numeric($raw['id']) ? (int)$raw['id'] : 0;
    $startDatetime = reNullableScalarStr($raw['start_datetime'] ?? null);
    $startDate     = null;
    if ($startDatetime !== null && strlen($startDatetime) >= 10) {
        $startDate = substr($startDatetime, 0, 10);
    }

    $statusMap   = reMapScrapedBgaStatus(reScalarStr($raw['status'] ?? null, 'future'));
    $deckFormat  = reNullableScalarStr($raw['deck_format'] ?? null);
    $deckDetail  = reNullableScalarStr($raw['deck_format_detail'] ?? null);
    $rulesFormat = $deckFormat;
    if ($deckFormat !== null && $deckFormat !== '' && $deckDetail !== null && $deckDetail !== '') {
        $rulesFormat = $deckFormat . ' — ' . $deckDetail;
    }

    return [
        'id'                      => $id,
        'name'                    => reScalarStr($raw['name'] ?? null, ''),
        'championship_name'       => reScalarStr($raw['series'] ?? null, ''),
        'game_name'               => reScalarStr($raw['game'] ?? null, 'Altered'),
        'status'                  => $statusMap['status'],
        'status_label'            => $statusMap['status_label'],
        'format'                  => reScalarStr($raw['tournament_format'] ?? null, ''),
        'registered'              => isset($raw['players_registered']) && is_numeric($raw['players_registered']) ? (int)$raw['players_registered'] : null,
        'max_players'             => isset($raw['players_max']) && is_numeric($raw['players_max']) ? (int)$raw['players_max'] : null,
        'players_min_required'    => isset($raw['players_min_required']) && is_numeric($raw['players_min_required']) ? (int)$raw['players_min_required'] : null,
        'start_date'              => $startDate,
        'end_date'                => null,
        'start_datetime'          => $startDatetime,
        'end_datetime'            => null,
        'game_duration'           => reNullableScalarStr($raw['game_duration'] ?? null),
        'game_pace'               => reNullableScalarStr($raw['game_pace'] ?? null),
        'deck_format'             => $deckFormat,
        'deck_format_description' => $deckDetail,
        'game_mode'               => reNullableScalarStr($raw['game_mode'] ?? null),
        'rules_format'            => $rulesFormat,
        'allow_undo'              => reParseScrapedAllowUndo($raw['allow_undo'] ?? null),
        'karma_required'          => reNullableScalarStr($raw['karma_required'] ?? null),
        'level_required'          => reNullableScalarStr($raw['level_required'] ?? null),
        'category'                => reNullableScalarStr($raw['category'] ?? null),
        'prestige'                => isset($raw['xp_reward']) && is_numeric($raw['xp_reward']) ? (int)$raw['xp_reward'] : null,
        'date_source'             => $startDate ? 'scraped' : null,
        'detail_enriched'         => true,
        'detail_source'           => 'scraped_json',
        'url'                     => reSanitizeHttpUrl($raw['url'] ?? null, RE_BGA_TOURNAMENT_BASE_URL . $id),
    ];
}

/**
 * Human-readable BGA tournament status.
 */
function reFormatBgaStatus(string $status, string $lang = 'fr'): string
{
    $map = [
        'en' => [
            'register' => 'Registration open',
            'future'   => 'Planned',
            'progress' => 'In progress',
            'finished' => 'Finished',
            'all'      => 'All',
        ],
        'fr' => [
            'register' => 'Inscriptions ouvertes',
            'future'   => 'Planifié',
            'progress' => 'En cours',
            'finished' => 'Terminé',
            'all'      => 'Tous',
        ],
        'de' => [
            'register' => 'Anmeldung offen',
            'future'   => 'Geplant',
            'progress' => 'Läuft',
            'finished' => 'Beendet',
            'all'      => 'Alle',
        ],
        'es' => [
            'register' => 'Inscripción abierta',
            'future'   => 'Planificado',
            'progress' => 'En curso',
            'finished' => 'Finalizado',
            'all'      => 'Todos',
        ],
        'it' => [
            'register' => 'Iscrizioni aperte',
            'future'   => 'Pianificato',
            'progress' => 'In corso',
            'finished' => 'Terminato',
            'all'      => 'Tutti',
        ],
    ];

    $labels = $map[$lang] ?? $map['en'];
    return $labels[$status] ?? ucfirst($status);
}

/**
 * Infer a calendar date from BGA text (e.g. championship_name "20260615").
 */
function reInferBgaDateFromText(string $text): ?string
{
    if (!preg_match('/\b(20\d{6})\b/', $text, $m)) {
        return null;
    }
    $s = $m[1];
    $iso = substr($s, 0, 4) . '-' . substr($s, 4, 2) . '-' . substr($s, 6, 2);
    $dt  = DateTime::createFromFormat('Y-m-d', $iso);
    return ($dt && $dt->format('Y-m-d') === $iso) ? $iso : null;
}

/**
 * Resolve start/end dates from API fields, export, or name heuristics.
 */
function reResolveBgaDates(array $raw): array
{
    $start = $raw['base_date'] ?? $raw['start_date'] ?? null;
    if (empty($start) && !empty($raw['start_datetime']) && is_string($raw['start_datetime'])) {
        $start = substr($raw['start_datetime'], 0, 10);
    }
    $end   = $raw['end_date'] ?? null;
    $source = !empty($start) ? 'api' : null;

    if (empty($start)) {
        $start = reInferBgaDateFromText((string)($raw['championship_name'] ?? ''));
        if ($start) {
            $source = 'inferred_name';
        }
    }
    if (empty($start)) {
        $start = reInferBgaDateFromText((string)($raw['name'] ?? ''));
        if ($start) {
            $source = 'inferred_name';
        }
    }

    return [
        'start_date'  => $start ?: null,
        'end_date'    => $end ?: null,
        'date_source' => $raw['date_source'] ?? $source,
    ];
}

/**
 * Normalize one tournament from BGA JSON (scrape or legacy shapes) to display fields.
 *
 * @param array $raw
 * @return array
 */
function reNormalizeBgaTournament(array $raw): array
{
    if (reIsScrapedBgaRow($raw)) {
        return reNormalizeScrapedBgaTournament($raw);
    }

    $id    = isset($raw['id']) && is_numeric($raw['id']) ? (int)$raw['id'] : 0;
    $dates = reResolveBgaDates($raw);

    return [
        'id'                => $id,
        'name'              => reScalarStr($raw['name'] ?? null, ''),
        'full_title'        => reScalarStr($raw['full_title'] ?? null, ''),
        'championship_name' => reScalarStr($raw['championship_name'] ?? ($raw['series'] ?? null), ''),
        'game_name'         => reScalarStr($raw['game_name'] ?? null, ''),
        'status'            => reScalarStr($raw['status'] ?? null, ''),
        'status_label'      => reScalarStr($raw['status_details'] ?? $raw['status_label'] ?? ($raw['status'] ?? null), ''),
        'format'            => reScalarStr($raw['type_formatted'] ?? $raw['format'] ?? ($raw['type'] ?? null), ''),
        'registered'        => isset($raw['registered']) && is_numeric($raw['registered']) ? (int)$raw['registered'] : null,
        'max_players'       => isset($raw['max_players']) && is_numeric($raw['max_players']) ? (int)$raw['max_players'] : null,
        'players_per_match' => isset($raw['players_per_match']) && is_numeric($raw['players_per_match']) ? (int)$raw['players_per_match'] : null,
        'rounds'            => isset($raw['rounds']) && is_numeric($raw['rounds']) ? (int)$raw['rounds'] : null,
        'round_limit_days'  => isset($raw['round_limit_days']) && is_numeric($raw['round_limit_days']) ? (int)$raw['round_limit_days'] : null,
        'registration_opened_at' => reNullableScalarStr($raw['registration_opened_at'] ?? null),
        'start_date'        => reNullableScalarStr($dates['start_date'] ?? null),
        'end_date'          => reNullableScalarStr($dates['end_date'] ?? null),
        'start_datetime'    => reNullableScalarStr($raw['start_datetime'] ?? null),
        'end_datetime'      => reNullableScalarStr($raw['end_datetime'] ?? null),
        'game_duration'     => reNullableScalarStr($raw['game_duration'] ?? null),
        'deck_format'       => reNullableScalarStr($raw['deck_format'] ?? null),
        'deck_format_description' => reNullableScalarStr($raw['deck_format_description'] ?? ($raw['deck_format_detail'] ?? null)),
        'game_mode'         => reNullableScalarStr($raw['game_mode'] ?? null),
        'game_pace'         => reNullableScalarStr($raw['game_pace'] ?? null),
        'rules_format'      => reNullableScalarStr($raw['rules_format'] ?? null),
        'allow_undo'        => array_key_exists('allow_undo', $raw) ? reParseScrapedAllowUndo($raw['allow_undo']) : null,
        'date_source'       => reNullableScalarStr($dates['date_source'] ?? ($raw['date_source'] ?? null)),
        'prestige'          => isset($raw['prestige']) && is_numeric($raw['prestige']) ? (int)$raw['prestige'] : null,
        'progress'          => isset($raw['progress']) && is_numeric($raw['progress']) ? (float)$raw['progress'] : null,
        'is_official'       => !empty($raw['is_official']),
        'detail_enriched'   => !empty($raw['detail_enriched']),
        'url'               => reSanitizeHttpUrl($raw['url'] ?? null, RE_BGA_TOURNAMENT_BASE_URL . $id),
    ];
}

/**
 * Extract tournament rows from various JSON file shapes.
 *
 * @param array $data Decoded JSON
 * @return array{exported_at: ?string, tournaments: array}
 */
function reParseBgaJsonPayload(array $data): array
{
    $exportedAt = $data['exported_at'] ?? $data['scraped_at'] ?? null;
    $rows       = [];

    if (!empty($data['tournaments']) && is_array($data['tournaments'])) {
        $rows = $data['tournaments'];
    } elseif (!empty($data['data']['list']) && is_array($data['data']['list'])) {
        $rows = $data['data']['list'];
    } elseif (!empty($data['list']) && is_array($data['list'])) {
        $rows = $data['list'];
    }

    return [
        'exported_at' => is_string($exportedAt) ? $exportedAt : null,
        'scraped'     => reIsScrapedBgaPayload($data),
        'source'      => $data['source'] ?? null,
        'tournaments' => $rows,
    ];
}

/**
 * Sort BGA tournaments for display (start date, then name).
 */
function reSortBgaTournaments(array $list): array
{
    usort($list, function ($a, $b) {
        $da = reScalarStr($a['start_date'] ?? ($a['start_datetime'] ?? null), '');
        $db = reScalarStr($b['start_date'] ?? ($b['start_datetime'] ?? null), '');
        if ($da !== $db) {
            if ($da === '') {
                return 1;
            }
            if ($db === '') {
                return -1;
            }
            return strcmp($da, $db);
        }
        return strcasecmp(reScalarStr($a['name'] ?? null, ''), reScalarStr($b['name'] ?? null, ''));
    });

    return $list;
}

/**
 * Deck format label without trailing parenthetical detail.
 */
function reBgaDeckFormatLabel(mixed $deckFormat): string
{
    $str = reNullableScalarStr($deckFormat);
    if ($str === null || $str === '') {
        return '';
    }

    return trim((string)preg_replace('/\s*\([^)]*\)\s*$/u', '', trim($str)));
}

function reIsBgaFrontierFormat(mixed $deckFormat): bool
{
    $label = strtolower(reBgaDeckFormatLabel($deckFormat));
    return $label !== '' && strpos($label, 'frontier') !== false;
}

/**
 * Unique filter option values from loaded BGA tournaments.
 *
 * @return array{formats: string[], decks: string[], paces: string[]}
 */
function reCollectBgaFilterOptions(array $tournaments): array
{
    $formats = [];
    $decks   = [];
    $paces   = [];

    foreach ($tournaments as $t) {
        if (!is_array($t)) {
            continue;
        }
        $format = trim((string)($t['format'] ?? ''));
        if ($format !== '') {
            $formats[$format] = true;
        }
        $deck = reBgaDeckFormatLabel($t['deck_format'] ?? null);
        if ($deck !== '') {
            $decks[$deck] = true;
        }
        $pace = trim((string)($t['game_pace'] ?? ''));
        if ($pace !== '') {
            $paces[$pace] = true;
        }
    }

    $sort = static function (array $keys): array {
        $list = array_keys($keys);
        sort($list, SORT_NATURAL | SORT_FLAG_CASE);

        return $list;
    };

    return [
        'formats' => $sort($formats),
        'decks'   => $sort($decks),
        'paces'   => $sort($paces),
    ];
}

/**
 * Distinct tournament format strings from the uploaded BGA JSON (raw rows).
 * Used for the admin “add tournament” format dropdown.
 *
 * @return string[]
 */
function reCollectBgaAdminTournamentFormatOptions(): array
{
    $formats = [];
    $raw     = reLoadBgaJsonRaw();

    foreach ($raw['tournaments'] as $row) {
        if (!is_array($row)) {
            continue;
        }
        $format = trim(reScalarStr($row['tournament_format'] ?? $row['format'] ?? $row['type_formatted'] ?? null, ''));
        if ($format !== '') {
            $formats[$format] = true;
        }
    }

    $list = array_keys($formats);
    sort($list, SORT_NATURAL | SORT_FLAG_CASE);

    return $list;
}

/**
 * Deck format choices for admin “add tournament”: defaults plus values from uploaded JSON.
 *
 * @return string[]
 */
function reCollectBgaAdminDeckFormatOptions(): array
{
    $decks = [];
    foreach (RE_BGA_ADMIN_DECK_FORMATS as $deck) {
        $decks[$deck] = true;
    }

    $raw = reLoadBgaJsonRaw();
    foreach ($raw['tournaments'] as $row) {
        if (!is_array($row)) {
            continue;
        }
        $deck = reBgaDeckFormatLabel($row['deck_format'] ?? null);
        if ($deck !== '') {
            $decks[$deck] = true;
        }
    }

    $list = array_keys($decks);
    sort($list, SORT_NATURAL | SORT_FLAG_CASE);

    return $list;
}

/**
 * Load BGA tournaments from the on-disk JSON cache (admin upload).
 *
 * @return array{exported_at: ?string, tournaments: array, count: int}
 */
function reLoadBgaTournamentsJson(): array
{
    $path = reGetBgaJsonPath();
    if (!is_file($path)) {
        return ['exported_at' => null, 'tournaments' => [], 'count' => 0];
    }

    $raw = file_get_contents($path);
    if ($raw === false) {
        return ['exported_at' => null, 'tournaments' => [], 'count' => 0];
    }

    $data = json_decode($raw, true);
    if (!is_array($data)) {
        return ['exported_at' => null, 'tournaments' => [], 'count' => 0];
    }

    $parsed = reParseBgaJsonPayload($data);
    $list   = [];
    foreach ($parsed['tournaments'] as $row) {
        if (!is_array($row) || empty($row['id'])) {
            continue;
        }
        $item = reNormalizeBgaTournament($row);
        if (!$parsed['scraped'] && !in_array($item['status'] ?? '', RE_BGA_ALLOWED_STATUSES, true)) {
            continue;
        }
        $list[] = reAugmentBgaStartInstant($item, reResolveBgaDatetimeSourceTz($data, $row));
    }

    if ($parsed['scraped']) {
        $list = reSortBgaTournaments($list);
    } else {
        usort($list, function ($a, $b) {
            $order = ['progress' => 0, 'register' => 1, 'future' => 2];
            $sa    = $order[$a['status'] ?? ''] ?? 9;
            $sb    = $order[$b['status'] ?? ''] ?? 9;
            if ($sa !== $sb) {
                return $sa <=> $sb;
            }
            return strcasecmp($a['name'] ?? '', $b['name'] ?? '');
        });
    }

    return [
        'exported_at' => $parsed['exported_at'] ?? ($data['exported_at'] ?? $data['scraped_at'] ?? null),
        'source'      => $parsed['source'] ?? ($data['source'] ?? null),
        'scraped'     => $parsed['scraped'],
        'tournaments' => $list,
        'count'       => count($list),
    ];
}

/**
 * Validate and save uploaded BGA JSON to the feature data directory.
 *
 * @return array{ok: bool, count?: int, error?: string}
 */
function reSaveBgaTournamentsJsonFile(string $rawJson, ?string $path = null): array
{
    $targetPath = $path ?? reGetBgaJsonPath();
    $data = json_decode($rawJson, true);
    if (!is_array($data)) {
        return ['ok' => false, 'error' => 'invalid_json'];
    }

    $parsed = reParseBgaJsonPayload($data);
    if (empty($parsed['tournaments'])) {
        return ['ok' => false, 'error' => 'no_tournaments'];
    }

    // Validate & normalize parsed tournaments BEFORE writing anything to disk.
    $rawRows = array_values(array_filter($parsed['tournaments'], static fn($r): bool => is_array($r)));
    if ($rawRows === []) {
        return ['ok' => false, 'error' => 'no_tournaments'];
    }

    if ($parsed['scraped']) {
        $scalarFields = [
            'name', 'series', 'game', 'status', 'tournament_format', 'start_datetime',
            'game_duration', 'game_pace', 'deck_format', 'deck_format_detail',
            'game_mode', 'karma_required', 'level_required', 'category', 'url', 'start_timezone',
        ];
        $sanitizedRows = [];
        foreach ($rawRows as $row) {
            foreach ($scalarFields as $field) {
                if (array_key_exists($field, $row) && $row[$field] !== null && !is_scalar($row[$field])) {
                    return ['ok' => false, 'error' => 'invalid_json'];
                }
            }
            // Dry-run full normalization + label resolution before touching disk.
            try {
                $preview = reNormalizeScrapedBgaTournament($row);
                reBgaDeckFormatLabel($preview['deck_format'] ?? null);
            } catch (Throwable $e) {
                return ['ok' => false, 'error' => 'invalid_json'];
            }
            $sanitizedRows[] = $row;
        }

        // Canonicalize list / data.list payloads into top-level `tournaments` so downstream readers & count() never fail.
        if (!isset($data['tournaments']) || !is_array($data['tournaments'])) {
            $data['tournaments'] = $sanitizedRows;
            unset($data['list']);
            if (isset($data['data']) && is_array($data['data']) && array_key_exists('list', $data['data'])) {
                unset($data['data']['list']);
                if ($data['data'] === []) {
                    unset($data['data']);
                }
            }
        } else {
            $data['tournaments'] = $sanitizedRows;
        }
        $data['total'] = count($sanitizedRows);

        $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            return ['ok' => false, 'error' => 'write_failed'];
        }
        $dir = dirname($targetPath);
        if (!is_dir($dir) && !mkdir($dir, 0755, true)) {
            return ['ok' => false, 'error' => 'mkdir_failed'];
        }
        $lockFp = @fopen(rtrim(sys_get_temp_dir(), '/\\') . '/ac-lock-' . md5($targetPath) . '.lock', 'c');
        if ($lockFp !== false) {
            @flock($lockFp, LOCK_EX);
        }
        try {
            if (!reWriteFileAtomic($targetPath, $json)) {
                return ['ok' => false, 'error' => 'write_failed'];
            }
        } finally {
            if ($lockFp !== false) {
                @flock($lockFp, LOCK_UN);
                @fclose($lockFp);
            }
        }
        reSaveSetting('bga_json_uploaded_at', gmdate('Y-m-d H:i:s'));

        return ['ok' => true, 'count' => count($sanitizedRows)];
    }

    $normalized = [];
    foreach ($rawRows as $row) {
        if (empty($row['id']) || !is_scalar($row['id'])) {
            continue;
        }
        try {
            $item = reNormalizeBgaTournament($row);
            reBgaDeckFormatLabel($item['deck_format'] ?? null);
        } catch (Throwable $e) {
            return ['ok' => false, 'error' => 'invalid_json'];
        }
        if (!in_array($item['status'] ?? '', RE_BGA_ALLOWED_STATUSES, true)) {
            continue;
        }
        $normalized[] = $item;
    }

    $dir = dirname($targetPath);
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) {
        return ['ok' => false, 'error' => 'mkdir_failed'];
    }

    $out = [
        'exported_at'   => $parsed['exported_at'] ?? gmdate('c'),
        'source'        => 'boardgamearena',
        'game_id'       => 1909,
        'gamecateg'     => 3,
        'status_filter' => RE_BGA_ALLOWED_STATUSES,
        'count'         => count($normalized),
        'tournaments'   => $normalized,
    ];

    $json = json_encode($out, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $lockFp = @fopen(rtrim(sys_get_temp_dir(), '/\\') . '/ac-lock-' . md5($targetPath) . '.lock', 'c');
    if ($lockFp !== false) {
        @flock($lockFp, LOCK_EX);
    }
    try {
        if ($json === false || !reWriteFileAtomic($targetPath, $json)) {
            return ['ok' => false, 'error' => 'write_failed'];
        }
    } finally {
        if ($lockFp !== false) {
            @flock($lockFp, LOCK_UN);
            @fclose($lockFp);
        }
    }

    reSaveSetting('bga_json_uploaded_at', gmdate('Y-m-d H:i:s'));

    return ['ok' => true, 'count' => count($normalized)];
}

/**
 * Default empty scrape JSON document.
 */
function reEmptyBgaScrapedJson(): array
{
    return [
        'scraped_at'          => gmdate('Y-m-d'),
        'datetime_timezone'   => RE_BGA_DATETIME_SOURCE_TZ,
        'source'              => 'https://boardgamearena.com/tournamentlist?gamecateg=3&game=1909',
        'game'                => 'Altered',
        'total'               => 0,
        'tournaments'         => [],
    ];
}

/**
 * Load raw BGA JSON from disk (scrape format preserved).
 */
function reLoadBgaJsonRaw(?string $path = null): array
{
    $path = $path ?? reGetBgaJsonPath();
    if (!is_file($path)) {
        return reEmptyBgaScrapedJson();
    }

    $data = json_decode((string) file_get_contents($path), true);

    return is_array($data) ? $data : reEmptyBgaScrapedJson();
}

/**
 * Persist scrape-format BGA JSON under an exclusive flock() in sys_get_temp_dir().
 *
 * @return array{ok: bool, count?: int, error?: string}
 */
function reSaveBgaScrapedData(array $data, ?string $path = null, bool $alreadyLocked = false): array
{
    $targetPath = $path ?? reGetBgaJsonPath();
    if (!isset($data['tournaments']) || !is_array($data['tournaments'])) {
        $data['tournaments'] = [];
    }

    $data['total'] = count($data['tournaments']);
    if (empty($data['scraped_at'])) {
        $data['scraped_at'] = gmdate('Y-m-d');
    }
    if (empty($data['datetime_timezone']) && empty($data['timezone'])) {
        $data['datetime_timezone'] = RE_BGA_DATETIME_SOURCE_TZ;
    }
    if (empty($data['game'])) {
        $data['game'] = 'Altered';
    }

    $dir = dirname($targetPath);
    if (!is_dir($dir) && !mkdir($dir, 0755, true)) {
        return ['ok' => false, 'error' => 'mkdir_failed'];
    }

    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        return ['ok' => false, 'error' => 'write_failed'];
    }
    $lockFp = null;
    if (!$alreadyLocked) {
        $lockFp = @fopen(rtrim(sys_get_temp_dir(), '/\\') . '/ac-lock-' . md5($targetPath) . '.lock', 'c');
        if ($lockFp !== false) {
            @flock($lockFp, LOCK_EX);
        }
    }
    try {
        if (!reWriteFileAtomic($targetPath, $json)) {
            return ['ok' => false, 'error' => 'write_failed'];
        }
    } finally {
        if ($lockFp !== false && $lockFp !== null) {
            @flock($lockFp, LOCK_UN);
            @fclose($lockFp);
        }
    }

    reSaveSetting('bga_json_uploaded_at', gmdate('Y-m-d H:i:s'));

    return ['ok' => true, 'count' => $data['total']];
}

/**
 * Build one scrape-format tournament row from admin form input.
 *
 * @param array<string, mixed> $input
 * @return array{ok: bool, row?: array, error?: string}
 */
function reBuildBgaScrapeRowFromInput(array $input): array
{
    $id = trim((string)($input['id'] ?? ''));
    if ($id === '' || !preg_match('/^\d+$/', $id)) {
        return ['ok' => false, 'error' => 'invalid_id'];
    }

    $name = trim((string)($input['name'] ?? ''));
    if ($name === '') {
        return ['ok' => false, 'error' => 'missing_name'];
    }

    $startDate = trim((string)($input['start_date'] ?? ''));
    $startTime = trim((string)($input['start_time'] ?? ''));
    if ($startDate === '' || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $startDate)) {
        return ['ok' => false, 'error' => 'invalid_date'];
    }
    if ($startTime === '') {
        $startTime = '12:00';
    }
    if (!preg_match('/^\d{2}:\d{2}$/', $startTime)) {
        return ['ok' => false, 'error' => 'invalid_time'];
    }

    $startDatetime = $startDate . 'T' . $startTime;

    $url = trim((string)($input['url'] ?? ''));
    if ($url === '') {
        return ['ok' => false, 'error' => 'missing_url'];
    }
    if (!preg_match('#^https?://#i', $url)) {
        return ['ok' => false, 'error' => 'invalid_url'];
    }

    $tournamentFormat = trim((string)($input['tournament_format'] ?? ''));
    if ($tournamentFormat === '') {
        return ['ok' => false, 'error' => 'missing_format'];
    }
    $allowedFormats = reCollectBgaAdminTournamentFormatOptions();
    if ($allowedFormats !== [] && !in_array($tournamentFormat, $allowedFormats, true)) {
        return ['ok' => false, 'error' => 'invalid_format'];
    }

    $deckFormat = trim((string)($input['deck_format'] ?? ''));
    if ($deckFormat === '') {
        return ['ok' => false, 'error' => 'missing_deck'];
    }
    if (!in_array($deckFormat, reCollectBgaAdminDeckFormatOptions(), true)) {
        return ['ok' => false, 'error' => 'invalid_deck'];
    }

    $gameMode = trim((string)($input['game_mode'] ?? ''));
    if ($gameMode === '') {
        return ['ok' => false, 'error' => 'missing_game_mode'];
    }

    $gamePace = trim((string)($input['game_pace'] ?? ''));
    if ($gamePace === '') {
        return ['ok' => false, 'error' => 'missing_pace'];
    }
    if (!in_array($gamePace, RE_BGA_ADMIN_PACE_OPTIONS, true)) {
        return ['ok' => false, 'error' => 'invalid_pace'];
    }

    $row = [
        'id'                => $id,
        'name'              => $name,
        'series'            => trim((string)($input['series'] ?? '')),
        'start_datetime'    => $startDatetime,
        'start_timezone'    => RE_BGA_DATETIME_SOURCE_TZ,
        'tournament_format' => $tournamentFormat,
        'deck_format'       => $deckFormat,
        'game_mode'         => $gameMode,
        'game_pace'         => $gamePace,
        'game_duration'     => trim((string)($input['game_duration'] ?? '')),
        'status'            => 'Open to registrations',
        'url'               => $url,
    ];

    $deckDetail = trim((string)($input['deck_format_detail'] ?? ''));
    if ($deckDetail !== '') {
        $row['deck_format_detail'] = $deckDetail;
    }

    $maxPlayers = trim((string)($input['players_max'] ?? ''));
    if ($maxPlayers !== '' && ctype_digit($maxPlayers)) {
        $row['players_max'] = (int) $maxPlayers;
    }

    $allowUndoRaw = trim((string)($input['allow_undo'] ?? ''));
    if ($allowUndoRaw !== '') {
        if ($allowUndoRaw === '1' || strtolower($allowUndoRaw) === 'true') {
            $row['allow_undo'] = true;
        } elseif ($allowUndoRaw === '0' || strtolower($allowUndoRaw) === 'false') {
            $row['allow_undo'] = false;
        } else {
            return ['ok' => false, 'error' => 'invalid_allow_undo'];
        }
    }

    return ['ok' => true, 'row' => $row];
}

/**
 * Append one tournament to the on-disk scrape JSON.
 *
 * @param array<string, mixed> $input Same fields as admin form
 * @return array{ok: bool, count?: int, error?: string}
 */
function reAddBgaTournamentFromAdmin(array $input, ?string $path = null): array
{
    $built = reBuildBgaScrapeRowFromInput($input);
    if (empty($built['ok'])) {
        return $built;
    }

    $targetPath = $path ?? reGetBgaJsonPath();
    $lockFp = @fopen(rtrim(sys_get_temp_dir(), '/\\') . '/ac-lock-' . md5($targetPath) . '.lock', 'c');
    if ($lockFp !== false) {
        @flock($lockFp, LOCK_EX);
    }
    try {
        $row  = $built['row'];
        $data = reLoadBgaJsonRaw($targetPath);

        if (!isset($data['tournaments']) || !is_array($data['tournaments'])) {
            $data['tournaments'] = [];
        }

        foreach ($data['tournaments'] as $existing) {
            if (!is_array($existing)) {
                continue;
            }
            if ((string)($existing['id'] ?? '') === (string)$row['id']) {
                return ['ok' => false, 'error' => 'duplicate_id'];
            }
        }

        $data['tournaments'][] = $row;
        $data['scraped_at']    = gmdate('Y-m-d');

        return reSaveBgaScrapedData($data, $targetPath, true);
    } finally {
        if ($lockFp !== false) {
            @flock($lockFp, LOCK_UN);
            @fclose($lockFp);
        }
    }
}

/**
 * Stream bga-tournaments.json as a download (admin only — call after auth checks).
 */
function reSendBgaTournamentsJsonDownload(): void
{
    $path = reGetBgaJsonPath();
    if (is_file($path)) {
        $content = file_get_contents($path);
        if ($content === false) {
            $content = json_encode(reEmptyBgaScrapedJson(), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        }
    } else {
        $content = json_encode(reEmptyBgaScrapedJson(), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    }

    while (ob_get_level() > 0) {
        ob_end_clean();
    }

    header('Content-Type: application/json; charset=utf-8');
    header('X-Content-Type-Options: nosniff');
    header('Content-Disposition: attachment; filename="bga-tournaments.json"');
    header('Content-Length: ' . strlen((string) $content));
    header('Cache-Control: no-store');

    echo $content;
    exit;
}
