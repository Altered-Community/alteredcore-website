<?php
require_once dirname(__DIR__) . '/includes/functions.php';

$_rawSection  = is_string($_GET['section'] ?? null) ? $_GET['section'] : '';
$_sectionSlug = preg_replace('/[^a-z0-9_-]/', '', $_rawSection) ?? '';

$_targetFile  = null;
$_sectionInfo = null;
foreach (featureAdminSections() as $_s) {
    if ($_s['section'] === $_sectionSlug) {
        $_targetFile  = $_s['abs_file'];
        $_sectionInfo = $_s;
        break;
    }
}

$adminPageTitle = $_sectionInfo ? (($_sectionInfo['label_en'] ?? '') ?: $_sectionSlug) : 'Feature';
$adminSection   = $_sectionSlug;
require_once __DIR__ . '/includes/header.php';

if (!$_targetFile) {
    echo '<div class="alert alert-danger">Admin section not found.</div>';
} else {
    if (!empty($_sectionInfo['feature_id']) && !featureIsActive($_sectionInfo['feature_id'])) {
        $_fname = $_sectionInfo['feature_name'] ?? $_sectionInfo['feature_id'];
        echo '<div class="alert alert-warning d-flex align-items-center justify-content-between gap-2 mb-3" role="alert">';
        echo '<span>' . ac_icon('alert-triangle', 'me-2') . 'Feature <strong>' . h($_fname) . '</strong> is currently inactive — its public pages, API endpoints, and overlays are disabled.</span>';
        if (adminHasSection('features')) {
            echo '<a href="' . h(BASE_URL . '/admin/features') . '" class="btn btn-sm btn-outline-secondary flex-shrink-0">Manage features</a>';
        }
        echo '</div>';
    }
    $db = getDB();
    include $_targetFile;
}

require_once __DIR__ . '/includes/footer.php';
