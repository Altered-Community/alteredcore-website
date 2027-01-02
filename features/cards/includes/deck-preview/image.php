<?php
// Decklist image of a deck's link preview (og:image, 1200×630 ratio JPEG), served by api/deck-image.php.
//
// Top, a banner on the faction's colour: the hero's illustration on the left, fading into it, the deck's name,
// hero · format · author, the copies per card type, the cost curve (hand and reserve costs), the characters' total
// power per biome (as Re:Builder) and a QR code of the deck's page. Below, on white, one section per card type:
// copies of one card stacked (whatever their rarity), only their name band showing. The Uniques, whose text players
// want to read, in a section of their own on the right with larger cards. The cards shrink until every section fits.
//
// The layout is in 1200×630 units, drawn at DECK_IMAGE_SCALE (3600×1890) so that the cards' text stays
// crisp and readable when the image is opened or zoomed.
//
// Card images come from the CDN. A Unique has none there (the site draws it in the browser with
// `@alteredcore/card-renderer`): unique-card.php draws its face from the cards API's data on its CDN
// illustration using the same official frames, fonts and layout rules. Without that data, it shows its
// common version with a « Unique » pill.
//
// Names of types, biomes and formats and the factions' colours come from data/altered.json.
require_once __DIR__ . '/preview.php';
require_once __DIR__ . '/unique-card.php';
require_once __DIR__ . '/qr-code.php';

const DECK_IMAGE_WIDTH   = 1200;         // layout units; the image is DECK_IMAGE_SCALE times larger
const DECK_IMAGE_HEIGHT  = 630;
const DECK_IMAGE_SCALE   = 3;            // 3600×1890 output for crisp card typography
const DECK_IMAGE_BANNER  = 144;          // banner's height
const DECK_IMAGE_PAD     = 24;
const DECK_IMAGE_RATIO   = 1.395;        // card height / width
const DECK_IMAGE_FADE    = 110;          // width of the hero illustration's fade into the banner
const DECK_IMAGE_STACK   = 0.09;         // offset of a stacked copy / card width: its name band shows
const DECK_IMAGE_UNIQUE  = 1.6;          // the Uniques' cards / the other cards' width, where it fits
const DECK_IMAGE_JPEG_QUALITY = 92;
const DECK_IMAGE_VERSION = 17;           // bump to redraw every cached image after a layout change
const DECK_IMAGE_GUEST_MAX_REFS    = 80;
const DECK_IMAGE_GUEST_MAX_UNIQUES = 20;
const DECK_IMAGE_GUEST_MAX_COPIES  = 300;
const DECK_IMAGE_REF_MAX_LEN       = 80;

/**
 * Labels of the image, in English for languages without a translation. Types and biomes are named as in
 * altered.json (types: [singular, plural] per type group of deckImageTypeGroup).
 */
function deckImageLabels(string $lang): array {
    $l = $lang === 'fr' ? 'fr' : 'en';
    $types  = loadAlteredData('types');
    $powers = loadAlteredData('powers');
    $type   = function (string $key, string $fallback) use ($types, $l) {
        $name = (string)($types[$key][$l] ?? $fallback);
        return [$name, $name . 's'];
    };
    $biome  = function (string $key) use ($powers, $l) { return (string)($powers[$key][$l] ?? ucfirst($key)); };
    $labels = $l === 'fr'
        ? ['curve' => 'Courbe de coût', 'hand' => 'Main', 'reserve' => 'Réserve', 'power' => 'Puissance totale', 'unique' => 'Unique', 'uniques' => ['Unique', 'Uniques'], 'other' => ['Autre', 'Autres']]
        : ['curve' => 'Cost curve', 'hand' => 'Hand', 'reserve' => 'Reserve', 'power' => 'Total power', 'unique' => 'Unique', 'uniques' => ['Unique', 'Uniques'], 'other' => ['Other', 'Others']];
    $labels['biomes'] = ['O' => $biome('ocean'), 'M' => $biome('mountain'), 'F' => $biome('forest')];
    $labels['types']  = [$type('CHARACTER', 'Character'), $type('SPELL', 'Spell'), $type('PERMANENT', 'Permanent'), $labels['other']];
    return $labels;
}

/** Display order of a card type: characters, spells, permanents (landmark, expedition…), others. */
function deckImageTypeGroup(string $type): int {
    if ($type === 'CHARACTER') return 0;
    if ($type === 'SPELL') return 1;
    return strpos($type, 'PERMANENT') !== false ? 2 : 3;
}

function deckImageIsUnique(string $ref): bool {
    return (bool)preg_match('#_U_\d+$#i', $ref);
}

/** CDN image of a card; a Unique takes its common version's (see the file's header). FAN_ and community renders use COMMUNITY_CDN_URL/community/. */
function deckImageCardUrl(string $ref, string $lang, bool $hasCommunityImages = false, int $imageVersion = 0): string {
    $ref = strtoupper(trim($ref));
    if (strlen($ref) > DECK_IMAGE_REF_MAX_LEN || preg_match('#^[A-Z0-9_]{1,80}$#', $ref) !== 1) {
        return '';
    }
    $ref   = (string)preg_replace('#_U_\d+$#', '_C', $ref);
    $parts = explode('_', $ref);
    if (empty($parts[1])) {
        return '';
    }
    $isFan = $parts[0] === 'FAN';
    if ($isFan || $hasCommunityImages) {
        $base = defined('COMMUNITY_CDN_URL') && trim((string)COMMUNITY_CDN_URL) !== ''
            ? rtrim((string)COMMUNITY_CDN_URL, '/')
            : rtrim(CDN_URL, '/');
        $v = $imageVersion > 0 ? '?v=' . $imageVersion : '';
        return $base . '/community/cards/' . $lang . '/' . $parts[1] . '/' . $ref . '.webp' . $v;
    }
    return rtrim(CDN_URL, '/') . '/cards/' . $lang . '/' . $parts[1] . '/' . $ref . '.webp';
}

/**
 * The hero's portrait banner URL. Community and FAN hero banners keep the exact uppercased ref
 * (including `_A_`/`_P_` and 7-segment `DUSTERCB` serials, matching `shared/card-renderer/src/cdn.ts`
 * and CardApi's `CommunityMediaPaths.HeroPath(ref)`) and append `?v={N}` when versioned;
 * official Equinox CDN banners normalize via `cacHeroPortraitRef()`.
 */
function deckImageHeroBannerUrl(string $heroRef, bool $hasCommunityImages = false, int $imageVersion = 0): string {
    $cleanRef = strtoupper(trim($heroRef));
    if ($cleanRef === '' || strlen($cleanRef) > DECK_IMAGE_REF_MAX_LEN || preg_match('#^[A-Z0-9_]{1,80}$#', $cleanRef) !== 1) {
        return '';
    }
    $parts = explode('_', $cleanRef);
    if (count($parts) < 6 || ($parts[0] !== 'ALT' && $parts[0] !== 'FAN')) {
        return '';
    }
    for ($i = 0; $i < 6; $i++) {
        if ($parts[$i] === '') {
            return '';
        }
    }
    $isFan = $parts[0] === 'FAN';
    if ($isFan || $hasCommunityImages) {
        $commBase = defined('COMMUNITY_CDN_URL') && trim((string)COMMUNITY_CDN_URL) !== ''
            ? rtrim((string)COMMUNITY_CDN_URL, '/')
            : rtrim(CDN_URL, '/');
        $hv = $imageVersion > 0 ? '?v=' . $imageVersion : '';
        return $commBase . '/community/cards/hero/' . $cleanRef . '_1.webp' . $hv;
    }
    $heroPortrait = cacHeroPortraitRef($cleanRef);
    if ($heroPortrait === '' || preg_match('#^[A-Z0-9_]{1,80}$#', $heroPortrait) !== 1) {
        return '';
    }
    return rtrim(CDN_URL, '/') . '/cards/hero/' . $heroPortrait . '_1.webp';
}

/**
 * The deck's cards as stacks, hero left out: one stack per card name holding a reference per copy (common
 * first, so the rarest lies on top), one stack per Unique. Sorted by type, hand cost, then name.
 */
function deckImageStacks(array $deck): array {
    $stacks = [];
    $byName = [];
    foreach ($deck['cards'] ?? [] as $card) {
        $ref  = (string)($card['cardReference'] ?? '');
        $qty  = max(0, (int)($card['quantity'] ?? 0));
        $type = (string)($card['cardTypeReference'] ?? '');
        if ($ref === '' || $qty === 0 || $type === 'HERO') continue;
        $name  = trim((string)($card['name'] ?? '')) ?: $ref;
        $entry = ['name' => $name, 'group' => deckImageTypeGroup($type), 'cost' => (int)($card['mainCost'] ?? 0)];
        if (deckImageIsUnique($ref)) {
            for ($i = 0; $i < $qty; $i++) $stacks[] = $entry + ['refs' => [$ref], 'unique' => true];
            continue;
        }
        $key = mb_strtolower($name);
        if (!isset($byName[$key])) {
            $byName[$key] = count($stacks);
            $stacks[]     = $entry + ['refs' => [], 'unique' => false];
        }
        for ($i = 0; $i < $qty; $i++) $stacks[$byName[$key]]['refs'][] = $ref;
    }
    foreach ($stacks as &$stack) {
        usort($stack['refs'], function ($a, $b) {
            return strcmp(explode('_', $a)[5] ?? '', explode('_', $b)[5] ?? '');
        });
    }
    unset($stack);
    usort($stacks, function ($a, $b) {
        return [$a['group'], $a['cost'], $a['name']] <=> [$b['group'], $b['cost'], $b['name']];
    });
    return $stacks;
}

/**
 * The banner's figures: copies per type group, copies per rarity (C, R, E, U), the cost curve (hand and reserve
 * costs, 7 and more in one bar, the 0 bar only when used) and the characters' total power per biome (null without
 * characters).
 */
function deckImageStats(array $deck): array {
    $types    = [0, 0, 0, 0];
    $rarities = ['C' => 0, 'R' => 0, 'E' => 0, 'U' => 0];
    $hand     = array_fill(0, 8, 0);
    $resv     = array_fill(0, 8, 0);
    $power    = ['O' => 0, 'M' => 0, 'F' => 0];
    $chars    = 0;
    foreach ($deck['cards'] ?? [] as $card) {
        $qty  = max(0, (int)($card['quantity'] ?? 0));
        $type = (string)($card['cardTypeReference'] ?? '');
        if ($qty === 0 || $type === 'HERO') continue;
        $group = deckImageTypeGroup($type);
        $types[$group] += $qty;
        $ref = (string)($card['cardReference'] ?? '');
        $gem = CardRef::rarityGem($ref);
        if ($gem === '' && preg_match('/_([CRUE])\d*(?:_\d+)?$/i', trim($ref), $m)) {
            $gem = strtoupper($m[1]);
        }
        if ($gem !== '' && isset($rarities[$gem])) {
            $rarities[$gem] += $qty;
        }
        if (isset($card['mainCost']))   $hand[min(7, max(0, (int)$card['mainCost']))] += $qty;
        if (isset($card['recallCost'])) $resv[min(7, max(0, (int)$card['recallCost']))] += $qty;
        if ($type === 'CHARACTER') {
            $chars += $qty;
            $power['O'] += $qty * (int)($card['oceanPower'] ?? 0);
            $power['M'] += $qty * (int)($card['mountainPower'] ?? 0);
            $power['F'] += $qty * (int)($card['forestPower'] ?? 0);
        }
    }
    $curve = [];
    foreach (range($hand[0] + $resv[0] > 0 ? 0 : 1, 7) as $cost) {
        $curve[] = ['label' => $cost === 7 ? '7+' : (string)$cost, 'hand' => $hand[$cost], 'reserve' => $resv[$cost]];
    }
    return ['types' => $types, 'rarities' => $rarities, 'curve' => $curve, 'power' => $chars > 0 ? $power : null];
}

/** Downloads URLs in parallel: [url => image bytes], failed ones left out. */
function deckImageDownload(array $urls, int $timeout = 6): array {
    $reqs = [];
    foreach (array_unique($urls) as $url) {
        if (!is_string($url) || $url === '') continue;
        $reqs[$url] = new AcHttpRequest('GET', $url, [], null, $timeout, 5, false);
    }
    if ($reqs === []) return [];
    $out = [];
    foreach (acServiceMulti($reqs) as $url => $res) {
        if ($res->status === 200 && is_string($res->body) && strpos($res->contentType, 'image/') === 0) {
            $out[$url] = $res->body;
        }
    }
    return $out;
}

/** A GD image from bytes (WebP included), null when undecodable. */
function deckImageDecode(?string $bytes) {
    if ($bytes === null || $bytes === '') return null;
    $im = @imagecreatefromstring($bytes);
    if ($im === false && function_exists('imagecreatefromwebp')) {
        $tmp = tempnam(sys_get_temp_dir(), 'acimg');
        if ($tmp !== false) {
            if (@file_put_contents($tmp, $bytes) !== false) {
                $im = @imagecreatefromwebp($tmp);
            }
            @unlink($tmp);
        }
    }
    return $im ?: null;
}

function deckImageColor($im, string $hex, int $alpha = 0): int {
    $hex = ltrim($hex, '#');
    if (preg_match('/^[0-9a-f]{6}$/i', $hex) !== 1) {
        $hex = '5b5566';
    }
    return imagecolorallocatealpha($im, hexdec(substr($hex, 0, 2)), hexdec(substr($hex, 2, 2)), hexdec(substr($hex, 4, 2)), $alpha);
}

/** Layout units → image pixels. */
function deckImageK(float $v): int {
    return (int)round($v * DECK_IMAGE_SCALE);
}

/** Width and cap height of $text, in layout units. Font sizes are CSS px; GD's are points at 96 dpi. */
function deckImageBox(string $font, float $px, string $text): array {
    $box = imagettfbbox($px * 0.75 * DECK_IMAGE_SCALE, 0, $font, $text);
    return ['w' => ($box[2] - $box[0]) / DECK_IMAGE_SCALE, 'ascent' => -$box[7] / DECK_IMAGE_SCALE];
}

/** Draws $text with its cap height starting at $top; returns the line's bottom. */
function deckImageText($im, string $font, float $px, float $x, float $top, int $color, string $text): float {
    $cap = deckImageBox($font, $px, 'H')['ascent'];
    imagettftext($im, $px * 0.75 * DECK_IMAGE_SCALE, 0, deckImageK($x), deckImageK($top + $cap), $color, $font, $text);
    return $top + $cap;
}

/** Filled rectangle from ($x1, $y1) to ($x2, $y2) included, in layout units. */
function deckImageRect($im, float $x1, float $y1, float $x2, float $y2, int $color): void {
    imagefilledrectangle($im, deckImageK($x1), deckImageK($y1), deckImageK($x2 + 1) - 1, deckImageK($y2 + 1) - 1, $color);
}

/** Copies a whole image (drawn at scale: deckImageThumb, deckImageShadow) at ($x, $y). */
function deckImageCopy($im, $src, float $x, float $y): void {
    imagecopy($im, $src, deckImageK($x), deckImageK($y), 0, 0, imagesx($src), imagesy($src));
}

/** $text cut with « … » to fit $maxW. */
function deckImageEllipsis(string $font, float $px, string $text, int $maxW): string {
    if (deckImageBox($font, $px, $text)['w'] <= $maxW) return $text;
    while (mb_strlen($text) > 1 && deckImageBox($font, $px, $text . '…')['w'] > $maxW) $text = rtrim(mb_substr($text, 0, -1));
    return $text . '…';
}

/** Every way to cut $words in $n lines, as arrays of lines. */
function deckImageSplits(array $words, int $n): array {
    if ($n === 1) return [[implode(' ', $words)]];
    $count = count($words);
    if ($count > 20) {
        return deckImageBalancedSplits($words, $n);
    }
    $splits = [];
    for ($i = 1; $i <= $count - $n + 1; $i++) {
        foreach (deckImageSplits(array_slice($words, $i), $n - 1) as $rest) $splits[] = array_merge([implode(' ', array_slice($words, 0, $i))], $rest);
    }
    return $splits;
}

/**
 * Linear-time candidate splits for long word lists (> 20 words) so adversarial guest deck names
 * cannot trigger quadratic FreeType measurements. Picks cut points near equal character counts
 * plus ±1 word neighbors (at most 9 candidates for 3 lines).
 */
function deckImageBalancedSplits(array $words, int $n): array {
    $count = count($words);
    if ($n <= 1 || $count <= 1) return [[implode(' ', $words)]];
    $prefix = [0];
    foreach ($words as $w) {
        $prefix[] = end($prefix) + mb_strlen((string)$w) + 1;
    }
    $total = $prefix[$count];
    $pivots = [];
    for ($k = 1; $k < $n; $k++) {
        $target = ($total * $k) / $n;
        $bestIdx = $k;
        $bestDiff = PHP_INT_MAX;
        for ($i = $k; $i <= $count - ($n - $k); $i++) {
            $diff = abs($prefix[$i] - $target);
            if ($diff < $bestDiff) {
                $bestDiff = $diff;
                $bestIdx = $i;
            }
        }
        $pivots[] = $bestIdx;
    }

    $candidates = [[]];
    foreach ($pivots as $idx => $p) {
        $next = [];
        foreach ([-1, 0, 1] as $delta) {
            $c = $p + $delta;
            if ($c < $idx + 1 || $c > $count - ($n - 1 - $idx)) continue;
            foreach ($candidates as $seq) {
                if ($seq !== [] && $c <= end($seq)) continue;
                $next[] = array_merge($seq, [$c]);
            }
        }
        $candidates = $next ?: $candidates;
    }

    $out = [];
    foreach ($candidates as $cuts) {
        if (count($cuts) !== $n - 1) continue;
        $lines = [];
        $start = 0;
        foreach ($cuts as $cut) {
            $lines[] = implode(' ', array_slice($words, $start, $cut - $start));
            $start = $cut;
        }
        $lines[] = implode(' ', array_slice($words, $start));
        $out[] = $lines;
    }
    if ($out === []) {
        $lines = [];
        $start = 0;
        foreach ($pivots as $cut) {
            $lines[] = implode(' ', array_slice($words, $start, $cut - $start));
            $start = $cut;
        }
        $lines[] = implode(' ', array_slice($words, $start));
        $out[] = $lines;
    }
    return $out;
}

/**
 * The deck's name, never cut, in [size, lines]: on one line from 42 down to 28, as before; longer, on two lines
 * (30 at most) or three (22 at most), whichever is larger, cut at the spaces that balance the lines, a line never
 * starting with a separator (« · », « — »…). A name of 150 capitals fits three lines at about 17.
 */
function deckImageTitle(string $font, string $text, int $maxW): array {
    $width = function (array $lines, int $size) use ($font) {
        return max(array_map(function ($l) use ($font, $size) { return deckImageBox($font, $size, $l)['w']; }, $lines));
    };
    $fit = function (array $lines, int $from) use ($width, $maxW) {
        $size = min($from, (int)floor($from * $maxW / max(1, $width($lines, $from))));
        while ($size > 8 && $width($lines, $size) > $maxW) $size--;
        return $size;
    };
    $best  = [$fit([$text], 42), [$text]];
    $words = preg_split('#\s+#u', trim($text)) ?: [$text];
    if ($best[0] >= 28) return $best;
    foreach ([2 => 30, 3 => 22] as $n => $max) {
        if (count($words) < $n) break;
        $splits = deckImageSplits($words, $n);
        $clean  = array_filter($splits, function ($lines) {
            foreach (array_slice($lines, 1) as $l) if (preg_match('#^[^\p{L}\p{N}]+(\s|$)#u', $l)) return false;
            return true;
        });
        $balanced = null;
        foreach ($clean ?: $splits as $lines) {
            $w = $width($lines, $max);
            if ($balanced === null || $w < $balanced[0]) $balanced = [$w, $lines];
        }
        $size = $fit($balanced[1], $max);
        if ($size > $best[0]) $best = [$size, $balanced[1]];
    }
    return $best;
}

/** $text in lines of at most $maxW, the last one cut when there are more than $maxLines. */
function deckImageWrap(string $font, float $px, string $text, int $maxW, int $maxLines): array {
    $lines = [];
    $line  = '';
    foreach (preg_split('#\s+#u', trim($text)) as $word) {
        $try = $line === '' ? $word : $line . ' ' . $word;
        if ($line !== '' && deckImageBox($font, $px, $try)['w'] > $maxW) {
            $lines[] = $line;
            $line    = $word;
        } else {
            $line = $try;
        }
    }
    if ($line !== '') $lines[] = $line;
    if (count($lines) > $maxLines) {
        $lines = array_slice($lines, 0, $maxLines);
        $lines[$maxLines - 1] .= '…';
    }
    return array_map(function ($l) use ($font, $px, $maxW) { return deckImageEllipsis($font, $px, $l, $maxW); }, $lines);
}

/** Rounded rectangle, in layout units. */
function deckImageRoundedRect($im, float $x, float $y, float $w, float $h, float $r, int $color): void {
    [$x, $y, $w, $h, $r] = array_map('deckImageK', [$x, $y, $w, $h, $r]);
    if ($w <= 0 || $h <= 0) return;
    $r = max(0, min($r, intdiv($w, 2), intdiv($h, 2)));
    imagefilledrectangle($im, $x + $r, $y, $x + $w - $r - 1, $y + $h - 1, $color);
    imagefilledrectangle($im, $x, $y + $r, $x + $w - 1, $y + $h - $r - 1, $color);
    if ($r > 0) {
        foreach ([[$x + $r, $y + $r], [$x + $w - $r - 1, $y + $r], [$x + $r, $y + $h - $r - 1], [$x + $w - $r - 1, $y + $h - $r - 1]] as [$cx, $cy]) {
            imagefilledellipse($im, $cx, $cy, $r * 2, $r * 2, $color);
        }
    }
}

/**
 * $src resized to $w×$h layout units (cover), corners rounded with transparency. $region crops the source
 * first: [x, y, width, height] as fractions of its size.
 */
function deckImageThumb($src, float $w, float $h, float $radius, array $region = [0, 0, 1, 1]) {
    [$w, $h, $radius] = array_map('deckImageK', [$w, $h, $radius]);
    $w = max(1, $w);
    $h = max(1, $h);
    $radius = max(0, min($radius, intdiv($w, 2), intdiv($h, 2)));
    $srcW = imagesx($src);
    $srcH = imagesy($src);
    if ($srcW <= 0 || $srcH <= 0) {
        $thumb = imagecreatetruecolor($w, $h);
        imagealphablending($thumb, false);
        imagesavealpha($thumb, true);
        return deckImageRoundCorners($thumb, $radius);
    }
    $rx = max(0, min($srcW - 1, (int)round($srcW * $region[0])));
    $ry = max(0, min($srcH - 1, (int)round($srcH * $region[1])));
    $sw = max(1, min($srcW - $rx, (int)round($srcW * $region[2])));
    $sh = max(1, min($srcH - $ry, (int)round($srcH * $region[3])));
    $scale = max($w / $sw, $h / $sh);
    $cw  = max(1, min($srcW - $rx, (int)round($w / $scale)));
    $chh = max(1, min($srcH - $ry, (int)round($h / $scale)));
    $cx  = $rx + max(0, intdiv($sw - $cw, 2));

    // Use Catmull-Rom cubic scaling on opaque card art: 3x faster and markedly crisper than GD's bilinear imagecopyresampled.
    $crop = ($cx === 0 && $ry === 0 && $cw === $srcW && $chh === $srcH)
        ? $src
        : @imagecrop($src, ['x' => $cx, 'y' => $ry, 'width' => $cw, 'height' => $chh]);
    $thumb = ($crop !== false && function_exists('imagescale'))
        ? @imagescale($crop, $w, $h, IMG_CATMULLROM)
        : false;
    if ($crop !== $src) unset($crop);
    if ($thumb === false) {
        $thumb = imagecreatetruecolor($w, $h);
        imagealphablending($thumb, false);
        imagecopyresampled($thumb, $src, 0, 0, $cx, $ry, $w, $h, $cw, $chh);
    }
    imagealphablending($thumb, false);
    imagesavealpha($thumb, true);
    return deckImageRoundCorners($thumb, $radius);
}

/** Card shadow: a translucent black rounded rectangle (GD alpha: 0 opaque … 127 transparent). */
function deckImageShadow(float $w, float $h, float $radius, int $alpha = 70) {
    [$w, $h, $radius] = array_map('deckImageK', [$w, $h, $radius]);
    $w = max(1, $w);
    $h = max(1, $h);
    $radius = max(0, min($radius, intdiv($w, 2), intdiv($h, 2)));
    $shadow = imagecreatetruecolor($w, $h);
    imagealphablending($shadow, false);
    imagesavealpha($shadow, true);
    imagefilledrectangle($shadow, 0, 0, $w - 1, $h - 1, imagecolorallocatealpha($shadow, 0, 0, 0, $alpha));
    return deckImageRoundCorners($shadow, $radius);
}

/** Fades out the pixels outside the quarter circles of the corners (1 px of anti-aliasing), in pixels. */
function deckImageRoundCorners($thumb, int $radius) {
    $w = imagesx($thumb);
    $h = imagesy($thumb);
    for ($dy = 0; $dy < $radius; $dy++) {
        for ($dx = 0; $dx < $radius; $dx++) {
            $dist  = sqrt(($radius - $dx - 0.5) ** 2 + ($radius - $dy - 0.5) ** 2) - $radius;
            if ($dist <= -1) continue;
            $cover = max(0.0, min(1.0, -$dist));
            foreach ([[$dx, $dy], [$w - 1 - $dx, $dy], [$dx, $h - 1 - $dy], [$w - 1 - $dx, $h - 1 - $dy]] as [$px, $py]) {
                $rgba  = imagecolorat($thumb, $px, $py);
                $alpha = 127 - (int)round((127 - (($rgba >> 24) & 0x7F)) * $cover);
                imagesetpixel($thumb, $px, $py, ($alpha << 24) | ($rgba & 0xFFFFFF));
            }
        }
    }
    return $thumb;
}

/**
 * Layout of the sections (one per card type, side by side, each $rows rows high) in a $areaW×$areaH box: the
 * row count giving the largest cards. $sections: [['count' => stacks, 'minW' => label width], …].
 * Returns the card width/height, copy offset, gaps, rows, row height and each section's columns and width.
 */
function deckImageLayout(array $sections, int $maxCopies, int $areaW, int $areaH): array {
    $gap = 10;
    $rowGap = 12;
    $sep = 36;
    $maxCopies = max(1, $maxCopies);
    $areaW = max(1, $areaW);
    $areaH = max(1, $areaH);
    $best = null;
    for ($rows = 1; $rows <= 10; $rows++) {
        $cols  = array_map(function ($s) use ($rows) { return max(1, (int)ceil($s['count'] / $rows)); }, $sections);
        $total = max(1, array_sum($cols));
        $byW   = ($areaW - $sep * (count($sections) - 1) - $gap * ($total - count($sections))) / $total;
        $byH   = (($areaH - ($rows - 1) * $rowGap) / $rows) / (DECK_IMAGE_RATIO + ($maxCopies - 1) * DECK_IMAGE_STACK);
        $w     = max(1, (int)floor(min($byW, $byH)));
        // A section is at least as wide as its label.
        while (true) {
            $widths = [];
            foreach ($sections as $i => $s) $widths[] = max($cols[$i] * $w + ($cols[$i] - 1) * $gap, $s['minW']);
            if ($w <= 20 || array_sum($widths) + $sep * (count($sections) - 1) <= $areaW) break;
            $w--;
        }
        $w = max(1, $w);
        if ($best === null || $w > $best['w']) {
            $h    = max(1, (int)round($w * DECK_IMAGE_RATIO));
            $off  = max(1, (int)round($w * DECK_IMAGE_STACK));
            $best = ['w' => $w, 'h' => $h, 'off' => $off, 'gap' => $gap, 'rowGap' => $rowGap, 'sep' => $sep, 'rows' => $rows,
                     'rowH' => $h + ($maxCopies - 1) * $off, 'cols' => $cols, 'widths' => $widths];
        }
    }
    return $best;
}

/** QR code of $text on a white square ($size layout units, quiet zone included) at ($x, $y). */
function deckImageQr($im, string $text, float $x, float $y, float $size): bool {
    $qr = qrMatrix($text);
    if ($qr === null) return false;
    $n = count($qr);
    deckImageRoundedRect($im, $x, $y, $size, $size, 6, deckImageColor($im, '#ffffff'));
    $ink = deckImageColor($im, '#000000');
    $module = ($size - 2 * 5) / $n; // 5 units of quiet zone
    foreach ($qr as $r => $row) {
        foreach ($row as $c => $dark) {
            if (!$dark) continue;
            imagefilledrectangle($im, deckImageK($x + 5 + $c * $module), deckImageK($y + 5 + $r * $module),
                deckImageK($x + 5 + ($c + 1) * $module) - 1, deckImageK($y + 5 + ($r + 1) * $module) - 1, $ink);
        }
    }
    return true;
}

/**
 * Collects community image metadata (`hasCommunityImages`, `imageVersion`) keyed by `strtoupper(trim($ref))`
 * from `$deck['stats']['hero']` and `$deck['cards']`.
 * Incomplete card rows never clobber an already-explicit metadata entry (e.g. a hero line repeated in `$deck['cards']`).
 *
 * @return array{cardMeta: array<string, array{hasCommunityImages: bool, imageVersion: int}>, explicitMetaRefs: array<string, true>}
 */
function deckImageCollectCardMeta(array $deck): array {
    $cardMeta = [];
    $explicitMetaRefs = [];
    $hasCompleteMeta = static function (array $row): bool {
        return array_key_exists('hasCommunityImages', $row)
            && (empty($row['hasCommunityImages']) || array_key_exists('imageVersion', $row));
    };

    $heroRef = trim((string)($deck['stats']['hero']['reference'] ?? ''));
    if ($heroRef !== '') {
        $heroData = is_array($deck['stats']['hero'] ?? null) ? $deck['stats']['hero'] : [];
        $heroKey = strtoupper($heroRef);
        if ($hasCompleteMeta($heroData)) {
            $explicitMetaRefs[$heroKey] = true;
        }
        $cardMeta[$heroKey] = [
            'hasCommunityImages' => !empty($heroData['hasCommunityImages']),
            'imageVersion'       => max(0, (int)($heroData['imageVersion'] ?? 0)),
        ];
    }

    foreach ($deck['cards'] ?? [] as $card) {
        if (!is_array($card)) continue;
        $cRef = trim((string)($card['cardReference'] ?? ''));
        if ($cRef === '') continue;
        $cKey = strtoupper($cRef);
        $completeMeta = $hasCompleteMeta($card);
        if ($completeMeta) {
            $explicitMetaRefs[$cKey] = true;
        }
        if ($completeMeta || !isset($explicitMetaRefs[$cKey])) {
            $cardMeta[$cKey] = [
                'hasCommunityImages' => !empty($card['hasCommunityImages']),
                'imageVersion'       => max(0, (int)($card['imageVersion'] ?? 0)),
            ];
        }
    }

    return ['cardMeta' => $cardMeta, 'explicitMetaRefs' => $explicitMetaRefs];
}

/**
 * Renders the image; returns a GD image. $deckUrl (absolute) is printed as a QR code in the banner. $complete is
 * false when a card image or a unique's data is missing.
 */
function deckImageRender(array $deck, string $lang, ?bool &$complete = null, string $deckUrl = '') {
    $txt    = deckImageLabels($lang);
    $fonts  = DECK_PREVIEW_SITE . '/assets/font/';
    $fTitle = $fonts . 'Tiller-Bold.ttf';
    $fBody  = $fonts . 'HapticPro-Regular.ttf';
    $fBold  = $fonts . 'HapticPro-Extrabold.ttf';
    $assets = DECK_PREVIEW_DIR . '/assets/';
    [, $panel] = deckPreviewColors($deck);
    $stacks = deckImageStacks($deck);
    $stats  = deckImageStats($deck);

    // Images: the hero and one per card reference, in the deck's language, else in English.
    $heroRef = trim((string)($deck['stats']['hero']['reference'] ?? ''));
    $collectedMeta = deckImageCollectCardMeta($deck);
    $cardMeta = $collectedMeta['cardMeta'];
    $explicitMetaRefs = $collectedMeta['explicitMetaRefs'];
    $refs    = array_values(array_unique(array_merge($heroRef !== '' ? [$heroRef] : [], ...array_map(function ($s) { return $s['refs']; }, $stacks ?: [['refs' => []]]))));
    // Hydrate community image metadata for non-unique refs + hero when not already supplied by DeckApi / Re:Builder.
    $missingMetaRefs = array_values(array_filter($refs, function ($r) use ($explicitMetaRefs) {
        return !isset($explicitMetaRefs[strtoupper(trim($r))]) && !deckImageIsUnique($r);
    }));
    if ($missingMetaRefs !== [] && function_exists('cacCardsApiBatch')) {
        foreach (cacCardsApiBatch($missingMetaRefs, $lang) as $hydrated) {
            if (!is_array($hydrated) || empty($hydrated['reference'])) continue;
            $hKey = strtoupper(trim((string)$hydrated['reference']));
            $cardMeta[$hKey] = [
                'hasCommunityImages' => !empty($hydrated['hasCommunityImages']),
                'imageVersion'       => max(0, (int)($hydrated['imageVersion'] ?? 0)),
            ];
        }
    }
    $urls    = [];
    foreach ($refs as $ref) {
        $meta = $cardMeta[strtoupper(trim($ref))] ?? ['hasCommunityImages' => false, 'imageVersion' => 0];
        $cardUrl = deckImageCardUrl($ref, $lang, $meta['hasCommunityImages'], $meta['imageVersion']);
        if ($cardUrl !== '') $urls[$ref] = $cardUrl;
    }
    // The hero's portrait crop, as on the deckbuilder's hero banner (shared/card-renderer/src/cdn.ts).
    $heroMeta = $cardMeta[strtoupper(trim($heroRef))] ?? ['hasCommunityImages' => false, 'imageVersion' => 0];
    $heroBanner = deckImageHeroBannerUrl($heroRef, $heroMeta['hasCommunityImages'], $heroMeta['imageVersion']);
    $got = deckImageDownload(array_values(array_filter(array_merge($urls, [$heroBanner]))));
    if ($lang !== 'en') {
        $missing = array_values(array_filter($refs, function ($r) use ($urls, $got) { return isset($urls[$r]) && !isset($got[$urls[$r]]); }));
        foreach ($missing as $ref) {
            $meta = $cardMeta[strtoupper(trim($ref))] ?? ['hasCommunityImages' => false, 'imageVersion' => 0];
            $enUrl = deckImageCardUrl($ref, 'en', $meta['hasCommunityImages'], $meta['imageVersion']);
            if ($enUrl !== '') $urls[$ref] = $enUrl;
        }
        if ($missing) $got += deckImageDownload(array_values(array_filter(array_map(function ($r) use ($urls) { return $urls[$r] ?? ''; }, $missing))));
    }
    // Uniques: their own face, drawn from their data on their illustration (fetch fallbacks only when primary fails).
    $uniqueRefs = array_values(array_filter($refs, 'deckImageIsUnique'));
    $uniqueLang = in_array($lang, ['en', 'fr'], true) ? $lang : 'en';
    $faces   = [];
    $artUrls = [];
    $arts    = [];
    if ($uniqueRefs && deckUniqueAvailable()) {
        $faces = deckUniqueFetch($uniqueRefs, $uniqueLang);
        $maxTier = 0;
        foreach ($faces as $ref => $card) {
            $refKey = strtoupper(trim($ref));
            $uniqueCard = $card;
            if (!array_key_exists('hasCommunityImages', $uniqueCard) && isset($cardMeta[$refKey]['hasCommunityImages'])) {
                $uniqueCard['hasCommunityImages'] = $cardMeta[$refKey]['hasCommunityImages'];
            }
            if (!isset($uniqueCard['imageVersion']) && isset($cardMeta[$refKey]['imageVersion'])) {
                $uniqueCard['imageVersion'] = $cardMeta[$refKey]['imageVersion'];
            }
            $list = deckUniqueArtUrls($ref, deckUniqueFrame($card, $uniqueLang), $uniqueCard);
            $artUrls[$ref] = $list;
            if (count($list) > $maxTier) $maxTier = count($list);
        }
        $pending = array_keys($artUrls);
        for ($tier = 0; $tier < $maxTier && $pending !== []; $tier++) {
            $batch = [];
            foreach ($pending as $ref) {
                if (isset($artUrls[$ref][$tier])) $batch[] = $artUrls[$ref][$tier];
            }
            if ($batch !== []) $arts += deckImageDownload($batch);
            $nextPending = [];
            foreach ($pending as $ref) {
                $u = $artUrls[$ref][$tier] ?? null;
                if ($u === null || !isset($arts[$u])) $nextPending[] = $ref;
            }
            $pending = $nextPending;
        }
    }
    $complete = !deckUniqueAvailable() || count($faces) === count($uniqueRefs);

    // A card's full-size image (its face for a Unique), decoded only when drawn: a 60-card deck does not fit in
    // memory at full size. The caller destroys it.
    $load = function (string $ref) use (&$complete, $got, $urls, $faces, $artUrls, $arts, $uniqueLang) {
        if (isset($faces[$ref])) {
            $art = null;
            $loadedUrl = null;
            foreach ($artUrls[$ref] as $url) {
                if (isset($arts[$url]) && ($art = deckImageDecode($arts[$url]))) {
                    $loadedUrl = $url;
                    break;
                }
            }
            if (!$art) $complete = false;
            $face = deckUniqueRender($faces[$ref], $art, $uniqueLang, $loadedUrl);
            unset($art);
            return $face;
        }
        $image = isset($urls[$ref]) ? deckImageDecode($got[$urls[$ref]] ?? null) : null;
        if (!$image) $complete = false;
        return $image;
    };

    $im = imagecreatetruecolor(deckImageK(DECK_IMAGE_WIDTH), deckImageK(DECK_IMAGE_HEIGHT));
    imagealphablending($im, true);
    $white = deckImageColor($im, '#ffffff');
    $soft  = deckImageColor($im, '#ffffff', 34);
    $gold  = deckImageColor($im, '#e8b45a');
    $ink   = deckImageColor($im, '#3b3340');
    $line  = deckImageColor($im, '#e6dfe4');
    deckImageRect($im, 0, 0, DECK_IMAGE_WIDTH - 1, DECK_IMAGE_HEIGHT - 1, $white);
    deckImageRect($im, 0, 0, DECK_IMAGE_WIDTH - 1, DECK_IMAGE_BANNER - 1, deckImageColor($im, $panel));

    // ── Banner, right to left: QR code, total power, cost curve, then the deck's identity in what is left ──
    $pad = DECK_IMAGE_PAD;
    $right = DECK_IMAGE_WIDTH - $pad;
    $bannerYShift = (DECK_IMAGE_BANNER - 132) / 2;
    if ($deckUrl !== '' && deckImageQr($im, $deckUrl, $right - 100, intdiv(DECK_IMAGE_BANNER - 100, 2), 100)) $right -= 100 + 32;
    $bx  = $right - 160;
    if ($stats['power'] !== null) {
        deckImageText($im, $fBold, 11, $bx, 20 + $bannerYShift, $soft, mb_strtoupper($txt['power']));
        $by = 40 + $bannerYShift;
        foreach ($stats['power'] as $biome => $total) {
            $iconFile = $assets . 'biome/' . $biome . '.webp';
            $icon = is_file($iconFile) && function_exists('imagecreatefromwebp') ? @imagecreatefromwebp($iconFile) : null;
            if ($icon) {
                imagecopyresampled($im, $icon, deckImageK($bx), deckImageK($by), 0, 0, deckImageK(22), deckImageK(22), imagesx($icon), imagesy($icon));
                unset($icon);
            }
            deckImageText($im, $fBody, 14, $bx + 30, $by + 6, $white, $txt['biomes'][$biome]);
            $value = (string)$total;
            deckImageText($im, $fBold, 17, $bx + 160 - deckImageBox($fBold, 17, $value)['w'], $by + 4, $white, $value);
            $by += 28;
        }
        deckImageRect($im, $bx - 22, 22, $bx - 22, DECK_IMAGE_BANNER - 22, $soft);
    }

    // Cost curve: hand (white) and reserve (gold) side by side per cost.
    $cw = 210;
    $cx = $bx - 36 - $cw;
    deckImageText($im, $fBold, 11, $cx, 20 + $bannerYShift, $soft, mb_strtoupper($txt['curve']));
    $lx = $cx + $cw;
    foreach ([[$txt['reserve'], $gold], [$txt['hand'], $white]] as [$label, $color]) {
        $lx -= deckImageBox($fBody, 12, $label)['w'];
        deckImageText($im, $fBody, 12, $lx, 20 + $bannerYShift, $white, $label);
        $lx -= 14;
        deckImageRect($im, $lx, 19 + $bannerYShift, $lx + 8, 27 + $bannerYShift, $color);
        $lx -= 12;
    }
    $max    = max(1, ...array_map(function ($b) { return max($b['hand'], $b['reserve']); }, $stats['curve']));
    $groupW = $cw / count($stats['curve']);
    $barW   = (int)min(12, floor(($groupW - 8) / 2));
    $base   = 98 + $bannerYShift;
    foreach ($stats['curve'] as $i => $bucket) {
        $gx = (int)round($cx + $i * $groupW + ($groupW - 2 * $barW - 2) / 2);
        foreach ([[$bucket['hand'], $white, 0], [$bucket['reserve'], $gold, $barW + 2]] as [$n, $color, $dx]) {
            if ($n === 0) continue;
            $bh = max(2, (int)round($n / $max * 46));
            deckImageRect($im, $gx + $dx, $base - $bh, $gx + $dx + $barW - 1, $base - 1, $color);
            $nw = deckImageBox($fBold, 10, (string)$n)['w'];
            deckImageText($im, $fBold, 10, (int)($gx + $dx + ($barW - $nw) / 2), $base - $bh - 11, $white, (string)$n);
        }
        $lw = deckImageBox($fBold, 12, $bucket['label'])['w'];
        deckImageText($im, $fBold, 12, (int)round($cx + $i * $groupW + ($groupW - $lw) / 2), $base + 6, $soft, $bucket['label']);
    }

    // Identity: hero illustration, name, hero · format · author, copies per type, copies per rarity (C/R/E/U).
    // The portrait crop (640×227), banner height on its left edge (capped at 372 layout units so the identity
    // column keeps its width), fading into the faction's colour; without it, the card's illustration cut to ratio.
    $heroImg = $heroBanner !== '' ? deckImageDecode($got[$heroBanner] ?? null) : null;
    $region  = [0, 0, 1, 1];
    if (!$heroImg && $heroRef !== '') {
        $heroImg = $load($heroRef);
        $region  = [0.05, 0.12, 0.9, 0.4];
    }
    $tx = $pad;
    if ($heroImg) {
        $artW = min(372, (int)round(DECK_IMAGE_BANNER * 640 / 227));
        $art  = deckImageThumb($heroImg, $artW, DECK_IMAGE_BANNER, 0, $region);
        deckImageCopy($im, $art, 0, 0);
        unset($art, $heroImg);
        // The fade: a column of the faction's colour per pixel, from transparent to opaque.
        $fadeW = deckImageK(DECK_IMAGE_FADE);
        $fromX = deckImageK($artW - DECK_IMAGE_FADE);
        for ($i = 0; $i < $fadeW; $i++) {
            $c = deckImageColor($im, $panel, (int)round(127 * (1 - ($i + 1) / $fadeW)));
            imageline($im, $fromX + $i, 0, $fromX + $i, deckImageK(DECK_IMAGE_BANNER) - 1, $c);
        }
        $tx = $artW - 24;
    }
    $tw   = $cx - 32 - $tx;
    [$size, $title] = deckImageTitle($fTitle, mb_strtoupper(trim((string)($deck['name'] ?? ''))), $tw);
    if (count($title) === 1 && $size > 38) $size = 38;
    if (count($title) === 2 && $size > 28) $size = 28;
    if (count($title) >= 3 && $size > 20) $size = 20;
    $sub   = implode(' · ', array_filter([deckPreviewDescription($deck, $lang), deckPreviewByLine($deck, $lang) ?? ''], 'strlen'));
    $types = [];
    foreach ($stats['types'] as $group => $n) if ($n > 0) $types[] = $n . ' ' . $txt['types'][$group][$n > 1 ? 1 : 0];
    $types = implode(' · ', $types);
    $showRarities = array_sum($stats['rarities']) > 0;
    $rarityRowH   = 21;
    // Subtitle and copies per type shrink a little before being cut.
    for ($subPx = 16; $subPx > 13 && deckImageBox($fBody, $subPx, $sub)['w'] > $tw; $subPx--);
    for ($typesPx = 15; $typesPx > 12 && deckImageBox($fBold, $typesPx, $types)['w'] > $tw; $typesPx--);
    // The block (name, subtitle, copies per type, copies per rarity) centred in the banner.
    $cap     = deckImageBox($fTitle, $size, 'H')['ascent'];
    $lineGap = round($size * 0.28);
    $rowGap  = count($title) >= 3 ? 7 : (count($title) === 2 ? 9 : 10);
    $blockH  = count($title) * $cap + (count($title) - 1) * $lineGap
        + ($sub !== '' ? $rowGap + deckImageBox($fBody, $subPx, 'H')['ascent'] : 0)
        + ($types !== '' ? $rowGap + deckImageBox($fBold, $typesPx, 'H')['ascent'] : 0)
        + ($showRarities ? $rowGap + $rarityRowH : 0);
    $y = (DECK_IMAGE_BANNER - $blockH) / 2 - $lineGap;
    foreach ($title as $text) $y = deckImageText($im, $fTitle, $size, $tx, $y + $lineGap, $white, $text);
    if ($sub !== '') $y = deckImageText($im, $fBody, $subPx, $tx, $y + $rowGap, $soft, deckImageEllipsis($fBody, $subPx, $sub, $tw));
    if ($types !== '') $y = deckImageText($im, $fBold, $typesPx, $tx, $y + $rowGap, $white, deckImageEllipsis($fBold, $typesPx, $types, $tw));
    if ($showRarities) {
        $ry = $y + $rowGap;
        $gemH      = 11.0;
        $numPx     = 13.0;
        $numCap    = deckImageBox($fBold, $numPx, '0')['ascent'];
        $pillPadX  = 7.0;
        $iconGap   = 5.0;
        $pillGap   = 6.0;
        $items     = [];
        $totalW    = 0.0;
        foreach (['C', 'R', 'E', 'U'] as $gemKey) {
            $cnt = (int)($stats['rarities'][$gemKey] ?? 0);
            $gemFile = $assets . 'gems/' . $gemKey . '.png';
            $gemIm = is_file($gemFile) ? @imagecreatefrompng($gemFile) : null;
            $gemW = $gemIm && imagesy($gemIm) > 0 ? $gemH * imagesx($gemIm) / imagesy($gemIm) : 18.0;
            $numStr = (string)$cnt;
            $numW = deckImageBox($fBold, $numPx, $numStr)['w'];
            $pw = $pillPadX * 2 + $gemW + $iconGap + $numW;
            $items[] = ['cnt' => $cnt, 'str' => $numStr, 'im' => $gemIm, 'gemW' => $gemW, 'pw' => $pw];
            $totalW += $pw;
        }
        $totalW += $pillGap * (count($items) - 1);
        if ($totalW > $tw && count($items) > 1) {
            $shrink = min(3.0, ($totalW - $tw) / (count($items) * 2));
            $pillPadX = max(4.0, $pillPadX - $shrink);
            $pillGap  = max(3.0, $pillGap - $shrink);
            foreach ($items as &$it) {
                $it['pw'] = $pillPadX * 2 + $it['gemW'] + $iconGap + deckImageBox($fBold, $numPx, $it['str'])['w'];
            }
            unset($it);
        }
        $rx = (float)$tx;
        foreach ($items as $it) {
            $pillSurface = deckImageShadow($it['pw'], $rarityRowH, 6, $it['cnt'] > 0 ? 96 : 108);
            deckImageCopy($im, $pillSurface, $rx, $ry);
            unset($pillSurface);
            $gx = $rx + $pillPadX;
            $gy = $ry + ($rarityRowH - $gemH) / 2.0;
            if ($it['im']) {
                imagecopyresampled(
                    $im,
                    $it['im'],
                    deckImageK($gx),
                    deckImageK($gy),
                    0,
                    0,
                    max(1, deckImageK($it['gemW'])),
                    max(1, deckImageK($gemH)),
                    imagesx($it['im']),
                    imagesy($it['im'])
                );
                unset($it['im']);
            }
            $nx = $gx + $it['gemW'] + $iconGap;
            $ny = $ry + ($rarityRowH - $numCap) / 2.0;
            deckImageText($im, $fBold, $numPx, $nx, $ny, $it['cnt'] > 0 ? $white : $soft, $it['str']);
            $rx += $it['pw'] + $pillGap;
        }
    }

    // ── Sections: one per card type, side by side; the Uniques on the right ──
    $section = function (array $list, string $label) use ($fBold) {
        return ['label' => $label, 'stacks' => $list, 'count' => count($list), 'minW' => deckImageBox($fBold, 13, $label)['w']];
    };
    $groups  = [];
    $uniques = [];
    foreach ($stacks as $stack) {
        if ($stack['unique']) $uniques[] = $stack;
        else $groups[$stack['group']][] = $stack;
    }
    ksort($groups);
    $sections = [];
    foreach ($groups as $group => $list) {
        $n = $stats['types'][$group]; // as in the banner, the type's Uniques included
        $sections[] = $section($list, mb_strtoupper($txt['types'][$group][$n > 1 ? 1 : 0]) . ' · ' . $n);
    }
    $uSection = $uniques ? $section($uniques, mb_strtoupper($txt['uniques'][count($uniques) > 1 ? 1 : 0]) . ' · ' . count($uniques)) : null;
    if (!$sections && !$uSection) return $im;
    $maxCopies = max(1, ...array_map(function ($s) { return count($s['refs']); }, $stacks));
    $areaW  = DECK_IMAGE_WIDTH - 2 * $pad;
    $labelH = 26;
    $top0   = DECK_IMAGE_BANNER + 18;
    $areaH  = DECK_IMAGE_HEIGHT - $top0 - 16 - $labelH;
    $sep    = 36;
    $gridH  = function (array $g) { return $g['rows'] * $g['rowH'] + ($g['rows'] - 1) * $g['rowGap']; };
    // Boxes: [sections, grid, x, width]. With Uniques and other cards, the width given to the Uniques that brings their
    // cards nearest DECK_IMAGE_UNIQUE times the others', the others' as large as that allows.
    if (!$sections || !$uSection) {
        $only  = $sections ?: [$uSection];
        $boxes = [[$only, deckImageLayout($only, $maxCopies, $areaW, $areaH), $pad, $areaW]];
    } else {
        $best = null;
        for ($uw = 120; $uw <= $areaW - 300; $uw += 10) {
            $g1    = deckImageLayout($sections, $maxCopies, $areaW - $uw - $sep, $areaH);
            $g2    = deckImageLayout([$uSection], 1, $uw, $areaH);
            $score = min($g1['w'] * DECK_IMAGE_UNIQUE, $g2['w']);
            if ($best === null || $score > $best[0]) $best = [$score, $uw, $g1, $g2];
        }
        [, $uw, $g1, $g2] = $best;
        $boxes = [[$sections, $g1, $pad, $areaW - $uw - $sep], [[$uSection], $g2, $pad + $areaW - $uw, $uw]];
    }
    // Every box's labels on one line: the block vertically centred below the banner.
    $top     = $top0 + intdiv((int)max(0, $areaH - max(array_map(function ($b) use ($gridH) { return $gridH($b[1]); }, $boxes))), 2);
    $gridTop = $top + $labelH;
    $pill    = deckImageColor($im, '#c37424');
    $empty   = deckImageColor($im, '#ece6ea');
    foreach ($boxes as $b => [$list, $grid, $x0, $boxW]) {
        $radius = max(4, (int)round($grid['w'] * 0.05));
        $drop   = deckImageShadow($grid['w'], $grid['h'], $radius, 92);
        $usedW  = array_sum($grid['widths']) + $grid['sep'] * (count($list) - 1);
        $sx0    = $x0 + ($boxW - $usedW) / 2;
        foreach ($list as $i => $sec) {
            if ($i > 0 || $b > 0) {
                $lineX = $b > 0 && $i === 0 ? $x0 - intdiv($sep, 2) : $sx0 - intdiv($grid['sep'], 2);
                deckImageRect($im, $lineX, $top0, $lineX, DECK_IMAGE_HEIGHT - 16, $line);
            }
            deckImageText($im, $fBold, 13, $sx0, $top + 2, $ink, $sec['label']);
            foreach ($sec['stacks'] as $j => $stack) {
                $sx = $sx0 + ($j % $grid['cols'][$i]) * ($grid['w'] + $grid['gap']);
                $sy = $gridTop + intdiv($j, $grid['cols'][$i]) * ($grid['rowH'] + $grid['rowGap']);
                $stackThumbs = [];
                foreach ($stack['refs'] as $c => $ref) {
                    $cy = $sy + $c * $grid['off'];
                    deckImageCopy($im, $drop, $sx + 1, $cy + 2);
                    if (!isset($stackThumbs[$ref])) {
                        $source = $load($ref);
                        $stackThumbs[$ref] = $source ? deckImageThumb($source, $grid['w'], $grid['h'], $radius) : false;
                        unset($source);
                    }
                    if ($stackThumbs[$ref]) {
                        deckImageCopy($im, $stackThumbs[$ref], $sx, $cy);
                    } else {
                        deckImageRoundedRect($im, $sx, $cy, $grid['w'], $grid['h'], $radius, $empty);
                        $ty = $cy + 10;
                        foreach (deckImageWrap($fBold, 11, $stack['name'], $grid['w'] - 12, 3) as $l) $ty = deckImageText($im, $fBold, 11, $sx + 6, $ty, $ink, $l) + 5;
                    }
                }
                unset($stackThumbs);
                if ($stack['unique'] && !isset($faces[$stack['refs'][0]])) {
                    $label = mb_strtoupper($txt['unique']);
                    $pw    = deckImageBox($fBold, 11, $label)['w'] + 16;
                    $px    = $sx + ($grid['w'] - $pw) / 2;
                    $py    = $sy + $grid['h'] - 9;
                    deckImageRoundedRect($im, $px, $py, $pw, 18, 9, $pill);
                    deckImageText($im, $fBold, 11, $px + 8, $py + 5, $white, $label);
                }
            }
            $sx0 += $grid['widths'][$i] + $grid['sep'];
        }
        unset($drop);
    }
    return $im;
}

/**
 * Origin printed in the image's QR code: SITE_URL when configured, else the request's scheme and host (only a
 * well-formed host name). The cache is kept per origin, so a forged Host header never reaches another host's image.
 */
function deckImageSiteUrl(): string {
    return deckPreviewSiteUrl();
}

/** Directory holding cached public deck preview JPEGs; null when unavailable/unwritable. */
function deckImageCacheDir(?string $overrideDir = null): ?string {
    $dir = $overrideDir ?? (sys_get_temp_dir() . '/alteredcore-deck-image');
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) return null;
    return $dir;
}

/**
 * Max on-disk cache TTL in seconds for public deck preview JPEGs before
 * revalidating visibility/existence against the Decks API (default 24h; 0 disables cache reuse).
 */
function deckImageCacheTtl(): int {
    if (defined('DECK_IMAGE_CACHE_TTL')) {
        return max(0, (int)DECK_IMAGE_CACHE_TTL);
    }
    return 86400;
}

/** True when `$file` exists and is younger than `$ttl` seconds. */
function deckImageCacheIsFresh(string $file, ?int $ttl = null, ?int $now = null): bool {
    $ttl = $ttl ?? deckImageCacheTtl();
    if ($ttl <= 0 || !is_file($file)) return false;
    $mtime = @filemtime($file);
    if ($mtime === false) return false;
    $now = $now ?? time();
    return ($now - $mtime) < $ttl;
}

/** Delete every cached JPEG for a deck across all languages and origins (e.g. after switching private or deletion). */
function deckImagePurgeDeckCache(string $id, string $lang = '', string $siteUrl = '', ?string $dir = null): int {
    if (!deckPreviewValidId($id)) return 0;
    $cacheDir = $dir ?? (sys_get_temp_dir() . '/alteredcore-deck-image');
    if (!is_dir($cacheDir)) return 0;
    $deleted = 0;
    foreach (glob($cacheDir . '/' . strtolower($id) . '-*.jpg') ?: [] as $old) {
        if (@unlink($old)) $deleted++;
    }
    return $deleted;
}

/**
 * Lightweight bounded sweep removing expired `*.jpg`, orphaned `*.tmp`, and stale `*.lock` / rate-limit
 * files from `$dir`. Capped by `$maxDelete` so opportunistic cleanup on a revalidation/render never stalls.
 */
function deckImagePurgeStaleFiles(?string $dir = null, ?int $ttl = null, ?int $now = null, int $maxDelete = 20): int {
    $cacheDir = $dir ?? (sys_get_temp_dir() . '/alteredcore-deck-image');
    $ttl = $ttl ?? deckImageCacheTtl();
    if ($ttl <= 0 || $maxDelete <= 0 || !is_dir($cacheDir)) return 0;
    $now = $now ?? time();
    $deleted = 0;
    $patterns = [
        '/*.jpg'         => $ttl,
        '/*.tmp'         => min($ttl, 600),
        '/*.lock'        => max($ttl, 3600),
        '/rl-guest-*.json' => 3600,
    ];
    foreach ($patterns as $glob => $maxAge) {
        foreach (glob($cacheDir . $glob) ?: [] as $path) {
            if ($deleted >= $maxDelete) return $deleted;
            $mtime = @filemtime($path);
            if ($mtime !== false && ($now - $mtime) >= $maxAge && @unlink($path)) {
                $deleted++;
            }
        }
    }
    return $deleted;
}

/**
 * Per-IP sliding-window file rate limiter (with flock) for guest POST /api/cards/deck-image.
 * Fails open only if the temp directory is unwritable.
 */
function deckImageGuestRateLimitAllow(
    string $ip,
    int $limit = 15,
    int $windowSeconds = 60,
    ?string $dir = null,
    ?int $now = null
): bool {
    if ($limit <= 0 || $windowSeconds <= 0) return false;
    $cacheDir = deckImageCacheDir($dir);
    if ($cacheDir === null) return true;
    $now = $now ?? time();
    $key = hash('sha256', trim($ip) !== '' ? trim($ip) : 'unknown');
    $file = $cacheDir . '/rl-guest-' . substr($key, 0, 24) . '.json';
    $fp = @fopen($file, 'c+');
    if ($fp === false) return true;
    try {
        if (!flock($fp, LOCK_EX)) return true;
        $raw = stream_get_contents($fp);
        $decoded = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        $cutoff = $now - $windowSeconds;
        $stamps = [];
        if (is_array($decoded)) {
            foreach ($decoded as $ts) {
                if (is_int($ts) && $ts > $cutoff && $ts <= $now + 5) {
                    $stamps[] = $ts;
                }
            }
        }
        if (count($stamps) >= $limit) {
            return false;
        }
        $stamps[] = $now;
        ftruncate($fp, 0);
        rewind($fp);
        fwrite($fp, (string)json_encode($stamps));
        fflush($fp);
        return true;
    } finally {
        flock($fp, LOCK_UN);
        fclose($fp);
    }
}

/** Cache file of a deck version's image for an origin; null without a writable cache directory. */
function deckImageCachePath(string $id, string $lang, string $version, string $siteUrl, ?string $dir = null): ?string {
    $cacheDir = deckImageCacheDir($dir);
    if ($cacheDir === null) return null;
    return $cacheDir . '/' . deckImageCachePrefix($id, $lang, $siteUrl) . $version . '-' . DECK_IMAGE_VERSION . '.jpg';
}

/**
 * A guest deck sent by Re:Builder (kept in the browser, unknown to the decks API) as a deck of the decks API, for
 * deckImageRender: { name, format, hero: { reference, name }, cards: [{ cardReference, quantity, name, cardTypeReference,
 * mainCost, recallCost, forestPower, mountainPower, oceanPower }] }. Names may be locale maps. Card references must look
 * like the CDN's (they go in its URLs); null when nothing is left to draw or the deck is too large.
 */
function deckImageGuestDeck($body, string $lang): ?array {
    if (!is_array($body)) return null;
    $text = function ($v, int $max) use ($lang): string {
        if (is_array($v)) $v = $v[$lang] ?? $v['en'] ?? reset($v);
        return is_string($v) ? mb_substr(trim($v), 0, $max) : '';
    };
    $validRef = function ($ref): bool {
        return is_string($ref)
            && strlen($ref) <= DECK_IMAGE_REF_MAX_LEN
            && (bool)preg_match('#^(?:ALT|FAN)_[A-Z0-9]{1,20}(?:_[A-Z0-9]{1,20}){3,5}$#', $ref);
    };
    $int      = function ($v): ?int { return is_int($v) || (is_string($v) && is_numeric($v)) ? (int)$v : null; };

    $cards = [];
    $copies = 0;
    $distinctRefs = [];
    $distinctUniques = [];
    foreach (is_array($body['cards'] ?? null) ? array_slice($body['cards'], 0, 120) : [] as $card) {
        if (!is_array($card) || !$validRef($card['cardReference'] ?? null)) continue;
        $ref = $card['cardReference'];
        $qty = min(99, max(0, (int)($int($card['quantity'] ?? 0) ?? 0)));
        if ($qty === 0) continue;
        $distinctRefs[$ref] = true;
        if (count($distinctRefs) > DECK_IMAGE_GUEST_MAX_REFS) return null;
        if (deckImageIsUnique($ref)) {
            $distinctUniques[$ref] = true;
            if (count($distinctUniques) > DECK_IMAGE_GUEST_MAX_UNIQUES) return null;
        }
        $copies += $qty;
        $line = ['cardReference' => $ref, 'quantity' => $qty, 'name' => $text($card['name'] ?? '', 80)];
        $type = $card['cardTypeReference'] ?? '';
        if (is_string($type) && preg_match('#^[A-Z_]{1,40}$#', $type)) $line['cardTypeReference'] = $type;
        foreach (['mainCost', 'recallCost', 'forestPower', 'mountainPower', 'oceanPower'] as $key) {
            if (($v = $int($card[$key] ?? null)) !== null) $line[$key] = max(0, min(99, $v));
        }
        if (array_key_exists('hasCommunityImages', $card)) {
            $line['hasCommunityImages'] = !empty($card['hasCommunityImages']);
        }
        if (($ver = $int($card['imageVersion'] ?? null)) !== null) {
            $line['imageVersion'] = max(0, min(100000, $ver));
        }
        $cards[] = $line;
    }
    $hero = null;
    if (is_array($body['hero'] ?? null) && $validRef($body['hero']['reference'] ?? null)) {
        $hero = ['reference' => $body['hero']['reference'], 'name' => $text($body['hero']['name'] ?? '', 80)];
        if (array_key_exists('hasCommunityImages', $body['hero'])) {
            $hero['hasCommunityImages'] = !empty($body['hero']['hasCommunityImages']);
        }
        if (($hVer = $int($body['hero']['imageVersion'] ?? null)) !== null) {
            $hero['imageVersion'] = max(0, min(100000, $hVer));
        }
    }
    if ($copies > DECK_IMAGE_GUEST_MAX_COPIES || (!$cards && $hero === null)) return null;
    $format = $body['format'] ?? '';
    return [
        'name'   => $text($body['name'] ?? '', 120),
        'format' => is_string($format) && array_key_exists($format, loadAlteredData('formats')) ? $format : '',
        'stats'  => ['hero' => $hero],
        'cards'  => $cards,
    ];
}

/** Start of the cache files of a deck, language and origin (all its versions). */
function deckImageCachePrefix(string $id, string $lang, string $siteUrl): string {
    return strtolower($id) . '-' . $lang . '-' . substr(md5($siteUrl), 0, 8) . '-';
}

/**
 * The deck's image as a JPEG file: ['file' => path, 'temporary' => bool]. Drawn once per deck version (one request
 * draws, the others wait for it) and cached, the previous versions of the deck in that language removed. An image
 * drawn with missing cards (CDN or cards API down) is not cached: 'temporary', the caller deletes it once sent.
 * Without $cache (a private or guest deck), always 'temporary': the cache is served to anyone who has the deck's id.
 */
function deckImageFile(array $deck, string $lang, string $siteUrl = '', bool $cache = true): ?array {
    $id      = (string)($deck['id'] ?? '');
    $file    = deckImageCachePath($id, $lang, deckPreviewVersion($deck), $siteUrl);
    // A guest deck (no id) has no page: no QR code.
    $deckUrl = $siteUrl !== '' && deckPreviewValidId($id) ? $siteUrl . BASE_URL . '/pages/deck?' . http_build_query(['id' => $id]) : '';
    if ($file === null) return null;
    if (!$cache || deckImageCacheTtl() <= 0) {
        $tmp = $file . '.' . getmypid() . '.' . bin2hex(random_bytes(4)) . '.tmp';
        $keepTmp = false;
        try {
            $im  = deckImageRender($deck, $lang, $complete, $deckUrl);
            imageinterlace($im, true);
            $ok  = imagejpeg($im, $tmp, DECK_IMAGE_JPEG_QUALITY);
            unset($im);
            if (!$ok) return null;
            $keepTmp = true;
            return ['file' => $tmp, 'temporary' => true];
        } finally {
            if (!$keepTmp && is_file($tmp)) @unlink($tmp);
        }
    }
    if (is_file($file)) {
        // Caller already validated that this public deck still exists at this version: refresh mtime if expired.
        if (!deckImageCacheIsFresh($file)) {
            @touch($file);
            deckImagePurgeStaleFiles(dirname($file));
        }
        return ['file' => $file, 'temporary' => false];
    }
    $lock = fopen($file . '.lock', 'c');
    if ($lock) flock($lock, LOCK_EX);
    $tmp = null;
    $keepTmp = false;
    try {
        if (is_file($file)) {
            if (!deckImageCacheIsFresh($file)) @touch($file);
            return ['file' => $file, 'temporary' => false];
        }
        $im  = deckImageRender($deck, $lang, $complete, $deckUrl);
        $tmp = $file . '.' . getmypid() . '.' . bin2hex(random_bytes(4)) . '.tmp';
        imageinterlace($im, true);
        $ok  = imagejpeg($im, $tmp, DECK_IMAGE_JPEG_QUALITY);
        unset($im);
        if (!$ok) return null;
        if (!$complete) {
            $keepTmp = true;
            return ['file' => $tmp, 'temporary' => true];
        }
        if (!rename($tmp, $file)) return null;
        $keepTmp = true;
        foreach (glob(dirname($file) . '/' . deckImageCachePrefix($id, $lang, $siteUrl) . '*.jpg') ?: [] as $old) {
            if ($old !== $file) @unlink($old);
        }
        deckImagePurgeStaleFiles(dirname($file));
        return ['file' => $file, 'temporary' => false];
    } finally {
        if ($tmp !== null && !$keepTmp && is_file($tmp)) {
            @unlink($tmp);
        }
        if ($lock) {
            // Keep the lock inode on disk to avoid the POSIX flock()+unlink() race; stale locks are reaped by deckImagePurgeStaleFiles().
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }
}
