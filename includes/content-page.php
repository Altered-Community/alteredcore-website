<?php
/**
 * Stub included by legacy admin-created DB content pages (`pages/{slug}.php`).
 * Redirects direct `.php` hits cleanly (301) to the extensionless SPA URL (preserving query string)
 * and delegates extensionless internal rewrites to the unified Angular 22 Full-SPA entry point.
 */
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/spa-shell.php';

$legacyTarget = spaContentPageLegacyRedirectUrl(
    (string)($_SERVER['REQUEST_URI'] ?? ''),
    defined('BASE_URL') ? (string)BASE_URL : ''
);
if ($legacyTarget !== null) {
    header('Location: ' . $legacyTarget, true, 301);
    exit;
}

require dirname(__DIR__) . '/spa-entry.php';
