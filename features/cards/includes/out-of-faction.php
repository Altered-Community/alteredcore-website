<?php
// « Out of faction » filter of the collection and ownership proxies: neither API has one, so the proxies filter the
// items before paginating.

/**
 * Whether an item's faction isn't the one in its reference: an `R2` rare (`ALT_CORE_B_AX_04_R2`) or a Unique of another
 * faction (`ALT_EOLE_B_AX_106_U_1086` is Lyra). Without a faction on the item, only the `R2` are known.
 */
function cacIsOutOfFaction(array $item): bool
{
    $parts = explode('_', (string)($item['cardReference'] ?? ($item['reference'] ?? '')));
    if (($parts[5] ?? '') === 'R2') return true;
    $faction = $item['faction'] ?? null;
    if (is_array($faction)) $faction = $faction['code'] ?? null;
    return is_string($faction) && $faction !== '' && isset($parts[3]) && $faction !== $parts[3];
}

/** `outOfFaction=true`: only those cards; `false`: every other card; anything else: no filter (`null`). */
function cacOutOfFactionFilter(array $get): ?bool
{
    return match ($get['outOfFaction'] ?? null) {
        'true'  => true,
        'false' => false,
        default => null,
    };
}

/**
 * @param array<int, mixed> $items collection or ownership items (`cardReference`, `faction`)
 * @return array<int, mixed>
 */
function cacFilterItemsByOutOfFaction(array $items, ?bool $wanted): array
{
    if ($wanted === null) return $items;
    return array_values(array_filter(
        $items,
        static fn($it) => is_array($it) && cacIsOutOfFaction($it) === $wanted
    ));
}
