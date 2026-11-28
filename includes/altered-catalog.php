<?php
/**
 * Core in-process Altered Catalog & Card Reference module.
 *
 * Centralizes loading of `altered.json`, `CardRef` parsing and normalization
 * (rarity gems, serialized `DUSTERCB` hero portraits), Frontier allowlist format
 * resolution, and Altered.gg gameplay format mapping across all features.
 */

final class CardRef
{
    public string $raw;
    public string $full;
    public string $set;
    public string $product;
    public string $faction;
    public string $number;
    public string $rarity;
    public string $normalizedRarity;
    public string $rarityGem;
    public string $family;
    public string $boosterRef;
    public ?string $serial;

    private function __construct(
        string $raw,
        string $full,
        string $set,
        string $product,
        string $faction,
        string $number,
        string $rarity,
        string $normalizedRarity,
        string $rarityGem,
        string $family,
        string $boosterRef,
        ?string $serial
    ) {
        $this->raw              = $raw;
        $this->full             = $full;
        $this->set              = $set;
        $this->product          = $product;
        $this->faction          = $faction;
        $this->number           = $number;
        $this->rarity           = $rarity;
        $this->normalizedRarity = $normalizedRarity;
        $this->rarityGem        = $rarityGem;
        $this->family           = $family;
        $this->boosterRef       = $boosterRef;
        $this->serial           = $serial;
    }

    public static function parse(string $ref): ?self
    {
        $trimmed = trim($ref);
        $p = explode('_', strtoupper($trimmed));
        if (count($p) < 6 || $p[0] !== 'ALT' || !ctype_digit($p[4])) {
            return null;
        }
        $rarity     = $p[5];
        $normRarity = $rarity === 'R' ? 'R1' : $rarity;
        $gemChar    = $rarity !== '' ? $rarity[0] : '';
        $rarityGem  = in_array($gemChar, ['C', 'R', 'U', 'E'], true) ? $gemChar : '';
        $family     = $p[3] . '_' . str_pad((string)(int)$p[4], 2, '0', STR_PAD_LEFT);

        return new self(
            $trimmed,
            implode('_', $p),
            $p[1],
            $p[2],
            $p[3],
            $p[4],
            $rarity,
            $normRarity,
            $rarityGem,
            $family,
            implode('_', array_replace($p, [2 => 'B'])),
            $p[6] ?? null
        );
    }

    public function isUnique(): bool
    {
        return $this->rarityGem === 'U';
    }

    /**
     * Extract gem code (C, R, U or E) from the end of a card reference
     * (handles both `..._R2` and serialized `..._U_1234` prints).
     */
    public static function rarityGem(string $ref): string
    {
        return preg_match('/_([CRUE])(?:_?\d+)?$/', strtoupper(trim($ref)), $m) ? $m[1] : '';
    }

    /**
     * Resolve hero portrait reference: serialized Collector Booster `DUSTERCB` hero prints
     * share the portrait crop of the regular `DUSTER` alt-art hero print.
     */
    public static function heroPortraitRef(string $ref): string
    {
        $p = explode('_', $ref);
        if (($p[1] ?? '') === 'DUSTERCB' && count($p) > 6) {
            return 'ALT_DUSTER_A_' . ($p[3] ?? '') . '_' . ($p[4] ?? '') . '_' . ($p[5] ?? '');
        }
        return $ref;
    }
}

function alteredCatalogPath(): string
{
    return dirname(__DIR__) . '/features/cards/data/altered.json';
}

/**
 * Load a top-level section of `altered.json`, cached per file path and BOM-safe.
 *
 * @return array<mixed>
 */
function alteredData(string $section, ?string $path = null): array
{
    static $cache = [];
    $target = $path ?? alteredCatalogPath();
    if (!array_key_exists($target, $cache)) {
        if (!file_exists($target)) {
            $cache[$target] = [];
        } else {
            $raw = file_get_contents($target);
            if ($raw === false) {
                $cache[$target] = [];
            } else {
                if (strncmp($raw, "\xEF\xBB\xBF", 3) === 0) {
                    $raw = substr($raw, 3);
                }
                $decoded = json_decode($raw, true);
                $cache[$target] = is_array($decoded) ? $decoded : [];
            }
        }
    }
    $val = $cache[$target][$section] ?? [];
    return is_array($val) ? $val : [];
}

/**
 * Backwards-compatible alias for alteredData().
 *
 * @return array<mixed>
 */
function loadAlteredData(string $name): array
{
    return alteredData($name);
}

function alteredIsValidUniquesFormatId(string $id): bool
{
    return preg_match('/^[A-Za-z0-9_.-]{1,32}$/', $id) === 1;
}

function alteredUniquesFrontierFormat(): string
{
    $id = function_exists('getSetting') ? trim((string)getSetting('uniques_frontier_format', 'frontier')) : 'frontier';
    return alteredIsValidUniquesFormatId($id) ? $id : 'frontier';
}

/**
 * Resolve a raw external Altered.gg gameplay mode to a catalog format key, defaulting to 'sandbox'.
 *
 * @param array<string, array<string, mixed>>|null $formats
 */
function alteredFormatForGgMode(?string $mode, ?array $formats = null): string
{
    $normalized = strtoupper(trim((string)$mode));
    if ($normalized !== '') {
        foreach ($formats ?? alteredData('formats') as $key => $fmt) {
            if (is_array($fmt) && isset($fmt['gg_format']) && $fmt['gg_format'] === $normalized) {
                return (string)$key;
            }
        }
    }
    return 'sandbox';
}
