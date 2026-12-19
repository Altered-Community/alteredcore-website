<?php
/**
 * Cross-stack Feature System Contract Test Suite.
 *
 * Parameterized over every Feature Module in `includes/features-manifest.json`:
 * 1. PHP Disable Matrix: disabling any feature blocks routes (404 + noindex even for admins),
 *    prunes nav/sidebar/userMenu/footer/banner/announcement/shortcodes/HTML anchors,
 *    blocks Feature Endpoints & exclusively-owned Upstream Services, neutralizes feature flags,
 *    and hides active admin sections while preserving ACL visibility.
 * 2. Cross-Stack Parity: manifest matches `.htaccess`, `app.routes.ts`, and `includes/api.php`.
 */

require_once __DIR__ . '/../includes/FeaturePolicy.php';
require_once __DIR__ . '/../includes/features.php';
require_once __DIR__ . '/../includes/api.php';
require_once __DIR__ . '/../includes/spa-shell.php';
require_once __DIR__ . '/../includes/shortcodes.php';

if (!defined('BASE_URL')) {
    define('BASE_URL', '');
}
if (!defined('CDN_URL')) {
    define('CDN_URL', 'https://cdn.example.test');
}
if (!defined('COLLECTION_MODE')) {
    define('COLLECTION_MODE', true);
}
if (!defined('OWNERSHIP_API_URL')) {
    define('OWNERSHIP_API_URL', 'https://ownership.example.test');
}

$defs     = FeaturePolicy::definitions();
$apiTable = featureApiRoutes();

assertTrue(count($defs) >= 10, 'manifest declares at least 10 feature modules');

// Precompute proxy service ownership counts to identify exclusively-owned Upstream Services.
$proxyOwners = [];
foreach ($defs as $fid => $fdef) {
    foreach ((array)($fdef['proxy_services'] ?? []) as $svc) {
        $proxyOwners[(string)$svc][] = $fid;
    }
}

$allActivePolicy = FeaturePolicy::fromSnapshot([], [], false, '');
$allActiveHooks  = $allActivePolicy->spaHooks();

// 1. Parameterized PHP Disable Matrix across EVERY feature in the manifest.
foreach ($defs as $featureId => $def) {
    $disabledAdmin = FeaturePolicy::fromSnapshot([$featureId], [], true, '');

    assertSame(false, $disabledAdmin->isFeatureActive($featureId), "[{$featureId}] feature marked inactive");
    assertTrue(in_array($featureId, $disabledAdmin->disabledFeatureIds(), true), "[{$featureId}] appears in disabledFeatureIds");

    // Collect every canonical page + alias belonging to this feature.
    $rawSlugs = [];
    foreach ($def['pages'] ?? [] as $pg) {
        $rawSlugs[] = (string)$pg['slug'];
    }
    $expandedSlugs = array_keys(FeaturePolicy::expandSlugs($rawSlugs, FeaturePolicy::slugAliasGroups()));

    foreach ($expandedSlugs as $slug) {
        assertSame(true, $disabledAdmin->isPageDisabled($slug), "[{$featureId}] slug '{$slug}' is disabled");
        assertSame(true, $disabledAdmin->isPageBlocked($slug), "[{$featureId}] slug '{$slug}' is blocked even for admin");
        assertSame(true, $disabledAdmin->isUrlBlocked("/pages/{$slug}?ref=test"), "[{$featureId}] URL /pages/{$slug}?ref=test is blocked");

        // Route metadata returns 404 + noindex even for admins.
        $meta = spaResolveRouteMetaWith("/pages/{$slug}", [], [
            'lang'                 => 'fr',
            'uiLang'               => 'fr',
            'baseUrl'              => '',
            'isAdmin'              => true,
            'featurePages'         => $disabledAdmin->allPages(),
            'disabledFeatureSlugs' => $disabledAdmin->disabledFeaturePageSlugsRaw(),
            'hiddenFeatureSlugs'   => [],
            'slugAliasGroups'      => FeaturePolicy::slugAliasGroups(),
            'getBanner'            => static fn (): array => [],
            'routeMetaResolvers'   => $disabledAdmin->spaHooks()['route_meta'],
            'getNews'              => static fn (?string $s, int $i): ?array => null,
            'getContentPage'       => static fn (string $s): ?array => null,
        ]);
        assertSame(404, $meta['status'], "[{$featureId}] /pages/{$slug} returns HTTP 404 even for admin");
        assertSame('noindex, nofollow', $meta['robots'], "[{$featureId}] /pages/{$slug} sets noindex, nofollow");

        // Nav leaf + dropdown child + orphan section header pruning.
        $nav = $disabledAdmin->filterNavItems([
            ['id' => 1, 'label' => 'Leaf', 'url' => "/pages/{$slug}"],
            [
                'id'       => 2,
                'label'    => 'Parent',
                'url'      => "/pages/{$slug}",
                'children' => [
                    ['id' => 21, 'label' => 'OnlySec', 'url' => '#', 'is_section_header' => 1],
                    ['id' => 22, 'label' => 'Child', 'url' => "/pages/{$slug}"],
                ],
            ],
            ['id' => 3, 'label' => 'Keep', 'url' => '/pages/news'],
        ], 'spaResolveNavUrl');
        assertSame(1, count($nav), "[{$featureId}] nav strips disabled leaf and emptied dropdown for '{$slug}'");
        assertSame(3, $nav[0]['id'], "[{$featureId}] unrelated nav item preserved");

        // Sidebar, user menu, footer, banner, announcement, shortcode [btn], and HTML <a> pruning.
        $sidebar = $disabledAdmin->filterSidebarItems([
            ['id' => 1, 'label' => 'Sec', 'url' => '#', 'is_section_header' => 1],
            ['id' => 2, 'label' => 'Link', 'url' => "/pages/{$slug}"],
        ], 'spaResolveNavUrl');
        assertSame([], $sidebar, "[{$featureId}] sidebar prunes '{$slug}' and orphan section header");

        $userMenu = $disabledAdmin->filterUserMenuItems([
            ['type' => 'system', 'system_key' => 'account', 'label' => 'Account', 'url' => '#'],
            ['type' => 'link', 'label' => 'Feat', 'url' => "/pages/{$slug}"],
        ], 'spaResolveNavUrl');
        assertSame(1, count($userMenu), "[{$featureId}] userMenu strips '{$slug}'");

        $footer = $disabledAdmin->filterFooterLinks([
            ['id' => 1, 'column_num' => 2, 'label' => 'Feat', 'url' => "/pages/{$slug}"],
            ['id' => 2, 'column_num' => 2, 'label' => 'News', 'url' => '/pages/news'],
        ]);
        assertSame(1, count($footer), "[{$featureId}] footer strips '{$slug}'");

        $banner = $disabledAdmin->sanitizeBanner(['btn_label' => 'Go', 'btn_url' => "/pages/{$slug}"]);
        assertSame('', $banner['btn_url'], "[{$featureId}] banner CTA cleared for '{$slug}'");

        $ann = $disabledAdmin->sanitizeAnnouncement([
            'text'       => 'Check {link} now',
            'link_label' => 'this page',
            'link_url'   => "/pages/{$slug}",
        ]);
        assertSame('', $ann['link_url'], "[{$featureId}] announcement link cleared for '{$slug}'");
        assertSame('Check this page now', $ann['text'], "[{$featureId}] announcement {link} degraded to label for '{$slug}'");

        $htmlOut = renderShortcodes(
            'Before [btn url="/pages/' . $slug . '" text="CTA"] and <a href="/pages/' . $slug . '?a=1">LinkText</a> after',
            $disabledAdmin
        );
        assertSame(false, stripos($htmlOut, '<a '), "[{$featureId}] shortcodes + HTML anchor sanitizer leaves no <a> for '{$slug}'");
        assertTrue(strpos($htmlOut, 'LinkText') !== false, "[{$featureId}] HTML anchor unwraps prose text for '{$slug}'");
    }

    // Exclusively-owned Upstream Services become unavailable.
    foreach ((array)($def['proxy_services'] ?? []) as $svc) {
        if (count($proxyOwners[(string)$svc] ?? []) === 1) {
            assertSame(false, $disabledAdmin->isServiceAvailable((string)$svc), "[{$featureId}] exclusively-owned Upstream Service '{$svc}' disabled");
        }
    }

    // All owned & dependent Feature Endpoints reject with 404 feature_disabled.
    foreach ($apiTable as $domain => $endpoints) {
        foreach ($endpoints as $epName => $epDef) {
            $req = array_merge([$domain], (array)($epDef['requires_features'] ?? []));
            if (!in_array($featureId, $req, true)) {
                continue;
            }
            $api = featureFindApi($domain, $epName);
            assertTrue($api !== null, "[{$featureId}] endpoint {$domain}/{$epName} resolves");
            $guardRes = apiEvaluateGuard($api, [
                'method'            => $api['methods'][0] ?? 'GET',
                'csrfToken'         => 'ok',
                'csrfValid'         => static fn (?string $t): bool => true,
                'isLoggedIn'        => static fn (): bool => true,
                'isAdmin'           => static fn (): bool => true,
                'serviceConfigured' => static fn (string $s): bool => true,
                'featureActive'     => static fn (string $id): bool => $disabledAdmin->isFeatureActive($id),
            ]);
            assertSame([404, 'feature_disabled', []], $guardRes, "[{$featureId}] endpoint {$domain}/{$epName} returns 404 feature_disabled");
        }
    }

    // SPA hooks: every flag declared by a feature must have a safe disabled_flags default.
    $loadedHook = FeaturePolicy::loadHooks($def);
    if ($loadedHook !== null && isset($loadedHook['flags'])) {
        $activeFlagVal   = is_callable($loadedHook['flags']) ? ($loadedHook['flags'])() : $loadedHook['flags'];
        $disabledFlagVal = isset($loadedHook['disabled_flags'])
            ? (is_callable($loadedHook['disabled_flags']) ? ($loadedHook['disabled_flags'])() : $loadedHook['disabled_flags'])
            : [];
        foreach (array_keys((array)$activeFlagVal) as $flagKey) {
            if ($flagKey === 'cardScanApiUrl') {
                continue; // passive endpoint config string, never activates UI on its own
            }
            assertTrue(array_key_exists($flagKey, (array)$disabledFlagVal), "[{$featureId}] spa-hooks flag '{$flagKey}' declares a disabled_flags default");
            assertSame(false, (bool)$disabledFlagVal[$flagKey], "[{$featureId}] disabled_flags['{$flagKey}'] is falsy/empty");
        }
    }

    // Admin sections: omitted from active sidebar, preserved in full ACL list.
    $activeAdminIds = array_map(static fn (array $s): string => (string)$s['feature_id'], $disabledAdmin->adminSections(true));
    assertSame(false, in_array($featureId, $activeAdminIds, true), "[{$featureId}] admin sections omitted when inactive");
    if (!empty($def['admin'])) {
        $allAdminIds = array_map(static fn (array $s): string => (string)$s['feature_id'], $disabledAdmin->adminSections(false));
        assertSame(true, in_array($featureId, $allAdminIds, true), "[{$featureId}] admin sections preserved for ACL editing");
    }
}

// 2. Cross-Stack Registry Parity (.htaccess, app.routes.ts, includes/api.php)
$htaccess  = (string)file_get_contents(__DIR__ . '/../.htaccess');
$appRoutes = (string)file_get_contents(__DIR__ . '/../frontend/src/app/app.routes.ts');

preg_match('/RewriteRule \^pages\/\(([^)]+)\)\\\.php\$/', $htaccess, $htPhpMatch);
preg_match('/RewriteRule \^pages\/\(([^)]+)\)\(\?:\/\.\*\)\?\$/', $htaccess, $htSpaMatch);
$htPhpSlugs = isset($htPhpMatch[1]) ? explode('|', $htPhpMatch[1]) : [];
$htSpaSlugs = isset($htSpaMatch[1]) ? explode('|', $htSpaMatch[1]) : [];

// .htaccess needs the same slug list in two rules: neither may drift from the other nor keep a slug no page uses.
assertTrue($htPhpSlugs !== [] && $htPhpSlugs === $htSpaSlugs, '.htaccess .php redirect and SPA rewrite list the same slugs');
$knownSlugs = array_merge(array_keys(spaCoreSpaSlugSet()), array_keys(FeaturePolicy::knownPageSlugSet()));
assertSame([], array_values(array_diff($htSpaSlugs, array_map('strval', $knownSlugs))), '.htaccess lists only core or feature page slugs');
assertSame([], array_values(array_diff(array_map('strval', array_keys(spaCoreSpaSlugSet())), $htSpaSlugs)), '.htaccess lists every core page slug');

foreach ($defs as $featureId => $def) {
    $rawPhp = [];
    $spaSlugs = [];
    foreach ($def['pages'] ?? [] as $pg) {
        $s = (string)$pg['slug'];
        if (!empty($pg['raw_php'])) {
            $rawPhp[] = $s;
        } else {
            $spaSlugs[] = $s;
        }
    }
    foreach ($def['slug_aliases'] ?? [] as $group) {
        foreach ($group as $alias) {
            if (!in_array((string)$alias, $rawPhp, true)) {
                $spaSlugs[] = (string)$alias;
            }
        }
    }
    $spaSlugs = array_values(array_unique($spaSlugs));

    foreach ($rawPhp as $rslug) {
        assertTrue(strpos($htaccess, "RewriteRule ^pages/{$rslug}/?") !== false, ".htaccess has dedicated RewriteRule for raw PHP feature page '{$rslug}'");
    }

    if ($spaSlugs !== []) {
        assertTrue(strpos($appRoutes, "featureRouteGroup('{$featureId}'") !== false, "app.routes.ts declares featureRouteGroup('{$featureId}', ...)");
    }
    foreach ($spaSlugs as $slug) {
        if ($slug === 'tr-card') {
            // Legacy tr-card is 301-redirected directly to /pages/card before the SPA catch-all rules.
            assertTrue(strpos($htaccess, 'RewriteRule ^pages/tr-card(?:\.php)?/?$ %1/pages/card [R=301,QSA,L]') !== false, ".htaccess 301-redirects legacy slug 'tr-card' to /pages/card");
        } else {
            assertTrue(in_array($slug, $htPhpSlugs, true), ".htaccess .php redirect includes feature slug '{$slug}'");
            assertTrue(in_array($slug, $htSpaSlugs, true), ".htaccess SPA rewrite includes feature slug '{$slug}'");
        }
        if (!in_array($slug, ['deck', 'deckbuilder'], true)) {
            // `deck` and `deckbuilder` are translated by LegacyUrlSerializer -> `pages/decks/:id`
            assertTrue(strpos($appRoutes, "path: 'pages/{$slug}'") !== false, "app.routes.ts declares route for feature slug 'pages/{$slug}'");
        }
    }
}
assertSame([['decks', 'rebuilder']], $defs['rebuilder']['slug_aliases'] ?? null, 'rebuilder slug_aliases narrowed to [["decks", "rebuilder"]]');

// Every feature API domain & requires_features references a valid manifest feature ID.
foreach ($apiTable as $domain => $endpoints) {
    assertTrue(isset($defs[$domain]), "includes/api.php domain '{$domain}' exists in feature manifest");
    foreach ($endpoints as $epName => $epDef) {
        foreach ((array)($epDef['requires_features'] ?? []) as $rf) {
            assertTrue(isset($defs[(string)$rf]), "includes/api.php {$domain}/{$epName} requires_features '{$rf}' exists in feature manifest");
        }
    }
}

// Every features/*/api/*.php handler file (excluding _*.php helpers) is declared in featureApiRoutes().
$registeredFiles = [];
foreach ($apiTable as $endpoints) {
    foreach ($endpoints as $epDef) {
        $registeredFiles[str_replace('\\', '/', (string)$epDef['file'])] = true;
    }
}
$rootDir = realpath(__DIR__ . '/..');
foreach (glob($rootDir . '/features/*/api/*.php') ?: [] as $absFile) {
    if (strpos(basename($absFile), '_') === 0) {
        continue;
    }
    $rel = ltrim(str_replace('\\', '/', substr((string)realpath($absFile), strlen((string)$rootDir))), '/');
    assertTrue(isset($registeredFiles[$rel]), "feature API handler '{$rel}' is registered in includes/api.php");
}

// 3. Unknown feature IDs and unknown hidden page slugs are rejected cleanly, and core admin ownership is enforced.
$validated = FeaturePolicy::fromSnapshot(['unknown-feature'], ['unknown-slug'], false, '');
assertSame([], $validated->disabledFeatureIds(), 'unknown feature IDs stripped by FeaturePolicy');
assertSame([], $validated->hiddenPageSlugs(), 'unknown hidden page slugs stripped by FeaturePolicy');
assertSame(false, FeaturePolicy::fromSnapshot(['rebuilder'])->isCoreAdminSectionActive('community-builders'), 'community-builders core admin section deactivated with rebuilder');
assertSame(true, FeaturePolicy::fromSnapshot([])->isCoreAdminSectionActive('community-builders'), 'community-builders core admin section active when rebuilder active');

// 4. Cross-feature Angular link & imperative navigation guardrail
// Fails CI if any template or TS file under frontend/src/app/features/ links/navigates across
// feature boundaries without going through AcFeatureLink or FeatureAccess.
$featureBySlug = [];
foreach ($defs as $fid => $fdef) {
    $slugs = [];
    foreach ($fdef['pages'] ?? [] as $pg) {
        $slugs[] = strtolower((string)$pg['slug']);
    }
    foreach (array_keys(FeaturePolicy::expandSlugs($slugs, FeaturePolicy::slugAliasGroups())) as $s) {
        $featureBySlug[$s] = $fid;
    }
}
$dirToFeature = [
    'cards'            => 'cards',
    'decks'            => 'rebuilder',
    'deck'             => 'rebuilder',
    'editor'           => 'rebuilder',
    'hero-tier-list'   => 'hero-tier-list',
    'ownership'        => 'ownership',
    'card-scan'        => 'card-scan',
    'events'           => 'events',
    'tournaments'      => 'tournaments',
    'equinox-import'   => 'equinox-import',
    'deck-vote'        => 'deck-vote',
    'rules'            => 'rules',
];
$ngScanDirs = [
    $rootDir . '/frontend/src/app/features',
    $rootDir . '/frontend/src/app/shell',
    $rootDir . '/frontend/src/app/ui',
];
$crossFeatureUiAllowlist = [
    'ui/metier/deck-card/deck-card.ts' => ['decks'],
];
$appBaseDir = str_replace('\\', '/', $rootDir . '/frontend/src/app');
$violations = [];
foreach ($ngScanDirs as $ngScanDir) {
    if (!is_dir($ngScanDir)) {
        continue;
    }
    $it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($ngScanDir, FilesystemIterator::SKIP_DOTS));
    foreach ($it as $fileInfo) {
        if (!$fileInfo->isFile()) {
            continue;
        }
        $fname = $fileInfo->getFilename();
        if (substr($fname, -8) === '.spec.ts') {
            continue;
        }
        $isHtml = substr($fname, -5) === '.html';
        $isTs   = substr($fname, -3) === '.ts';
        if (!$isHtml && !$isTs) {
            continue;
        }
        $abs        = str_replace('\\', '/', $fileInfo->getPathname());
        $appRel     = ltrim(substr($abs, strlen($appBaseDir)), '/');
        $ownFeature = null;
        if (str_starts_with($appRel, 'features/')) {
            $topDir     = explode('/', substr($appRel, strlen('features/')))[0];
            $ownFeature = $dirToFeature[$topDir] ?? null;
        }
        $lines = file($fileInfo->getPathname(), FILE_IGNORE_NEW_LINES) ?: [];

        foreach ($lines as $idx => $line) {
            if ($isHtml && (
                preg_match('/routerLink="\/pages\/([a-z0-9_-]+)"/i', $line, $m)
                || preg_match('/\[routerLink\]="\[\s*\'\/pages\/([a-z0-9_-]+)\'/i', $line, $m)
                || preg_match('/\bhref="\/pages\/([a-z0-9_-]+)/i', $line, $m)
            )) {
                $targetSlug    = strtolower($m[1]);
                $targetFeature = $featureBySlug[$targetSlug] ?? null;
                if ($targetFeature !== null && $targetFeature !== $ownFeature) {
                    if (in_array($targetSlug, $crossFeatureUiAllowlist[$appRel] ?? [], true)) {
                        continue;
                    }
                    $window  = implode("\n", array_slice($lines, max(0, $idx - 4), 5));
                    $guarded = preg_match('/@if\s*\([^\n]*(?:features\.|Available\(\)|Enabled\(\)|isPageVisible|isActive|isUrlVisible)/', $window) === 1
                        || stripos($line, '<ac-feature-link') !== false;
                    if (!$guarded) {
                        $violations[] = "{$appRel}:" . ($idx + 1) . " bare cross-feature link to /pages/{$targetSlug} (owner: {$targetFeature})";
                    }
                }
            }
            if ($isTs && (
                preg_match('/router\.navigate(?:ByUrl)?\(\s*\[?\s*[\'"`]\/pages\/([a-z0-9_-]+)/i', $line, $m)
                || preg_match('/\[\s*[\'"]\/pages\/([a-z0-9_-]+)[\'"]/', $line, $m)
            )) {
                $targetSlug    = strtolower($m[1]);
                $targetFeature = $featureBySlug[$targetSlug] ?? null;
                if ($targetFeature !== null && $targetFeature !== $ownFeature) {
                    if (in_array($targetSlug, $crossFeatureUiAllowlist[$appRel] ?? [], true)) {
                        continue;
                    }
                    $window  = implode("\n", array_slice($lines, max(0, $idx - 6), 7));
                    $guarded = preg_match('/(?:features\.|canDuplicateToDeck|isPageVisible|isActive|canUse)/', $window) === 1;
                    if (!$guarded) {
                        $violations[] = "{$appRel}:" . ($idx + 1) . " unguarded cross-feature navigation/link to /pages/{$targetSlug} (owner: {$targetFeature})";
                    }
                }
            }
        }
    }
}
assertSame([], $violations, 'no unguarded cross-feature Angular links or imperative navigations');

// 5. sanitizeHtmlLinks() ignores data-href attributes (WPC-018)
$rebDisabled = FeaturePolicy::fromSnapshot(['rebuilder']);
assertSame(
    'Decks',
    $rebDisabled->sanitizeHtmlLinks('<a data-href="/pages/news" href="/pages/decks">Decks</a>'),
    'sanitizeHtmlLinks unwraps blocked href even when preceded by allowed data-href'
);
$allowedAnchor = '<a data-href="/pages/decks" href="/pages/news">News</a>';
assertSame(
    $allowedAnchor,
    $rebDisabled->sanitizeHtmlLinks($allowedAnchor),
    'sanitizeHtmlLinks preserves allowed href even when preceded by blocked data-href'
);

// 6. filterUserMenuItems() preserves separators between kept items and prunes leading/trailing/consecutive orphans
$umWithSeps = $rebDisabled->filterUserMenuItems([
    ['type' => 'separator'],
    ['type' => 'system', 'system_key' => 'account', 'label' => 'My account', 'url' => null],
    ['type' => 'separator'],
    ['type' => 'separator'],
    ['type' => 'link', 'label' => 'Decks', 'url' => '/pages/decks'],
    ['type' => 'link', 'label' => 'News', 'url' => '/pages/news'],
    ['type' => 'separator'],
], 'spaResolveNavUrl');
assertSame(
    ['system', 'separator', 'link'],
    array_column($umWithSeps, 'type'),
    'filterUserMenuItems preserves interior separators while pruning leading, consecutive, and trailing separators'
);
assertSame('News', $umWithSeps[2]['label'] ?? '', 'filterUserMenuItems keeps allowed link after separator');

$umOrphanTrailing = $rebDisabled->filterUserMenuItems([
    ['type' => 'system', 'system_key' => 'account', 'label' => 'My account', 'url' => null],
    ['type' => 'separator'],
    ['type' => 'link', 'label' => 'Decks', 'url' => '/pages/decks'],
], 'spaResolveNavUrl');
assertSame(
    ['system'],
    array_column($umOrphanTrailing, 'type'),
    'filterUserMenuItems prunes separator left trailing after blocked feature link is removed'
);

// 7. filterUserMenuItems() hides `admin` system item & `admin_only` links from non-admins and collapses separators
$umAdminInput = [
    ['type' => 'system', 'system_key' => 'account', 'label' => 'My account', 'url' => null],
    ['type' => 'separator'],
    ['type' => 'system', 'system_key' => 'admin', 'label' => 'Admin', 'url' => null, 'admin_only' => 1],
    ['type' => 'link', 'label' => 'Staff Tool', 'url' => '/pages/news', 'admin_only' => 1],
    ['type' => 'separator'],
    ['type' => 'system', 'system_key' => 'theme', 'label' => 'Theme', 'url' => null],
    ['type' => 'system', 'system_key' => 'language', 'label' => 'Language', 'url' => null],
    ['type' => 'separator'],
    ['type' => 'system', 'system_key' => 'logout', 'label' => 'Sign out', 'url' => null],
];
$umForGuest = FeaturePolicy::fromSnapshot([], [], false, '')->filterUserMenuItems($umAdminInput, 'spaResolveNavUrl');
assertSame(
    ['account', null, 'theme', 'language', null, 'logout'],
    array_column($umForGuest, 'systemKey'),
    'filterUserMenuItems strips admin system item and admin_only links for non-admins and collapses consecutive separators'
);

$umForAdmin = FeaturePolicy::fromSnapshot([], [], true, '')->filterUserMenuItems($umAdminInput, 'spaResolveNavUrl');
assertSame(
    ['system', 'separator', 'system', 'link', 'separator', 'system', 'system', 'separator', 'system'],
    array_column($umForAdmin, 'type'),
    'filterUserMenuItems keeps admin system item, admin_only links, and surrounding separators for admins'
);
assertSame(true, $umForAdmin[2]['adminOnly'] ?? false, 'admin system item carries adminOnly=true');
assertSame(true, $umForAdmin[3]['adminOnly'] ?? false, 'admin_only link carries adminOnly=true');

// 8. acFinalizeUserMenuRows() synthesizes missing admin/theme/language on pre-migration DBs, respects hidden rows, and falls back label_fr -> label_en
$legacyRows = [
    ['id' => 1, 'type' => 'system',    'system_key' => 'email_display', 'label_en' => null,         'label_fr' => null,         'is_visible' => 1],
    ['id' => 2, 'type' => 'system',    'system_key' => 'account',       'label_en' => 'My account', 'label_fr' => 'Mon compte', 'is_visible' => 1],
    ['id' => 3, 'type' => 'link',      'system_key' => null,            'label_en' => 'Docs',       'label_fr' => '',           'url' => '/pages/docs', 'is_visible' => 1],
    ['id' => 4, 'type' => 'separator', 'system_key' => null,            'label_en' => null,         'label_fr' => null,         'is_visible' => 1],
    ['id' => 5, 'type' => 'system',    'system_key' => 'logout',        'label_en' => 'Sign out',   'label_fr' => 'Déconnexion', 'is_visible' => 1],
];
$finalizedLegacy = acFinalizeUserMenuRows($legacyRows, 'fr');
assertSame(
    ['email_display', 'account', 'admin', null, null, 'theme', 'language', null, 'logout'],
    array_column($finalizedLegacy, 'system_key'),
    'acFinalizeUserMenuRows synthesizes admin, theme, language and trailing separator for pre-migration DBs'
);
assertSame('Docs', $finalizedLegacy[3]['label'] ?? '', 'acFinalizeUserMenuRows falls back blank label_fr to label_en');

$migratedHidden = [
    ['id' => 1, 'type' => 'system', 'system_key' => 'email_display', 'is_visible' => 1],
    ['id' => 2, 'type' => 'system', 'system_key' => 'account',       'is_visible' => 1, 'label_en' => 'My account'],
    ['id' => 3, 'type' => 'system', 'system_key' => 'admin',         'is_visible' => 0, 'label_en' => 'Admin'],
    ['id' => 4, 'type' => 'system', 'system_key' => 'theme',         'is_visible' => 0, 'label_en' => 'Theme'],
    ['id' => 5, 'type' => 'system', 'system_key' => 'language',      'is_visible' => 1, 'label_en' => 'Language'],
    ['id' => 6, 'type' => 'system', 'system_key' => 'logout',        'is_visible' => 1, 'label_en' => 'Sign out'],
];
$finalizedHidden = acFinalizeUserMenuRows($migratedHidden, 'en');
assertSame(
    ['email_display', 'account', 'language', 'logout'],
    array_column($finalizedHidden, 'system_key'),
    'acFinalizeUserMenuRows does not re-synthesize explicitly hidden admin/theme rows'
);
