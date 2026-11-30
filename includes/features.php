<?php
// Static registry of first-party feature modules (`features/*` + SPA feature modules).
// Declares descriptions, activation state (`features_disabled` in {site_settings}),
// proxy service ownership, admin settings sections, toggleable page slugs
// (`admin/pages.php`, `includes/spa-shell.php`), and optional declarative SPA hooks (`spa_hooks`).

function featureDefinitions(): array {
    return [
        'cards' => [
            'name'           => 'Altered Cards',
            'description_en' => 'Card catalog browser, card details, physical collection, playset tracker, and Frontier Uniques format.',
            'description_fr' => 'Catalogue de cartes, fiche carte, collection physique, suivi de playset et format Uniques Frontier.',
            'icon'           => 'layers',
            'dir'            => 'features/cards',
            'core'           => true,
            'services'       => ['cards', 'collection'],
            'proxy_services' => ['collection'],
            'spa_hooks'      => 'spa-hooks.php',
            'pages'          => [
                ['slug' => 'cards',      'title_en' => 'Cards',            'title_fr' => 'Cartes'],
                ['slug' => 'card',       'title_en' => 'Card',             'title_fr' => 'Carte'],
                ['slug' => 'collection', 'title_en' => 'Collection',       'title_fr' => 'Ma Collection Physique'],
                ['slug' => 'playset',    'title_en' => 'Physical Playset', 'title_fr' => 'Playset physique'],
                ['slug' => 'bgatester',  'title_en' => 'Test Team',        'title_fr' => 'Équipe de tests'],
            ],
            'admin' => [
                ['section' => 'altered-json',   'file' => 'admin/altered-json.php',   'label_en' => 'Altered JSON',   'label_fr' => 'Altered JSON',       'icon' => 'code'],
                ['section' => 'uniques-format', 'file' => 'admin/uniques-format.php', 'label_en' => 'Uniques format', 'label_fr' => 'Format des Uniques', 'icon' => 'map'],
            ],
        ],
        'rebuilder' => [
            'name'           => 'Re:Builder',
            'description_en' => 'Deck list (/pages/decks), deck viewer (/pages/deck), and deck editor (/pages/deckbuilder), plus community builders and user deck endpoints.',
            'description_fr' => 'Liste de decks (/pages/decks), aperçu (/pages/deck) et éditeur de deck (/pages/deckbuilder), ainsi que les endpoints community builders.',
            'icon'           => 'pencil-ruler',
            'core'           => true,
            'services'       => ['decks'],
            'proxy_services' => ['decks'],
            'slug_aliases'   => [['rebuilder', 'decks', 'deck', 'deckbuilder']],
            'pages'          => [
                ['slug' => 'decks',       'title_en' => 'Decks',        'title_fr' => 'Decks'],
                ['slug' => 'deck',        'title_en' => 'Deck',         'title_fr' => 'Deck'],
                ['slug' => 'deckbuilder', 'title_en' => 'Deck Builder', 'title_fr' => 'Créateur de deck'],
                ['slug' => 'rebuilder',   'title_en' => 'Re:Builder',   'title_fr' => 'Re:Builder'],
            ],
        ],
        'hero-tier-list' => [
            'name'           => 'Hero Tier List',
            'description_en' => 'Interactive drag-and-drop tier list maker for Altered heroes with PNG export.',
            'description_fr' => 'Créateur interactif de tier list des héros Altered avec export PNG.',
            'icon'           => 'list-ordered',
            'pages'          => [
                ['slug' => 'hero-tier-list', 'title_en' => 'Hero tier list', 'title_fr' => 'Tier list des héros'],
            ],
        ],
        'ownership' => [
            'name'           => 'Digital Ownership',
            'description_en' => 'Altered digital collection, unopened boosters, ownership history, and default alternate art preferences.',
            'description_fr' => 'Collection numérique Altered, boosters à ouvrir, historique ownership et préférences d\'arts alternatifs.',
            'icon'           => 'gift',
            'dir'            => 'features/ownership',
            'services'       => ['ownership'],
            'proxy_services' => ['ownership'],
            'spa_hooks'      => 'spa-hooks.php',
            'pages'          => [
                ['slug' => 'ownership',            'title_en' => 'Digital Ownership',     'title_fr' => 'Collection Altered'],
                ['slug' => 'ownership-collection', 'title_en' => 'My Digital Collection', 'title_fr' => 'Ma collection Altered'],
                ['slug' => 'boosters',             'title_en' => 'My Boosters',           'title_fr' => 'Mes boosters'],
                ['slug' => 'ownership-history',    'title_en' => 'Ownership History',     'title_fr' => 'Historique ownership'],
                ['slug' => 'ownership-alt-arts',   'title_en' => 'Default alt arts',      'title_fr' => 'Arts alternatifs'],
            ],
        ],
        'card-scan' => [
            'name'           => 'Card Scan',
            'description_en' => 'QR code scanner for Altered cards (/pages/qrscan), optional floating button, and deck scan collect mode.',
            'description_fr' => 'Scanner QR de cartes Altered (/pages/qrscan), bouton flottant optionnel et mode scan de deck.',
            'icon'           => 'qr-code',
            'dir'            => 'features/card-scan',
            'spa_hooks'      => 'spa-hooks.php',
            'pages'          => [
                ['slug' => 'qrscan', 'title_en' => 'Card Scanner', 'title_fr' => 'Scanner de cartes'],
            ],
        ],
        'events' => [
            'name'           => 'Events',
            'description_en' => 'Unified calendar combining Frontier seasons, physical tournaments (ATT), and BGA tournaments.',
            'description_fr' => 'Calendrier unifié combinant saisons Frontier, tournois physiques (ATT) et tournois BGA.',
            'icon'           => 'calendar',
            'dir'            => 'features/events',
            'spa_hooks'      => 'spa-hooks.php',
            'pages'          => [
                ['slug' => 'events',               'title_en' => 'Events',            'title_fr' => 'Événements'],
                ['slug' => 're-bga-json-download', 'title_en' => 'BGA JSON download', 'title_fr' => 'Téléchargement JSON BGA'],
            ],
            'admin' => [
                ['section' => 'events-settings', 'file' => 'admin/settings.php', 'label_en' => 'Events Settings', 'label_fr' => 'Paramètres Événements', 'icon' => 'settings'],
            ],
        ],
        'tournaments' => [
            'name'           => 'Tournament Reports',
            'description_en' => 'Tournament reports backed live by GameApi with decklist decoding and player score adjustments.',
            'description_fr' => 'Rapports de tournois alimentés en direct par GameApi avec décodage des decklists et corrections.',
            'icon'           => 'trophy',
            'dir'            => 'features/tournaments',
            'spa_hooks'      => 'spa-hooks.php',
            'pages'          => [
                ['slug' => 'tournaments', 'title_en' => 'Tournament Reports', 'title_fr' => 'Rapports de tournois'],
                ['slug' => 'tournament',  'title_en' => 'Tournament Report',  'title_fr' => 'Rapport de tournoi'],
            ],
            'admin' => [
                ['section' => 'tournament-manage',   'file' => 'admin/tournaments.php', 'label_en' => 'Tournaments',           'label_fr' => 'Tournois',               'icon' => 'trophy'],
                ['section' => 'tournament-settings', 'file' => 'admin/settings.php',    'label_en' => 'Tournament Settings',   'label_fr' => 'Paramètres tournois',    'icon' => 'settings'],
                ['section' => 'tournament-ranking',  'file' => 'admin/ranking.php',     'label_en' => 'Players & corrections', 'label_fr' => 'Joueurs et corrections', 'icon' => 'medal', 'hide_in_nav' => true],
            ],
        ],
        'equinox-import' => [
            'name'           => 'Equinox Deck Import',
            'description_en' => 'Import decklists from official Altered site ZIP/CSV exports directly into user decks.',
            'description_fr' => 'Importation de decklists depuis les exports ZIP/CSV du site officiel Altered.',
            'icon'           => 'file-input',
            'dir'            => 'features/equinox-import',
            'services'       => ['decks'],
            'slug_aliases'   => [['equinox-deck-import', 'equinox-import']],
            'pages'          => [
                ['slug' => 'equinox-deck-import', 'title_en' => 'Import Decks from the Altered Site Export', 'title_fr' => "Importer des decks depuis l'export du site Altered"],
            ],
        ],
        'deck-vote' => [
            'name'           => 'Deck contest vote',
            'description_en' => 'Community tier-list voting for the starter decks contest with voting window and results admin.',
            'description_fr' => 'Vote communautaire en tier list pour le concours de decks de démarrage, avec fenêtre de vote et résultats.',
            'icon'           => 'vote',
            'dir'            => 'features/deck-vote',
            'services'       => ['decks'],
            'slug_aliases'   => [['deck-vote', 'vote']],
            'pages'          => [
                ['slug' => 'deck-vote', 'title_en' => 'Decks contest: vote', 'title_fr' => 'Concours de decks : vote'],
            ],
            'admin' => [
                ['section' => 'deck-vote', 'file' => 'admin/results.php', 'label_en' => 'Deck contest vote', 'label_fr' => 'Vote concours de decks', 'icon' => 'vote'],
            ],
        ],
        'hidden-creatures' => [
            'name'           => 'Hidden Creatures',
            'description_en' => 'Site-wide treasure hunt overlay displaying hidden creatures and secret contest codes on configured pages.',
            'description_fr' => 'Chasse au trésor globale affichant des créatures cachées et des codes concours sur les pages configurées.',
            'icon'           => 'sparkles',
            'dir'            => 'features/hidden-creatures',
            'admin'          => [
                ['section' => 'hidden-creatures', 'file' => 'admin/hunt.php', 'label_en' => 'Hidden creatures', 'label_fr' => 'Créatures cachées', 'icon' => 'sparkles'],
            ],
        ],
    ];
}

/**
 * Validated list of deactivated feature IDs from `site_settings.features_disabled`.
 * All features default to active when no setting is saved or when DB helpers are unavailable (unit tests).
 *
 * @param string[]|null $override Optional explicit disabled IDs for pure tests.
 * @return string[]
 */
function featureDisabledIds(?array $override = null): array {
    $defs = featureDefinitions();
    if ($override !== null) {
        $raw = $override;
    } elseif (function_exists('getSetting')) {
        $decoded = json_decode(getSetting('features_disabled', '[]'), true);
        $raw     = is_array($decoded) ? $decoded : [];
    } else {
        $raw = [];
    }
    $clean = [];
    foreach ($raw as $id) {
        $key = (string)$id;
        if ($key !== '' && isset($defs[$key])) {
            $clean[$key] = true;
        }
    }
    $list = array_keys($clean);
    sort($list);
    return $list;
}

/** Whether a registered feature module is currently active. */
function featureIsActive(string $featureId, ?array $disabledIds = null): bool {
    $defs = featureDefinitions();
    if (!isset($defs[$featureId])) {
        return false;
    }
    return !in_array($featureId, featureDisabledIds($disabledIds), true);
}

/**
 * Whether a proxied upstream service (`decks`, `collection`, `ownership`) is enabled by
 * at least one active owning feature. Services without declared owners stay available.
 *
 * @param string[]|null $disabledIds
 */
function featureServiceAvailable(string $proxyService, ?array $disabledIds = null): bool {
    $disabled = array_flip(featureDisabledIds($disabledIds));
    $owned    = false;
    foreach (featureDefinitions() as $id => $feature) {
        $proxyList = (array)($feature['proxy_services'] ?? []);
        if (!in_array($proxyService, $proxyList, true)) {
            continue;
        }
        $owned = true;
        if (!isset($disabled[$id])) {
            return true;
        }
    }
    return !$owned;
}

/**
 * Persist activation state of a feature in `{site_settings}` (`features_disabled`).
 * Returns false if `$featureId` is unknown.
 */
function featureSetActive(string $featureId, bool $active): bool {
    $defs = featureDefinitions();
    if (!isset($defs[$featureId])) {
        return false;
    }
    $disabled = featureDisabledIds();
    if ($active) {
        $disabled = array_values(array_filter($disabled, static fn (string $id): bool => $id !== $featureId));
    } elseif (!in_array($featureId, $disabled, true)) {
        $disabled[] = $featureId;
        sort($disabled);
    }
    saveSetting('features_disabled', json_encode(array_values($disabled)));
    return true;
}

/**
 * Page slugs owned by currently deactivated features (before alias expansion).
 *
 * @param string[]|null $disabledIds
 * @return string[]
 */
function featureDisabledPageSlugs(?array $disabledIds = null): array {
    $disabled = array_flip(featureDisabledIds($disabledIds));
    if ($disabled === []) {
        return [];
    }
    $slugs = [];
    foreach (featureDefinitions() as $id => $feature) {
        if (!isset($disabled[$id])) {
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

/**
 * Flat list of every feature page (used by admin/pages.php, includes/spa-shell.php, and docker/stack/mirror-prod.php).
 *
 * @param string[]|null $disabledIds
 */
function featureAllPages(?array $disabledIds = null): array {
    $disabled = array_flip(featureDisabledIds($disabledIds));
    $out      = [];
    foreach (featureDefinitions() as $id => $feature) {
        $isActive = !isset($disabled[$id]);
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
 * Load a feature's optional `spa-hooks.php` array descriptor.
 *
 * @return array<string, mixed>|null
 */
function featureLoadHooks(array $feature): ?array {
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
 * Collect SPA bootstrap extensions, feature flags, route-metadata resolvers,
 * pre-render redirects, and slug alias groups declared by features via `spa_hooks`.
 *
 * Slug alias groups are always collected so route guards block every alias URL of a
 * deactivated feature. For deactivated features, optional `disabled_flags` are applied
 * instead of `flags`/`bootstrap`/`route_meta`/`redirects` so core code never hardcodes
 * feature-specific flag defaults.
 *
 * @param string[]|null $disabledIds
 * @return array{
 *   bootstrap: array<string, mixed>,
 *   flags: array<string, mixed>,
 *   route_meta: array<int, callable(string, string, array<string, mixed>, string): ?array>,
 *   redirects: array<int, callable(string, array<string, mixed>): ?string>,
 *   slug_aliases: array<int, array<int, string>>
 * }
 */
function featureSpaHooks(?array $disabledIds = null): array {
    $disabled    = array_flip(featureDisabledIds($disabledIds));
    $bootstrap   = [];
    $flags       = [];
    $routeMeta   = [];
    $redirects   = [];
    $slugAliases = [];

    foreach (featureDefinitions() as $id => $feature) {
        $isActive = !isset($disabled[$id]);

        if (!empty($feature['slug_aliases']) && is_array($feature['slug_aliases'])) {
            foreach ($feature['slug_aliases'] as $group) {
                if (is_array($group)) {
                    $slugAliases[] = array_values(array_map('strval', $group));
                }
            }
        }
        $loaded = featureLoadHooks($feature);
        if ($loaded === null) {
            continue;
        }
        if (!empty($loaded['slug_aliases']) && is_array($loaded['slug_aliases'])) {
            foreach ($loaded['slug_aliases'] as $group) {
                if (is_array($group)) {
                    $slugAliases[] = array_values(array_map('strval', $group));
                }
            }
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
    }

    return [
        'bootstrap'    => $bootstrap,
        'flags'        => $flags,
        'route_meta'   => $routeMeta,
        'redirects'    => $redirects,
        'slug_aliases' => $slugAliases,
    ];
}

/**
 * Operational service readiness badges for a feature (used by `admin/features.php`).
 * Core upstream URLs come from `includes/api.php` (`apiServiceUrl` / `apiServiceLabel`);
 * feature-specific checks live inside each feature's own `spa-hooks.php` (`service_status`).
 *
 * @return array<int, array{label: string, ok: bool, optional: bool}>
 */
function featureServiceStatuses(string $featureId): array {
    $defs = featureDefinitions();
    if (!isset($defs[$featureId])) {
        return [];
    }
    $feature = $defs[$featureId];
    $out     = [];

    foreach ((array)($feature['services'] ?? []) as $svc) {
        $svc = (string)$svc;
        if ($svc === 'cards') {
            $out[] = [
                'label'    => 'Cards API',
                'ok'       => defined('CARDS_API_URL') && CARDS_API_URL !== '',
                'optional' => false,
            ];
            continue;
        }
        $label = function_exists('apiServiceLabel') ? apiServiceLabel($svc) : $svc;
        $ok    = function_exists('apiServiceUrl') && apiServiceUrl($svc) !== null;
        $out[] = [
            'label'    => $label,
            'ok'       => $ok,
            'optional' => $svc === 'collection',
        ];
    }

    $loaded = featureLoadHooks($feature);
    if ($loaded !== null && isset($loaded['service_status'])) {
        $extra = is_callable($loaded['service_status']) ? ($loaded['service_status'])() : $loaded['service_status'];
        if (is_array($extra)) {
            foreach ($extra as $item) {
                if (is_array($item) && isset($item['label'])) {
                    $out[] = [
                        'label'    => (string)$item['label'],
                        'ok'       => !empty($item['ok']),
                        'optional' => !empty($item['optional']),
                    ];
                }
            }
        }
    }

    return $out;
}

/**
 * Registered admin sections declared by features.
 * When `$onlyActive` is true, sections belonging to deactivated features are omitted
 * (used by the admin sidebar). When false (default), all sections are returned so ACL
 * editing (`admin/group-edit.php`) and direct section lookups (`admin/feature.php`)
 * preserve permissions and remain reachable.
 *
 * @param string[]|null $disabledIds
 */
function featureAdminSections(bool $onlyActive = false, ?array $disabledIds = null): array {
    static $allCached = null;
    if ($allCached === null) {
        $root      = dirname(__DIR__);
        $allCached = [];
        foreach (featureDefinitions() as $id => $feature) {
            $featDir = $feature['dir'] ?? null;
            if (!is_string($featDir) || $featDir === '') {
                continue;
            }
            $dir = $root . '/' . $featDir;
            foreach ($feature['admin'] ?? [] as $section) {
                $abs = $dir . DIRECTORY_SEPARATOR . ltrim(str_replace('/', DIRECTORY_SEPARATOR, $section['file']), DIRECTORY_SEPARATOR);
                if (!file_exists($abs)) continue;
                $allCached[] = array_merge($section, [
                    'feature_id'   => $id,
                    'feature_name' => $feature['name'],
                    'feature_icon' => $feature['icon'],
                    'abs_file'     => $abs,
                ]);
            }
        }
    }

    $disabled = array_flip(featureDisabledIds($disabledIds));
    $out      = [];
    foreach ($allCached as $sec) {
        $isActive = !isset($disabled[$sec['feature_id']]);
        if ($onlyActive && !$isActive) {
            continue;
        }
        $sec['feature_active'] = $isActive;
        $out[] = $sec;
    }
    return $out;
}
