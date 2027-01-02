<?php
// GET /api/rebuilder/community-builders?locale=en|fr
// The community deckbuilders of the site (includes/community-builders.php), for the banner of the decks list.
require_once dirname(__DIR__) . '/includes/community-builders.php';
require_once dirname(__DIR__, 3) . '/includes/api.php';

$lang = in_array($_GET['locale'] ?? '', ['en', 'fr'], true) ? $_GET['locale'] : (function_exists('getUiLang') ? getUiLang() : 'en');
try {
    $builders = rebuilderCommunityBuilders($lang);
} catch (\Throwable $e) {
    error_log('[community-builders] DB read failed: ' . $e->getMessage());
    apiReply(500, ['error' => 'Database error']);
}
header('Content-Type: application/json; charset=UTF-8');
echo json_encode($builders, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
