<?php
/**
 * Shared case- and accent-insensitive text search helper for PHP APIs and account proxies.
 * Works identically with or without ext-intl (Normalizer).
 */

/**
 * Fold case, Unicode diacritics, common ligatures, and curly apostrophes into a comparable key.
 */
function acNormalizeSearchText(string $text): string
{
    $s = trim($text);
    if ($s === '') {
        return '';
    }

    static $ligatures = [
        'Æ' => 'ae', 'æ' => 'ae',
        'Œ' => 'oe', 'œ' => 'oe',
        'ß' => 'ss',
        '’' => "'",  '‘' => "'",
    ];
    static $diacritics = [
        'À' => 'a', 'Á' => 'a', 'Â' => 'a', 'Ã' => 'a', 'Ä' => 'a', 'Å' => 'a',
        'à' => 'a', 'á' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'å' => 'a',
        'Ç' => 'c', 'ç' => 'c', 'Ð' => 'd', 'ð' => 'd',
        'È' => 'e', 'É' => 'e', 'Ê' => 'e', 'Ë' => 'e',
        'è' => 'e', 'é' => 'e', 'ê' => 'e', 'ë' => 'e',
        'Ì' => 'i', 'Í' => 'i', 'Î' => 'i', 'Ï' => 'i',
        'ì' => 'i', 'í' => 'i', 'î' => 'i', 'ï' => 'i',
        'Ñ' => 'n', 'ñ' => 'n',
        'Ò' => 'o', 'Ó' => 'o', 'Ô' => 'o', 'Õ' => 'o', 'Ö' => 'o', 'Ø' => 'o',
        'ò' => 'o', 'ó' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o', 'ø' => 'o',
        'Ù' => 'u', 'Ú' => 'u', 'Û' => 'u', 'Ü' => 'u',
        'ù' => 'u', 'ú' => 'u', 'û' => 'u', 'ü' => 'u',
        'Ý' => 'y', 'ý' => 'y', 'ÿ' => 'y', 'Ÿ' => 'y',
    ];

    $s = strtr($s, $ligatures);
    if (class_exists('Normalizer')) {
        $decomposed = Normalizer::normalize($s, Normalizer::FORM_D);
        if (is_string($decomposed)) {
            $s = $decomposed;
        }
    } else {
        $s = strtr($s, $diacritics);
    }

    $stripped = preg_replace('/\p{Mn}+/u', '', $s);
    if (is_string($stripped)) {
        $s = $stripped;
    }

    return mb_strtolower($s, 'UTF-8');
}

/**
 * Returns true when every whitespace-separated term in `$query` appears in `$haystack`
 * after case and accent folding.
 */
function acSearchMatches(string $haystack, string $query): bool
{
    $q = acNormalizeSearchText($query);
    if ($q === '') {
        return true;
    }
    $h = acNormalizeSearchText($haystack);
    if ($h === '') {
        return false;
    }
    $terms = preg_split('/\s+/u', $q, -1, PREG_SPLIT_NO_EMPTY);
    if (!is_array($terms) || $terms === []) {
        return true;
    }
    foreach ($terms as $term) {
        if (!str_contains($h, $term)) {
            return false;
        }
    }

    return true;
}
