<?php
// Test bootstrap: active card-referential helpers (proxy/client/spa-host; none touch DB or CardApi directly).
if (!defined('BASE_URL')) define('BASE_URL', '');
// The design system's ac_icon() and the site's h() used by spa-host.php error markup.
require_once __DIR__ . '/../../../design-system/php/ui.php';
if (!function_exists('h')) {
    function h(string $str): string { return htmlspecialchars($str, ENT_QUOTES, 'UTF-8'); }
}
require_once __DIR__ . '/../includes/proxy.php';
require_once __DIR__ . '/../includes/spa-host.php';
