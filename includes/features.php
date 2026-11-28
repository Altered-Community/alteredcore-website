<?php
// Static feature registry & API guard — loaded by includes/functions.php.

/** Cookie of « Beta Deckbuilder » (account menu of the theme): '1' when the visitor turned it on, in this browser. */
const AC_BETA_COOKIE = 'ac_beta';

function betaModeOn(): bool {
    return ($_COOKIE[AC_BETA_COOKIE] ?? '') === '1';
}

function ownershipIsActive(): bool {
    return defined('OWNERSHIP_API_URL') && OWNERSHIP_API_URL !== '';
}

/**
 * Static definitions of all built-in features (pages, assets, admin sections).
 * Keys are the feature domain identifiers used in /api/{domain}/{endpoint}.
 */
function featureDefinitions(): array {
    return [
        'cards' => [
            'name' => 'Altered Cards',
            'icon' => 'fa-solid fa-layer-group',
            'dir'  => 'features/cards',
            'assets' => [
                'css' => ['features/cards/assets/style.css'],
            ],
            'pages' => [
                ['slug' => 'cards',       'file' => 'pages/cards.php',       'title_en' => 'Cards',            'title_fr' => 'Cartes'],
                ['slug' => 'card',        'file' => 'pages/card.php',        'title_en' => 'Card',             'title_fr' => 'Carte'],
                ['slug' => 'deckbuilder', 'file' => 'pages/deckbuilder.php', 'title_en' => 'Deck Builder',     'title_fr' => 'Créateur de deck'],
                ['slug' => 'deck',        'file' => 'pages/deck.php',        'title_en' => 'Deck',             'title_fr' => 'Deck'],
                ['slug' => 'decks',       'file' => 'pages/decks.php',       'title_en' => 'Decks',            'title_fr' => 'Decks'],
                ['slug' => 'collection',  'file' => 'pages/collection.php',  'title_en' => 'Collection',       'title_fr' => 'Collection'],
                ['slug' => 'playset',     'file' => 'pages/playset.php',     'title_en' => 'Physical Playset', 'title_fr' => 'Playset physique'],
                ['slug' => 'bgatester',   'file' => 'pages/bgatester.php',   'title_en' => 'Test Team',        'title_fr' => 'Équipe de tests'],
            ],
            'admin' => [
                ['section' => 'altered-json',   'file' => 'admin/altered-json.php',   'label_en' => 'Altered JSON',   'label_fr' => 'Altered JSON',       'icon' => 'fa-solid fa-code'],
                ['section' => 'uniques-format', 'file' => 'admin/uniques-format.php', 'label_en' => 'Uniques format', 'label_fr' => 'Format des Uniques', 'icon' => 'fa-solid fa-map'],
            ],
        ],
        'rebuilder' => [
            'name' => 'Re:Builder',
            'icon' => 'fa-solid fa-pen-ruler',
            'dir'  => 'frontend/rebuilder',
            'pages' => [
                [
                    'slug'            => 'rebuilder',
                    'type'            => 'spa',
                    'entry'           => 'dist/embed-manifest.json',
                    'mount'           => 'shadow',
                    'fullwidth'       => false,
                    'fullwidth_slugs' => ['cards'],
                    'meta'            => 'meta.php',
                    'placeholder'     => 'placeholder.php',
                    'beta_slugs'      => ['decks', 'deck', 'deckbuilder', 'cards'],
                    'title_en'        => 'Re:Builder',
                    'title_fr'        => 'Re:Builder',
                ],
            ],
        ],
        'hero-tier-list' => [
            'name' => 'Hero Tier List',
            'icon' => 'list-ordered',
            'dir'  => 'frontend/hero-tier-list',
            'pages' => [
                [
                    'slug'      => 'hero-tier-list',
                    'type'      => 'spa',
                    'entry'     => 'dist/embed-manifest.json',
                    'mount'     => 'shadow',
                    'fullwidth' => true,
                    'title_en'  => 'Hero tier list',
                    'title_fr'  => 'Tier list des héros',
                ],
            ],
        ],
        'ownership' => [
            'name' => 'Digital Ownership',
            'icon' => 'fa-solid fa-gift',
            'dir'  => 'features/ownership',
            'assets' => [
                'css' => ['features/ownership/assets/style.css'],
                'js'  => [
                    'features/ownership/js/card-tilt.js',
                    'features/ownership/js/boosters.js',
                    'features/ownership/js/history.js',
                    'features/ownership/js/alt-arts.js',
                    'features/ownership/js/alt-art-widget.js',
                    'features/ownership/js/card-modal-enhance.js',
                ],
            ],
            'pages' => [
                ['slug' => 'ownership',            'file' => 'pages/ownership.php',  'title_en' => 'Digital Ownership', 'title_fr' => 'Propriété numérique'],
                ['slug' => 'ownership-collection', 'file' => 'pages/collection.php', 'title_en' => 'Collection',        'title_fr' => 'Collection'],
                ['slug' => 'boosters',             'file' => 'pages/boosters.php',   'title_en' => 'Boosters',          'title_fr' => 'Boosters'],
                ['slug' => 'ownership-history',    'file' => 'pages/history.php',    'title_en' => 'History',           'title_fr' => 'Historique'],
                ['slug' => 'ownership-alt-arts',   'file' => 'pages/alt-arts.php',   'title_en' => 'Default alt arts',  'title_fr' => 'Arts alternatifs par défaut'],
            ],
        ],
        'card-scan' => [
            'name' => 'Card Scan',
            'icon' => 'fa-solid fa-qrcode',
            'dir'  => 'features/card-scan',
            'pages' => [
                ['slug' => 'qrscan', 'file' => 'pages/qrscan.php', 'title_en' => 'Card Scanner', 'title_fr' => 'Scanner de cartes'],
            ],
        ],
        'events' => [
            'name' => 'Réunion Events',
            'icon' => 'fa-solid fa-calendar-days',
            'dir'  => 'features/events',
            'assets' => [
                'css' => ['features/events/assets/style.css'],
                'js'  => ['features/events/assets/events.js'],
            ],
            'pages' => [
                ['slug' => 'events',               'file' => 'pages/events.php',            'title_en' => 'Events',            'title_fr' => 'Événements'],
                ['slug' => 're-bga-json-download', 'file' => 'pages/bga-json-download.php', 'title_en' => 'BGA JSON download', 'title_fr' => 'Téléchargement JSON BGA'],
            ],
            'admin' => [
                ['section' => 'events-settings', 'file' => 'admin/settings.php', 'label_en' => 'Events Settings', 'label_fr' => 'Paramètres Événements', 'icon' => 'fa-solid fa-gear'],
            ],
        ],
        'tournaments' => [
            'name' => 'Tournament Reports',
            'icon' => 'fa-solid fa-trophy',
            'dir'  => 'features/tournaments',
            'assets' => [
                'css' => ['features/tournaments/assets/style.css'],
                'js'  => ['features/tournaments/assets/app.js'],
            ],
            'pages' => [
                ['slug' => 'tournaments', 'file' => 'pages/tournaments.php', 'title_en' => 'Tournament Reports', 'title_fr' => 'Rapports de tournois'],
                ['slug' => 'tournament',  'file' => 'pages/tournament.php',  'title_en' => 'Tournament Report',  'title_fr' => 'Rapport de tournoi'],
            ],
            'admin' => [
                ['section' => 'tournament-manage',   'file' => 'admin/tournaments.php', 'label_en' => 'Tournaments',           'label_fr' => 'Tournois',               'icon' => 'fa-solid fa-trophy'],
                ['section' => 'tournament-settings', 'file' => 'admin/settings.php',    'label_en' => 'Tournament Settings',   'label_fr' => 'Paramètres tournois',    'icon' => 'fa-solid fa-gear'],
                ['section' => 'tournament-ranking',  'file' => 'admin/ranking.php',     'label_en' => 'Players & corrections', 'label_fr' => 'Joueurs et corrections', 'icon' => 'fa-solid fa-ranking-star', 'hide_in_nav' => true],
            ],
        ],
        'equinox-import' => [
            'name' => 'Equinox Deck Import',
            'icon' => 'fa-solid fa-file-zipper',
            'dir'  => 'features/equinox-import',
            'assets' => [
                'css' => ['features/equinox-import/assets/style.css'],
                'js'  => [
                    'features/equinox-import/js/edi-namespace.js',
                    'features/equinox-import/js/import-debug.js',
                    'features/equinox-import/js/import-queue.js',
                    'features/equinox-import/js/import-view.js',
                    'features/equinox-import/js/import-main.js',
                ],
            ],
            'pages' => [
                ['slug' => 'equinox-deck-import', 'file' => 'pages/import.php', 'title_en' => 'Import Decks from the Altered Site Export', 'title_fr' => "Importer des decks depuis l'export du site Altered"],
            ],
        ],
        'deck-vote' => [
            'name' => 'Deck contest vote',
            'icon' => 'vote',
            'dir'  => 'features/deck-vote',
            'assets' => [
                'css' => ['features/deck-vote/assets/vote.css'],
                'js'  => ['features/deck-vote/assets/vote.js'],
            ],
            'pages' => [
                ['slug' => 'deck-vote', 'file' => 'pages/vote.php', 'title_en' => 'Decks contest: vote', 'title_fr' => 'Concours de decks : vote'],
            ],
            'admin' => [
                ['section' => 'deck-vote', 'file' => 'admin/results.php', 'label_en' => 'Deck contest vote', 'label_fr' => 'Vote concours de decks', 'icon' => 'vote'],
            ],
        ],
        'hidden-creatures' => [
            'name' => 'Hidden Creatures',
            'icon' => 'sparkles',
            'dir'  => 'features/hidden-creatures',
            'admin' => [
                ['section' => 'hidden-creatures', 'file' => 'admin/hunt.php', 'label_en' => 'Hidden creatures', 'label_fr' => 'Créatures cachées', 'icon' => 'sparkles'],
            ],
        ],
    ];
}

/** Flat list of every feature page (used by admin/pages.php and docker/stack/mirror-prod.php). */
function featureAllPages(): array {
    $out = [];
    foreach (featureDefinitions() as $id => $feature) {
        foreach ($feature['pages'] ?? [] as $page) {
            $out[] = [
                'feature_id'   => $id,
                'feature_name' => $feature['name'],
                'feature_icon' => $feature['icon'],
                'slug'         => $page['slug'],
                'type'         => $page['type'] ?? 'php',
                'title_en'     => $page['title_en'] ?? '',
                'title_fr'     => $page['title_fr'] ?? '',
            ];
        }
    }
    return $out;
}

/** SPA pages with `beta_slugs`, as [appMeta, page] pairs: the theme shows « Beta Deckbuilder » when non-empty. */
function featureBetaPages(): array {
    $root = dirname(__DIR__);
    $out  = [];
    foreach (featureDefinitions() as $id => $feature) {
        $app = ['id' => $id, '_dir' => $root . '/' . $feature['dir']];
        foreach ($feature['pages'] ?? [] as $page) {
            if (($page['type'] ?? 'php') === 'spa' && !empty($page['beta_slugs'])) {
                $out[] = [$app, $page];
            }
        }
    }
    return $out;
}

/**
 * The SPA page that serves $slug in beta mode (e.g. decks pages), at the same URL, with its own slug (`own_slug`).
 */
function featureFindBetaPage(string $slug): ?array {
    return null;
}

function featureFindPage(string $slug): ?array {
    $root = dirname(__DIR__);
    foreach (featureDefinitions() as $id => $feature) {
        $dir = $root . '/' . $feature['dir'];
        foreach ($feature['pages'] ?? [] as $page) {
            if (($page['slug'] ?? '') !== $slug) continue;
            $css = array_map(fn($f) => BASE_URL . '/' . ltrim($f, '/'), $feature['assets']['css'] ?? []);
            $js  = array_map(fn($f) => BASE_URL . '/' . ltrim($f, '/'), $feature['assets']['js'] ?? []);
            $relFile = ltrim(str_replace('/', DIRECTORY_SEPARATOR, $page['file'] ?? ''), DIRECTORY_SEPARATOR);
            $abs = $relFile !== '' ? $dir . DIRECTORY_SEPARATOR . $relFile : '';
            if (($page['type'] ?? 'php') !== 'spa' && $abs !== '' && is_file($abs)) {
                return [
                    'slug'        => $slug,
                    'type'        => 'php',
                    'feature_id'  => $id,
                    'abs_file'    => $abs,
                    'feature_css' => $css,
                    'feature_js'  => $js,
                    'title_en'    => $page['title_en'] ?? '',
                    'title_fr'    => $page['title_fr'] ?? '',
                    'fullwidth'   => !empty($page['fullwidth']),
                ];
            }
            return [
                'slug'        => $slug,
                'type'        => 'spa',
                'feature_id'  => $id,
                'feature_css' => [],
                'feature_js'  => [],
                'title_en'    => $page['title_en'] ?? '',
                'title_fr'    => $page['title_fr'] ?? '',
                'fullwidth'   => !empty($page['fullwidth']),
            ];
        }
    }
    return null;
}

function acPageContext(?array $patch = null): array {
    static $ctx = [
        'slug'          => '',
        'is_feature'    => false,
        'feature_css'   => [],
        'feature_js'    => [],
        'global_js'     => [],
        'render_expect' => null,
    ];
    if ($patch !== null) {
        $ctx = array_merge($ctx, $patch);
    }
    return $ctx;
}

function featureGlobalAssets(string $currentSlug = ''): array {
    static $cardScanSlugs = null;
    $root = dirname(__DIR__);
    if ($cardScanSlugs === null) {
        $cfgFile = $root . '/features/card-scan/config.php';
        $cfg = file_exists($cfgFile) ? (array)require $cfgFile : [];
        $cardScanSlugs = array_values(array_unique(array_merge(
            ['qrscan'],
            array_map('strval', (array)($cfg['pages'] ?? [])),
            !empty($cfg['collect']['enabled']) ? ['decks'] : []
        )));
    }

    $scanActive = $currentSlug !== '' && in_array($currentSlug, $cardScanSlugs, true);
    $php = [];
    if ($scanActive) {
        $php[] = $root . '/features/card-scan/assets/global_head.php';
    }
    $php[] = $root . '/features/hidden-creatures/assets/global_head.php';

    return [
        'css' => $scanActive ? [
            BASE_URL . '/features/card-scan/assets/fab.css',
            BASE_URL . '/features/card-scan/assets/scanner.css',
        ] : [],
        'js' => $scanActive ? [
            BASE_URL . '/features/card-scan/js/fab.js',
            BASE_URL . '/features/card-scan/assets/scanner.js',
        ] : [],
        'php' => array_values(array_filter($php, 'file_exists')),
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
        $dir = $root . '/' . $feature['dir'];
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
    return $cached;
}

require_once __DIR__ . '/api.php';
