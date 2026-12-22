<?php
// Test bootstrap: the feature's helpers (the ones under test touch neither the DB, the session nor CardApi).
if (!defined('BASE_URL')) define('BASE_URL', '');
// The design system's ac_icon() and the site's h(), used by the badge helpers.
require_once __DIR__ . '/../../../design-system/php/ui.php';
if (!function_exists('h')) {
    function h(string $str): string { return htmlspecialchars($str, ENT_QUOTES, 'UTF-8'); }
}
require_once __DIR__ . '/../includes/client.php';
require_once __DIR__ . '/../includes/ui.php';
