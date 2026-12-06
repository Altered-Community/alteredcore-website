<?php
/**
 * SPA route metadata and legacy redirect hooks contributed by features/rebuilder
 * (deck OpenGraph & oEmbed previews + `/pages/rebuilder/*` legacy redirects).
 */

return [
    'redirects' => static function (string $requestPath, array $query): ?string {
        $base = defined('BASE_URL') ? rtrim((string)BASE_URL, '/') : '';
        $rel  = $requestPath;
        if ($base !== '' && ($rel === $base || strpos($rel, $base . '/') === 0)) {
            $rel = substr($rel, strlen($base));
        }
        $rel = '/' . ltrim(rtrim($rel, '/'), '/');
        if (!preg_match('#^/pages/rebuilder(?:/(.*))?$#', $rel, $m)) {
            return null;
        }
        if (class_exists('FeaturePolicy') && FeaturePolicy::current()->isPageBlocked('rebuilder')) {
            return null;
        }

        $subPath = trim((string)($m[1] ?? ''), '/');
        $rest    = $query;
        $id      = is_string($rest['id'] ?? null) ? $rest['id'] : '';
        unset($rest['id']);

        $page   = null;
        $params = [];
        if ($subPath === '' && $id !== '') {
            $page   = 'deckbuilder';
            $params = ['id' => $id];
        } elseif ($subPath === 'deck' && $id !== '') {
            $page   = 'deck';
            $params = ['id' => $id];
        } elseif ($subPath === 'decks/new') {
            $page   = 'deckbuilder';
            $params = [];
        } elseif (preg_match('#^decks/([^/]+)(?:/(deck|description|main|cartes))?$#', $subPath, $dm)) {
            $page   = 'deck';
            $params = ['id' => rawurldecode($dm[1])]
                + (isset($dm[2]) && $dm[2] !== 'cartes' ? ['tab' => $dm[2]] : []);
        } elseif (preg_match('#^decks/([^/]+)/edit(?:/(apercu|deck|main))?$#', $subPath, $em)) {
            $page   = 'deckbuilder';
            $params = ['id' => rawurldecode($em[1])]
                + (isset($em[2]) ? ['view' => $em[2]] : []);
        } else {
            return null;
        }

        $qs = http_build_query($params + $rest);
        return $base . '/pages/' . $page . ($qs !== '' ? '?' . $qs : '');
    },
    'subpath_validators' => [
        'decks' => static fn (string $subPath): bool => ($subPath === 'new')
            || (bool)preg_match('#^[^/]+(?:/(?:cartes|deck|description|main|edit(?:/(?:apercu|deck|main))?))?$#', $subPath),
        'rebuilder' => static fn (string $subPath): bool => ($subPath === 'decks' || $subPath === 'decks/new' || $subPath === 'deck' || $subPath === 'deckbuilder')
            || (bool)preg_match('#^decks/[^/]+(?:/(?:cartes|deck|description|main|edit(?:/(?:apercu|deck|main))?))?$#', $subPath),
    ],
    'route_meta' => static function (string $slug, string $subPath, array $query, string $lang): ?array {
        $deckId = '';
        if (in_array($slug, ['deck', 'deckbuilder'], true) && is_string($query['id'] ?? null) && $query['id'] !== '') {
            $deckId = $query['id'];
        } elseif ($slug === 'decks' && $subPath !== '') {
            $firstSeg = explode('/', $subPath)[0];
            if ($firstSeg !== '' && $firstSeg !== 'new') {
                $deckId = rawurldecode($firstSeg);
            }
        } elseif ($slug === 'rebuilder') {
            $sub = trim($subPath, '/');
            if (($sub === '' || $sub === 'deck') && is_string($query['id'] ?? null) && $query['id'] !== '') {
                $deckId = $query['id'];
            } elseif (preg_match('#^decks/([^/]+)(?:/.*)?$#', $sub, $dm) && $dm[1] !== 'new') {
                $deckId = rawurldecode($dm[1]);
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
        $userId      = function_exists('kcCurrentUserId') ? kcCurrentUserId() : 0;
        $serviceUser = $userId > 0 && defined('KC_URL') && KC_URL !== '' ? $userId : null;
        $status      = 0;
        $deck        = deckPreviewFetch($deckId, $lang, null, 4, $status, $serviceUser);
        if ($deck === null && $serviceUser !== null && $status === 401) {
            // Signed-in user lacks a valid KC token: retry anonymously so public deck OG metadata still resolves.
            $deck = deckPreviewFetch($deckId, $lang, null, 4, $status, null);
        }
        if ($deck === null || trim((string)($deck['name'] ?? '')) === '') {
            return null;
        }
        return deckPreviewMeta($deck, $lang);
    },
];
