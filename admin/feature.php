<?php
require_once dirname(__DIR__) . '/includes/functions.php';

$_sectionSlug = preg_replace('/[^a-z0-9_-]/', '', $_GET['section'] ?? '');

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
    $db = getDB();
    include $_targetFile;
}

require_once __DIR__ . '/includes/footer.php';
