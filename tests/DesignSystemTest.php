<?php
// Design system checks (design-system/README.md): breakpoints, icons, hard-coded colours, docs.
if (!defined('BASE_URL')) define('BASE_URL', '');
require_once __DIR__ . '/../design-system/php/ui.php';

$root = dirname(__DIR__);
$ds   = $root . '/design-system';

// ---- Breakpoints: the SCSS and TS copies (and the unified frontend copy) agree ----
$scss = (string)file_get_contents($ds . '/tokens/breakpoints.scss');
$ts   = (string)file_get_contents($ds . '/tokens/breakpoints.ts');
preg_match('/\$medium:\s*(\d+)px/', $scss, $sm);
preg_match('/\$expanded:\s*(\d+)px/', $scss, $se);
preg_match('/medium:\s*(\d+)/', $ts, $tm);
preg_match('/expanded:\s*(\d+)/', $ts, $te);
assertSame('768', $sm[1] ?? null, 'breakpoints.scss: medium is 768px');
assertSame('1200', $se[1] ?? null, 'breakpoints.scss: expanded is 1200px');
assertSame([$sm[1] ?? null, $se[1] ?? null], [$tm[1] ?? null, $te[1] ?? null], 'breakpoints.ts matches breakpoints.scss');
foreach (array_merge(glob($root . '/frontend/src/app/core/breakpoints.ts') ?: [], glob($root . '/features/card-referential/app/src/app/core/breakpoints.ts') ?: []) as $copy) {
    $c = (string)file_get_contents($copy);
    if (strpos($c, "design-system/tokens/breakpoints'") !== false) { assertSame(true, true, substr($copy, strlen($root) + 1) . ' imports the design system breakpoints'); continue; }
    preg_match('/medium:\s*(\d+)/', $c, $cm);
    preg_match('/expanded:\s*(\d+)/', $c, $ce);
    assertSame([$tm[1] ?? null, $te[1] ?? null], [$cm[1] ?? null, $ce[1] ?? null], substr($copy, strlen($root) + 1) . ' matches the design system breakpoints');
}

// ---- Stylesheets loaded by the shell exist ----
foreach (array_unique(array_merge(dsDocumentStylesheets(), ['js/ac.js', 'icons/sprite.svg'])) as $rel) {
    assertSame(true, is_file($ds . '/' . $rel), "design-system/{$rel} exists");
}

// ---- Icons ----
$svg = ac_icon('house');
assertSame(true, strpos($svg, '<svg class="ac-icon"') === 0 && strpos($svg, 'aria-hidden="true"') !== false, 'ac_icon() renders a decorative inline SVG');
assertSame(true, strpos(ac_icon('trash-2', '', 'Delete'), 'aria-label="Delete"') !== false, 'ac_icon() with a label is announced');
$fromFa = ac_icon('fa-solid fa-house me-1');
assertSame(true, strpos($fromFa, 'class="ac-icon me-1"') !== false && strpos($fromFa, dsIcons()['house']) !== false, 'ac_icon() maps a Font Awesome class list and keeps the other classes');
assertSame(true, strpos(ac_icon('fa-solid fa-xmark'), dsIcons()['x']) !== false, 'ac_icon() maps renamed Font Awesome icons (xmark → x)');
assertSame(true, strpos(ac_icon('fa-solid fa-spinner fa-spin'), 'ac-icon--spin') !== false, 'ac_icon() maps fa-spin');
assertSame(true, strpos(ac_icon('brand-github'), 'fill="currentColor"') !== false, 'ac_icon() renders brand logos filled');
assertSame('', ac_icon('no-such-icon'), 'ac_icon() renders nothing for an unknown name');
assertSame('<i class="fak fa-collection" aria-hidden="true"></i>', ac_icon('fak fa-collection'), 'ac_icon() leaves Altered glyphs to the glyph font');
assertSame(true, strpos(ac_icon('"><script>'), '<script>') === false, 'ac_icon() never echoes its input');

foreach (dsFaMap() as $fa => $target) {
    if (!isset(dsIcons()[$target])) assertSame(true, false, "fa-map.json: {$fa} → {$target} is an icon");
}

// Every Font Awesome name used in the repo is drawn by fa-shim.css (else the icon disappears).
$shim = (string)file_get_contents($ds . '/icons/fa-shim.css');
$modifiers = '/^(solid|regular|brands|kit|spin|pulse|fw|xs|sm|lg|[0-9]+x|beat|fade|flip|shake|bounce|inverse|border|pull-left|pull-right|stack|stack-1x|stack-2x|ul|li)$/';
$missing = [];
$walkFiltered = static function (string $dir, array $skipDirs): RecursiveIteratorIterator {
    $inner = new RecursiveDirectoryIterator($dir, FilesystemIterator::SKIP_DOTS);
    $filter = new RecursiveCallbackFilterIterator($inner, static function (SplFileInfo $current) use ($skipDirs): bool {
        if ($current->isDir() && in_array($current->getFilename(), $skipDirs, true)) {
            return false;
        }
        return true;
    });
    return new RecursiveIteratorIterator($filter);
};

$it = $walkFiltered($root, ['node_modules', 'dist', '.angular', 'tinymce', 'uploads', 'vendor', '.git']);
foreach ($it as $file) {
    $path = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
    if (preg_match('#(^|/)(node_modules|dist|\.angular|tinymce|uploads|vendor|\.git|tests)(/|$)#', $path) || strpos($path, 'design-system/icons') === 0) continue;
    if (preg_match('/\.(spec|test)\.(ts|js|mjs)$/', $path)) continue;
    if (!preg_match('/\.(php|js|json|sql|html|ts)$/', $path)) continue;
    $text = (string)file_get_contents($file->getPathname());
    if (!preg_match_all('/\b(?:fa-solid|fa-regular|fa-brands|fas|far|fab)\b((?:\s+[\w-]+)+)|((?:[\w-]+\s+)+)(?:fa-solid|fa-regular)\b/', $text, $m, PREG_SET_ORDER)) continue;
    foreach ($m as $match) {
        $list = trim(($match[1] ?? '') !== '' ? $match[1] : ($match[2] ?? ''));
        foreach (preg_split('/\s+/', $list) as $cls) {
            if (strpos($cls, 'fa-') !== 0) continue;
            $name = substr($cls, 3);
            if ($name === '' || preg_match($modifiers, $name)) continue;
            if (strpos($shim, '.fa-' . $name . ':is(') === false) $missing[$name][] = $path;
        }
    }
}
$report = [];
foreach ($missing as $name => $paths) $report[] = $name . ' (' . implode(', ', array_unique($paths)) . ')';
assertSame([], $report, 'every Font Awesome name used in the repo is in icons/fa-shim.css (add it to fa-map.json and run icons/build.mjs)');

// Every literal ac_icon('...') name in non-test PHP files resolves in dsIcons() (WPC-029).
$allIcons = dsIcons();
$missingAcIcons = [];
$itAc = $walkFiltered($root, ['node_modules', 'dist', '.angular', 'tinymce', 'uploads', 'vendor', '.git', 'tests']);
foreach ($itAc as $file) {
    if (!$file->isFile() || $file->getExtension() !== 'php') continue;
    $path = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
    if (preg_match('#(^|/)tests(/|$)#', $path)) continue;
    $text = (string)file_get_contents($file->getPathname());
    if (!preg_match_all("/\bac_icon\(\s*(['\"])([^'\"\$\\\\]+)\\1/", $text, $am, PREG_SET_ORDER)) continue;
    foreach ($am as $match) {
        $rawName = trim($match[2]);
        if ($rawName === '' || strpos($rawName, 'fak ') === 0 || strpos($rawName, 'fa-') !== false) continue;
        if (!isset($allIcons[$rawName])) {
            $missingAcIcons[$rawName][] = $path;
        }
    }
}
$acReport = [];
foreach ($missingAcIcons as $name => $paths) $acReport[] = $name . ' (' . implode(', ', array_unique($paths)) . ')';
assertSame([], $acReport, 'every literal ac_icon() name in non-test PHP resolves in dsIcons()');

// ---- No hard-coded colour outside the tokens ----
$colour = '/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/';
$cssFiles = array_merge(
    [$root . '/css/style.css'],
    glob($ds . '/css/*.css') ?: [],
    glob($ds . '/css/components/*.css') ?: [],
    glob($ds . '/css/bridges/*.css') ?: []
);
foreach ([$root . '/features', $root . '/frontend'] as $moduleRoot) {
    if (!is_dir($moduleRoot)) continue;
    $moduleStyles = $walkFiltered($moduleRoot, ['node_modules', 'dist', '.angular']);
    foreach ($moduleStyles as $file) {
        $path = str_replace('\\', '/', $file->getPathname());
        if (preg_match('/\.(css|scss)$/', $path)) $cssFiles[] = $path;
    }
}
$found = [];
foreach ($cssFiles as $f) {
    $lines = file($f) ?: [];
    foreach ($lines as $n => $line) {
        $code = preg_replace('#/\*.*?\*/#', '', $line);           // same-line comments
        $code = preg_replace('/url\((["\']?)data:[^)]*\)/', '', $code); // data URIs (SVG masks)
        if (preg_match($colour, $code)) $found[] = substr($f, strlen($root) + 1) . ':' . ($n + 1);
    }
}
assertSame([], $found, 'no hex / rgb() / hsl() colour in page, theme, feature or component CSS (use --ac-* tokens)');

// ---- Font sizes come from the tokens (--ac-font-size-*, --ac-font-*) ----
// Checked in the design system and in the unified Angular frontend. A size off the scale stays local to the screen
// that needs it and is listed here; anything else uses a token.
$fontSize = '/(?:font-size\s*:|\bfont\s*:[^;]*?)\s*[0-9.]+(?:px|rem)\b/';
$offScale = [
    'frontend/src/app/features/deck/deck-page/deck.page.scss' => ['24px'],
    'frontend/src/app/features/deck/hand-stats/hand-stats.scss' => ['32px', '24px'],
    'frontend/src/app/features/deck/test-hand/test-hand.scss' => ['22px'],
    'frontend/src/app/features/decks/decks-page/decks.page.scss' => ['30px'],
    'frontend/src/app/features/shared/alt-art-slots/alt-art-slots.scss' => ['10px'],
    'frontend/src/app/ui/metier/cost-chart/cost-chart.scss' => ['10px', '10px'],
    'frontend/src/app/ui/metier/deck-summary/deck-summary.scss' => ['19px'],
];
$sizeFiles = array_merge(glob($ds . '/css/*.css') ?: [], glob($ds . '/css/components/*.css') ?: [], glob($ds . '/css/bridges/*.css') ?: []);
$frontendSrc = $root . '/frontend/src';
foreach ([$frontendSrc, $root . '/features/card-referential/app/src'] as $styleSrc) {
    if (!is_dir($styleSrc)) continue;
    foreach ($walkFiltered($styleSrc, ['node_modules', 'dist', '.angular', 'tests']) as $file) {
        if (preg_match('/\.(css|scss)$/', $file->getFilename())) $sizeFiles[] = str_replace('\\', '/', $file->getPathname());
    }
}
$found = [];
foreach ($sizeFiles as $f) {
    $rel = substr($f, strlen($root) + 1);
    $allowed = $offScale[$rel] ?? [];
    foreach (file($f) ?: [] as $n => $line) {
        $code = preg_replace('#/\*.*?\*/#', '', $line);
        if (!preg_match($fontSize, $code, $m)) continue;
        preg_match('/[0-9.]+(?:px|rem)/', $m[0], $v);
        $i = array_search($v[0], $allowed, true);
        if ($i !== false) { unset($allowed[$i]); continue; }
        $found[] = $rel . ':' . ($n + 1) . ' ' . $v[0];
    }
}
assertSame([], $found, 'no raw font size in the design system, frontend, or card-referential CSS (use --ac-font-size-* or --ac-font-*)');

// ---- Components are documented ----
foreach (dsComponentFiles() as $rel) {
    $doc = $ds . '/docs/components/' . basename($rel, '.css') . '.md';
    assertSame(true, is_file($doc), 'design-system/docs/components/' . basename($doc) . ' documents ' . $rel);
}

// ---- Every component class is documented and shown on the reference page ----
// Docs: every class of css/components (block, element, modifier). Reference page: design-system.page.html (+ ts) or drawn by js/ac.js.
$docs = '';
foreach (glob($ds . '/docs/components/*.md') ?: [] as $f) $docs .= (string)file_get_contents($f);
$reference = (string)file_get_contents($root . '/frontend/src/app/features/design-system/design-system-page/design-system.page.html')
    . (string)file_get_contents($root . '/frontend/src/app/features/design-system/design-system-page/design-system.page.ts')
    . (string)file_get_contents($ds . '/js/ac.js');
$classes = [];
foreach (dsComponentFiles() as $rel) {
    $css = preg_replace('#/\*.*?\*/#s', '', (string)file_get_contents($ds . '/' . $rel));
    preg_match_all('/\.(ac-[a-z0-9]+(?:-[a-z0-9]+)*(?:__[a-z0-9-]+)?(?:--[a-z0-9-]+)?)/', $css, $m);
    foreach ($m[1] as $class) $classes[$class] = $rel;
}
$mentions = function (string $text, string $class): bool {
    return (bool)preg_match('/(?<![\w-])' . preg_quote($class, '/') . '(?![\w-])/', $text);
};
$undocumented = $unshown = [];
foreach ($classes as $class => $rel) {
    if (!$mentions($docs, $class)) $undocumented[] = "{$class} ({$rel})";
    if (!$mentions($reference, $class)) $unshown[] = "{$class} ({$rel})";
}
assertSame([], $undocumented, 'every ac-* class of css/components is in docs/components/*.md');
assertSame([], $unshown, 'every ac-* class of css/components is on design-system.page (or drawn by js/ac.js)');

// ---- Hover only where the pointer can hover (touch screens keep :hover after a tap) ----
/** Selectors with :hover outside `@media (hover: hover)`, as "file:line". Handles nesting (SCSS). */
function dsStrayHovers(string $path, string $root): array {
    $text = (string)file_get_contents($path);
    $text = preg_replace_callback('#/\*.*?\*/#s', function ($m) { return preg_replace('/[^\n]/', ' ', $m[0]); }, $text);
    $text = preg_replace('#//[^\n]*#', '', $text);
    $stack = [];
    $prelude = '';
    $line = 1;
    $preludeLine = 1;
    $stray = [];
    $len = strlen($text);
    for ($i = 0; $i < $len; $i++) {
        $c = $text[$i];
        if ($c === "\n") $line++;
        if ($c === '{') {
            $sel = trim($prelude);
            $inHoverMedia = false;
            foreach ($stack as $outer) {
                if (preg_match('/^@media\b.*\(\s*hover\s*:\s*hover\s*\)/', $outer)) $inHoverMedia = true;
            }
            if ($sel !== '' && $sel[0] !== '@' && strpos($sel, ':hover') !== false && !$inHoverMedia) {
                $stray[] = substr($path, strlen($root) + 1) . ':' . $preludeLine;
            }
            $stack[] = $sel;
            $prelude = '';
        } elseif ($c === '}') {
            array_pop($stack);
            $prelude = '';
        } elseif ($c === ';') {
            $prelude = '';
        } else {
            if (trim($prelude) === '' && !ctype_space($c)) $preludeLine = $line;
            $prelude .= $c;
        }
    }
    return $stray;
}
$hoverFiles = array_merge([$root . '/css/style.css'], glob($ds . '/css/*.css') ?: [], glob($ds . '/css/components/*.css') ?: []);
foreach ([$frontendSrc, $root . '/features'] as $styleRoot) {
    if (!is_dir($styleRoot)) continue;
    foreach ($walkFiltered($styleRoot, ['node_modules', 'dist', '.angular', 'tests']) as $file) {
        if (preg_match('/\.(css|scss)$/', $file->getFilename())) $hoverFiles[] = str_replace('\\', '/', $file->getPathname());
    }
}
$stray = [];
foreach ($hoverFiles as $f) $stray = array_merge($stray, dsStrayHovers($f, $root));
assertSame([], $stray, ':hover styles of the design system, css/style.css, features and frontend sit in @media (hover: hover)');

// ---- [data-theme] and [data-density] live only in tokens.css ----
$themeRuleFiles = array_merge([$root . '/css/style.css'], glob($ds . '/css/*.css') ?: [], glob($ds . '/css/components/*.css') ?: [], glob($ds . '/css/bridges/*.css') ?: []);
foreach ([$frontendSrc, $root . '/features'] as $styleRoot) {
    if (!is_dir($styleRoot)) continue;
    foreach ($walkFiltered($styleRoot, ['node_modules', 'dist', '.angular', 'tests']) as $file) {
        if (preg_match('/\.(css|scss)$/', $file->getFilename())) $themeRuleFiles[] = str_replace('\\', '/', $file->getPathname());
    }
}
$strayThemeRules = [];
foreach ($themeRuleFiles as $f) {
    $rel = str_replace('\\', '/', substr($f, strlen($root) + 1));
    $clean = preg_replace('#/\*.*?\*/#s', '', (string)file_get_contents($f));
    $clean = preg_replace('#//[^\n]*#', '', (string)$clean);
    foreach (preg_split('/\r?\n/', (string)$clean) ?: [] as $ln => $line) {
        if (preg_match('/\[data-(?:theme|density)\b/', $line)) {
            $strayThemeRules[] = $rel . ':' . ($ln + 1);
        }
    }
}
assertSame([], $strayThemeRules, 'no [data-theme] or [data-density] selector outside design-system/tokens/tokens.css');

// ---- The look has no admin setting: nothing reads a colour, background, font or layout setting ----
$lookKeys = '/getSetting\(\s*[\'"](theme_color|bg_color|bg_image|bg_image_mode|footer_bg_image|footer_bg_mode|footer_deco_[a-z_]+|font_[a-z_]+|active_theme|navbar_width|sidebar_side|sidebar_btn_position)[\'"]/';
$reads = [];
$it = $walkFiltered($root, ['node_modules', 'dist', '.angular', 'tinymce', 'uploads', 'vendor', '.git']);
foreach ($it as $file) {
    $path = str_replace('\\', '/', $file->getPathname());
    if (substr($path, -4) !== '.php' || preg_match('#/(node_modules|dist|\.angular|\.claude|tests)/#', $path)) continue;
    foreach (file($path) ?: [] as $n => $line) {
        if (preg_match($lookKeys, $line)) $reads[] = substr($path, strlen($root) + 1) . ':' . ($n + 1);
    }
}
assertSame([], $reads, 'no look setting is read (theme and look come from the design system only)');
assertSame('#1868d0', dsToken('--ac-color-primary'), "dsToken() reads tokens.css (:root)");
assertSame(true, dsToken('--ac-color-primary', 'dark') !== null && dsToken('--ac-color-primary', 'dark') !== dsToken('--ac-color-primary'), "dsToken() reads the dark theme block");
assertSame('#1050aa', dsToken('--ac-header-border'), "dsToken() resolves a var() value (light header border = primary-strong)");
assertSame(dsToken('--ac-color-primary-strong', 'dark'), dsToken('--ac-color-link', 'dark'), "dsToken() resolves a var() value in the dark theme");

// ---- Masked e-mail address (tooltip.css) ----
assertSame('c•••@gmail.com', dsMaskEmail('camille.durand@gmail.com'), 'dsMaskEmail keeps the first character and the domain');
assertSame('é•••@exemple.fr', dsMaskEmail('élodie@exemple.fr'), 'dsMaskEmail keeps a multibyte first character whole');
foreach (['', 'camille', '@gmail.com', 'camille@'] as $notAnAddress) {
    assertSame('•••', dsMaskEmail($notAnAddress), 'dsMaskEmail hides ' . var_export($notAnAddress, true) . ' entirely');
}
$masked = ac_masked_email('a<b>@x.fr', 'ac-tooltip--below');
assertSame(true, strpos($masked, 'a•••@x.fr<span class="ac-tooltip ac-tooltip--below" role="tooltip"') !== false, 'ac_masked_email shows the masked address, the full one in the tooltip');
assertSame(true, strpos($masked, 'a&lt;b&gt;@x.fr') !== false && strpos($masked, '<b>') === false, 'ac_masked_email escapes the address');

// ---- The newsletter field is never filled with the account's address ----
$nl = (string)file_get_contents($root . '/frontend/src/app/features/home/home-page/home.page.html');
assertSame(0, preg_match('/type="email"[^>]*account/i', $nl), 'the homepage newsletter field never prefills the account email');

// Sync check: design-system/icons/inline-icons.json stays in lockstep with frontend/src/app/ui/icon/icon-data.generated.ts
$inlineJson = json_decode((string)file_get_contents($root . '/design-system/icons/inline-icons.json'), true);
assertSame(true, is_array($inlineJson) && !empty($inlineJson['icons']), 'inline-icons.json contains icons map');
$generatedTs = (string)file_get_contents($root . '/frontend/src/app/ui/icon/icon-data.generated.ts');
assertSame(true, $generatedTs !== '', 'icon-data.generated.ts exists and is non-empty');
foreach (array_keys($inlineJson['icons']) as $iconName) {
    $needle = preg_match('/^[A-Za-z_$][A-Za-z0-9_$]*$/', $iconName) ? ($iconName . ':') : ("'" . $iconName . "':");
    assertSame(true, strpos($generatedTs, $needle) !== false, 'icon-data.generated.ts exports inline icon ' . $iconName);
}

// Every literal <ac-icon name="..."> in Angular templates resolves in inline-icons.json or sprite.svg.
$spriteSrc = (string)file_get_contents($ds . '/icons/sprite.svg');
$knownNgIcons = array_fill_keys(array_keys($inlineJson['icons']), true);
if (preg_match_all('/<symbol\s[^>]*\bid="([^"]+)"/', $spriteSrc, $symMatches)) {
    foreach ($symMatches[1] as $symId) {
        $knownNgIcons[$symId] = true;
    }
}
$missingNgIcons = [];
foreach ([$frontendSrc, $root . '/features/card-referential/app/src'] as $tplRoot) {
    if (!is_dir($tplRoot)) continue;
    foreach ($walkFiltered($tplRoot, ['node_modules', 'dist', '.angular', 'tests']) as $file) {
        if (!$file->isFile() || $file->getExtension() !== 'html') continue;
        $rel = str_replace('\\', '/', substr($file->getPathname(), strlen($root) + 1));
        $html = (string)file_get_contents($file->getPathname());
        if (!preg_match_all('/<ac-icon\b[^>]*\bname="([^"{}$]+)"/', $html, $im)) continue;
        foreach ($im[1] as $rawIcon) {
            $iconName = trim($rawIcon);
            if ($iconName === '' || preg_match('/(?:^|\s)(?:fak|fa-kit)(?:\s|$)/i', $iconName)) continue;
            if (!isset($knownNgIcons[$iconName])) {
                $missingNgIcons[$iconName][] = $rel;
            }
        }
    }
}
$ngIconReport = [];
foreach ($missingNgIcons as $name => $paths) $ngIconReport[] = $name . ' (' . implode(', ', array_unique($paths)) . ')';
assertSame([], $ngIconReport, 'every literal <ac-icon name="..."> resolves in inline-icons.json or sprite.svg');
