<?php
/**
 * Shared case- and accent-insensitive text search helper for PHP APIs and account proxies.
 * Backed by ICU Transliterator (ext-intl) — aligned with PostgreSQL unaccent and .NET CompareInfo.
 */

const AC_TEXT_SEARCH_MAX_TERMS = 10;

/**
 * Fold case, Unicode diacritics (NFC and NFD), ligatures (`œ`/`æ`/`ß`/`ẞ`), non-NFD Latin letters
 * (`ø`/`ł`/`đ`/`ð`/`þ`/`ș`), and curly apostrophes into a comparable key.
 */
function acNormalizeSearchText(string $text): string
{
    $s = trim($text);
    if ($s === '') {
        return '';
    }

    static $transliterator = null;
    if ($transliterator === null) {
        $created = Transliterator::create('NFD; [:Nonspacing Mark:] Remove; Latin-ASCII; Lower()');
        if (!$created instanceof Transliterator) {
            throw new \RuntimeException('Failed to initialize ICU Transliterator (ext-intl).');
        }
        $transliterator = $created;
    }

    $folded = $transliterator->transliterate($s);
    if (!is_string($folded)) {
        return '';
    }

    return trim($folded);
}

/**
 * Parse a raw search query once into deduplicated, capped normalized terms.
 *
 * @return list<string>
 */
function acParseSearchTerms(string $query, int $maxTerms = AC_TEXT_SEARCH_MAX_TERMS): array
{
    $q = acNormalizeSearchText($query);
    if ($q === '') {
        return [];
    }
    $raw = preg_split('/\s+/u', $q, -1, PREG_SPLIT_NO_EMPTY);
    if (!is_array($raw) || $raw === []) {
        return [];
    }

    return array_slice(array_values(array_unique($raw)), 0, max(1, $maxTerms));
}

/**
 * Returns true when every pre-parsed normalized term appears in `$haystack`.
 *
 * @param list<string> $terms
 */
function acMatchesSearchTerms(string $haystack, array $terms): bool
{
    if ($terms === []) {
        return true;
    }
    $h = acNormalizeSearchText($haystack);
    if ($h === '') {
        return false;
    }
    foreach ($terms as $term) {
        if (!str_contains($h, $term)) {
            return false;
        }
    }

    return true;
}

/**
 * Returns true when every whitespace-separated term in `$query` appears in `$haystack`
 * after case and accent folding.
 */
function acSearchMatches(string $haystack, string $query): bool
{
    return acMatchesSearchTerms($haystack, acParseSearchTerms($query));
}
