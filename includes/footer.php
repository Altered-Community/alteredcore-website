<?php
/**
 * Lightweight Design-System footer shim pairing with includes/header.php
 * for server-rendered PHP code pages.
 */
$siteName = function_exists('getSiteName') ? getSiteName() : 'Altered Core';
?>
</main>
<footer class="ac-page" style="padding-block: var(--ac-space-6); border-top: 1px solid var(--ac-color-border); color: var(--ac-color-text-muted); font-size: var(--ac-font-size-small);">
    <span>&copy; <?= date('Y') ?> <?= h($siteName) ?></span>
</footer>
</body>
</html>
