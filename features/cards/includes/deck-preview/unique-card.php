<?php
// A unique card's face drawn with GD (744×1039), for the decklist image (image.php). Nobody publishes
// a rendered image per unique: the CDN only has the illustration shared by every unique of a printed card. This is
// the PHP version of `@alteredcore/card-renderer` (`shared/card-renderer/src/`), using the same OFFICIAL calibrated
// frames, fonts (including italic and official geometric circled digits), Adobe RGB -> sRGB color correction,
// exact effect/echo box bounds, QR cutout float wrapping, and dynamic font-size fitting.
//
// Shared assets live in `assets/card-renderer/` (deployed alongside `features/cards/` by deploy.yml):
// OFFICIAL PNG frames and fonts (`HapticPro-Regular.ttf`, `HapticPro-Extrabold.ttf`,
// `Jali_Greek_Variable_Italic.otf`, `alteredicons.woff2`). Pre-rasterised PNGs of its SVG biome badges and set
// logos live in `features/cards/assets/deck-image/{biomes,logos}/` (GD has no SVG rasteriser).
require_once __DIR__ . '/preview.php';
require_once __DIR__ . '/qr-code.php';

const DECK_UNIQUE_W = 744;
const DECK_UNIQUE_H = 1039;
const DECK_UNIQUE_RENDERER_DIR = DECK_PREVIEW_SITE . '/assets/card-renderer';

/**
 * Calibrated main effect box bounds (% of card height) for official Unique character frames
 * (`FRAME_LAYOUTS.char_u_1..4` in `shared/card-renderer/src/frames.ts`).
 */
const DECK_UNIQUE_BOXES = [
    'T1' => ['top' => 61.1, 'bottom' => 81.9, 'hasEcho' => true],
    'T2' => ['top' => 53.0, 'bottom' => 81.9, 'hasEcho' => true],
    'T3' => ['top' => 69.5, 'bottom' => 93.7, 'hasEcho' => false],
    'T4' => ['top' => 62.7, 'bottom' => 93.7, 'hasEcho' => false],
];
/** Top edge (% of card height) below which T3/T4 main text narrows to clear the QR code (`QR_CLEAR_TOP_PCT`). */
const DECK_UNIQUE_QR_CLEAR_TOP = 78.2;
/** Echo box vertical bounds (% of card height), matching `.ac-card-echo` (`top: 82.4%; bottom: 6.5%`). */
const DECK_UNIQUE_ECHO_TOP    = 82.4;
const DECK_UNIQUE_ECHO_BOTTOM = 93.5;

/** `alteredicons` glyphs and scales (matching `ICONS` in `shared/card-renderer/src/text.ts`). */
const DECK_UNIQUE_ICONS = [
    'R' => ["\u{e024}", 1.00],
    'J' => ["\u{e026}", 0.88],
    'H' => ["\u{e023}", 0.96],
    'T' => ["\u{e027}", 0.98],
    'D' => ["\u{e029}", 1.12],
    'O' => ["\u{e02d}", 0.96],
    'M' => ["\u{e025}", 0.96],
    'V' => ["\u{e037}", 0.96],
    'I' => ["\u{e02f}", 0.96],
];
/** Official geometric circled digits `0`–`9` and `X` inside `alteredicons.woff2` (`CIRCLED_DIGITS`). */
const DECK_UNIQUE_CIRCLED = [
    '0' => "\u{e022}",
    '1' => "\u{e01b}",
    '2' => "\u{e01a}",
    '3' => "\u{e019}",
    '4' => "\u{e020}",
    '5' => "\u{e01c}",
    '6' => "\u{e01e}",
    '7' => "\u{e01d}",
    '8' => "\u{e01f}",
    '9' => "\u{e021}",
    'X' => "\u{e02c}",
];
const DECK_UNIQUE_PEN_GLYPH = "\u{e02e}";
const DECK_UNIQUE_REMINDER_SCALE = 0.87;

/** Number of main ability lines from which tall frames (T2/T4) are always used (`MAIN_LONG_LINE_THRESHOLD`). */
const DECK_UNIQUE_LONG_LINES = 4;
/** Equivalent character budget added per main ability line beyond 3 (`EXTRA_MAIN_LINE_CHARS`). */
const DECK_UNIQUE_EXTRA_LINE_CHARS = 36;
/** Equivalent character budget added per support/echo ability line beyond 2 (`EXTRA_SUPPORT_LINE_CHARS`). */
const DECK_UNIQUE_EXTRA_SUPPORT_LINE_CHARS = 55;
/** Biome raster PNGs add symmetric 16-unit shadow padding around the 199×81 calibrated viewBox (231/199). */
const DECK_UNIQUE_BIOME_PAD_RATIO = 231.0 / 199.0;

function deckUniqueFonts(): array {
    $dir = DECK_UNIQUE_RENDERER_DIR . '/fonts/';
    return [
        'regular' => $dir . 'HapticPro-Regular.ttf',
        'bold'    => $dir . 'HapticPro-Extrabold.ttf',
        'italic'  => $dir . 'Jali_Greek_Variable_Italic.otf',
        'icons'   => $dir . 'alteredicons.woff2',
    ];
}

/** True when the official frames and fonts are present; without them the image falls back to the common card. */
function deckUniqueAvailable(): bool {
    $fonts = deckUniqueFonts();
    return is_file($fonts['regular'])
        && is_file($fonts['bold'])
        && is_file($fonts['italic'])
        && is_file($fonts['icons'])
        && is_file(deckUniqueFramePath('LY', 'T1'));
}

function deckUniqueFramePath(string $faction, string $frame): string {
    return DECK_UNIQUE_RENDERER_DIR . '/frames/OFFICIAL/' . $faction . '/ALT_' . $faction . '_U_FRAME_CHARACTER_' . $frame . '.png';
}

/** The uniques' data from the cards API (cacCardsApiBatch): [reference => card]. */
function deckUniqueFetch(array $refs, string $lang): array {
    $out = [];
    foreach (cacCardsApiBatch($refs, $lang) as $card) {
        if (is_array($card) && isset($card['reference'])) $out[$card['reference']] = $card;
    }
    return $out;
}

/** A field that is a string or a locale map (`resolveLocalizedText` in `cdn.ts`). */
function deckUniqueLocalized($value, string $lang): string {
    if ($value === null) return '';
    if (!is_array($value)) return (string)$value;
    $fullMap = ['en' => 'en_US', 'fr' => 'fr_FR', 'es' => 'es_ES', 'de' => 'de_DE', 'it' => 'it_IT'];
    $full = $fullMap[$lang] ?? 'en_US';
    foreach ([$lang, $full, 'en', 'en_US'] as $k) {
        if (isset($value[$k]) && is_string($value[$k]) && $value[$k] !== '') return $value[$k];
    }
    foreach ($value as $v) {
        if (is_string($v) && $v !== '') return $v;
    }
    return '';
}

function deckUniqueEcho(array $card, string $lang): string {
    $echo = $card['echoEffect'] ?? '';
    $list = is_array($echo) && array_is_list($echo) ? $echo : [$echo];
    return implode('  ', array_filter(array_map(function ($v) use ($lang) { return deckUniqueLocalized($v, $lang); }, $list), 'strlen'));
}

/** Visible length of main effect as `@ac/card-renderer` measures it (`rawEffectLength`). */
function deckUniqueRawEffectLength(string $text): int {
    $clean = str_replace('#', '', $text);
    $clean = preg_replace('#\{[A-Za-z0-9]\}#', 'X', $clean);
    $clean = str_replace('[]', '', (string)$clean);
    $clean = preg_replace('#\r?\n| {2,}#', ' ', $clean);
    return mb_strlen(trim((string)$clean), 'UTF-8');
}

/** T1/T2 carry a support box, T2/T4 leave room for 200+ characters or 4+ lines of main text (`selectFrameType`). */
function deckUniqueFrame(array $card, string $lang): string {
    $main = deckUniqueLocalized($card['mainEffect'] ?? '', $lang);
    $long = deckUniqueRawEffectLength($main) >= 200 || count(deckUniqueLines($main)) >= DECK_UNIQUE_LONG_LINES;
    if (deckUniqueEcho($card, $lang) !== '') return $long ? 'T2' : 'T1';
    return $long ? 'T4' : 'T3';
}

/**
 * Ordered illustration fallback chain for a Unique, matching `cardIllustrationSources()` in `cdn.ts`:
 * community asset first for `FAN_` / `hasCommunityImages`, then official frameless `{frame}` (+ COREKS→CORE),
 * then `T1` frameless fallback when `{frame} !== 'T1'`, then `cards/assets/{SET}/{ID}_U.webp`.
 */
function deckUniqueArtUrls(string $ref, string $frame, array $card = []): array {
    $cleanRef = strtoupper(trim($ref));
    if (!preg_match('#^((?:ALT|FAN)_([A-Z0-9]+)_[A-Z]+_[A-Z]{2}_\d+)_U(?:_\d+)?$#', $cleanRef, $m)) return [];
    $id    = $m[1];
    $set   = $m[2];
    $frame = strtoupper(trim($frame));
    if (!in_array($frame, ['T1', 'T2', 'T3', 'T4'], true)) $frame = 'T1';
    $isFan = str_starts_with($id, 'FAN_');
    $hasCommunity = $isFan || !empty($card['hasCommunityImages']);
    $imageVersion = isset($card['imageVersion']) && is_numeric($card['imageVersion']) ? max(0, (int)$card['imageVersion']) : 0;

    $cdn = rtrim((string)CDN_URL, '/');
    $commBase = (defined('COMMUNITY_CDN_URL') && is_string(COMMUNITY_CDN_URL) && trim(COMMUNITY_CDN_URL) !== '')
        ? rtrim(trim(COMMUNITY_CDN_URL), '/')
        : $cdn;

    $urls = [];
    if ($hasCommunity) {
        $u = $commBase . '/community/cards/assets/' . $set . '/' . $id . '_U.webp';
        if ($imageVersion > 0) $u .= '?v=' . $imageVersion;
        $urls[] = $u;
    }
    if (!$isFan) {
        $variants = $frame === 'T1' ? ['T1'] : [$frame, 'T1'];
        foreach ($variants as $v) {
            $urls[] = $cdn . '/illustrations/' . $set . '/' . $id . '_U_FRAMELESS_' . $v . '.webp';
            if ($set === 'COREKS') {
                $urls[] = $cdn . '/illustrations/CORE/' . str_replace('_COREKS_', '_CORE_', $id) . '_U_FRAMELESS_' . $v . '.webp';
            }
        }
        $urls[] = $cdn . '/cards/assets/' . $set . '/' . $id . '_U.webp';
    }
    return array_values(array_unique($urls));
}

/**
 * Early Equinox CDN `.webp` illustrations (`CORE` through `EOLE`) had their `Adobe RGB (1998)` ICC
 * profile stripped without converting pixels to `sRGB` (`needsAdobeRgbToSrgbCorrection` in `cdn.ts`).
 */
function deckUniqueNeedsAdobeRgbCorrection(?string $url): bool {
    if ($url === null || $url === '') return false;
    if (preg_match('~/community/~i', $url)) return false;
    if (!preg_match('~(?:^|/)(?:illustrations|cards/assets)/([A-Z0-9]+)/[^/?#]+\.webp(?:[?#]|$)~i', $url, $m)) {
        return false;
    }
    static $sets = ['CORE' => true, 'COREKS' => true, 'ALIZE' => true, 'BISE' => true, 'CYCLONE' => true, 'EOLE' => true];
    return isset($sets[strtoupper($m[1])]);
}

/**
 * Applies the linearRGB `ADOBE_RGB_TO_SRGB_MATRIX` in-place to an opaque GD canvas (exact match of
 * `createAdobeRgbFilterSvg` in `shared/card-renderer/src/styles.ts`).
 */
function deckUniqueApplyAdobeRgbCorrection($im): void {
    static $toLin = null;
    static $toSrgb = null;
    if ($toLin === null) {
        $toLin = [];
        for ($i = 0; $i < 256; $i++) {
            $c = $i / 255.0;
            $toLin[$i] = $c <= 0.04045 ? $c / 12.92 : (($c + 0.055) / 1.055) ** 2.4;
        }
        $toSrgb = [];
        for ($i = 0; $i <= 4096; $i++) {
            $l = $i / 4096.0;
            $s = $l <= 0.0031308 ? 12.92 * $l : 1.055 * ($l ** (1.0 / 2.4)) - 0.055;
            $toSrgb[$i] = max(0, min(255, (int)round($s * 255.0)));
        }
    }
    $w = imagesx($im);
    $h = imagesy($im);
    for ($y = 0; $y < $h; $y++) {
        for ($x = 0; $x < $w; $x++) {
            $rgb = imagecolorat($im, $x, $y);
            $r   = ($rgb >> 16) & 0xFF;
            $g   = ($rgb >> 8) & 0xFF;
            $b   = $rgb & 0xFF;
            $lg  = $toLin[$g];
            $nr  = 1.3983 * $toLin[$r] - 0.3983 * $lg;
            $nb  = -0.0429 * $lg + 1.0429 * $toLin[$b];
            $ir  = $nr <= 0.0 ? 0 : ($nr >= 1.0 ? 4096 : (int)($nr * 4096.0 + 0.5));
            $ib  = $nb <= 0.0 ? 0 : ($nb >= 1.0 ? 4096 : (int)($nb * 4096.0 + 0.5));
            imagesetpixel($im, $x, $y, ($toSrgb[$ir] << 16) | ($g << 8) | $toSrgb[$ib]);
        }
    }
}

/** True for status keywords (`Fleeting`, `Anchored`, `Asleep`) printed bold and underlined on official cards. */
function deckUniqueIsUnderlinedKeyword(string $keyword): bool {
    static $set = [
        'fleeting' => true, 'fleeting_char' => true, 'fleeting_cha_p' => true,
        'anchored' => true, 'anchored_fs' => true, 'anchored_cha_p' => true,
        'asleep' => true, 'asleep_cha_p' => true,
        'fugace' => true, 'fugaces' => true,
        'ancré' => true, 'ancrée' => true, 'ancrés' => true, 'ancrées' => true,
        'endormi' => true, 'endormie' => true, 'endormis' => true, 'endormies' => true,
        'fugacidad' => true, 'anclaje' => true, 'sueño' => true,
        'vergänglich' => true, 'vergängliche' => true, 'verankert' => true, 'schlafend' => true,
        'fugaci' => true, 'ancorato' => true, 'dormiente' => true,
    ];
    $trimmed = trim($keyword);
    if (class_exists('Normalizer')) {
        $norm = Normalizer::normalize($trimmed, Normalizer::FORM_C);
        if ($norm !== false) {
            $trimmed = $norm;
        }
    } else {
        $trimmed = strtr($trimmed, [
            "e\u{0301}" => 'é', "E\u{0301}" => 'É',
            "a\u{0308}" => 'ä', "A\u{0308}" => 'Ä',
            "n\u{0303}" => 'ñ', "N\u{0303}" => 'Ñ',
        ]);
    }
    return isset($set[mb_strtolower($trimmed, 'UTF-8')]);
}

/**
 * Identify top-level parenthesized byte ranges carrying genuine reminder text (clauses/sentences,
 * not single-token shorthands like `({T})`), matching `findReminderRanges()` in `text.ts`.
 * Returns [openByteOffset => closeByteOffset].
 */
function deckUniqueFindReminderRanges(string $line): array {
    $ranges = [];
    $depth = 0;
    $openIdx = -1;
    $len = strlen($line);
    for ($i = 0; $i < $len; $i++) {
        $ch = $line[$i];
        if ($ch === '(') {
            if ($depth === 0) $openIdx = $i;
            $depth++;
        } elseif ($ch === ')' && $depth > 0) {
            $depth--;
            if ($depth === 0 && $openIdx !== -1) {
                $inner = substr($line, $openIdx + 1, $i - $openIdx - 1);
                $stripped = str_replace(['#', '[]', '[', ']'], ['', ' ', '', ''], $inner);
                $stripped = trim((string)preg_replace('#\{[A-Za-z0-9]\}#', 'X', $stripped));
                if (preg_match('#\s#u', $stripped) || mb_strlen($stripped, 'UTF-8') >= 12) {
                    $ranges[$openIdx] = $i;
                }
                $openIdx = -1;
            }
        }
    }
    return $ranges;
}

/**
 * Card text markup, matching `effectLines()` in `shared/card-renderer/src/text.ts`:
 * `{J}` icons, `{2}` / `{X}` circled glyphs, `[keyword]` bold (+ underline for status keywords),
 * `[[link]]` bold underlined, `#text#` gold (supports cross-line balanced `#`), `(reminder)` italic + reminder,
 * `[]` a space, double space or newline between abilities.
 * Returns lines of parts: ['text', string, style] | ['icon', glyph, scale, style] | ['number', glyph, style].
 */
function deckUniqueLines(string $text): array {
    if (trim($text) === '') return [];
    $totalHashes = substr_count($text, '#');
    $allowCrossLineGold = $totalHashes >= 2 && $totalHashes % 2 === 0;
    $chunks = preg_split('#\r?\n|  #', $text);
    $lines = [];
    $gold = false;

    foreach ($chunks !== false ? $chunks : [] as $raw) {
        $parts = [];
        $reminderRanges = deckUniqueFindReminderRanges($raw);
        $italicDepth = 0;
        $reminderEnd = -1;
        if (!$allowCrossLineGold) $gold = false;

        $push = function (string $t, array $style = []) use (&$parts, &$italicDepth, &$reminderEnd, &$gold): void {
            if ($t === '') return;
            $isRem = $reminderEnd !== -1;
            if ($italicDepth > 0 || $isRem) $style['italic'] = true;
            if ($isRem) $style['reminder'] = true;
            if ($gold) $style['gold'] = true;
            $last = count($parts) - 1;
            if ($last >= 0 && $parts[$last][0] === 'text' && $parts[$last][2] == $style) {
                $parts[$last][1] .= $t;
            } else {
                $parts[] = ['text', $t, $style];
            }
        };

        preg_match_all('#\[\[(.*?)\]\]|\[\]|\[(.*?)\]|\{([A-Za-z0-9])\}|[()\#]#u', $raw, $all, PREG_SET_ORDER | PREG_OFFSET_CAPTURE);
        $at = 0;
        foreach ($all as $m) {
            $idx = $m[0][1];
            $push(substr($raw, $at, $idx - $at));
            $tok = $m[0][0];
            $at = $idx + strlen($tok);
            $isRem = $reminderEnd !== -1;

            if (isset($m[1]) && $m[1][1] >= 0 && str_starts_with($tok, '[[')) {
                $push($m[1][0], ['bold' => true, 'underline' => true]);
            } elseif ($tok === '[]') {
                $push(' ');
            } elseif (isset($m[2]) && $m[2][1] >= 0) {
                $push($m[2][0], deckUniqueIsUnderlinedKeyword($m[2][0]) ? ['bold' => true, 'underline' => true] : ['bold' => true]);
            } elseif ($tok === '#') {
                if ($gold) {
                    $gold = false;
                } elseif ($allowCrossLineGold || strpos($raw, '#', $at) !== false) {
                    $gold = true;
                } else {
                    $push('#');
                }
            } elseif (isset($m[3]) && $m[3][1] >= 0) {
                $code = strtoupper($m[3][0]);
                $meta = [];
                if ($gold) $meta['gold'] = true;
                if ($isRem) $meta['reminder'] = true;
                if (array_key_exists($code, DECK_UNIQUE_ICONS)) {
                    $parts[] = ['icon', DECK_UNIQUE_ICONS[$code][0], DECK_UNIQUE_ICONS[$code][1], $meta];
                } elseif (array_key_exists($code, DECK_UNIQUE_CIRCLED)) {
                    $parts[] = ['number', DECK_UNIQUE_CIRCLED[$code], $meta];
                } else {
                    $push($m[3][0], ['bold' => true]);
                }
            } elseif ($tok === '(') {
                if (isset($reminderRanges[$idx])) {
                    $reminderEnd = $reminderRanges[$idx];
                    $italicDepth++;
                    $push('(');
                } else {
                    $push('(');
                    $italicDepth++;
                }
            } else {
                if ($reminderEnd === $idx) {
                    $push(')');
                    $italicDepth = max(0, $italicDepth - 1);
                    $reminderEnd = -1;
                } else {
                    $italicDepth = max(0, $italicDepth - 1);
                    $push(')');
                }
            }
        }
        $push(substr($raw, $at));
        if (!$allowCrossLineGold) $gold = false;

        $hasContent = false;
        foreach ($parts as $p) {
            if ($p[0] !== 'text' || trim($p[1]) !== '') {
                $hasContent = true;
                break;
            }
        }
        if ($hasContent) $lines[] = $parts;
    }
    return $lines;
}

/** Printed length: the renderer's measure for the text size (`printedLength`). */
function deckUniqueLength(array $lines): int {
    $n = 0;
    foreach ($lines as $line) foreach ($line as $p) $n += $p[0] === 'text' ? mb_strlen($p[1], 'UTF-8') : 1;
    return $n + max(0, count($lines) - 1);
}

function deckUniqueStep(int $length, int $base, array $steps): int {
    foreach ($steps as [$from, $px]) if ($length >= $from) $base = $px;
    return $base;
}

/** Base main text size (px on the 744 px card), matching `effectFontPx()` in `text.ts`. */
function deckUniqueMainFontPx(array $lines): int {
    $effective = deckUniqueLength($lines) + max(0, count($lines) - 3) * DECK_UNIQUE_EXTRA_LINE_CHARS;
    return deckUniqueStep($effective, 31, [[210, 28], [290, 26], [370, 24], [460, 21], [560, 19], [680, 17]]);
}

/** Base echo/support text size (px on the 744 px card), matching `supportFontPx()` in `text.ts`. */
function deckUniqueSupportFontPx(array $lines): int {
    $effective = deckUniqueLength($lines) + max(0, count($lines) - 2) * DECK_UNIQUE_EXTRA_SUPPORT_LINE_CHARS;
    return deckUniqueStep($effective, 25, [[120, 22], [180, 19], [250, 16], [330, 14]]);
}

function deckUniqueTitleFontPx(string $text): int {
    $len = mb_strlen($text, 'UTF-8');
    if ($len >= 34) return 26;
    if ($len >= 26) return 30;
    return 34;
}

function deckUniqueTypeFontPx(string $text): int {
    $len = mb_strlen($text, 'UTF-8');
    if ($len >= 42) return 21;
    if ($len >= 36) return 23;
    if ($len >= 31) return 25;
    return 28;
}

function deckUniqueFooterFontPx(string $text): int {
    $len = mb_strlen($text, 'UTF-8');
    if ($len >= 60) return 16;
    if ($len >= 50) return 18;
    return 20;
}

/** Advance width of $text in px (spaces included). */
function deckUniqueAdvance(string $font, float $px, string $text): float {
    static $cache = [];
    if ($text === '') return 0.0;
    $key = $font . '|' . round($px, 3) . '|' . $text;
    if (!isset($cache[$key])) {
        $with = imagettfbbox($px * 0.75, 0, $font, 'x' . $text . 'x');
        $base = imagettfbbox($px * 0.75, 0, $font, 'xx');
        $cache[$key] = (float)(($with[2] - $with[0]) - ($base[2] - $base[0]));
    }
    return $cache[$key];
}

function deckUniqueTextFont(array $style): string {
    $f = deckUniqueFonts();
    if (!empty($style['bold'])) return $f['bold'];
    if (!empty($style['italic'])) return $f['italic'];
    return $f['regular'];
}

function deckUniqueAtomWidth(array $atom, float $px, bool $trimmed = false): float {
    $f = deckUniqueFonts();
    if ($atom[0] === 'icon') {
        $meta = $atom[3] ?? [];
        $scale = (float)$atom[2] * (!empty($meta['reminder']) ? DECK_UNIQUE_REMINDER_SCALE : 1.0);
        return deckUniqueAdvance($f['icons'], $px * $scale, $atom[1]) + $px * 0.05;
    }
    if ($atom[0] === 'number') {
        $meta = $atom[2] ?? [];
        $scale = !empty($meta['reminder']) ? 0.905 : 1.04;
        return deckUniqueAdvance($f['icons'], $px * $scale, $atom[1]) + $px * 0.06;
    }
    $style = $atom[2];
    $fontPx = !empty($style['reminder']) ? $px * DECK_UNIQUE_REMINDER_SCALE : $px;
    $text = $trimmed ? rtrim($atom[1], ' ') : $atom[1];
    return deckUniqueAdvance(deckUniqueTextFont($style), $fontPx, $text);
}

/**
 * Lays out wrapped visual rows for $lines starting at $startY, dynamically narrowing any row whose
 * bottom crosses $qrClearY (exact equivalent of CSS right-float QR cutout in `styles.ts`/`layout-fit.ts`).
 * Returns ['rows' => [[y, indent, atoms], ...], 'height' => float].
 */
function deckUniqueLayoutBlock(
    array $lines,
    float $px,
    float $startY,
    float $wideW,
    float $narrowW,
    ?float $qrClearY,
    float $lineHFactor = 1.2,
    float $paraGapFactor = 0.22
): array {
    $lineH = $px * $lineHFactor;
    $paraGap = $px * $paraGapFactor;
    $y = $startY;
    $out = [];
    $lineCount = count($lines);

    foreach ($lines as $idx => $parts) {
        $isBullet = isset($parts[0]) && $parts[0][0] === 'text' && preg_match('#^\s*•#u', $parts[0][1]) === 1;
        $atoms = [];
        foreach ($parts as $p) {
            if ($p[0] !== 'text') {
                $atoms[] = $p;
                continue;
            }
            preg_match_all('#[^ ]* *| +#u', $p[1], $words);
            foreach ($words[0] as $word) {
                if ($word !== '') $atoms[] = ['text', $word, $p[2]];
            }
        }

        $rowAtoms = [];
        $rowIdx = 0;
        $used = 0.0;
        $indent = 0.0;
        foreach ($atoms as $atom) {
            $maxW = ($qrClearY !== null && ($y + $lineH) > $qrClearY) ? $narrowW : $wideW;
            $availW = $maxW - $indent;
            $prev = $rowAtoms ? $rowAtoms[count($rowAtoms) - 1] : null;
            $breakable = $prev !== null && $prev[0] === 'text' && str_ends_with($prev[1], ' ');
            if ($breakable && $used + deckUniqueAtomWidth($atom, $px, true) > $availW) {
                $out[] = ['y' => $y, 'indent' => $indent, 'atoms' => $rowAtoms];
                $y += $lineH;
                $rowIdx++;
                $indent = $isBullet ? $px * 0.72 : 0.0;
                $rowAtoms = [];
                $used = 0.0;
            }
            $rowAtoms[] = $atom;
            $used += deckUniqueAtomWidth($atom, $px);
        }
        if ($rowAtoms) {
            $out[] = ['y' => $y, 'indent' => $indent, 'atoms' => $rowAtoms];
            $y += $lineH;
        }
        if ($idx < $lineCount - 1) {
            $y += $paraGap;
        }
    }

    return ['rows' => $out, 'height' => max(0.0, $y - $startY)];
}

/**
 * Fits and vertically centres a text block inside [$boxTop, $boxBottom], mirroring `relayoutCardFace()`
 * in `shared/card-renderer/src/layout-fit.ts` (font-size shrink on overflow + convergent centering
 * around the fixed QR cutout for T3/T4).
 */
function deckUniqueFitAndDrawBox(
    $im,
    array $lines,
    float $x,
    float $boxTop,
    float $boxBottom,
    float $wideW,
    float $narrowW,
    ?float $qrClearY,
    int $basePx,
    int $minPx,
    float $lineHFactor = 1.2,
    float $paraGapFactor = 0.22
): void {
    if (!$lines) return;
    $boxH = max(1.0, $boxBottom - $boxTop);
    $minMargin = 4.5; // ~0.6% of 744px

    // 1. Find largest integer font size in [$minPx, $basePx] that fits within $boxH.
    $fits = function (int $px) use ($lines, $boxTop, $boxH, $minMargin, $wideW, $narrowW, $qrClearY, $lineHFactor, $paraGapFactor): bool {
        $laid = deckUniqueLayoutBlock($lines, $px, $boxTop, $wideW, $narrowW, $qrClearY, $lineHFactor, $paraGapFactor);
        return $laid['height'] <= $boxH - $minMargin;
    };

    $px = $basePx;
    if (!$fits($px)) {
        $lo = $minPx;
        $hi = $basePx - 1;
        $best = $minPx;
        while ($lo <= $hi) {
            $mid = ($lo + $hi) >> 1;
            if ($fits($mid)) {
                $best = $mid;
                $lo = $mid + 1;
            } else {
                $hi = $mid - 1;
            }
        }
        $px = $best;
    }

    // 2. Vertical centering (with iterative convergence when $qrClearY is active).
    $opticalBias = 1.1; // 0.15% of 744px
    if ($qrClearY === null) {
        $laid = deckUniqueLayoutBlock($lines, $px, $boxTop, $wideW, $narrowW, null, $lineHFactor, $paraGapFactor);
        $pad = max(0.0, ($boxH - $laid['height']) / 2.0 + $opticalBias);
        if ($pad + $laid['height'] > $boxH) $pad = max(0.0, $boxH - $laid['height']);
        $laid = deckUniqueLayoutBlock($lines, $px, $boxTop + $pad, $wideW, $narrowW, null, $lineHFactor, $paraGapFactor);
    } else {
        $laid0 = deckUniqueLayoutBlock($lines, $px, $boxTop, $wideW, $narrowW, $qrClearY, $lineHFactor, $paraGapFactor);
        $prevH = $laid0['height'];
        $pad = max(0.0, min($boxH - $prevH, ($boxH - $prevH) / 2.0 + $opticalBias));
        $laid = $laid0;
        for ($iter = 0; $iter < 5; $iter++) {
            $laid = deckUniqueLayoutBlock($lines, $px, $boxTop + $pad, $wideW, $narrowW, $qrClearY, $lineHFactor, $paraGapFactor);
            $nextH = $laid['height'];
            $target = max(0.0, min($boxH - $nextH, ($boxH - $nextH) / 2.0 + $opticalBias));
            if (abs($target - $pad) < 0.8) {
                $pad = $target;
                break;
            }
            if ($nextH > $boxH) {
                $pad = max(0.0, $pad / 2.0);
            } elseif (abs($nextH - $prevH) < 1.0) {
                $pad = $target;
            } else {
                $pad = ($pad + $target) / 2.0;
            }
            $prevH = $nextH;
        }
        $laid = deckUniqueLayoutBlock($lines, $px, $boxTop + $pad, $wideW, $narrowW, $qrClearY, $lineHFactor, $paraGapFactor);
        if ($pad + $laid['height'] > $boxH) {
            $pad = max(0.0, $boxH - $laid['height']);
            $laid = deckUniqueLayoutBlock($lines, $px, $boxTop + $pad, $wideW, $narrowW, $qrClearY, $lineHFactor, $paraGapFactor);
        }
    }

    // 3. Draw every laid-out row with exact fonts, colors, icons, and underlines.
    $f     = deckUniqueFonts();
    $white = imagecolorallocate($im, 255, 255, 255);
    $gold  = imagecolorallocate($im, 0xf9, 0xcf, 0x5e); // #f9cf5e (dark-box gold in styles.ts)
    $rem   = imagecolorallocatealpha($im, 255, 255, 255, 36); // rgba(255, 255, 255, 0.72)
    $capBox = imagettfbbox($px * 0.75, 0, $f['regular'], 'H');
    $capH   = (float)(-$capBox[7]);
    $lineH  = $px * $lineHFactor;
    // Vertically center cap height inside each line box (matches CSS line-height leading).
    $baselineOffset = ($lineH + $capH) / 2.0;

    foreach ($laid['rows'] as $row) {
        $baseline = $row['y'] + $baselineOffset;
        $cx = $x + $row['indent'];
        foreach ($row['atoms'] as $atom) {
            if ($atom[0] === 'text') {
                $style = $atom[2];
                $font = deckUniqueTextFont($style);
                $isRem = !empty($style['reminder']);
                $fontPx = $isRem ? $px * DECK_UNIQUE_REMINDER_SCALE : $px;
                $color = !empty($style['gold']) ? $gold : ($isRem ? $rem : $white);
                imagettftext($im, $fontPx * 0.75, 0, (int)round($cx), (int)round($baseline), $color, $font, $atom[1]);
                $w = deckUniqueAdvance($font, $fontPx, $atom[1]);
                if (!empty($style['underline'])) {
                    $uw = deckUniqueAdvance($font, $fontPx, rtrim($atom[1], ' '));
                    $ulY = (int)round($baseline + $fontPx * 0.12);
                    $ulH = max(1, (int)round($fontPx * 0.075));
                    imagefilledrectangle($im, (int)round($cx), $ulY, (int)round($cx + $uw), $ulY + $ulH - 1, $color);
                }
                $cx += $w;
            } elseif ($atom[0] === 'icon') {
                $meta = $atom[3] ?? [];
                $isRem = !empty($meta['reminder']);
                $scale = (float)$atom[2] * ($isRem ? DECK_UNIQUE_REMINDER_SCALE : 1.0);
                $size = $px * $scale;
                $color = !empty($meta['gold']) ? $gold : ($isRem ? $rem : $white);
                $cx += $px * 0.01;
                // vertical-align: -0.09em in styles.ts
                imagettftext($im, $size * 0.75, 0, (int)round($cx), (int)round($baseline + $px * 0.09), $color, $f['icons'], $atom[1]);
                $cx += deckUniqueAdvance($f['icons'], $size, $atom[1]) + $px * 0.04;
            } else {
                $meta = $atom[2] ?? [];
                $isRem = !empty($meta['reminder']);
                $scale = $isRem ? 0.905 : 1.04;
                $size = $px * $scale;
                $color = !empty($meta['gold']) ? $gold : ($isRem ? $rem : $white);
                $cx += $px * 0.03;
                imagettftext($im, $size * 0.75, 0, (int)round($cx), (int)round($baseline + $px * 0.09), $color, $f['icons'], $atom[1]);
                $cx += deckUniqueAdvance($f['icons'], $size, $atom[1]) + $px * 0.03;
            }
        }
    }
}

/** Cuts $text with ellipsis if wider than $maxW in px at $px font size. */
function deckUniqueEllipsis(string $font, float $px, string $text, float $maxW): string {
    if (deckUniqueAdvance($font, $px, $text) <= $maxW) return $text;
    while (mb_strlen($text, 'UTF-8') > 1 && deckUniqueAdvance($font, $px, $text . '…') > $maxW) {
        $text = rtrim(mb_substr($text, 0, -1, 'UTF-8'));
    }
    return $text . '…';
}

/** Text centred on ($cx, $cy). When $opticalInk is true (mana & biome numerals), centres the actual glyph ink bbox. */
function deckUniqueCentered($im, string $font, float $px, float $cx, float $cy, int $color, string $text, bool $shadow = false, string $anchor = 'center', bool $opticalInk = false): void {
    if ($opticalInk) {
        $box = imagettfbbox($px * 0.75, 0, $font, $text);
        $x = $anchor === 'center' ? $cx - ($box[0] + $box[2]) / 2.0 : $cx - $box[0];
        $baseline = $cy - ($box[7] + $box[1]) / 2.0;
    } else {
        $w = deckUniqueAdvance($font, $px, $text);
        $box = imagettfbbox($px * 0.75, 0, $font, 'H');
        $x = $anchor === 'center' ? $cx - $w / 2.0 : $cx;
        $baseline = $cy - $box[7] / 2.0;
    }
    if ($shadow) {
        $dark = imagecolorallocatealpha($im, 0, 0, 0, 108);
        foreach ([[0, 1], [-1, 2], [0, 2], [1, 2], [-2, 2], [2, 2], [0, 3]] as [$dx, $dy]) {
            imagettftext($im, $px * 0.75, 0, (int)round($x + $dx), (int)round($baseline + $dy), $dark, $font, $text);
        }
    }
    imagettftext($im, $px * 0.75, 0, (int)round($x), (int)round($baseline), $color, $font, $text);
}

/** zero; best = the only highest of 2+ non-zero; small = the only lowest when none is zero; else normal. */
function deckUniqueBiomeVariants(array $values): array {
    $nonZero = array_values(array_filter($values, function ($v) { return $v > 0; }));
    $max = max($values);
    $min = $nonZero ? min($nonZero) : null;
    $counts = array_count_values($values);
    $allNonZero = count($nonZero) === count($values);
    return array_map(function ($v) use ($max, $min, $counts, $nonZero, $allNonZero) {
        if ($v === 0) return 'ZERO';
        if ($v === $max && $counts[$max] === 1 && count($nonZero) >= 2) return 'BIG';
        if ($v === $min && $counts[$min] === 1 && $allNonZero) return 'SMALL';
        return 'MID';
    }, $values);
}

/** Pastes a PNG/WebP file resized to $w (height kept in ratio), centred on ($cx, $cy); white when $white. */
function deckUniquePaste($im, string $file, float $cx, float $cy, float $w, ?float $maxH = null, bool $white = false): void {
    if ($w <= 0 || !is_file($file) || (int)@filesize($file) <= 0) return;
    $src = str_ends_with($file, '.webp') ? @imagecreatefromwebp($file) : @imagecreatefrompng($file);
    if (!$src) return;
    $srcW = imagesx($src);
    $srcH = imagesy($src);
    if ($srcW <= 0 || $srcH <= 0) return;
    $h = $w * $srcH / $srcW;
    if ($maxH !== null && $maxH > 0 && $h > $maxH) { $w = $w * $maxH / $h; $h = $maxH; }
    $dstW = max(1, (int)round($w));
    $dstH = max(1, (int)round($h));
    if ($dstW === $srcW && $dstH === $srcH && !$white) {
        imagealphablending($im, true);
        imagecopy($im, $src, (int)round($cx - $dstW / 2), (int)round($cy - $dstH / 2), 0, 0, $dstW, $dstH);
        return;
    }
    $dst = imagecreatetruecolor($dstW, $dstH);
    imagealphablending($dst, false);
    imagesavealpha($dst, true);
    imagecopyresampled($dst, $src, 0, 0, 0, 0, $dstW, $dstH, $srcW, $srcH);
    if ($white) imagefilter($dst, IMG_FILTER_BRIGHTNESS, 255);
    imagealphablending($im, true);
    imagecopy($im, $dst, (int)round($cx - $dstW / 2), (int)round($cy - $dstH / 2), 0, 0, $dstW, $dstH);
}

/** Resolves a display stat string, stripping rare diff markers (`#`), matching `resolveDisplayStat()`. */
function deckUniqueResolveDisplayStat($displayVal, $directVal): string {
    if ($displayVal !== null && $displayVal !== '') {
        $stripped = trim(str_replace('#', '', (string)$displayVal));
        if ($stripped !== '') return $stripped;
    }
    if ($directVal !== null && $directVal !== '') return (string)$directVal;
    return '';
}

/** Normalizes collector number with locale suffix (`collectorNumberOf` in `frames.ts`). */
function deckUniqueCollectorNumber(array $card, string $ref, string $lang): string {
    $explicit = (string)($card['collectorNumberFormatedId'] ?? $card['collectorNumberFormatted'] ?? '');
    if ($explicit !== '') {
        $loc = strtoupper(substr(trim($lang), 0, 2));
        if (in_array($loc, ['EN', 'FR', 'ES', 'DE', 'IT'], true) && preg_match('#-(?:EN|FR|ES|DE|IT)$#i', $explicit)) {
            return (string)preg_replace('#-(?:EN|FR|ES|DE|IT)$#i', '-' . $loc, $explicit);
        }
        return $explicit;
    }
    $parts = explode('_', $ref);
    $collector = count($parts) >= 6 ? implode('-', array_slice($parts, 3)) : $ref;
    $code = (string)($card['set']['code'] ?? '');
    return $code !== '' ? $code . '-' . $collector : $collector;
}

/** Artist display string, joining multiple artists with ` - ` (`artistNameOf` in `frames.ts`). */
function deckUniqueArtistName(array $card): string {
    if (!empty($card['artists']) && is_array($card['artists'])) {
        $names = [];
        foreach ($card['artists'] as $a) {
            if (!is_array($a)) continue;
            $n = trim((string)($a['name'] ?? $a['nickName'] ?? ''));
            if ($n !== '') $names[] = $n;
        }
        if ($names) return implode(' - ', $names);
    }
    if (isset($card['artist'])) {
        if (is_string($card['artist'])) return trim($card['artist']);
        if (is_array($card['artist'])) return trim((string)($card['artist']['name'] ?? $card['artist']['nickName'] ?? ''));
    }
    return '';
}

/**
 * The unique's face: illustration ($art, any size, cover + Adobe RGB→sRGB fix when $artUrl is a CORE..EOLE
 * official CDN webp), calibrated biome badges, official PNG frame of its faction, title, type, costs, powers,
 * vertically centered & auto-fitted main and support text, QR code, set logo and footer.
 * Returns a 744×1039 GD image.
 */
function deckUniqueRender(array $card, $art, string $lang, ?string $artUrl = null) {
    $W = DECK_UNIQUE_W;
    $H = DECK_UNIQUE_H;
    $f = deckUniqueFonts();
    $assets = DECK_PREVIEW_DIR . '/assets/deck-image/';
    $ref = (string)$card['reference'];
    $faction = strtoupper((string)($card['faction']['code'] ?? explode('_', $ref)[3] ?? 'AX'));
    if (!in_array($faction, ['AX', 'BR', 'LY', 'MU', 'OR', 'YZ'], true)) $faction = 'AX';
    $frame = deckUniqueFrame($card, $lang);
    $box   = DECK_UNIQUE_BOXES[$frame];
    $pct   = function (float $p, int $of): float { return $p * $of / 100.0; };

    $im = imagecreatetruecolor($W, $H);
    imagealphablending($im, true);
    imagefilledrectangle($im, 0, 0, $W - 1, $H - 1, imagecolorallocate($im, 20, 20, 20));
    if ($art && imagesx($art) > 0 && imagesy($art) > 0) {
        $artW = imagesx($art);
        $artH = imagesy($art);
        $scale = max($W / $artW, $H / $artH);
        $sw = max(1, (int)round($W / $scale));
        $sh = max(1, (int)round($H / $scale));
        imagecopyresampled($im, $art, 0, 0, max(0, intdiv($artW - $sw, 2)), max(0, intdiv($artH - $sh, 2)), $W, $H, $sw, $sh);
        if (deckUniqueNeedsAdobeRgbCorrection($artUrl)) {
            deckUniqueApplyAdobeRgbCorrection($im);
        }
    }

    // Biome badges (UNDER official frame PNG so the frame edge masks their left border cleanly).
    $hasStats = isset($card['mainCost']) || isset($card['recallCost'])
        || isset($card['forestPower']) || isset($card['mountainPower']) || isset($card['oceanPower'])
        || isset($card['displayPowers']);
    $powerInt = function ($disp, $direct): int {
        if ($disp !== null && $disp !== '') {
            $clean = str_replace('#', '', (string)$disp);
            if (is_numeric($clean)) return max(0, (int)round((float)$clean));
        }
        return is_numeric($direct) ? max(0, (int)round((float)$direct)) : 0;
    };
    $powers = [
        'FOREST'   => [$powerInt($card['displayPowers']['forest'] ?? null, $card['forestPower'] ?? null), 23.3, 23.35],
        'MOUNTAIN' => [$powerInt($card['displayPowers']['mountain'] ?? null, $card['mountainPower'] ?? null), 30.0, 30.00],
        'OCEAN'    => [$powerInt($card['displayPowers']['ocean'] ?? null, $card['oceanPower'] ?? null), 36.8, 36.65],
    ];
    if ($hasStats) {
        $variants = deckUniqueBiomeVariants(array_column($powers, 0));
        $i = 0;
        $badgeW = $pct(25.5, $W) * DECK_UNIQUE_BIOME_PAD_RATIO;
        foreach ($powers as $biome => [$value, $badgeY]) {
            deckUniquePaste($im, $assets . 'biomes/ALT_COMPONENT_' . $biome . '_' . $variants[$i++] . '.png', $pct(14.75, $W), $pct($badgeY, $H), $badgeW);
        }
    }

    // Official calibrated 744×1039 PNG frame.
    deckUniquePaste($im, deckUniqueFramePath($faction, $frame), $W / 2, $H / 2, $W);

    $white = imagecolorallocate($im, 255, 255, 255);
    $ink   = imagecolorallocate($im, 0, 0, 0);

    // Title & Type line (matching cardNameY: 7.95%, cardTypeY: 12.1%, max-width: 61%).
    $name    = deckUniqueLocalized($card['name'] ?? '', $lang) ?: $ref;
    $titlePx = deckUniqueTitleFontPx($name);
    $nameFit = deckUniqueEllipsis($f['bold'], $titlePx, $name, $pct(61.0, $W));
    deckUniqueCentered($im, $f['bold'], $titlePx, $W / 2, $pct(7.95, $H), $white, $nameFit);

    $type = deckUniqueLocalized($card['cardType']['name'] ?? '', $lang);
    $subs = implode(', ', array_filter(array_map(function ($s) use ($lang) { return deckUniqueLocalized($s['name'] ?? '', $lang); }, $card['cardSubTypes'] ?? []), 'strlen'));
    $typeLine = $subs !== '' ? ($type !== '' ? $type . ' - ' . $subs : $subs) : $type;
    if ($typeLine !== '') {
        $typePx = deckUniqueTypeFontPx($typeLine);
        $typeFit = deckUniqueEllipsis($f['regular'], $typePx, $typeLine, $pct(61.0, $W));
        deckUniqueCentered($im, $f['regular'], $typePx, $W / 2, $pct(12.1, $H), $ink, $typeFit);
    }

    // Costs & Biome numbers (optically centred on the official frame's orb/bar visual centres).
    if ($hasStats) {
        $mainCost = deckUniqueResolveDisplayStat($card['displayCosts']['main'] ?? null, $card['mainCost'] ?? null);
        if ($mainCost !== '') {
            $mcPx = strlen($mainCost) >= 2 ? 49 : 58;
            deckUniqueCentered($im, $f['bold'], $mcPx, $pct(10.08, $W), $pct(7.80, $H), $white, $mainCost, true, 'center', true);
        }
        $recallCost = deckUniqueResolveDisplayStat($card['displayCosts']['recall'] ?? null, $card['recallCost'] ?? null);
        if ($recallCost !== '') {
            $rcPx = strlen($recallCost) >= 2 ? 40 : 48;
            deckUniqueCentered($im, $f['bold'], $rcPx, $pct(17.45, $W), $pct(11.65, $H), $white, $recallCost, true, 'center', true);
        }
        foreach ($powers as [$value, , $textY]) {
            $valStr = (string)$value;
            $twoDigit = strlen($valStr) >= 2;
            $bpPx = $twoDigit ? 38 : 46;
            $bpX  = $twoDigit ? 12.85 : 12.45;
            deckUniqueCentered($im, $f['regular'], $bpPx, $pct($bpX, $W), $pct($textY, $H), $white, $valStr, true, 'center', true);
        }
    }

    // Main text & Echo text (calibrated boxes, vertical centering, QR float cutout, dynamic shrink).
    $main = deckUniqueLines(deckUniqueLocalized($card['mainEffect'] ?? '', $lang));
    $echo = deckUniqueLines(deckUniqueEcho($card, $lang));
    $hasEchoBox = $box['hasEcho'];
    if (!$hasEchoBox && $echo) {
        $main = array_merge($main, $echo);
    }
    if ($main) {
        $mainTop = $pct($box['top'], $H) + ($hasEchoBox ? $pct(0.45, $W) : 0.0);
        $mainBot = $pct($box['bottom'], $H) - ($hasEchoBox ? $pct(0.25, $W) : 0.0);
        $qrClearY = $hasEchoBox ? null : $pct(DECK_UNIQUE_QR_CLEAR_TOP, $H);
        deckUniqueFitAndDrawBox(
            $im,
            $main,
            $pct(8.0, $W),
            $mainTop,
            $mainBot,
            $pct(85.0, $W),
            $pct(64.0, $W),
            $qrClearY,
            deckUniqueMainFontPx($main),
            13,
            1.2,
            0.22
        );
    }
    if ($hasEchoBox && $echo) {
        deckUniqueFitAndDrawBox(
            $im,
            $echo,
            $pct(8.0, $W),
            $pct(DECK_UNIQUE_ECHO_TOP, $H) + $pct(0.45, $W),
            $pct(DECK_UNIQUE_ECHO_BOTTOM, $H) - $pct(0.25, $W),
            $pct(63.8, $W),
            $pct(63.8, $W),
            null,
            deckUniqueSupportFontPx($echo),
            10,
            1.18,
            0.18
        );
    }

    // QR code of the reference (17.0% width at 84.6%, 86.5%, centered Altered Swirl on white pad).
    $qr = qrMatrix($ref);
    if ($qr) {
        $size = $pct(17.0, $W);
        $n = count($qr);
        $cx = $pct(84.6, $W);
        $cy = $pct(86.5, $H);
        $x0 = $cx - $size / 2;
        $y0 = $cy - $size / 2;
        imagefilledrectangle($im, (int)round($x0), (int)round($y0), (int)round($x0 + $size) - 1, (int)round($y0 + $size) - 1, $white);
        foreach ($qr as $r => $row) {
            foreach ($row as $c => $dark) {
                if (!$dark) continue;
                imagefilledrectangle(
                    $im,
                    (int)round($x0 + $c * $size / $n),
                    (int)round($y0 + $r * $size / $n),
                    (int)round($x0 + ($c + 1) * $size / $n) - 1,
                    (int)round($y0 + ($r + 1) * $size / $n) - 1,
                    $ink
                );
            }
        }
        $pad = $size * 0.22 * 1.24;
        imagefilledrectangle($im, (int)round($cx - $pad / 2), (int)round($cy - $pad / 2), (int)round($cx + $pad / 2), (int)round($cy + $pad / 2), $white);
        deckUniquePaste($im, $assets . 'logos/Altered-Swirl.png', $cx, $cy, $size * 0.22, $size * 0.22);
    }

    // Set logo (left: 7.3%, top: 95.15%, max 5.8% × 3.3%, white) and single centered footer line.
    $set = strtoupper((string)($card['set']['reference'] ?? explode('_', $ref)[1] ?? ''));
    $setLogo = preg_match('/^[A-Z0-9_-]{1,16}$/', $set) === 1 ? $assets . 'logos/' . $set . '.png' : '';
    $logo = ($setLogo !== '' && is_file($setLogo) && (int)@filesize($setLogo) > 0)
        ? $setLogo
        : $assets . 'logos/Altered-Swirl.png';
    deckUniquePaste($im, $logo, $pct(7.3, $W), $pct(95.15, $H), $pct(5.8, $W), $pct(3.3, $H), true);

    $collector = deckUniqueCollectorNumber($card, $ref, $lang);
    $artist    = deckUniqueArtistName($card);
    $credit    = 'Altered Fan Content';
    $plainFoot = $artist !== '' ? $collector . ' -  X ' . $artist . ' - ' . $credit : $collector . ' - ' . $credit;
    $footPx    = deckUniqueFooterFontPx($plainFoot);
    $footColor = imagecolorallocatealpha($im, 255, 255, 255, 10); // rgba(255, 255, 255, 0.92)

    $before = $artist !== '' ? $collector . ' -  ' : $collector . ' - ';
    $after  = $artist !== '' ? ' ' . $artist . ' - ' . $credit : $credit;
    $wb = deckUniqueAdvance($f['regular'], $footPx, $before);
    $wp = $artist !== '' ? deckUniqueAdvance($f['icons'], $footPx, DECK_UNIQUE_PEN_GLYPH) : 0.0;
    $wa = deckUniqueAdvance($f['regular'], $footPx, $after);
    $fx = $pct(52.0, $W) - ($wb + $wp + $wa) / 2.0;
    $fy = $pct(95.25, $H);
    deckUniqueCentered($im, $f['regular'], $footPx, $fx, $fy, $footColor, $before, false, 'left');
    if ($artist !== '') {
        deckUniqueCentered($im, $f['icons'], $footPx, $fx + $wb, $fy, $footColor, DECK_UNIQUE_PEN_GLYPH, false, 'left');
    }
    deckUniqueCentered($im, $f['regular'], $footPx, $fx + $wb + $wp, $fy, $footColor, $after, false, 'left');

    return $im;
}
