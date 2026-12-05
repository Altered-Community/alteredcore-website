<?php
require_once dirname(__DIR__) . '/config.php';
require_once dirname(__DIR__) . '/includes/functions.php';
initLang();

// Translations
$txt = [
    'en' => [
        'page_title' => '',
    ],
    'fr' => [
        'page_title' => '',
    ],
][getUiLang()] ?? [];

$lang = getLang();

$pageTitle       = $txt['page_title'] ?? ''; // Shown in the browser tab
$pageDescription = '';                       // Used for meta description
// $pageImage    = BASE_URL . '/assets/images/og-image.jpg'; // Optional OG image (1200x630)

// Page logic here

require_once dirname(__DIR__) . '/includes/header.php';
?>

<section class="ac-card ac-stack">
    <?php if ($pageTitle !== ''): ?>
    <h1><?= h($pageTitle) ?></h1>
    <?php endif; ?>

    <!-- Page content here -->
</section>

<?php require_once dirname(__DIR__) . '/includes/footer.php'; ?>
