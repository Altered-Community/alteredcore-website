<?php
// Link preview of a deck (Discord, Slack, social networks…), consumed by features/rebuilder/spa-hooks.php
// and features/cards/api/deck-{image,oembed}.php for /pages/deck?id=….
//
//   og:title       the deck's name ($pageOgTitle)
//   og:description hero · format ($pageDescription)
//   og:image       /api/cards/deck-image?id=… — the decklist drawn by image.php ($pageImage)
//   theme-color    the hero's faction: the embed's side bar on Discord ($pageThemeColor)
//   oEmbed         « by {author} », shown above the title ($pageOembedUrl → api/deck-oembed.php)
//
// A private deck keeps the site's default preview: bots fetch the page without a session.
require_once dirname(__DIR__) . '/functions.php';
require_once dirname(__DIR__) . '/deck-service.php';

/** The cards feature directory and the site root. */
const DECK_PREVIEW_DIR  = __DIR__ . '/../..';
const DECK_PREVIEW_SITE = __DIR__ . '/../../../..';

/** A content language of the site (deck names, card images), English otherwise. */
function deckPreviewLang($lang): string {
    return in_array($lang, ['en', 'fr', 'es', 'it', 'de'], true) ? $lang : 'en';
}

/** Version of a deck in its image's URL and cache: changes with each edit. */
function deckPreviewVersion(array $deck): string {
    return substr(md5((string)($deck['updatedAt'] ?? $deck['createdAt'] ?? '')), 0, 10);
}

/** True for a deck id as the decks API issues them (UUID). */
function deckPreviewValidId(string $id): bool {
    return (bool)preg_match('#^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$#i', $id);
}

/**
 * Canonical origin for deck preview URLs (oEmbed provider_url, image QR code): prefers SITE_URL when
 * configured, else validates HTTP_HOST against a strict hostname[:port] grammar so forged Host headers
 * are never echoed into cached responses.
 */
function deckPreviewSiteUrl(): string {
    if (function_exists('acCanonicalOrigin')) {
        return acCanonicalOrigin();
    }
    if (defined('SITE_URL') && SITE_URL !== '') return rtrim((string)SITE_URL, '/');
    $host = is_string($_SERVER['HTTP_HOST'] ?? null) ? strtolower($_SERVER['HTTP_HOST']) : '';
    return preg_match('#^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$#', $host)
        ? request_scheme() . '://' . $host
        : '';
}

/**
 * GET /api/decks/{id} on the decks API, as a guest unless a token is given. Null when the deck is unknown,
 * private to the caller or the API is unreachable; $status tells them apart (HTTP status, 0 without an answer).
 */
function deckPreviewFetch(string $id, string $locale, ?string $token = null, int $timeout = 4, ?int &$status = null, ?int $userId = null): ?array {
    $status = 0;
    if (!deckPreviewValidId($id) || !defined('DECKS_API_URL') || DECKS_API_URL === '') return null;
    $res    = (new DeckService())->get($id, $locale, $userId, $timeout, $token);
    $status = $res->status;
    $deck   = $res->status === 200 ? $res->json() : null;
    return is_array($deck) ? $deck : null;
}

/** Faction code of the deck's hero (`ALT_CORE_B_LY_…` → `LY`), null without a hero. */
function deckPreviewFaction(array $deck): ?string {
    $card = CardRef::parse((string)($deck['stats']['hero']['reference'] ?? ''));
    return $card !== null && array_key_exists($card->faction, alteredData('factions')) ? $card->faction : null;
}

/** [accent, panel] colours of the deck's faction: its colour in altered.json, and that colour darkened. */
function deckPreviewColors(array $deck): array {
    $faction = deckPreviewFaction($deck);
    $accent  = $faction !== null ? (string)(loadAlteredData('factions')[$faction]['color'] ?? '#5b5566') : '#5b5566';
    if (preg_match('/^#[0-9a-f]{6}$/i', $accent) !== 1) {
        $accent = '#5b5566';
    }
    $rgb     = array_map(function ($c) { return (int)round(hexdec($c) * 0.58); }, str_split(ltrim($accent, '#'), 2));
    return [$accent, vsprintf('#%02x%02x%02x', $rgb)];
}

/** A format's name (altered.json), '' when unknown. */
function deckPreviewFormatName(string $format, string $lang): string {
    $names = loadAlteredData('formats')[$format] ?? [];
    return (string)($names[$lang] ?? $names['en'] ?? '');
}

/**
 * The author's pseudo: `owner.pseudo`, which the decks API sends on public decks; else `user.username` of the older
 * API, which sends `user` as an object, or as an empty list when it hides it.
 */
function deckPreviewAuthor(array $deck): ?string {
    $owner = $deck['owner'] ?? null;
    if (is_array($owner) && is_string($owner['pseudo'] ?? null) && trim($owner['pseudo']) !== '') {
        return trim($owner['pseudo']);
    }
    $user = $deck['user'] ?? null;
    if (!is_array($user) || !isset($user['username'])) return null;
    $name = trim((string)$user['username']);
    return $name !== '' ? $name : null;
}

/** « Hero · Format », or what is known of it. */
function deckPreviewDescription(array $deck, string $lang): string {
    $hero   = trim((string)($deck['stats']['hero']['name'] ?? ''));
    $format = deckPreviewFormatName((string)($deck['format'] ?? ''), $lang);
    return implode(' · ', array_filter([$hero, $format], 'strlen'));
}

/** « par {author} » / « by {author} », null without an author. */
function deckPreviewByLine(array $deck, string $lang): ?string {
    $author = deckPreviewAuthor($deck);
    if ($author === null) return null;
    return ($lang === 'fr' ? 'par ' : 'by ') . $author;
}

/**
 * The page variables of a deck's link preview, for the header (includes/header.php). A private deck only gets
 * its title: bots can neither see it nor load its image.
 *
 *   ['title' => …, 'description' => …, 'image' => …, 'themeColor' => …, 'oembed' => …] = deckPreviewMeta($deck, $lang);
 */
function deckPreviewMeta(array $deck, string $lang): array {
    $id   = (string)($deck['id'] ?? '');
    $meta = ['title' => trim((string)($deck['name'] ?? '')), 'description' => null, 'image' => null, 'themeColor' => null, 'oembed' => null];
    if (empty($deck['isPublic']) || !deckPreviewValidId($id)) return $meta;

    $lang = deckPreviewLang($lang);
    $desc = deckPreviewDescription($deck, $lang);
    $meta['description'] = $desc !== '' ? $desc : null;
    // The version (last change) makes Discord and the image's own cache fetch a new image after an edit.
    $meta['image'] = BASE_URL . '/api/cards/deck-image?' . http_build_query(['id' => $id, 'lang' => $lang, 'v' => deckPreviewVersion($deck)]);
    $meta['themeColor'] = deckPreviewColors($deck)[0];
    if (deckPreviewAuthor($deck) !== null) {
        $meta['oembed'] = BASE_URL . '/api/cards/deck-oembed?' . http_build_query(['id' => $id, 'lang' => $lang]);
    }
    return $meta;
}
