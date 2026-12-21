<?php
/**
 * Shared case- and accent-insensitive text search helper for PHP APIs and account proxies.
 * Works identically with or without ext-intl (Normalizer).
 */

const AC_TEXT_SEARCH_MAX_TERMS = 10;

/**
 * Fold case, Unicode diacritics, common ligatures, non-NFD Latin letters, and curly apostrophes
 * into a comparable key (`Élémentaire` -> `elementaire`, `GROẞER` -> `grosser`, `Cœur` -> `coeur`).
 */
function acNormalizeSearchText(string $text): string
{
    $s = trim($text);
    if ($s === '') {
        return '';
    }

    // Lowercase first so uppercase forms (including ẞ -> ß, Œ -> œ, Ø -> ø, Ł -> ł, Đ -> đ, Þ -> þ)
    // collapse into a single folding table that runs identically with or without ext-intl.
    $s = mb_strtolower($s, 'UTF-8');

    static $nonDecomposable = [
        '’' => "'",  '‘' => "'",
        'æ' => 'ae',
        'œ' => 'oe',
        'ß' => 'ss',
        'þ' => 'th',
        'ø' => 'o',
        'ł' => 'l',  'ŀ' => 'l',
        'đ' => 'd',  'ð' => 'd',
        'ħ' => 'h',
        'ı' => 'i',
        'ŧ' => 't',
    ];
    static $fallbackDiacritics = [
        'à' => 'a', 'á' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'å' => 'a', 'ā' => 'a', 'ă' => 'a', 'ą' => 'a',
        'ç' => 'c', 'ć' => 'c', 'ĉ' => 'c', 'ċ' => 'c', 'č' => 'c',
        'ď' => 'd',
        'è' => 'e', 'é' => 'e', 'ê' => 'e', 'ë' => 'e', 'ē' => 'e', 'ĕ' => 'e', 'ė' => 'e', 'ę' => 'e', 'ě' => 'e',
        'ĝ' => 'g', 'ğ' => 'g', 'ġ' => 'g', 'ģ' => 'g',
        'ĥ' => 'h',
        'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i', 'ĩ' => 'i', 'ī' => 'i', 'ĭ' => 'i', 'į' => 'i',
        'ĵ' => 'j',
        'ķ' => 'k',
        'ĺ' => 'l', 'ļ' => 'l', 'ľ' => 'l',
        'ñ' => 'n', 'ń' => 'n', 'ņ' => 'n', 'ň' => 'n',
        'ò' => 'o', 'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o', 'ō' => 'o', 'ŏ' => 'o', 'ő' => 'o',
        'ŕ' => 'r', 'ŗ' => 'r', 'ř' => 'r',
        'ś' => 's', 'ŝ' => 's', 'ş' => 's', 'š' => 's', 'ș' => 's',
        'ţ' => 't', 'ť' => 't', 'ț' => 't',
        'ù' => 'u', 'ú' => 'u', 'û' => 'u', 'ü' => 'u', 'ũ' => 'u', 'ū' => 'u', 'ŭ' => 'u', 'ů' => 'u', 'ű' => 'u', 'ų' => 'u',
        'ŵ' => 'w',
        'ý' => 'y', 'ÿ' => 'y', 'ŷ' => 'y',
        'ź' => 'z', 'ż' => 'z', 'ž' => 'z',
    ];

    $s = strtr($s, $nonDecomposable);
    if (class_exists('Normalizer')) {
        $decomposed = Normalizer::normalize($s, Normalizer::FORM_D);
        if (is_string($decomposed)) {
            $s = $decomposed;
        }
    } else {
        $s = strtr($s, $fallbackDiacritics);
    }

    $stripped = preg_replace('/\p{Mn}+/u', '', $s);
    if (is_string($stripped)) {
        $s = $stripped;
    }

    return trim($s);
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
