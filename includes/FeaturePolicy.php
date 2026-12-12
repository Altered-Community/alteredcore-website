<?php
/**
 * Deep server-side Feature Policy module.
 *
 * Single PHP authority for feature definitions (loaded from `includes/features-manifest.json`),
 * activation & per-page visibility state, Upstream Service ownership, memoized SPA hooks,
 * navigation/menu/home/HTML link pruning, and validated settings persistence.
 */

final class FeaturePolicy
{
    /** @var array<string, array<string, mixed>>|null */
    private static ?array $manifestFeatures = null;

    /** @var array<int, array<int, string>>|null */
    private static ?array $manifestAliasGroups = null;

    /** @var array<int, array<string, mixed>>|null */
    private static ?array $allAdminSections = null;

    /** @var array<string, self> */
    private static array $requestCache = [];

    /** @var string[] */
    private array $disabledFeatureIds;
    /** @var array<string, true> */
    private array $disabledFeatureSet;
    /** @var string[] */
    private array $hiddenPageSlugs;
    /** @var array<string, true> */
    private array $disabledSlugSet;
    /** @var array<string, true> */
    private array $hiddenSlugSet;
    /** @var array<string, true> */
    private array $blockedSlugSet;
    private bool $isAdmin;
    private string $baseUrl;
    private string $serverHost;

    /** @var array<string, mixed>|null */
    private ?array $hooksCache = null;

    /**
     * @param string[] $disabledFeatureIds
     * @param string[] $hiddenPageSlugs
     */
    private function __construct(
        array $disabledFeatureIds,
        array $hiddenPageSlugs,
        bool $isAdmin,
        string $baseUrl,
        string $serverHost
    ) {
        $defs      = self::definitions();
        $cleanIds  = [];
        foreach ($disabledFeatureIds as $id) {
            $key = (string)$id;
            if ($key !== '' && isset($defs[$key])) {
                $cleanIds[$key] = true;
            }
        }
        $idList = array_keys($cleanIds);
        sort($idList);

        $knownPages   = self::knownPageSlugSet();
        $cleanHidden  = [];
        foreach ($hiddenPageSlugs as $slug) {
            $s = strtolower(trim((string)$slug));
            if ($s !== '' && ($knownPages === [] || isset($knownPages[$s]))) {
                $cleanHidden[$s] = true;
            }
        }
        $hiddenList = array_keys($cleanHidden);
        sort($hiddenList);

        $this->disabledFeatureIds = $idList;
        $this->disabledFeatureSet = $cleanIds;
        $this->hiddenPageSlugs    = $hiddenList;
        $this->isAdmin            = $isAdmin;
        $this->baseUrl            = rtrim($baseUrl, '/');
        $this->serverHost         = strtolower((string)preg_replace('/:\d+$/', '', trim($serverHost)));

        $aliasGroups           = self::slugAliasGroups();
        $this->disabledSlugSet = self::expandSlugs($this->disabledFeaturePageSlugsRaw(), $aliasGroups);
        $this->hiddenSlugSet   = self::expandSlugs($this->hiddenPageSlugs, $aliasGroups);
        $this->blockedSlugSet  = $this->isAdmin
            ? $this->disabledSlugSet
            : ($this->disabledSlugSet + $this->hiddenSlugSet);
    }

    /**
     * Pure in-process constructor for deterministic evaluation and unit testing (no globals or DB).
     *
     * @param string[] $disabledFeatureIds
     * @param string[] $hiddenPageSlugs
     */
    public static function fromSnapshot(
        array $disabledFeatureIds = [],
        array $hiddenPageSlugs = [],
        bool $isAdmin = false,
        string $baseUrl = '',
        string $serverHost = ''
    ): self {
        return new self($disabledFeatureIds, $hiddenPageSlugs, $isAdmin, $baseUrl, $serverHost);
    }

    /**
     * Memoized per-request policy built from live settings, admin session state, and BASE_URL.
     */
    public static function current(?bool $isAdminOverride = null): self
    {
        $isAdmin = $isAdminOverride ?? (
            function_exists('canViewAdminPanelEffective')
                ? canViewAdminPanelEffective()
                : (function_exists('canViewAdminPanel') && canViewAdminPanel())
        );
        $baseUrl = defined('BASE_URL') ? (string)BASE_URL : '';
        $host    = (string)($_SERVER['HTTP_HOST'] ?? '');
        $key     = ($isAdmin ? '1' : '0') . '|' . $baseUrl . '|' . $host;

        if (!isset(self::$requestCache[$key])) {
            $disabledRaw = [];
            $hiddenRaw   = [];
            if (function_exists('getSetting')) {
                $d = json_decode(getSetting('features_disabled', '[]'), true);
                if (is_array($d)) {
                    $disabledRaw = $d;
                }
                $h = json_decode(getSetting('plugin_pages_hidden', '[]'), true);
                if (is_array($h)) {
                    $hiddenRaw = $h;
                }
            }
            self::$requestCache[$key] = new self($disabledRaw, $hiddenRaw, $isAdmin, $baseUrl, $host);
        }
        return self::$requestCache[$key];
    }

    /** Clear per-request policy cache (called after settings writes or between test cases). */
    public static function resetCurrent(): void
    {
        self::$requestCache = [];
    }

    /**
     * Canonical feature registry loaded once from `includes/features-manifest.json`.
     *
     * @return array<string, array<string, mixed>>
     */
    public static function definitions(): array
    {
        if (self::$manifestFeatures === null) {
            $path = __DIR__ . '/features-manifest.json';
            $raw  = is_file($path) ? json_decode((string)file_get_contents($path), true) : null;
            self::$manifestFeatures = (is_array($raw) && isset($raw['features']) && is_array($raw['features']))
                ? $raw['features']
                : [];
        }
        return self::$manifestFeatures;
    }

    /**
     * All slug alias groups declared across the feature manifest.
     *
     * @return array<int, array<int, string>>
     */
    public static function slugAliasGroups(): array
    {
        if (self::$manifestAliasGroups === null) {
            $groups = [];
            foreach (self::definitions() as $feature) {
                if (!empty($feature['slug_aliases']) && is_array($feature['slug_aliases'])) {
                    foreach ($feature['slug_aliases'] as $group) {
                        if (is_array($group)) {
                            $groups[] = array_values(array_map('strval', $group));
                        }
                    }
                }
            }
            self::$manifestAliasGroups = $groups;
        }
        return self::$manifestAliasGroups;
    }

    /**
     * Lookup set of every canonical and alias page slug declared by registered features.
     *
     * @return array<string, true>
     */
    public static function knownPageSlugSet(): array
    {
        $slugs = [];
        foreach (self::definitions() as $feature) {
            foreach ($feature['pages'] ?? [] as $page) {
                if (!empty($page['slug'])) {
                    $slugs[] = strtolower((string)$page['slug']);
                }
            }
        }
        return self::expandSlugs($slugs, self::slugAliasGroups());
    }

    /**
     * Expand a list of slugs with their canonical/legacy aliases into a lookup set.
     *
     * @param array<int, mixed> $rawSlugs
     * @param array<int, array<int, string>>|null $aliasGroups
     * @return array<string, true>
     */
    public static function expandSlugs(array $rawSlugs, ?array $aliasGroups = null): array
    {
        $set = [];
        foreach ($rawSlugs as $slug) {
            $s = strtolower(trim((string)$slug));
            if ($s !== '') {
                $set[$s] = true;
            }
        }
        if ($set === []) {
            return [];
        }
        $groups = $aliasGroups ?? self::slugAliasGroups();
        foreach ($groups as $group) {
            foreach ($group as $candidate) {
                if (isset($set[strtolower((string)$candidate)])) {
                    foreach ($group as $alias) {
                        $a = strtolower((string)$alias);
                        if ($a !== '') {
                            $set[$a] = true;
                        }
                    }
                    break;
                }
            }
        }
        return $set;
    }

    /**
     * Persist activation state of a feature in `{site_settings}` (`features_disabled`).
     */
    public static function setFeatureActive(string $featureId, bool $active): bool
    {
        $defs = self::definitions();
        if (!isset($defs[$featureId])) {
            return false;
        }
        $disabled = self::current()->disabledFeatureIds();
        if ($active) {
            $disabled = array_values(array_filter($disabled, static fn (string $id): bool => $id !== $featureId));
        } elseif (!in_array($featureId, $disabled, true)) {
            $disabled[] = $featureId;
            sort($disabled);
        }
        saveSetting('features_disabled', json_encode(array_values($disabled)));
        self::resetCurrent();
        return true;
    }

    /**
     * Pure computation of the next `plugin_pages_hidden` list after toggling `$slug`.
     * Returns null if `$slug` is not a registered feature page slug.
     *
     * When `$slug` is effectively hidden (directly or through any alias peer), unhiding removes
     * `$slug` and all of its alias peers so public runtime visibility flips cleanly.
     * When `$slug` is currently visible, hiding appends `$slug`.
     *
     * @param string[] $currentHidden
     * @param array<int, array<int, string>>|null $aliasGroups
     * @return string[]|null
     */
    public static function computeToggledHiddenSlugs(
        array $currentHidden,
        string $slug,
        ?array $aliasGroups = null
    ): ?array {
        $slug = strtolower(trim($slug));
        if ($slug === '' || !isset(self::knownPageSlugSet()[$slug])) {
            return null;
        }
        $groups = $aliasGroups ?? self::slugAliasGroups();
        $clean  = [];
        foreach ($currentHidden as $h) {
            $s = strtolower(trim((string)$h));
            if ($s !== '') {
                $clean[$s] = true;
            }
        }
        $hiddenList   = array_keys($clean);
        $effectiveSet = self::expandSlugs($hiddenList, $groups);

        if (isset($effectiveSet[$slug])) {
            $toRemove = self::expandSlugs([$slug], $groups);
            $next     = array_values(array_filter(
                $hiddenList,
                static fn (string $s): bool => !isset($toRemove[$s])
            ));
        } else {
            $next   = $hiddenList;
            $next[] = $slug;
        }
        sort($next);
        return array_values(array_unique($next));
    }

    /**
     * Toggle per-page public visibility for a registered feature page slug in `plugin_pages_hidden`.
     * Rejects unknown slugs so malformed POST input cannot pollute `site_settings`.
     */
    public static function toggleHiddenPageSlug(string $slug): bool
    {
        $next = self::computeToggledHiddenSlugs(self::current()->hiddenPageSlugs(), $slug);
        if ($next === null) {
            return false;
        }
        saveSetting('plugin_pages_hidden', json_encode($next));
        self::resetCurrent();
        return true;
    }

    /** @return string[] */
    public function disabledFeatureIds(): array
    {
        return $this->disabledFeatureIds;
    }

    /** @return string[] */
    public function hiddenPageSlugs(): array
    {
        return $this->hiddenPageSlugs;
    }

    /**
     * Page slugs owned by deactivated features (before alias expansion).
     *
     * @return string[]
     */
    public function disabledFeaturePageSlugsRaw(): array
    {
        if ($this->disabledFeatureSet === []) {
            return [];
        }
        $slugs = [];
        foreach (self::definitions() as $id => $feature) {
            if (!isset($this->disabledFeatureSet[$id])) {
                continue;
            }
            foreach ($feature['pages'] ?? [] as $page) {
                if (!empty($page['slug'])) {
                    $slugs[] = (string)$page['slug'];
                }
            }
        }
        return array_values(array_unique($slugs));
    }

    /** @return array<string, true> */
    public function disabledSlugSet(): array
    {
        return $this->disabledSlugSet;
    }

    /** @return array<string, true> */
    public function hiddenSlugSet(): array
    {
        return $this->hiddenSlugSet;
    }

    /** @return array<string, true> */
    public function blockedSlugSet(): array
    {
        return $this->blockedSlugSet;
    }

    public function isAdmin(): bool
    {
        return $this->isAdmin;
    }

    public function isFeatureActive(string $featureId): bool
    {
        $defs = self::definitions();
        if (!isset($defs[$featureId])) {
            return false;
        }
        return !isset($this->disabledFeatureSet[$featureId]);
    }

    public function isPageDisabled(string $slug): bool
    {
        return isset($this->disabledSlugSet[strtolower(trim($slug))]);
    }

    public function isPageBlocked(string $slug): bool
    {
        return isset($this->blockedSlugSet[strtolower(trim($slug))]);
    }

    private function isOwnedManifestItemActive(string $manifestKey, string $needle): bool
    {
        $owned = false;
        foreach (self::definitions() as $id => $feature) {
            $items = (array)($feature[$manifestKey] ?? []);
            if (!in_array($needle, $items, true)) {
                continue;
            }
            $owned = true;
            if (!isset($this->disabledFeatureSet[$id])) {
                return true;
            }
        }
        return !$owned;
    }

    /**
     * Whether a proxied Upstream Service (`decks`, `collection`, `ownership`) is enabled by
     * at least one active owning feature.
     */
    public function isServiceAvailable(string $proxyService): bool
    {
        return $this->isOwnedManifestItemActive('proxy_services', $proxyService);
    }

    /**
     * Whether a core admin section declared under any feature's `core_admin_sections`
     * has at least one active owning feature. Unowned sections stay active.
     */
    public function isCoreAdminSectionActive(string $section): bool
    {
        return $this->isOwnedManifestItemActive('core_admin_sections', $section);
    }

    /**
     * Extract the `/pages/<slug>` slug from a same-site URL, or null for external / non-page URLs.
     */
    public function urlPageSlug(string $url): ?string
    {
        return self::extractUrlPageSlug($url, $this->baseUrl, $this->serverHost);
    }

    public static function extractUrlPageSlug(string $url, string $baseUrl = '', string $serverHost = ''): ?string
    {
        $url = trim($url);
        if ($url === '' || $url === '#' || preg_match('/^(?:mailto|tel|javascript):/i', $url)) {
            return null;
        }

        $base = rtrim($baseUrl, '/');
        if (preg_match('#^(?:https?:)?//#i', $url)) {
            $parsedUrl = parse_url($url);
            if (!is_array($parsedUrl) || empty($parsedUrl['path'])) {
                return null;
            }
            $urlHost      = strtolower((string)($parsedUrl['host'] ?? ''));
            $allowedHosts = [];
            if ($base !== '' && preg_match('#^https?://#i', $base)) {
                $baseHost = strtolower((string)(parse_url($base, PHP_URL_HOST) ?? ''));
                if ($baseHost !== '') {
                    $allowedHosts[$baseHost] = true;
                }
            }
            $host = strtolower((string)preg_replace('/:\d+$/', '', trim($serverHost !== '' ? $serverHost : (string)($_SERVER['HTTP_HOST'] ?? ''))));
            if ($host !== '') {
                $allowedHosts[$host] = true;
            }
            if ($urlHost === '' || !isset($allowedHosts[$urlHost])) {
                return null;
            }
            $path     = (string)$parsedUrl['path'];
            $basePath = rtrim((string)(parse_url($base, PHP_URL_PATH) ?? ''), '/');
            if ($basePath !== '' && strpos($path, $basePath . '/') === 0) {
                $path = substr($path, strlen($basePath));
            }
        } else {
            $path = (string)preg_replace('/[?#].*$/', '', $url);
            if ($base !== '' && strpos($path, $base . '/') === 0) {
                $path = substr($path, strlen($base));
            }
            if ($path !== '' && $path[0] !== '/') {
                $path = '/' . $path;
            }
        }

        if (preg_match('#^/pages/([a-z0-9_-]+)(?:\.php)?(?:/|$)#i', $path, $m)) {
            return strtolower($m[1]);
        }
        return null;
    }

    public function isUrlBlocked(string $url): bool
    {
        if ($this->blockedSlugSet === []) {
            return false;
        }
        $slug = $this->urlPageSlug($url);
        return $slug !== null && isset($this->blockedSlugSet[$slug]);
    }

    /**
     * Flat list of every registered feature page with its live active state.
     *
     * @return array<int, array<string, mixed>>
     */
    public function allPages(): array
    {
        $out = [];
        foreach (self::definitions() as $id => $feature) {
            $isActive = !isset($this->disabledFeatureSet[$id]);
            foreach ($feature['pages'] ?? [] as $page) {
                $out[] = [
                    'feature_id'     => $id,
                    'feature_name'   => $feature['name'],
                    'feature_icon'   => $feature['icon'],
                    'feature_active' => $isActive,
                    'slug'           => $page['slug'],
                    'title_en'       => $page['title_en'] ?? '',
                    'title_fr'       => $page['title_fr'] ?? '',
                ];
            }
        }
        return $out;
    }

    /**
     * Registered admin sections declared by features (optionally filtered to active features).
     *
     * @return array<int, array<string, mixed>>
     */
    public function adminSections(bool $onlyActive = false): array
    {
        if (self::$allAdminSections === null) {
            $root = dirname(__DIR__);
            self::$allAdminSections = [];
            foreach (self::definitions() as $id => $feature) {
                $featDir = $feature['dir'] ?? null;
                if (!is_string($featDir) || $featDir === '') {
                    continue;
                }
                $dir = $root . '/' . $featDir;
                foreach ($feature['admin'] ?? [] as $section) {
                    $abs = $dir . DIRECTORY_SEPARATOR . ltrim(str_replace('/', DIRECTORY_SEPARATOR, (string)$section['file']), DIRECTORY_SEPARATOR);
                    if (!file_exists($abs)) {
                        continue;
                    }
                    self::$allAdminSections[] = array_merge($section, [
                        'feature_id'   => $id,
                        'feature_name' => $feature['name'],
                        'feature_icon' => $feature['icon'],
                        'abs_file'     => $abs,
                    ]);
                }
            }
        }

        $out = [];
        foreach (self::$allAdminSections as $sec) {
            $isActive = !isset($this->disabledFeatureSet[$sec['feature_id']]);
            if ($onlyActive && !$isActive) {
                continue;
            }
            $sec['feature_active'] = $isActive;
            $out[] = $sec;
        }
        return $out;
    }

    /**
     * Load a feature's optional `spa-hooks.php` array descriptor.
     *
     * @param array<string, mixed> $feature
     * @return array<string, mixed>|null
     */
    public static function loadHooks(array $feature): ?array
    {
        $hookRel = $feature['spa_hooks'] ?? null;
        $dir     = $feature['dir'] ?? null;
        if (!is_string($hookRel) || $hookRel === '' || !is_string($dir) || $dir === '') {
            return null;
        }
        $hookPath = dirname(__DIR__) . '/' . trim($dir, '/') . '/' . ltrim($hookRel, '/');
        if (!is_file($hookPath)) {
            return null;
        }
        $loaded = require $hookPath;
        return is_array($loaded) ? $loaded : null;
    }

    /**
     * Collect and memoize SPA bootstrap extensions, flags, route-meta resolvers, redirects, and alias groups.
     *
     * @return array{
     *   bootstrap: array<string, mixed>,
     *   flags: array<string, mixed>,
     *   route_meta: array<int, callable(string, string, array<string, mixed>, string): ?array>,
     *   redirects: array<int, callable(string, array<string, mixed>): ?string>,
     *   subpath_validators: array<string, callable(string): bool>,
     *   slug_aliases: array<int, array<int, string>>
     * }
     */
    public function spaHooks(): array
    {
        if ($this->hooksCache !== null) {
            return $this->hooksCache;
        }

        $bootstrap         = [];
        $flags             = [];
        $routeMeta         = [];
        $redirects         = [];
        $subpathValidators = [];
        $slugAliases       = self::slugAliasGroups();

        foreach (self::definitions() as $id => $feature) {
            $isActive = !isset($this->disabledFeatureSet[$id]);
            $loaded   = self::loadHooks($feature);
            if ($loaded === null) {
                continue;
            }
            if (!$isActive) {
                if (isset($loaded['disabled_flags'])) {
                    $val = is_callable($loaded['disabled_flags']) ? ($loaded['disabled_flags'])() : $loaded['disabled_flags'];
                    if (is_array($val)) {
                        $flags = array_merge($flags, $val);
                    }
                }
                continue;
            }
            foreach (['bootstrap' => &$bootstrap, 'flags' => &$flags] as $key => &$bucket) {
                if (!isset($loaded[$key])) {
                    continue;
                }
                $val = is_callable($loaded[$key]) ? ($loaded[$key])() : $loaded[$key];
                if (is_array($val)) {
                    $bucket = array_merge($bucket, $val);
                }
            }
            unset($bucket);
            if (isset($loaded['route_meta']) && is_callable($loaded['route_meta'])) {
                $routeMeta[] = $loaded['route_meta'];
            }
            if (isset($loaded['redirects']) && is_callable($loaded['redirects'])) {
                $redirects[] = $loaded['redirects'];
            }
            if (!empty($loaded['subpath_validators']) && is_array($loaded['subpath_validators'])) {
                foreach ($loaded['subpath_validators'] as $vSlug => $validator) {
                    if (is_callable($validator)) {
                        $subpathValidators[(string)$vSlug] = $validator;
                    }
                }
            }
        }

        $this->hooksCache = [
            'bootstrap'          => $bootstrap,
            'flags'              => $flags,
            'route_meta'         => $routeMeta,
            'redirects'          => $redirects,
            'subpath_validators' => $subpathValidators,
            'slug_aliases'       => $slugAliases,
        ];
        return $this->hooksCache;
    }

    /**
     * Drop empty section headers and leading/trailing/consecutive separators.
     *
     * @param array<int, array<string, mixed>> $items
     * @return array<int, array<string, mixed>>
     */
    public static function pruneOrphanStructuralItems(array $items): array
    {
        $pass1 = [];
        $count = count($items);
        for ($i = 0; $i < $count; $i++) {
            $item = $items[$i];
            if (!empty($item['isSectionHeader'])) {
                $hasContent = false;
                for ($j = $i + 1; $j < $count; $j++) {
                    if (!empty($items[$j]['isSectionHeader']) || !empty($items[$j]['isSeparator'])) {
                        break;
                    }
                    $hasContent = true;
                    break;
                }
                if (!$hasContent) {
                    continue;
                }
            }
            $pass1[] = $item;
        }

        $out = [];
        foreach ($pass1 as $item) {
            if (!empty($item['isSeparator'])) {
                if ($out === [] || !empty($out[count($out) - 1]['isSeparator'])) {
                    continue;
                }
            }
            $out[] = $item;
        }
        while ($out !== [] && !empty($out[count($out) - 1]['isSeparator'])) {
            array_pop($out);
        }
        return $out;
    }

    /**
     * Serialize & filter navigation items recursively, dropping blocked links and emptied containers.
     *
     * @param array<int, array<string, mixed>> $items
     * @param callable(string, int, bool): string $resolveUrl
     * @return array<int, array<string, mixed>>
     */
    public function filterNavItems(array $items, callable $resolveUrl): array
    {
        $out = [];
        foreach ($items as $item) {
            $id              = (int)($item['id'] ?? 0);
            $rawUrl          = (string)($item['url'] ?? '');
            $isIframe        = !empty($item['is_iframe']);
            $isSidebarToggle = !empty($item['is_sidebar_toggle']);
            $isSectionHeader = !empty($item['is_section_header']);
            $isSeparator     = !empty($item['is_separator']);
            $hadChildren     = !empty($item['children']) && is_array($item['children']);

            $children = $hadChildren ? $this->filterNavItems($item['children'], $resolveUrl) : [];
            $url      = $resolveUrl($rawUrl, $id, $isIframe);

            $urlBlocked = !$isSectionHeader && !$isSeparator && !$isSidebarToggle && (
                $this->isUrlBlocked($rawUrl) || $this->isUrlBlocked($url)
            );

            if ($hadChildren) {
                if ($children === []) {
                    if ($urlBlocked || $rawUrl === '' || $rawUrl === '#') {
                        continue;
                    }
                } elseif ($urlBlocked) {
                    $url = '#';
                }
            } elseif ($urlBlocked) {
                continue;
            }

            $entry = [
                'id'              => $id,
                'label'           => (string)($item['label'] ?? ''),
                'description'     => (string)($item['description'] ?? ''),
                'url'             => $url,
                'icon'            => (string)($item['icon'] ?? ''),
                'hideLabel'       => !empty($item['hide_label']),
                'isBlank'         => !empty($item['is_blank']),
                'isIframe'        => $isIframe,
                'isFullwidth'     => !empty($item['is_fullwidth']),
                'isSidebarToggle' => $isSidebarToggle,
                'isSectionHeader' => $isSectionHeader,
                'isSeparator'     => $isSeparator,
            ];
            if ($children !== []) {
                $entry['children'] = $children;
            }
            $out[] = $entry;
        }
        return self::pruneOrphanStructuralItems($out);
    }

    /**
     * @param array<int, array<string, mixed>> $items
     * @param callable(string, int, bool): string $resolveUrl
     * @return array<int, array<string, mixed>>
     */
    public function filterSidebarItems(array $items, callable $resolveUrl): array
    {
        $sidebar = [];
        foreach ($items as $si) {
            $isSectionHeader = !empty($si['is_section_header']);
            $isSeparator     = !empty($si['is_separator']);
            $rawUrl          = (string)($si['url'] ?? '');
            $resolvedUrl     = $rawUrl !== '' ? $resolveUrl($rawUrl, 0, false) : '#';
            if (!$isSectionHeader && !$isSeparator && ($this->isUrlBlocked($rawUrl) || $this->isUrlBlocked($resolvedUrl))) {
                continue;
            }
            $sidebar[] = [
                'id'              => (int)($si['id'] ?? 0),
                'label'           => (string)($si['label'] ?? ''),
                'url'             => $resolvedUrl,
                'icon'            => (string)($si['icon'] ?? ''),
                'isBlank'         => !empty($si['is_blank']),
                'isSectionHeader' => $isSectionHeader,
                'isSeparator'     => $isSeparator,
            ];
        }
        return self::pruneOrphanStructuralItems($sidebar);
    }

    /**
     * @param array<int, array<string, mixed>> $items
     * @param callable(string, int, bool): string $resolveUrl
     * @return array<int, array<string, mixed>>
     */
    public function filterUserMenuItems(array $items, callable $resolveUrl): array
    {
        $out = [];
        foreach ($items as $mi) {
            $type = (string)($mi['type'] ?? 'link');
            if ($type !== 'system' && $type !== 'link' && $type !== 'separator') {
                continue;
            }
            if ($type === 'separator') {
                $out[] = [
                    'type'      => 'separator',
                    'systemKey' => null,
                    'label'     => '',
                    'url'       => '#',
                    'icon'      => '',
                    'adminOnly' => false,
                ];
                continue;
            }
            $systemKey = isset($mi['system_key']) && $mi['system_key'] !== '' ? (string)$mi['system_key'] : null;
            $adminOnly = !empty($mi['admin_only']) || ($type === 'system' && $systemKey === 'admin');
            if ($adminOnly && !$this->isAdmin) {
                continue;
            }
            $rawUrl      = (string)($mi['url'] ?? '');
            $resolvedUrl = $rawUrl !== '' ? $resolveUrl($rawUrl, 0, false) : '#';
            if ($type === 'link' && ($this->isUrlBlocked($rawUrl) || $this->isUrlBlocked($resolvedUrl))) {
                continue;
            }
            $out[] = [
                'type'      => $type,
                'systemKey' => $systemKey,
                'label'     => (string)($mi['label'] ?? ''),
                'url'       => $resolvedUrl,
                'icon'      => (string)($mi['icon'] ?? ''),
                'adminOnly' => $adminOnly,
            ];
        }
        return self::pruneOrphanUserMenuSeparators($out);
    }

    /**
     * Drop leading, trailing, and consecutive user-menu separators after blocked links are removed.
     *
     * @param array<int, array<string, mixed>> $items
     * @return array<int, array<string, mixed>>
     */
    private static function pruneOrphanUserMenuSeparators(array $items): array
    {
        $clean = [];
        foreach ($items as $item) {
            $isSep = ($item['type'] ?? '') === 'separator';
            if ($isSep && ($clean === [] || ($clean[count($clean) - 1]['type'] ?? '') === 'separator')) {
                continue;
            }
            $clean[] = $item;
        }
        while ($clean !== [] && ($clean[count($clean) - 1]['type'] ?? '') === 'separator') {
            array_pop($clean);
        }
        return $clean;
    }

    /**
     * @param array<int, array<string, mixed>> $links
     * @return array<int, array<string, mixed>>
     */
    public function filterFooterLinks(array $links): array
    {
        $out = [];
        foreach ($links as $fl) {
            $rawUrl = (string)($fl['url'] ?? '');
            if ($this->isUrlBlocked($rawUrl)) {
                continue;
            }
            $out[] = $fl;
        }
        return $out;
    }

    /**
     * Clear a homepage banner CTA when its target URL points to a blocked feature.
     *
     * @param array<string, mixed> $banner
     * @return array<string, mixed>
     */
    public function sanitizeBanner(array $banner): array
    {
        $btnUrl = (string)($banner['btn_url'] ?? '');
        if ($btnUrl !== '' && $this->isUrlBlocked($btnUrl)) {
            $banner['btn_url']   = '';
            $banner['btn_label'] = '';
        }
        return $banner;
    }

    /**
     * Neutralize an announcement link when its target URL points to a blocked feature.
     *
     * @param array<string, mixed>|null $announcement
     * @return array<string, mixed>|null
     */
    public function sanitizeAnnouncement(?array $announcement): ?array
    {
        if ($announcement === null) {
            return null;
        }
        $linkUrl = (string)($announcement['link_url'] ?? '');
        if ($linkUrl !== '' && $this->isUrlBlocked($linkUrl)) {
            $text      = (string)($announcement['text'] ?? '');
            $linkLabel = (string)($announcement['link_label'] ?? '');
            if (strpos($text, '{link}') !== false) {
                $announcement['text'] = str_replace('{link}', $linkLabel, $text);
            }
            $announcement['link_url']   = '';
            $announcement['link_label'] = '';
        }
        return $announcement;
    }

    /**
     * Unwrap `<a href="/pages/<blocked>">` anchors in rendered CMS HTML so prose stays intact
     * while dead links to disabled features disappear.
     */
    public function sanitizeHtmlLinks(string $html): string
    {
        if ($html === '' || $this->blockedSlugSet === [] || stripos($html, '<a') === false) {
            return $html;
        }
        return (string)preg_replace_callback(
            '/<a\b([^>]*?)(?<=\s)href\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'=<>`]+))([^>]*)>(.*?)<\/a>/is',
            function (array $m): string {
                $rawHref = $m[2] !== '' ? $m[2] : ($m[3] !== '' ? $m[3] : ($m[4] ?? ''));
                $href    = html_entity_decode($rawHref, ENT_QUOTES | ENT_HTML5, 'UTF-8');
                if (!$this->isUrlBlocked($href)) {
                    return $m[0];
                }
                return $m[6];
            },
            $html
        );
    }
}
