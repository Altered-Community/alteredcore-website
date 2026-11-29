<?php
/**
 * Lightweight Design-System header shim for server-rendered PHP code pages
 * created via Admin -> Pages (pages/template_code.php).
 */
require_once __DIR__ . '/functions.php';
initLang();

$uiLang = function_exists('getUiLang') ? getUiLang() : 'en';
$siteName = function_exists('getSiteName') ? getSiteName() : 'Altered Core';
$titleText = isset($pageTitle) && $pageTitle !== '' ? ($pageTitle . ' — ' . $siteName) : $siteName;
$descText = isset($pageDescription) ? (string)$pageDescription : '';
$ogImage = isset($pageImage) ? (string)$pageImage : '';
$theme = in_array($_COOKIE['ac_theme'] ?? '', ['light', 'dark'], true) ? $_COOKIE['ac_theme'] : 'light';
?>
<!DOCTYPE html>
<html lang="<?= h($uiLang) ?>" data-theme="<?= h($theme) ?>">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title><?= h($titleText) ?></title>
    <?php if ($descText !== ''): ?>
    <meta name="description" content="<?= h($descText) ?>">
    <?php endif; ?>
    <?php if ($ogImage !== ''): ?>
    <meta property="og:image" content="<?= h($ogImage) ?>">
    <?php endif; ?>
    <script><?= dsDensityScript() ?></script>
    <?php foreach (dsDocumentStylesheets() as $_dsRel): ?>
    <link rel="stylesheet" href="<?= h(dsUrl($_dsRel)) ?>">
    <?php endforeach; ?>
</head>
<body>
<header class="ac-navbar" style="padding: var(--ac-space-3) var(--ac-space-4); border-bottom: 1px solid var(--ac-color-border);">
    <div class="ac-page" style="display:flex;align-items:center;justify-content:space-between;">
        <a href="<?= h(BASE_URL . '/') ?>" style="font-weight:700;text-decoration:none;color:var(--ac-color-text);">
            <?= h($siteName) ?>
        </a>
    </div>
</header>
<main class="ac-page" style="padding-block: var(--ac-space-6);">
