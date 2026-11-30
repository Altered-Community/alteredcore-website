<?php
/**
 * SPA route metadata hook contributed by features/rebuilder (deck OpenGraph & oEmbed previews).
 */

return [
    'route_meta' => static function (string $slug, string $subPath, array $query, string $lang): ?array {
        $deckId = '';
        if (in_array($slug, ['deck', 'deckbuilder'], true) && !empty($query['id'])) {
            $deckId = (string)$query['id'];
        } elseif ($slug === 'decks' && $subPath !== '') {
            $firstSeg = explode('/', $subPath)[0];
            if ($firstSeg !== '' && $firstSeg !== 'new') {
                $deckId = rawurldecode($firstSeg);
            }
        }
        if ($deckId === '') {
            return null;
        }

        $preview = dirname(__DIR__) . '/cards/includes/deck-preview/preview.php';
        if (!is_file($preview)) {
            return null;
        }
        require_once $preview;
        if (!deckPreviewValidId($deckId)) {
            return null;
        }
        $userId      = kcCurrentUserId();
        $serviceUser = $userId > 0 && defined('KC_URL') && KC_URL !== '' ? $userId : null;
        $status      = 0;
        $deck        = deckPreviewFetch($deckId, $lang, null, 4, $status, $serviceUser);
        if ($deck === null || trim((string)($deck['name'] ?? '')) === '') {
            return null;
        }
        return deckPreviewMeta($deck, $lang);
    },
];
