<?php
/**
 * Shared security & validation helpers for /admin/* endpoints.
 *
 * Covers:
 * - True Super Admin / PHP editor gates (ADM-001, ADM-002, ADM-003)
 * - Upload relative path validation & safe unlink (ADM-004)
 * - URL scheme validation (ADM-009, ADM-016)
 * - Group privilege hierarchy comparison (ADM-002, ADM-003)
 * - Password length bounds (ADM-002)
 */

if (!defined('ADMIN_UPLOAD_IMAGE_EXTS')) {
    define('ADMIN_UPLOAD_IMAGE_EXTS', ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg']);
}
if (!defined('ADMIN_UPLOAD_FONT_EXTS')) {
    define('ADMIN_UPLOAD_FONT_EXTS', ['woff', 'woff2', 'ttf', 'otf', 'eot']);
}
if (!defined('ADMIN_UPLOAD_SAFE_EXTS')) {
    define('ADMIN_UPLOAD_SAFE_EXTS', array_merge(ADMIN_UPLOAD_IMAGE_EXTS, ADMIN_UPLOAD_FONT_EXTS));
}

/**
 * True only for a real local Super Admin session NOT currently previewing a group.
 */
function adminIsTrueSuperAdmin(): bool {
    if (session_status() === PHP_SESSION_NONE && !headers_sent() && empty($_SESSION)) {
        session_start();
    }
    $validSa = function_exists('adminSessionIsValid')
        ? adminSessionIsValid()
        : !empty($_SESSION['admin_logged_in']);
    return $validSa && (!function_exists('saIsPreviewingGroup') || !saIsPreviewingGroup());
}

/**
 * True only when a real Super Admin has explicit opt-in ALLOW_ADMIN_PHP_EDITOR === true.
 */
function adminCanUsePhpEditor(): bool {
    return adminIsTrueSuperAdmin()
        && defined('ALLOW_ADMIN_PHP_EDITOR')
        && ALLOW_ADMIN_PHP_EDITOR === true;
}

/**
 * Validate a relative path under uploads/ (e.g. from image pickers or DB before unlink).
 *
 * Rejects path traversal (`..`), backslashes (`\`), NUL/control characters, double slashes,
 * dotfiles (any path segment starting with `.`), disallowed extensions, and symlinks or
 * resolved targets outside `uploads/` (or outside the allowlisted subfolders when given).
 *
 * @param string        $path              Relative path starting with `uploads/`.
 * @param string[]|null $allowedSubfolders Optional list of allowed first-level subfolders under `uploads/`.
 * @param string[]|null $allowedExts       Optional lowercase extension allowlist (defaults to images + fonts).
 * @param bool          $requireExists     When true (default), verify file exists on disk via realpath().
 * @return string|null Validated relative path (`uploads/...`), or null if invalid.
 */
function adminValidateUploadPath(
    string $path,
    ?array $allowedSubfolders = null,
    ?array $allowedExts = null,
    bool $requireExists = true
): ?string {
    if ($path === '' || preg_match('/[\x00-\x1F\x7F\\\\]/', $path)) {
        return null;
    }
    if (strpos($path, '..') !== false || strpos($path, '//') !== false) {
        return null;
    }
    if (!preg_match('#^uploads/[a-zA-Z0-9/_.-]+$#', $path)) {
        return null;
    }

    $segments = explode('/', $path);
    if ($segments[0] !== 'uploads' || count($segments) < 2) {
        return null;
    }
    for ($i = 1, $n = count($segments); $i < $n; $i++) {
        $seg = $segments[$i];
        if ($seg === '' || $seg === '.' || $seg === '..' || $seg[0] === '.') {
            return null;
        }
    }

    if ($allowedSubfolders !== null) {
        if (count($segments) < 3 || !in_array($segments[1], $allowedSubfolders, true)) {
            return null;
        }
    }

    $filename = $segments[count($segments) - 1];
    $ext      = strtolower((string)pathinfo($filename, PATHINFO_EXTENSION));
    $exts     = $allowedExts ?? ADMIN_UPLOAD_SAFE_EXTS;
    if ($ext === '' || !in_array($ext, $exts, true)) {
        return null;
    }

    $projectRoot = dirname(__DIR__, 2);
    $uploadsRoot = realpath($projectRoot . DIRECTORY_SEPARATOR . 'uploads');
    if ($uploadsRoot === false || !is_dir($uploadsRoot)) {
        return null;
    }

    $expectedPrefix = rtrim($uploadsRoot, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
    if ($allowedSubfolders !== null) {
        $subReal = realpath($uploadsRoot . DIRECTORY_SEPARATOR . $segments[1]);
        if ($subReal === false || !is_dir($subReal) || strpos($subReal . DIRECTORY_SEPARATOR, $expectedPrefix) !== 0) {
            return null;
        }
        $expectedPrefix = rtrim($subReal, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR;
    }

    if ($requireExists) {
        $candidate = $projectRoot . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $path);
        $real      = realpath($candidate);
        if ($real === false || !is_file($real)) {
            return null;
        }
        if (strpos($real, $expectedPrefix) !== 0) {
            return null;
        }
    }

    return $path;
}

/**
 * Safely delete an uploaded file inside `uploads/` after strict path, dotfile,
 * extension, and realpath() confinement checks.
 *
 * @param string[]|null $allowedSubfolders
 * @param string[]|null $allowedExts
 */
function adminSafeUnlinkUpload(
    string $path,
    ?array $allowedSubfolders = null,
    ?array $allowedExts = null
): bool {
    $valid = adminValidateUploadPath($path, $allowedSubfolders, $allowedExts, true);
    if ($valid === null) {
        return false;
    }
    $real = realpath(dirname(__DIR__, 2) . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $valid));
    if ($real === false || !is_file($real)) {
        return false;
    }
    return @unlink($real);
}

/**
 * Validate a URL for safe storage and rendering in href/src attributes (ADM-009, ADM-016).
 *
 * Allows:
 * - `http://` and `https://` URLs with a non-empty valid host (and valid port if given)
 * - Optionally safe single-slash relative paths (`/foo`) excluding protocol-relative `//` and `/\`
 * - Optionally `#` or fragment anchors (`#section`)
 * - Optionally `mailto:` addresses
 */
function adminIsSafeUrl(
    string $url,
    bool $allowRelative = true,
    bool $allowHash = false,
    bool $allowMailto = false
): bool {
    $url = trim($url);
    if ($url === '' || preg_match('/[\x00-\x1F\x7F]/', $url)) {
        return false;
    }
    if ($allowHash && preg_match('/^#[a-zA-Z0-9_.:-]*$/', $url)) {
        return true;
    }
    if ($allowRelative && preg_match('#^/(?![/\\\\])#', $url)) {
        return !preg_match('/\s/', $url);
    }
    if ($allowMailto && preg_match('/^mailto:([^\s?]+)(?:\?[^\s]*)?$/i', $url, $mm)) {
        return filter_var($mm[1], FILTER_VALIDATE_EMAIL) !== false;
    }
    $parts = parse_url($url);
    if (!is_array($parts)) {
        return false;
    }
    $scheme = strtolower((string)($parts['scheme'] ?? ''));
    if ($scheme !== 'http' && $scheme !== 'https') {
        return false;
    }
    $host = (string)($parts['host'] ?? '');
    if ($host === '' || preg_match('/\s/', $host)) {
        return false;
    }
    if (isset($parts['port']) && ((int)$parts['port'] < 1 || (int)$parts['port'] > 65535)) {
        return false;
    }
    return filter_var($url, FILTER_VALIDATE_URL) !== false;
}

/**
 * Validate an absolute HTTP/HTTPS URL (no relative paths, no fragments).
 */
function adminIsSafeHttpUrl(string $url): bool {
    return adminIsSafeUrl($url, false, false, false);
}

/**
 * Return the safe URL or fallback `#` for output in admin tables.
 */
function adminSafeHref(string $url, bool $allowRelative = true, string $fallback = '#'): string {
    return adminIsSafeUrl($url, $allowRelative, true, true) ? trim($url) : $fallback;
}

/**
 * Validate password policy: minimum 8 characters, maximum 72 UTF-8 bytes (bcrypt limit).
 * Returns an error message or null when valid.
 */
function adminValidatePassword(string $password): ?string {
    $charLen = function_exists('mb_strlen') ? mb_strlen($password, 'UTF-8') : strlen($password);
    if ($charLen < 8) {
        return 'Password must be at least 8 characters.';
    }
    if (strlen($password) > 72) {
        return 'Password must not exceed 72 UTF-8 bytes.';
    }
    return null;
}

/**
 * True if the current admin user holds at least one media-capable section
 * (optionally requiring create or edit permission on that section).
 * Saves and restores `adminCurrentSection()` so callers are never mutated.
 */
function adminHasAnyMediaCapableSection(bool $requireWrite = false): bool {
    $mediaSections = ['media', 'news', 'pages', 'homepage', 'banner', 'logo', 'footer', 'privacy', 'projects', 'community-builders'];
    $prevSection = function_exists('adminCurrentSection') ? adminCurrentSection() : '';
    try {
        foreach ($mediaSections as $sec) {
            if (!adminHasSection($sec)) {
                continue;
            }
            if (!$requireWrite) {
                return true;
            }
            adminSetSection($sec);
            if (adminCanCreate() || adminCanEdit()) {
                return true;
            }
        }
        return false;
    } finally {
        if (function_exists('adminSetSection')) {
            adminSetSection($prevSection);
        }
    }
}

/**
 * Load all user groups with their normalized capability booleans and `sections` list
 * in a single query, eliminating N+1 lookups in admin users/groups screens.
 *
 * @return array<int, array<string, mixed>> Keyed by group id.
 */
function adminFetchAllGroupsWithSections(PDO $db): array {
    try {
        $rows = $db->query(q(
            "SELECT g.id, g.name, g.slug, g.color, g.icon, g.can_access_admin, g.can_delete, "
            . "g.can_publish, g.can_create, g.can_edit, g.can_readonly_all, g.can_preview, "
            . "GROUP_CONCAT(p.section SEPARATOR ',') AS sections "
            . "FROM {user_groups} g "
            . "LEFT JOIN {group_permissions} p ON p.group_id = g.id "
            . "GROUP BY g.id "
            . "ORDER BY g.name ASC"
        ))->fetchAll(PDO::FETCH_ASSOC);
    } catch (\PDOException $e) {
        return [];
    }
    $out = [];
    foreach ($rows as $row) {
        $norm = adminNormalizeGroupRow($row);
        $out[(int)$norm['id']] = $norm;
    }
    return $out;
}

/**
 * Load a group row with its normalized capability booleans and `sections` list.
 */
function adminFetchGroupWithSections(PDO $db, int $groupId): ?array {
    if ($groupId <= 0) {
        return null;
    }
    $stmt = $db->prepare(q(
        "SELECT g.id, g.name, g.slug, g.color, g.icon, g.can_access_admin, g.can_delete, "
        . "g.can_publish, g.can_create, g.can_edit, g.can_readonly_all, g.can_preview, "
        . "GROUP_CONCAT(p.section SEPARATOR ',') AS sections "
        . "FROM {user_groups} g "
        . "LEFT JOIN {group_permissions} p ON p.group_id = g.id "
        . "WHERE g.id = :gid "
        . "GROUP BY g.id"
    ));
    $stmt->execute([':gid' => $groupId]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    return $row ? adminNormalizeGroupRow($row) : null;
}

/**
 * Check whether a target group's capabilities or sections exceed those held by the caller.
 * Returns an error string on violation, or null when permitted.
 */
function adminGroupExceedsCaller(array $targetCaps, array $targetSections, ?array $callerGroup): ?string {
    if ($callerGroup === null) {
        return 'You do not have sufficient permissions to grant group privileges.';
    }
    $capLabels = [
        'can_access_admin' => 'admin access',
        'can_create'       => 'create',
        'can_edit'         => 'edit',
        'can_publish'      => 'publish',
        'can_delete'       => 'delete',
        'can_readonly_all' => 'read-only all sections',
        'can_preview'      => 'group preview',
    ];
    foreach ($capLabels as $cap => $label) {
        if (!empty($targetCaps[$cap]) && empty($callerGroup[$cap])) {
            return "Cannot grant permission \"{$label}\" that you do not hold.";
        }
    }
    $callerSections = (array)($callerGroup['sections'] ?? []);
    foreach ($targetSections as $sec) {
        if (!is_string($sec) || !in_array($sec, $callerSections, true)) {
            return 'Cannot grant access to admin sections that you do not hold.';
        }
    }
    return null;
}
