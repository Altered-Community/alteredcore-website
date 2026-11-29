<?php
// Auto-discovery registry of feature modules (`features/*`).
// Declares admin settings sections, toggleable page slugs (`admin/pages.php`, `includes/spa-shell.php`),
// and optional declarative SPA hooks (`spa_hooks`).

function featureDefinitions(): array {
    return [
        'cards' => [
            'name'      => 'Altered Cards',
            'icon'      => 'layers',
            'dir'       => 'features/cards',
            'spa_hooks' => 'spa-hooks.php',
            'pages'     => [
                ['slug' => 'cards',       'title_en' => 'Cards',            'title_fr' => 'Cartes'],
                ['slug' => 'card',        'title_en' => 'Card',             'title_fr' => 'Carte'],
                ['slug' => 'deckbuilder', 'title_en' => 'Deck Builder',     'title_fr' => 'Créateur de deck'],
                ['slug' => 'deck',        'title_en' => 'Deck',             'title_fr' => 'Deck'],
                ['slug' => 'decks',       'title_en' => 'Decks',            'title_fr' => 'Decks'],
                ['slug' => 'collection',  'title_en' => 'Collection',       'title_fr' => 'Ma Collection Physique'],
                ['slug' => 'playset',     'title_en' => 'Physical Playset', 'title_fr' => 'Playset physique'],
                ['slug' => 'bgatester',   'title_en' => 'Test Team',        'title_fr' => 'Équipe de tests'],
            ],
            'admin' => [
                ['section' => 'altered-json',   'file' => 'admin/altered-json.php',   'label_en' => 'Altered JSON',   'label_fr' => 'Altered JSON',       'icon' => 'code'],
                ['section' => 'uniques-format', 'file' => 'admin/uniques-format.php', 'label_en' => 'Uniques format', 'label_fr' => 'Format des Uniques', 'icon' => 'map'],
            ],
        ],
        'rebuilder' => [
            'name'  => 'Re:Builder',
            'icon'  => 'pencil-ruler',
            'pages' => [
                ['slug' => 'rebuilder', 'title_en' => 'Re:Builder', 'title_fr' => 'Re:Builder'],
            ],
        ],
        'hero-tier-list' => [
            'name'  => 'Hero Tier List',
            'icon'  => 'list-ordered',
            'pages' => [
                ['slug' => 'hero-tier-list', 'title_en' => 'Hero tier list', 'title_fr' => 'Tier list des héros'],
            ],
        ],
        'ownership' => [
            'name'      => 'Digital Ownership',
            'icon'      => 'gift',
            'dir'       => 'features/ownership',
            'spa_hooks' => 'spa-hooks.php',
            'pages'     => [
                ['slug' => 'ownership',            'title_en' => 'Digital Ownership',     'title_fr' => 'Collection Altered'],
                ['slug' => 'ownership-collection', 'title_en' => 'My Digital Collection', 'title_fr' => 'Ma collection Altered'],
                ['slug' => 'boosters',             'title_en' => 'My Boosters',           'title_fr' => 'Mes boosters'],
                ['slug' => 'ownership-history',    'title_en' => 'Ownership History',     'title_fr' => 'Historique ownership'],
                ['slug' => 'ownership-alt-arts',   'title_en' => 'Default alt arts',      'title_fr' => 'Arts alternatifs'],
            ],
        ],
        'card-scan' => [
            'name'      => 'Card Scan',
            'icon'      => 'qr-code',
            'dir'       => 'features/card-scan',
            'spa_hooks' => 'spa-hooks.php',
            'pages'     => [
                ['slug' => 'qrscan', 'title_en' => 'Card Scanner', 'title_fr' => 'Scanner de cartes'],
            ],
        ],
        'events' => [
            'name'  => 'Events',
            'icon'  => 'calendar',
            'dir'   => 'features/events',
            'pages' => [
                ['slug' => 'events',               'title_en' => 'Events',            'title_fr' => 'Événements'],
                ['slug' => 're-bga-json-download', 'title_en' => 'BGA JSON download', 'title_fr' => 'Téléchargement JSON BGA'],
            ],
            'admin' => [
                ['section' => 'events-settings', 'file' => 'admin/settings.php', 'label_en' => 'Events Settings', 'label_fr' => 'Paramètres Événements', 'icon' => 'settings'],
            ],
        ],
        'tournaments' => [
            'name'  => 'Tournament Reports',
            'icon'  => 'trophy',
            'dir'   => 'features/tournaments',
            'pages' => [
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
            'name'         => 'Equinox Deck Import',
            'icon'         => 'file-import',
            'dir'          => 'features/equinox-import',
            'slug_aliases' => [['equinox-deck-import', 'equinox-import']],
            'pages'        => [
                ['slug' => 'equinox-deck-import', 'title_en' => 'Import Decks from the Altered Site Export', 'title_fr' => "Importer des decks depuis l'export du site Altered"],
            ],
        ],
        'deck-vote' => [
            'name'         => 'Deck contest vote',
            'icon'         => 'vote',
            'dir'          => 'features/deck-vote',
            'slug_aliases' => [['deck-vote', 'vote']],
            'pages'        => [
                ['slug' => 'deck-vote', 'title_en' => 'Decks contest: vote', 'title_fr' => 'Concours de decks : vote'],
            ],
            'admin' => [
                ['section' => 'deck-vote', 'file' => 'admin/results.php', 'label_en' => 'Deck contest vote', 'label_fr' => 'Vote concours de decks', 'icon' => 'vote'],
            ],
        ],
        'hidden-creatures' => [
            'name'  => 'Hidden Creatures',
            'icon'  => 'sparkles',
            'dir'   => 'features/hidden-creatures',
            'admin' => [
                ['section' => 'hidden-creatures', 'file' => 'admin/hunt.php', 'label_en' => 'Hidden creatures', 'label_fr' => 'Créatures cachées', 'icon' => 'sparkles'],
            ],
        ],
    ];
}

/** Flat list of every feature page (used by admin/pages.php, includes/spa-shell.php, and docker/stack/mirror-prod.php). */
function featureAllPages(): array {
    $out = [];
    foreach (featureDefinitions() as $id => $feature) {
        foreach ($feature['pages'] ?? [] as $page) {
            $out[] = [
                'feature_id'   => $id,
                'feature_name' => $feature['name'],
                'feature_icon' => $feature['icon'],
                'slug'         => $page['slug'],
                'title_en'     => $page['title_en'] ?? '',
                'title_fr'     => $page['title_fr'] ?? '',
            ];
        }
    }
    return $out;
}

/**
 * Collect SPA bootstrap extensions, feature flags, route-metadata resolvers,
 * pre-render redirects, and slug alias groups declared by features via `spa_hooks`.
 *
 * @return array{
 *   bootstrap: array<string, mixed>,
 *   flags: array<string, mixed>,
 *   route_meta: array<int, callable(string, string, array<string, mixed>, string): ?array>,
 *   redirects: array<int, callable(string, array<string, mixed>): ?string>,
 *   slug_aliases: array<int, array<int, string>>
 * }
 */
function featureSpaHooks(): array {
    $root        = dirname(__DIR__);
    $bootstrap   = [];
    $flags       = [];
    $routeMeta   = [];
    $redirects   = [];
    $slugAliases = [];

    foreach (featureDefinitions() as $feature) {
        if (!empty($feature['slug_aliases']) && is_array($feature['slug_aliases'])) {
            foreach ($feature['slug_aliases'] as $group) {
                if (is_array($group)) {
                    $slugAliases[] = array_values(array_map('strval', $group));
                }
            }
        }
        $hookRel = $feature['spa_hooks'] ?? null;
        $dir     = $feature['dir'] ?? null;
        if (!is_string($hookRel) || $hookRel === '' || !is_string($dir) || $dir === '') {
            continue;
        }
        $hookPath = $root . '/' . trim($dir, '/') . '/' . ltrim($hookRel, '/');
        if (!is_file($hookPath)) {
            continue;
        }
        $loaded = require $hookPath;
        if (!is_array($loaded)) {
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
        if (!empty($loaded['slug_aliases']) && is_array($loaded['slug_aliases'])) {
            foreach ($loaded['slug_aliases'] as $group) {
                if (is_array($group)) {
                    $slugAliases[] = array_values(array_map('strval', $group));
                }
            }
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

function featureAdminSections(): array {
    static $cached = null;
    if ($cached !== null) {
        return $cached;
    }
    $root     = dirname(__DIR__);
    $sections = [];
    foreach (featureDefinitions() as $id => $feature) {
        $featDir = $feature['dir'] ?? null;
        if (!is_string($featDir) || $featDir === '') {
            continue;
        }
        $dir = $root . '/' . $featDir;
        foreach ($feature['admin'] ?? [] as $section) {
            $abs = $dir . DIRECTORY_SEPARATOR . ltrim(str_replace('/', DIRECTORY_SEPARATOR, $section['file']), DIRECTORY_SEPARATOR);
            if (!file_exists($abs)) continue;
            $sections[] = array_merge($section, [
                'feature_id'   => $id,
                'feature_name' => $feature['name'],
                'feature_icon' => $feature['icon'],
                'abs_file'     => $abs,
            ]);
        }
    }
    $cached = $sections;
    return $sections;
}
