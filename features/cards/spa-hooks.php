<?php
/**
 * SPA bootstrap extensions, route metadata, and slug aliases contributed by features/cards.
 */

return [
    'bootstrap' => static function (): array {
        require_once __DIR__ . '/includes/altered-catalog.php';
        return [
            'uniquesFrontierFormat' => alteredUniquesFrontierFormat(),
        ];
    },
    'slug_aliases' => [
        ['rebuilder', 'decks', 'deck', 'deckbuilder'],
    ],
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

        $preview = __DIR__ . '/includes/deck-preview/preview.php';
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
