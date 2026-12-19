<?php
/**
 * Admin download for bga-tournaments.json — POST /pages/re-bga-json-download
 * Routed directly by .htaccess before any SPA shell HTML output (safe for attachment headers).
 */

if (PHP_SAPI !== 'cli' && empty($_SERVER['REDIRECT_STATUS'])) {
    http_response_code(403);
    exit;
}

require_once dirname(__DIR__, 3) . '/config.php';
require_once dirname(__DIR__, 3) . '/includes/functions.php';
require_once __DIR__ . '/../inc/functions.php';

if (!featureIsActive('events')) {
    http_response_code(404);
    exit;
}

header('X-Content-Type-Options: nosniff');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') !== 'POST') {
    http_response_code(405);
    header('Allow: POST');
    exit('Method Not Allowed.');
}

requireAdmin();

if (!adminHasSection('events-settings')) {
    flash('Access denied — you do not have permission to access this section.', 'error');
    header('Location: ' . BASE_URL . '/admin/');
    exit;
}

$csrfPost = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';
if (!csrfValid($csrfPost)) {
    flash('Invalid token.', 'error');
    header('Location: ' . BASE_URL . '/admin/feature?section=events-settings');
    exit;
}

reSendBgaTournamentsJsonDownload();
