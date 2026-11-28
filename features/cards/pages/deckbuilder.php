<?php
/**
 * Deck Builder page — bootstrap, markup, then JS modules.
 * Logic lives in includes/deckbuilder/ and assets/deckbuilder/.
 */
require_once __DIR__ . '/../includes/deckbuilder/bootstrap.php';
require_once __DIR__ . '/../includes/deckbuilder/markup.php';
require_once __DIR__ . '/../includes/deckbuilder/config-js.php';
?>
<link rel="stylesheet" href="<?= h($cardsAssetsUrl) ?>/deckbuilder/status-strip.css">
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/state.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/cards.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/hero.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/alt-art.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/validation.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/panes.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/hero-picker.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/wizard.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/save.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/token-arts.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/lightbox.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/ui.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/status-strip.js"></script>
<script src="https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/share.js"></script>

<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/tom-select@2.4.3/dist/css/tom-select.bootstrap5.min.css">
<link rel="stylesheet" href="<?= h($cardsAssetsUrl) ?>/effect-filters.css">
<script src="https://cdn.jsdelivr.net/npm/tom-select@2.4.3/dist/js/tom-select.complete.min.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/card-v2.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/card-search-query.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/card-search-effects.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/card-search.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/search-bind.js"></script>

<?php if ($_ownMode): ?>
<link rel="stylesheet" href="<?= h(BASE_URL) ?>/features/ownership/assets/style.css">
<script src="<?= h(BASE_URL) ?>/features/ownership/js/alt-art-widget.js"></script>
<?php endif; ?>
<?php if ($_ownAltArtActive): ?>
<script src="<?= h(BASE_URL) ?>/features/ownership/js/card-tilt.js"></script>
<script src="<?= h(BASE_URL) ?>/features/ownership/js/card-modal-enhance.js"></script>
<?php endif; ?>

<?php include __DIR__ . '/_card-list-modal.php'; ?>
<?php include __DIR__ . '/_card-zoom-modal.php'; ?>

<script src="<?= h($cardsAssetsUrl) ?>/deckbuilder/hand-i18n.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/hand-odds-math.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/hand-odds.js"></script>
<script src="<?= h($cardsAssetsUrl) ?>/hand-tester.js"></script>
