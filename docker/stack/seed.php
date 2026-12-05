<?php
// Local / CI stack only (docker/entrypoint.sh, AC_STACK_SEED=1): gives the site the name, logo and
// main menu of production (altered.re), with section headers and item descriptions, so pages look
// like they do in production. Runs once per SEED_VERSION.

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit("CLI only.\n");
}

require_once dirname(__DIR__, 2) . '/includes/functions.php';

const SEED_VERSION = '5';

if (getSetting('stack_seed_version') === SEED_VERSION) {
    echo "[seed] already applied\n";
    exit(0);
}

// [label_en, label_fr, url, icon, children]
// Children:
//   ['@section', label_en, label_fr]                                       -> column header (is_section_header = 1)
//   [label_en, label_fr, url, icon, description_en?, description_fr?]      -> link
//   '-'                                                                    -> separator
$menu = [
    ['Cards', 'Cartes', '/pages/cards', 'fak fa-collection', [
        ['@section', 'Card database', 'Base de cartes'],
        ['Search', 'Rechercher', '/pages/cards', 'fa-solid fa-magnifying-glass', 'Every card, with filters', 'Toutes les cartes, avec filtres'],
        ['Scan', 'Scanner', '/pages/qrscan', 'fa-solid fa-qrcode', 'Identify a card with your camera', 'Identifier une carte avec la caméra'],
        ['@section', 'Game settings', 'Réglages du jeu'],
        ['Alt art preferences', 'Préférence alt art', '/pages/ownership-alt-arts', 'fa-solid fa-brush', 'Choose which art BGA shows', 'Choisir les illustrations affichées sur BGA'],
        ['Balance Patch', "Patch d'équilibrage", '/pages/current-suspensions-errata-bans', 'fa-solid fa-scale-balanced', 'Current suspensions, errata and bans', 'Suspensions, errata et bans en cours'],
        ['@section', 'My collection', 'Ma collection'],
        ['Digital Ownership', 'Propriété numérique', '/pages/ownership', 'fa-solid fa-key', 'Your digital cards', 'Tes cartes numériques'],
        ['Physical Collection', 'Collection Physique', '/pages/playset?tab=playset', 'fa-solid fa-object-group', 'Track your physical playset', 'Ton playset de cartes papier'],
    ]],
    ['Decks', 'Decks', '/pages/decks', 'fa-solid fa-box', [
        ['@section', 'Decks', 'Decks'],
        ['Decks', 'Decks', '/pages/decks', 'fa-solid fa-box', 'Community decks and your own', 'Les decks de la communauté et les tiens'],
        ['@section', 'Competition', 'Compétition'],
        ['Tournament Decklists', 'Listes de tournoi', '/pages/tournaments', 'fa-solid fa-trophy', 'Decks played in tournaments', 'Les decks joués en tournoi'],
    ]],
    ['Events', 'Évènements', '/pages/events', 'fa-solid fa-location-dot', []],
    ['Play', 'Jouer', 'https://boardgamearena.com/gamepanel?game=altered', 'fa-solid fa-dice', [
        ['@section', 'Play online', 'Jouer en ligne'],
        ['Play on Board Game Arena', 'Jouer sur Board Game Arena', 'https://boardgamearena.com/gamepanel?game=altered', 'fa-solid fa-play', 'Online games against other players', "Parties en ligne contre d'autres joueurs"],
        ['Draft & Sealed', 'Draft & Scellés', 'https://altered-draft.altered.re', 'fa-solid fa-cube', 'Limited formats on altered-draft', 'Formats limités sur altered-draft'],
        ['@section', 'Learn', 'Apprendre'],
        ['Quick Rules', 'Règles rapides', '/pages/rules', 'fa-solid fa-book', 'The basics of the game', 'Les bases du jeu'],
        ['Formats', 'Formats', '/pages/formats', 'layers', 'All the ways to play Altered', "Toutes les variantes d'Altered"],
    ]],
    ['News', 'Actualités', '/pages/news', 'fa-solid fa-newspaper', []],
    ['Community & Help', 'Communauté & Aide', 'https://www.helloasso.com/associations/altered-re-union/formulaires/1', 'fa-solid fa-users-between-lines', [
        ['@section', 'Get involved', 'Participer'],
        ['Make a gift', 'Faire un don', 'https://www.helloasso.com/associations/altered-re-union/formulaires/1', 'fa-solid fa-hand-holding-heart', 'Support the Re:Union association', "Soutenir l'association Re:Union"],
        ['Meet the team', "L'équipe", '/pages/team-roles', 'users', 'Learn about the different volunteer teams at Re:Union.', 'Découvre les différentes équipes qui composent Re:Union'],
        ['Join Re:Union', 'Rejoindre Re:Union', '/pages/current-open-roles', 'fa-solid fa-user-plus', 'Open roles in the team', "Les rôles ouverts dans l'équipe"],
        ['Roadmap', 'Roadmap', '/pages/roadmap', 'link', 'Follow our journey', 'Suivez notre aventure'],
        ['@section', 'Help', 'Aide'],
        ['FAQ', 'FAQ', '/pages/faq', 'fa-solid fa-circle-question', 'Frequently asked questions', 'Questions fréquentes'],
        ['Wiki', 'Wiki', 'https://alteredtcg.wiki.gg/', 'fa-brands fa-wikipedia-w', 'Game documentation', 'Documentation du jeu'],
        ['Bugs', 'Bugs', '/pages/feedback', 'fa-solid fa-bug', 'Report a problem', 'Signaler un problème'],
        ['@section', 'Mini games', 'Mini jeux'],
        ['Alteredle', 'Alteredle', 'https://alteredle.com/', 'fa-solid fa-square-check', 'The community mini-game', 'Le mini-jeu de la communauté'],
        ['GuessTheAlteredCard', 'GuessTheAlteredCard', 'https://nyliar.github.io/GuessTheAlteredCard/', 'eye', "Find the correct card by using the visual clues you'll be provided", 'Trouve la carte en utilisant les petits indices visuels'],
        ['Hero tier list', 'Tier list des héros', '/pages/hero-tier-list', 'list-ordered', 'Rank Altered heroes into tiers', "Classe les héros d'Altered par tier"],
    ]],
];

$db = getDB();
$db->beginTransaction();
$db->exec(q("DELETE FROM {nav_items} WHERE parent_id IS NOT NULL"));
$db->exec(q("DELETE FROM {nav_items}"));
$insert = $db->prepare(q(
    "INSERT INTO {nav_items} (parent_id, label_en, label_fr, description_en, description_fr, url, icon, sort_order, is_visible, is_blank, hide_label, is_separator, is_section_header)
     VALUES (:parent, :en, :fr, :desc_en, :desc_fr, :url, :icon, :sort, 1, :blank, :hide, :sep, :header)"
));
$add = function (?int $parent, array $item, int $sort, array $flags = []) use ($db, $insert): int {
    $en     = (string)($item[0] ?? '');
    $fr     = (string)($item[1] ?? '');
    $url    = (string)($item[2] ?? '#');
    $icon   = (string)($item[3] ?? '');
    $descEn = ($parent !== null && is_string($item[4] ?? null)) ? $item[4] : '';
    $descFr = ($parent !== null && is_string($item[5] ?? null)) ? $item[5] : '';
    $insert->execute([
        ':parent'  => $parent,
        ':en'      => $en,
        ':fr'      => $fr,
        ':desc_en' => $descEn,
        ':desc_fr' => $descFr,
        ':url'     => $url,
        ':icon'    => $icon,
        ':sort'    => $sort,
        ':blank'   => preg_match('#^https?://#', $url) ? 1 : 0,
        ':hide'    => $flags['hide_label'] ?? 0,
        ':sep'     => $flags['is_separator'] ?? 0,
        ':header'  => $flags['is_section_header'] ?? 0,
    ]);
    return (int)$db->lastInsertId();
};
// Entries every 10 so custom menu items can slot between them.
foreach ($menu as $i => $top) {
    $id = $add(null, $top, ($i + 1) * 10, $top[5] ?? []);
    foreach ($top[4] as $j => $child) {
        $sort = ($j + 1) * 10;
        if ($child === '-') {
            $add($id, ['', '', '#', 'fa-solid fa-minus'], $sort, ['is_separator' => 1]);
        } elseif (is_array($child) && ($child[0] ?? null) === '@section') {
            $add($id, [$child[1], $child[2], '#', ''], $sort, ['is_section_header' => 1]);
        } else {
            $add($id, $child, $sort);
        }
    }
}
saveSetting('site_name', 'Altered Re:Union');
saveSetting('logo_path', 'docker/stack/reunion-logo.png');
saveSetting('stack_seed_version', SEED_VERSION);
$db->commit();
echo "[seed] production menu, name and logo applied\n";
