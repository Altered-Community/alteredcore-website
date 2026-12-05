<?php
/**
 * Admin download for bga-tournaments.json — GET /pages/re-bga-json-download
 * Routed directly by .htaccess before any SPA shell HTML output (safe for attachment headers).
 */

require_once dirname(__DIR__, 3) . '/config.php';
require_once dirname(__DIR__, 3) . '/includes/functions.php';
require_once __DIR__ . '/../inc/functions.php';

if (!featureIsActive('events')) {
    http_response_code(404);
    exit('Feature disabled.');
}

requireAdmin();

if (!adminHasSection('events-settings')) {
    flash('Access denied — you do not have permission to access this section.', 'error');
    header('Location: ' . BASE_URL . '/admin/');
    exit;
}

if (!csrfValid($_GET['csrf_token'] ?? '')) {
    flash('Invalid token.', 'error');
    header('Location: ' . BASE_URL . '/admin/feature?section=events-settings');
    exit;
}

reSendBgaTournamentsJsonDownload();
