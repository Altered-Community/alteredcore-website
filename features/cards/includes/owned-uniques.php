<?php
// The Uniques of the ownership-search proxy. The AlteredOwnership service filters through its card catalog, which
// almost never holds a Unique: with any filter (faction, set, variation, name…) its GET /api/collection leaves the
// owned Uniques out. The proxy takes them from the unfiltered collection and asks the uniques search API
// (POST /api/v2/search, `ref[]` and the same filters) which of them match.
require_once __DIR__ . '/numeric-filter.php';

/** A Unique's reference: `ALT_<SET>_<CAT>_<FACTION>_<NUM>_U_<id>`, or the legacy `ALT_<SET>_<CAT>_<FACTION>_<NUM>_<id>`. */
function cacIsUniqueReference(string $reference): bool
{
    $parts = explode('_', $reference);
    if (count($parts) >= 7 && $parts[5] === 'U') return true;
    return count($parts) === 6 && ctype_digit($parts[5]);
}

/** A card reference or `ALT_…` / `FAN_…` reference prefix (matched against `$refs`, never sent as `name=`). */
function cacLooksLikeCardReference(string $q): bool
{
    return preg_match('/^(?:ALT|FAN)_[A-Z0-9_]+$/i', trim($q)) === 1;
}

/** A printed collector number (with or without faction, e.g. `ROC-AX-106-U-5`, `BTG-004-U-1`). */
function cacLooksLikeCollectorNumber(string $q): bool
{
    return preg_match('/^[A-Z]{3,6}(?:-[A-Z]{2})?-\d{1,4}(?:-[A-Z]{1,2}\d?(?:-\d+)?)?(?:-[A-Z]{2})?$/i', trim($q)) === 1;
}

/** @return string[] the non-empty values of a list filter of the proxy's query (`key[]=…` or `key=…`). */
function cacOwnedValues(array $get, string $key): array
{
    if (!isset($get[$key])) return [];
    $vals = is_array($get[$key]) ? $get[$key] : [$get[$key]];
    return array_values(array_filter($vals, static fn($v) => is_string($v) && $v !== ''));
}

/**
 * Whether the query can list Uniques: every rarity or `UNIQUE` among them, every type or `CHARACTER` among them,
 * every variation or `standard` among them (« alt arts only » leaves them out).
 */
function cacOwnedUniquesWanted(array $get): bool
{
    $allows = static function (string $key, string $value) use ($get): bool {
        $vals = cacOwnedValues($get, $key);
        return !$vals || in_array($value, $vals, true);
    };
    return $allows('rarity', 'UNIQUE') && $allows('cardType', 'CHARACTER') && $allows('variation', 'standard');
}

/** Whether the ownership API got a filter (then it left the Uniques out): anything but the locale and the paging. */
function cacOwnershipFiltered(array $get): bool
{
    foreach ($get as $key => $value) {
        if (in_array($key, ['locale', 'page', 'itemsPerPage'], true)) continue;
        if (is_array($value) ? array_filter($value, static fn($v) => $v !== '' && $v !== null) : $value !== '') return true;
    }
    return false;
}

/**
 * The owned Uniques the filtered answer lacks, by reference (quantity), in the sets asked for (the set is the
 * reference's second segment; the uniques API rejects a set it doesn't know, a promo edition for instance).
 *
 * @param array[]  $collection the unfiltered collection (ownership items)
 * @param string[] $listed     references already in the filtered answer
 * @return array<string, int>
 */
function cacOwnedUniqueCandidates(array $collection, array $listed, array $sets): array
{
    $listed = array_flip($listed);
    $out = [];
    foreach ($collection as $it) {
        if (!is_array($it)) continue;
        $ref = (string)($it['reference'] ?? ($it['cardReference'] ?? ''));
        if ($ref === '' || isset($listed[$ref])) continue;
        if (!($it['isUnique'] ?? false) && !cacIsUniqueReference($ref)) continue;
        if ($sets && !in_array(explode('_', $ref)[1] ?? '', $sets, true)) continue;
        $out[$ref] = max(1, (int)($it['quantity'] ?? 1));
    }
    return $out;
}

/**
 * Form body of POST /api/v2/search (uniques search API) for `$refs` with the proxy's filters the catalog can't apply
 * to them: faction (the Unique's own: `ALT_EOLE_B_AX_107_U_297` is an Ordis Unique), sub-types, costs and powers,
 * name. `$localNumeric`: the disjoint numeric lists, sent as their [min..max] and filtered by
 * cacFilterItemsByNumeric() on the API's cards.
 *
 * @param string[] $refs
 */
function cacOwnedUniquesBody(array $refs, array $get, int $limit, ?int $cursor, array &$localNumeric = []): string
{
    $parts = ['kind=unique', 'limit=' . $limit];
    if ($cursor !== null) $parts[] = 'cursor=' . $cursor;
    foreach ($refs as $r) $parts[] = 'ref[]=' . rawurlencode($r);
    foreach (cacOwnedValues($get, 'faction') as $f) $parts[] = 'faction[]=' . rawurlencode($f);
    foreach (cacOwnedValues($get, 'subTypes') as $s) $parts[] = 'subTypes[]=' . rawurlencode($s);
    $fields = ['mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower'];
    array_push($parts, ...cacNumericQueryParts($get, array_combine($fields, $fields), $localNumeric));
    $name = $get['name'] ?? null;
    if (is_string($name)) {
        $trimmedName = trim($name);
        if ($trimmedName !== '') {
            if (cacLooksLikeCardReference($trimmedName)) {
                // Matched by ref[] narrowing / local reference filter; `/api/v2/search` `name=` ignores references.
            } elseif (cacLooksLikeCollectorNumber($trimmedName)) {
                $parts[] = 'collectorNumber[]=' . rawurlencode(strtoupper($trimmedName));
            } else {
                $parts[] = 'name=' . rawurlencode($trimmedName);
            }
        }
    }
    return implode('&', $parts);
}

/** A card of the uniques search API as an ownership item (the fields the proxy's callers read). */
function cacUniqueAsOwnershipItem(array $card, int $quantity, string $locale): array
{
    $localized = static function ($map) use ($locale): ?string {
        if (!is_array($map) || !$map) return null;
        foreach ($map as $key => $text) {
            if (is_string($text) && $text !== '' && strncasecmp((string)$key, $locale, 2) === 0) return $text;
        }
        return $map['en_US'] ?? (is_string(reset($map)) ? reset($map) : null);
    };
    $ref = (string)($card['reference'] ?? '');
    return [
        'reference'     => $ref,
        'cardReference' => $ref,
        'quantity'      => $quantity,
        'isUnique'      => true,
        'name'          => $localized($card['name'] ?? null),
        'collectorNumber' => is_string($card['collectorNumber'] ?? null) ? $card['collectorNumber'] : null,
        'imagePath'     => null,
        'set'           => $card['set']['reference'] ?? (explode('_', $ref)[1] ?? null),
        'faction'       => $card['faction']['code'] ?? null,
        'rarity'        => 'UNIQUE',
        'cardType'      => $card['cardType']['reference'] ?? 'CHARACTER',
        'variation'     => 'standard',
        'subTypes'      => array_values(array_filter(array_map(static fn($s) => $s['reference'] ?? null, $card['cardSubTypes'] ?? []))),
        'isBanned'      => $card['isBanned'] ?? null,
        'isSuspended'   => $card['isSuspended'] ?? null,
        'mainCost'      => $card['mainCost'] ?? null,
        'recallCost'    => $card['recallCost'] ?? null,
        'forest'        => $card['forestPower'] ?? null,
        'mountain'      => $card['mountainPower'] ?? null,
        'ocean'         => $card['oceanPower'] ?? null,
    ];
}

/**
 * The owned Uniques (`ref => quantity`) matching the proxy's query, as ownership items: one POST /api/v2/search per
 * 200 matches. `null` when the uniques search API is off or fails (the proxy then answers without them).
 *
 * @param array<string, int> $owned
 * @return array[]|null
 */
function cacFetchOwnedUniques(array $owned, array $get, string $locale): ?array
{
    if (!$owned) return [];
    if (!defined('UNIQUES_API_URL') || UNIQUES_API_URL === '') return null;
    $url = rtrim(UNIQUES_API_URL, '/') . '/api/v2/search';
    $refs = array_keys($owned);
    $rawName = is_string($get['name'] ?? null) ? trim($get['name']) : '';
    if ($rawName !== '' && cacLooksLikeCardReference($rawName)) {
        $refs = array_values(array_filter($refs, static fn(string $r): bool => stripos($r, $rawName) !== false));
        if (!$refs) return [];
    }
    $items = [];
    $cursor = null;
    for ($guard = 0; $guard < 100; $guard++) {
        $localNumeric = [];
        $body = cacOwnedUniquesBody($refs, $get, 200, $cursor, $localNumeric);
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 15,
            CURLOPT_HTTPHEADER     => ['Accept: application/json', 'Content-Type: application/x-www-form-urlencoded'],
            CURLOPT_USERAGENT      => 'alteredcore.org/1.0',
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $body,
        ]);
        $raw  = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $err  = curl_errno($ch);
        unset($ch);
        $res = (!$err && $code > 0 && $code < 400 && is_string($raw)) ? json_decode($raw, true) : null;
        if (!is_array($res)) return null;
        $cards = cacFilterItemsByNumeric(array_values(array_filter($res['cards'] ?? [], 'is_array')), $localNumeric);
        foreach ($cards as $card) {
            $ref = (string)($card['reference'] ?? '');
            if (isset($owned[$ref])) $items[] = cacUniqueAsOwnershipItem($card, $owned[$ref], $locale);
        }
        // `iter.cursor`: where the next page starts, absent after the last one.
        $next = $res['iter']['cursor'] ?? null;
        if (!is_numeric($next) || !($res['cards'] ?? [])) break;
        $cursor = (int)$next;
    }
    return $items;
}
