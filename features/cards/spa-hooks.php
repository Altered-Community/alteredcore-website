<?php
/**
 * SPA route-metadata hooks contributed by features/cards.
 */

return [
    'deck_meta' => static function (string $id, string $lang): ?array {
        $preview = __DIR__ . '/includes/deck-preview/preview.php';
        if (!is_file($preview)) {
            return null;
        }
        require_once $preview;
        if (!deckPreviewValidId($id)) {
            return null;
        }
        $userId      = kcCurrentUserId();
        $serviceUser = $userId > 0 && defined('KC_URL') && KC_URL !== '' ? $userId : null;
        $status      = 0;
        $deck        = deckPreviewFetch($id, $lang, null, 4, $status, $serviceUser);
        if ($deck === null || trim((string)($deck['name'] ?? '')) === '') {
            return null;
        }
        return deckPreviewMeta($deck, $lang);
    },
];
