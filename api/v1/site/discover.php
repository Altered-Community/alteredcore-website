<?php
require_once dirname(__DIR__, 3) . '/includes/page-lang.php';
initLang();

$discoverDir = dirname(__DIR__, 3) . '/pages/_discover';
$tx = pageTexts($discoverDir . '/lang');

$sectionDefs = [
    ['id' => 'world'],
    ['id' => 'gameplay'],
    ['id' => 'play'],
    ['id' => 'decks'],
    ['id' => 'project'],
    ['id' => 'join'],
];

$sections = [];
foreach ($sectionDefs as $s) {
    $id = $s['id'];
    $_aside = $_asideClass = $_after = '';
    $partial = $discoverDir . '/sections/' . $id . '.php';
    ob_start();
    if (is_file($partial)) {
        include $partial;
    }
    $bodyHtml = (string)ob_get_clean();
    $sections[] = [
        'id'         => $id,
        'title'      => pageText($tx, 'nav.' . $id),
        'asideHtml'  => $_aside,
        'asideClass' => $_asideClass,
        'bodyHtml'   => $bodyHtml,
        'afterHtml'  => $_after,
    ];
}

apiReply(200, [
    'metaTitle'       => (string)($tx['meta.title'] ?? ''),
    'metaDescription' => (string)($tx['meta.description'] ?? ''),
    'headerTitle'     => pageText($tx, 'header.title'),
    'toc'             => [
        'label'    => pageText($tx, 'toc.label'),
        'toggle'   => pageText($tx, 'toc.toggle'),
        'rules'    => pageText($tx, 'toc.rules'),
        'faq'      => pageText($tx, 'toc.faq'),
        'bgaLink'  => pageText($tx, 'toc.bga_link'),
        'bga'      => pageText($tx, 'toc.bga'),
        'discord'  => pageText($tx, 'toc.discord'),
        'donate'   => pageText($tx, 'toc.donate'),
        'external' => pageText($tx, 'toc.external'),
    ],
    'sections'        => $sections,
]);
