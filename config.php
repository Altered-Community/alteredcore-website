<?php
// Shared constants tracked in git — no secrets here.
// Instance-specific settings and secrets live in config.local.php (gitignored).
// Copy config.local.php.example to config.local.php and fill in real values.

// The deploy workflow puts this file on the server before it changes anything and removes it once the
// migrations are done, so that no visitor runs new code on the old database or half of each version.
// Command-line scripts (sql/bootstrap.php, sql/migrate.php) go on.
if (PHP_SAPI !== 'cli' && is_file(__DIR__ . '/.deploy-maintenance')) {
    http_response_code(503);
    header('Retry-After: 120');
    header('Cache-Control: no-store');
    if (str_contains((string)($_SERVER['REQUEST_URI'] ?? ''), '/api/')) {
        header('Content-Type: application/json; charset=utf-8');
        exit('{"ok":false,"error":"The site is being updated."}');
    }
    header('Content-Type: text/html; charset=utf-8');
    exit('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        . '<meta http-equiv="refresh" content="60"><title>Altered Core</title></head><body>'
        . '<p>The site is being updated and will be back in a few minutes.</p>'
        . '<p lang="fr">Le site est en cours de mise à jour et revient dans quelques minutes.</p></body></html>');
}

require_once __DIR__ . '/config.local.php';

// Fallback: reproduces the path every deployment already logged to before
// ERROR_LOG_TARGET existed, so a config.local.php that doesn't define it yet
// (i.e. every deployment right now) keeps behaving exactly as before. Set
// ERROR_LOG_TARGET explicitly (e.g. to 'php://stderr' for Docker) to opt in to
// something else — see config.local.php.example.
if (!defined('ERROR_LOG_TARGET')) define('ERROR_LOG_TARGET', __DIR__ . '/logs/php_errors.log');

if (ERROR_LOG_TARGET !== '') {
    // A plain file path (no stream wrapper like php:// or syslog) needs its
    // directory to exist first: if it doesn't, ini_set('error_log') and every
    // error_log() call silently no-op, so errors leave no trace anywhere.
    if (strpos(ERROR_LOG_TARGET, '://') === false) {
        $_errorLogDir = dirname(ERROR_LOG_TARGET);
        if (!is_dir($_errorLogDir)) {
            @mkdir($_errorLogDir, 0775, true);
        }
        $_errorLogHtaccess = $_errorLogDir . '/.htaccess';
        if (is_dir($_errorLogDir) && !is_file($_errorLogHtaccess)) {
            @file_put_contents($_errorLogHtaccess, "Require all denied\n");
        }
    }
    ini_set('log_errors', '1');
    ini_set('error_log', ERROR_LOG_TARGET);
}

// ─── Site ─────────────────────────────────────────────────────────────────────
define('DEFAULT_LANG',          'en'); // Default language when nothing else is detected
define('NEWS_PER_PAGE',         9);    // News articles per page on the news list
define('NEWS_PER_ROW',          3);    // News cards per row on the homepage (1–4)
define('CARDS_API_MAX_PER_PAGE',    100); // Max items per API call (used for "fetch all" loops)
define('HOME_NEWS_COUNT',       3);    // News items displayed on the homepage (no pagination)
define('SESSION_LIFETIME_DAYS', 30);   // Session lifetime in days (cookie + PHP gc)

// ─── SEO / Open Graph defaults ────────────────────────────────────────────────
// Can be overridden via site_settings in the admin panel.
define('SITE_DESCRIPTION_EN', 'Unofficial community website');
define('SITE_DESCRIPTION_FR', 'Site communautaire non officiel');

// ─── Security defaults ────────────────────────────────────────────────────────
// Disable raw PHP code page editing in Admin > Pages by default (opt-in via config.local.php).
if (!defined('ALLOW_ADMIN_PHP_EDITOR')) define('ALLOW_ADMIN_PHP_EDITOR', false);

// ─── Uploads ─────────────────────────────────────────────────────────────────
define('UPLOAD_MAX_SIZE',     5 * 1024 * 1024); // 5 MB — raster images
define('UPLOAD_MAX_SIZE_SVG', 2 * 1024 * 1024); // 2 MB — SVG files
define('UPLOAD_ALLOWED_MIME', ['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
