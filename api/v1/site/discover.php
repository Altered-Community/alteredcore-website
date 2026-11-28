<?php
require_once dirname(__DIR__, 3) . '/includes/page-lang.php';
initLang();

$discoverDir = dirname(__DIR__, 3) . '/pages/_discover';
$tx = pageTexts($discoverDir . '/lang');
$rawText = static fn(string $key): string => (string)($tx[$key] ?? $key);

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
        'title'      => $rawText('nav.' . $id),
        'asideHtml'  => $_aside,
        'asideClass' => $_asideClass,
        'bodyHtml'   => $bodyHtml,
        'afterHtml'  => $_after,
    ];
}

apiReply(200, [
    'metaTitle'       => (string)($tx['meta.title'] ?? ''),
    'metaDescription' => (string)($tx['meta.description'] ?? ''),
    'headerTitle'     => $rawText('header.title'),
    'toc'             => [
        'label'    => $rawText('toc.label'),
        'toggle'   => $rawText('toc.toggle'),
        'rules'    => $rawText('toc.rules'),
        'faq'      => $rawText('toc.faq'),
        'bgaLink'  => $rawText('toc.bga_link'),
        'bga'      => $rawText('toc.bga'),
        'discord'  => $rawText('toc.discord'),
        'donate'   => $rawText('toc.donate'),
        'external' => $rawText('toc.external'),
    ],
    'sections'        => $sections,
]);
