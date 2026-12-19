<?php

// crActorHeaders(): who CardApi records as the author of a change.
assertSame(['X-Actor-Id: 1b2c-kc', 'X-Actor: Reverb'], crActorHeaders(['kc_sub' => '1b2c-kc', 'kc_username' => 'Reverb']),
    'actor: Keycloak id and pseudo');
assertSame(['X-Actor-Id: 1b2c-kc', 'X-Actor: 1b2c-kc'], crActorHeaders(['kc_sub' => '1b2c-kc', 'kc_username' => '']),
    'actor: the id stands in for a missing pseudo');
assertSame(['X-Actor: local-admin'], crActorHeaders(['admin_logged_in' => true]), 'actor: local admin login, no id');
assertSame([], crActorHeaders([]), 'actor: nobody');
assertSame(['X-Actor-Id: a b', 'X-Actor: evil X-Api-Key: x'], crActorHeaders(['kc_sub' => "a\r\nb", 'kc_username' => "evil\r\nX-Api-Key: x"]),
    'actor: line breaks cannot inject a header');
assertSame(100, mb_strlen(crHeaderValue(str_repeat('é', 150))), 'header value: at most 100 characters');

// crProblem(): CardApi's error text.
assertSame('Unknown sub types: FOO.', crProblem(422, ['title' => 'x', 'detail' => 'Unknown sub types: FOO.'], ''), 'problem: detail first');
assertSame('A release is already being published.', crProblem(409, ['title' => 'A release is already being published.'], ''), 'problem: else title');
assertSame('HTTP 502', crProblem(502, null, ''), 'problem: else the status');
assertSame('Could not resolve host', crProblem(0, null, 'Could not resolve host'), 'problem: no response, curl error');

// crDiff(): fields changed by a change, from its JSON snapshots.
$before = json_encode(['id' => 302, 'name' => ['en_US' => 'Kelon', 'es_ES' => 'Kelón'], 'isErrated' => false, 'subTypes' => ['A']]);
$after  = json_encode(['id' => 302, 'name' => ['en_US' => 'Kelon', 'it_IT' => 'Kelone'], 'isErrated' => true, 'subTypes' => []]);
assertSame([
    ['name.es_ES', 'Kelón', null],
    ['isErrated', 'false', 'true'],
    ['subTypes.0', 'A', null],
    ['name.it_IT', null, 'Kelone'],
    ['subTypes', null, '[]'],
], crDiff($before, $after), 'diff: changed, removed and added fields only');
assertSame([['storyEn', null, 'Once']], crDiff(null, json_encode(['storyEn' => 'Once'])), 'diff: a create has only after values');
assertSame([['0.triggerId', '12', 'null']], crDiff(json_encode([['triggerId' => 12, 'effectId' => 3]]), json_encode([['triggerId' => null, 'effectId' => 3]])),
    'diff: effect lines, by index');
assertSame([], crDiff($before, $before), 'diff: nothing changed');

// crLocaleChanges(): only the locales the admin changed; an emptied one is removed ("").
assertSame(['fr_FR' => 'Nouveau', 'de_DE' => ''], crLocaleChanges(
    ['en_US' => 'Same', 'fr_FR' => 'Ancien', 'de_DE' => 'Alt'],
    ['en_US' => ' Same ', 'fr_FR' => 'Nouveau', 'de_DE' => '', 'es_ES' => '', 'xx_XX' => 'ignored']
), 'locales: changed and emptied ones, unknown locales ignored');
assertSame([], crLocaleChanges(['it_IT' => "a\nb"], ['it_IT' => "a\r\nb"]), 'locales: CRLF from a textarea is not a change');

// crShortInput(): stat fields.
assertSame(null, crShortInput(' '), 'short: empty keeps the value');
assertSame(3, crShortInput('3'), 'short: number');
assertSame(-1, crShortInput('-1'), 'short: negative');
assertSame(false, crShortInput('3.5'), 'short: not an integer');
assertSame(false, crShortInput('40000'), 'short: out of range');

// crChangeTarget(): where a changed entity is edited.
assertSame(['cardref-cards', ['family' => '302']], crChangeTarget('cardFamily', '302'), 'target: family');
assertSame(['cardref-cards', ['print' => 'ALT_CORE_B_AX_04_C']], crChangeTarget('printEffects', 'ALT_CORE_B_AX_04_C'), 'target: abilities -> print');
assertSame(['cardref-banlists', ['list' => 'frontier:S2']], crChangeTarget('banlist', 'frontier:S2'), 'target: ban list');
assertSame(['cardref-rulings', ['id' => 'r-1']], crChangeTarget('ruling', 'r-1'), 'target: ruling');
assertSame(null, crChangeTarget('formatSeason', 'frontier:S2'), 'target: none yet for seasons');

// Formatting.
assertSame('Kelon', crLoc(['en_US' => 'Kelon', 'fr_FR' => 'Kélon'], 'en'), 'loc: English');
assertSame('Kélon', crLoc(['en_US' => 'Kelon', 'fr_FR' => 'Kélon'], 'fr'), 'loc: French');
assertSame('Kelon', crLoc(['en_US' => 'Kelon'], 'fr'), 'loc: falls back to English');
assertSame('Kelone', crLoc(['it_IT' => 'Kelone'], 'fr'), 'loc: else any');
assertSame('', crLoc(null), 'loc: nothing');
assertSame('1 min 05 s', crDuration('2026-12-01T10:00:00Z', '2026-12-01T10:01:05Z'), 'duration: minutes');
assertSame('42 s', crDuration('2026-12-01T10:00:00Z', '2026-12-01T10:00:42Z'), 'duration: seconds');
assertSame('', crDuration('2026-12-01T10:00:00Z', null), 'duration: not finished');
assertSame('75.3 MB', crBytes(78_960_000), 'bytes: MB');
assertSame('512 B', crBytes(512), 'bytes: B');
assertSame('/admin/feature?section=cardref-cards&family=3', crAdminUrl('cardref-cards', ['family' => 3, 'tab' => null]),
    'admin url: empty params dropped');
assertSame([['name', null, 'Kelon']], crDiff(null, json_encode(['name' => 'Kelon', 'date' => null])), 'diff: empty fields of a create are not listed');

// crUnpublishedPools(): Frontier pools CardApi wants in the search manifest before it publishes the formats.
$formatsDoc = [
    ['code' => 'standard'],
    ['code' => 'frontier', 'seasons' => [
        ['code' => 'S5', 'allowlistId' => 'frontier_s05'],
        ['code' => 'S6', 'allowlistId' => 'frontier_s06'],
        ['code' => 'S7', 'allowlistId' => null],
    ]],
];
assertSame(['frontier_s06 (frontier S6)'], crUnpublishedPools($formatsDoc, [
    ['id' => 'frontier_s05', 'publishedVersion' => 2],
    ['id' => 'frontier_s06', 'publishedVersion' => null],
]), 'pools: only the unpublished ones a season uses');
assertSame([], crUnpublishedPools($formatsDoc, [['id' => 'frontier_s05', 'publishedVersion' => 1], ['id' => 'frontier_s06', 'publishedVersion' => 1]]),
    'pools: all published');

// crFormatsPublishOutcome(): what the formats publication did, DeckApi's reload included.
assertSame(['success', 'Formats published (version 3): DeckApi reloaded them.'],
    crFormatsPublishOutcome(['version' => 3, 'changed' => true, 'deckApi' => ['sent' => true, 'status' => 200, 'message' => '{}']]),
    'formats outcome: published and reloaded');
assertSame(['warning', 'Formats published (version 1), but DeckApi did not reload them: HTTP 503 — Formats:ConfigUrl is not configured. It reads the file again when it restarts, provided its Formats:ConfigUrl is set.'],
    crFormatsPublishOutcome(['version' => 1, 'changed' => true, 'deckApi' => ['sent' => true, 'status' => 503, 'message' => 'Formats:ConfigUrl is not configured.']]),
    'formats outcome: DeckApi refused, its answer shown');
assertSame('warning', crFormatsPublishOutcome(['version' => 1, 'changed' => true, 'deckApi' => ['sent' => false, 'status' => null, 'message' => 'not configured']])[0],
    'formats outcome: DeckApi not notified');
assertSame(['neutral', 'No change since version 4: nothing written, DeckApi not notified.'],
    crFormatsPublishOutcome(['version' => 4, 'changed' => false, 'deckApi' => ['sent' => false]]), 'formats outcome: unchanged');

// crDeckfmtPublishOutcome(): tables in the manifest, and the new one if the referential needed it.
assertSame('Deckfmt tables published: 2 tables in the manifest, latest wire version 2.',
    crDeckfmtPublishOutcome(['kind' => 'none', 'created' => null, 'manifest' => ['latest' => 2, 'versions' => [[], []]]]), 'deckfmt outcome: nothing new');
assertSame('Deckfmt tables published: 2 tables in the manifest, latest wire version 2, new table v2.r2.json.',
    crDeckfmtPublishOutcome(['kind' => 'revision', 'created' => 'v2.r2.json', 'manifest' => ['latest' => 2, 'versions' => [[], []]]]), 'deckfmt outcome: new revision');

// crPublicationBadge(): what the public bucket holds.
assertSame(true, str_contains(crPublicationBadge(true, true), 'ac-badge--green') && str_contains(crPublicationBadge(true, true), 'Up to date'), 'publication: up to date');
assertSame(true, str_contains(crPublicationBadge(false, true), 'ac-badge--orange') && str_contains(crPublicationBadge(false, true), 'Changes not published'), 'publication: changed since');
assertSame(true, str_contains(crPublicationBadge(false, false), 'ac-badge--red') && str_contains(crPublicationBadge(false, false), 'Never published'), 'publication: never');

// crSeasonOptions(): the seasons an admin can make current.
$frontierFormat = ['code' => 'frontier', 'currentSeason' => 'S5', 'seasons' => [
    ['code' => 'S4', 'label' => 'Saison 4', 'allowlistId' => 'frontier_s04'],
    ['code' => 'S5', 'label' => 'Saison 5', 'allowlistId' => 'frontier_s05'],
    ['code' => 'S6', 'label' => 'Saison 6', 'allowlistId' => 'frontier_s06'],
]];
$options = crSeasonOptions($frontierFormat, [['id' => 'frontier_s04', 'publishedVersion' => 1], ['id' => 'frontier_s05', 'publishedVersion' => 2], ['id' => 'frontier_s06', 'publishedVersion' => null]]);
assertSame([['S4', true, false], ['S5', true, true], ['S6', false, false]], array_map(fn($o) => [$o['code'], $o['published'], $o['current']], $options),
    'seasons: pool published, current season');

// crSeasonActivationOutcome(): the season switch, DeckApi included.
assertSame('success', crSeasonActivationOutcome(['season' => 'S6', 'allowlistId' => 'frontier_s06', 'deckApi' => ['sent' => true, 'status' => 200]])[0], 'season: DeckApi switched');
assertSame(['warning', 'Season S6 is current (pool frontier_s06), but DeckApi did not switch: HTTP 404 — Unknown format.'],
    crSeasonActivationOutcome(['season' => 'S6', 'allowlistId' => 'frontier_s06', 'deckApi' => ['sent' => true, 'status' => 404, 'message' => 'Unknown format.']]),
    'season: DeckApi refused, its answer shown');

// crBanlists(): the ban lists of GET /api/formats, groups first, each format then its seasons; none for a format
// that allows banned and suspended cards.
$banlists = crBanlists([
    'banlistGroups' => [['code' => 'constructed', 'label' => 'NUC · Standard · Frontier', 'formats' => ['standard', 'frontier'],
                         'banned' => [], 'suspended' => ['BR_34_C']]],
    'formats' => [
        ['code' => 'standard', 'label' => 'Standard', 'banlistGroup' => 'constructed', 'banned' => ['AX_04'], 'suspended' => []],
        ['code' => 'frontier', 'label' => 'Frontier', 'banlistGroup' => 'constructed', 'banned' => [], 'suspended' => [], 'seasons' => [
            ['code' => 'S2', 'label' => 'Saison 2', 'banned' => ['AX_04_C'], 'suspended' => []],
        ]],
        ['code' => 'casual', 'label' => 'Casual', 'banned' => [], 'suspended' => [], 'allowSuspended' => true],
        ['code' => 'sealed', 'label' => 'Sealed', 'banned' => [], 'suspended' => [], 'allowBanned' => true, 'allowSuspended' => true],
    ],
]);
assertSame(['group:constructed', 'standard', 'frontier', 'frontier:S2', 'casual'], array_column($banlists, 'key'), 'ban lists: order and keys, sealed left out');
$season = crFindBanlist($banlists, 'frontier:S2');
assertSame(['frontier', '/api/admin/formats/frontier/banlist', 'S2', 'Saison 2', 'Frontier', ['AX_04_C']],
    [$season['tab'], $season['route'], $season['season'], $season['label'], $season['formatLabel'], $season['banned']], 'ban lists: a season list, its route and labels');
$group = crFindBanlist($banlists, 'group:constructed');
assertSame(['/api/admin/banlist-groups/constructed/banlist', ['Standard', 'Frontier'], ['BR_34_C']], [$group['route'], $group['members'], $group['suspended']], 'ban lists: a group');
assertSame('constructed', crFindBanlist($banlists, 'standard')['group'], 'ban lists: the group of a format');
assertSame('NUC · Standard · Frontier', crBanlistGroupLabel($banlists, 'constructed'), 'ban lists: group label');
assertSame(['Banned'], crFindBanlist($banlists, 'casual')['kinds'], 'ban lists: only the kinds a format does not allow');
assertSame(null, crFindBanlist($banlists, 'frontier:S9'), 'ban lists: unknown list');

// crParseBanEntries() / crBanEntryKind(): the "add" field and what an entry designates.
assertSame(['AX_04', 'OR_27_R1', 'ALT_CORE_B_AX_04_U_3463'], crParseBanEntries(" ax_04\r\nOR_27_R1, ALT_CORE_B_AX_04_U_3463;ax_04 \n\n"), 'add: split, uppercased, deduplicated');
assertSame([], crParseBanEntries("  \n "), 'add: nothing');
assertSame(['family', 'familyRarity', 'print', 'unique'], array_map('crBanEntryKind', ['BR_06', 'OR_27_R1', 'ALT_CORE_B_AX_04_R2', 'ALT_CORE_B_AX_04_U_3463']), 'entry kinds');

// WPF-020: ruling entity label exists in both EN and FR, and CR_ENTITY_TYPES in releases.php includes 'ruling'.
$allTexts = require dirname(__DIR__) . '/includes/texts.php';
assertSame('Ruling', $allTexts['en']['entity_ruling'] ?? null, 'texts en: entity_ruling defined');
assertSame('Q&R de règle', $allTexts['fr']['entity_ruling'] ?? null, 'texts fr: entity_ruling defined');
foreach (['keyword', 'reminder', 'fragmentReminder', 'effectDecomposition'] as $et) {
    assertTrue(!empty($allTexts['en']['entity_' . $et]), "texts en: entity_{$et} defined");
    assertTrue(!empty($allTexts['fr']['entity_' . $et]), "texts fr: entity_{$et} defined");
}
$releasesSrc = (string)file_get_contents(dirname(__DIR__) . '/admin/releases.php');
assertTrue(str_contains($releasesSrc, "crRenderSpaAdminSection('cardref-releases')"), 'releases.php mounts the Angular SPA');
$releasesTs = (string)file_get_contents(dirname(__DIR__) . '/app/src/app/core/formats-helpers.ts');
assertTrue(strpos($releasesTs, "'ruling'") !== false, 'formats-helpers CR_RELEASE_ENTITY_TYPES includes ruling');
assertTrue(strpos($releasesTs, "'effectDecomposition'") !== false, 'formats-helpers CR_RELEASE_ENTITY_TYPES includes effectDecomposition');
$releasesCompTs = (string)file_get_contents(dirname(__DIR__) . '/app/src/app/features/releases/releases-section/releases-section.ts');
assertTrue(str_contains($releasesCompTs, 'autoIndex: true'), 'releases-section always sends autoIndex: true');

// crReleaseCreatePayload(): rolling-deploy-safe release body (autoIndex always true, never read from the form).
assertSame(['notes' => 'Errata Nov', 'autoIndex' => true, 'allowStaleVisuals' => true],
    crReleaseCreatePayload(['notes' => "  Errata Nov \n", 'allowStaleVisuals' => '1']), 'release payload: trimmed notes, stale visuals allowed');
assertSame(['notes' => null, 'autoIndex' => true, 'allowStaleVisuals' => false],
    crReleaseCreatePayload(['notes' => '   ']), 'release payload: blank notes -> null, stale visuals not allowed by default');
assertSame(['notes' => null, 'autoIndex' => true, 'allowStaleVisuals' => false],
    crReleaseCreatePayload(['notes' => ['x'], 'autoIndex' => '0']), 'release payload: array notes ignored, posted autoIndex cannot disable auto-indexing');

// crReleaseConfirmTexts(): dedicated copy when only stale visuals are pending (never "0 pending changes").
$onlyVisuals = crReleaseConfirmTexts(0, 3, 12);
assertSame(crT('publish_confirm_text_visuals_only', 3, 12), $onlyVisuals['visuals'], 'release confirm: visuals-only copy');
assertSame(crT('publish_confirm_text_stale_skip', 3, 12), $onlyVisuals['skip'], 'release confirm: stale-skip copy');
assertTrue(!str_contains($onlyVisuals['visuals'], ' 0 ') && !str_contains($onlyVisuals['skip'], ' 0 '), 'release confirm: no "0 pending" wording');
$mixed = crReleaseConfirmTexts(5, 2, 12);
assertSame(crT('publish_confirm_text_visuals', 2, 5, 12), $mixed['visuals'], 'release confirm: pending + visuals copy');
assertSame(crT('publish_confirm_text', 5, 12), $mixed['skip'], 'release confirm: pending-only copy');

// crLatestPublishedBuild(): max(releaseVersion) over Published builds, newest first on ties.
$idxBuilds = [
    ['id' => 9, 'status' => 'Failed',    'releaseVersion' => 12, 'mode' => 'Full'],
    ['id' => 8, 'status' => 'Published', 'releaseVersion' => 4,  'mode' => 'Full'],      // manual rebuild of an old release
    ['id' => 7, 'status' => 'Published', 'releaseVersion' => 11, 'mode' => 'NonUnique'],
    ['id' => 6, 'status' => 'Published', 'releaseVersion' => 11, 'mode' => 'Full'],
];
assertSame(7, crLatestPublishedBuild($idxBuilds)['id'] ?? null, 'latest published build: max releaseVersion, newest on tie');
assertSame(null, crLatestPublishedBuild([['id' => 1, 'status' => 'Building', 'releaseVersion' => 3]]), 'latest published build: none published');

// Copy: immediate live visibility vs CardsData snapshots, both languages; orphaned keys removed.
foreach (['en', 'fr'] as $lng) {
    foreach (['publish_confirm_text_visuals_only', 'publish_confirm_text_stale_skip', 'archive_full', 'archive_nonunique'] as $k) {
        assertTrue(!empty($allTexts[$lng][$k]), "texts {$lng}: {$k} defined");
    }
    foreach (['cards_subtitle', 'flash_family_saved', 'flash_print_saved', 'archive'] as $k) {
        assertTrue(!array_key_exists($k, $allTexts[$lng]), "texts {$lng}: orphaned {$k} removed");
    }
    foreach (['flash_lore_saved', 'flash_lore_deleted', 'ruling_delete_text', 'lore_delete_text'] as $k) {
        assertTrue(!preg_match('/pending until|en attente de la prochaine|once the next release is published|une fois la prochaine release/u', $allTexts[$lng][$k]), "texts {$lng}: {$k} no longer claims it waits for the next release");
    }
}
assertTrue(str_contains($allTexts['en']['index_restart_text'], 'live') && str_contains($allTexts['en']['index_restart_text'], 'full build'), 'texts en: index_restart_text explains live sync vs full rebuild');
assertTrue(str_contains($allTexts['fr']['index_restart_text'], 'en direct') && str_contains($allTexts['fr']['index_restart_text'], 'complète'), 'texts fr: index_restart_text explains live sync vs full rebuild');
$searchIndexSrc = (string) file_get_contents(dirname(__DIR__) . '/admin/search-index.php');
assertTrue(str_contains($searchIndexSrc, "crRenderSpaAdminSection('cardref-index')"), 'search-index.php mounts the Angular SPA');
$searchIndexTs = (string) file_get_contents(dirname(__DIR__) . '/app/src/app/features/search-index/search-index-section/search-index-section.ts');
assertTrue(str_contains($searchIndexTs, 'nonUniqueArchiveUrl') && str_contains($searchIndexTs, 'latestPublishedBuild('), 'search-index-section links the archive matching the build mode and uses max(releaseVersion)');
assertTrue(!array_key_exists('auto_index_label', $allTexts['en']), 'texts en: auto_index_label removed');
assertTrue(!array_key_exists('auto_index_label', $allTexts['fr']), 'texts fr: auto_index_label removed');

// WPF-022: crChangeList escapes raw fallback crDate() values and crSafeHttpUrl restricts schemes.
$html = crChangeList([[
    'entityType' => 'ruling',
    'entityKey'  => 'r-1',
    'operation'  => 'update',
    'createdAt'  => '<script>alert(1)</script>',
]]);
assertTrue(strpos($html, '<script>') === false && strpos($html, '&lt;script&gt;') !== false, 'crChangeList escapes unparseable createdAt');
assertSame('https://cdn.altered.re/formats.json', crSafeHttpUrl('https://cdn.altered.re/formats.json'), 'crSafeHttpUrl accepts https');
assertSame(null, crSafeHttpUrl('javascript:alert(1)'), 'crSafeHttpUrl rejects javascript:');
assertSame(null, crSafeHttpUrl('data:text/html,x'), 'crSafeHttpUrl rejects data:');
assertSame(null, crSafeHttpUrl('https://'), 'crSafeHttpUrl rejects empty host');
assertSame(null, crSafeHttpUrl(['bad']), 'crSafeHttpUrl rejects non-string');

// WPF-002: formats.php mounts the Angular SPA; pure session helpers remain covered directly.
$formatsSrc = (string)file_get_contents(dirname(__DIR__) . '/admin/formats.php');
assertTrue(str_contains($formatsSrc, "crRenderSpaAdminSection('cardref-formats')"), 'formats.php mounts the Angular SPA');
crSessionSet('cr_test_outcome', ['tone' => 'success', 'text' => 'ok']);
assertSame(['tone' => 'success', 'text' => 'ok'], crSessionPull('cr_test_outcome'), 'crSessionPull returns stored value');
assertSame(null, crSessionPull('cr_test_outcome'), 'crSessionPull clears stored value after read');

// WPF-025: card-referential/includes/client.php delegates single and parallel calls to AcServiceClient.
if (!defined('CARDAPI_URL')) define('CARDAPI_URL', 'https://cardapi.example.test/');
if (!defined('CARDAPI_ADMIN_KEY')) define('CARDAPI_ADMIN_KEY', 'adm-secret');
$_SESSION['kc_sub']      = 'sub-admin';
$_SESSION['kc_username'] = 'Alice';
$crSeen = [];
$crFakeTransport = static function (AcHttpRequest $req, ?string $token) use (&$crSeen): AcHttpResponse {
    $crSeen[] = ['method' => $req->method, 'url' => $req->url, 'headers' => $req->headers, 'body' => $req->body];
    if (str_contains($req->url, '/fail')) {
        return new AcHttpResponse(422, json_encode(['detail' => 'Bad payload']));
    }
    return new AcHttpResponse(200, json_encode(['ok' => true, 'url' => $req->url]));
};
AcServiceClient::setDefault(new AcServiceClient(
    $crFakeTransport,
    static fn(int $u, bool $f): ?string => null,
    static function (bool $r): void {},
    static function (array $prepared) use ($crFakeTransport): array {
        $out = [];
        foreach ($prepared as $k => $entry) {
            $out[$k] = $crFakeTransport($entry['req'], $entry['token']);
        }
        return $out;
    }
));
try {
    $single = crRequest('POST', '/api/admin/rulings', ['locale' => 'en', 'empty' => ''], ['title' => 'Rule']);
    assertSame(true, $single['ok'], 'crRequest returns ok=true on 200 via AcServiceClient');
    assertSame(200, $single['status'], 'crRequest returns HTTP 200 status');
    assertSame('https://cardapi.example.test/api/admin/rulings?locale=en', $crSeen[0]['url'] ?? null, 'crRequest trims base URL and filters empty query params');
    assertTrue(in_array('X-Api-Key: adm-secret', $crSeen[0]['headers'] ?? [], true), 'crRequest attaches X-Api-Key header');
    assertTrue(in_array('X-Actor-Id: sub-admin', $crSeen[0]['headers'] ?? [], true), 'crRequest attaches X-Actor-Id header');
    assertTrue(in_array('X-Actor: Alice', $crSeen[0]['headers'] ?? [], true), 'crRequest attaches X-Actor header');
    assertSame('{"title":"Rule"}', $crSeen[0]['body'] ?? null, 'crRequest JSON-encodes request body');

    $many = crGetMany([
        'a' => ['/api/admin/formats', ['page' => 1]],
        'b' => ['/api/admin/fail', []],
    ]);
    assertSame(['a', 'b'], array_keys($many), 'crGetMany preserves associative result keys');
    assertSame(true, $many['a']['ok'], 'crGetMany returns ok=true for 200 entry');
    assertSame(false, $many['b']['ok'], 'crGetMany returns ok=false for 422 entry');
    assertSame('Bad payload', $many['b']['error'], 'crGetMany extracts problem detail error');
    assertSame([], crGetMany([]), 'crGetMany short-circuits empty batch');
} finally {
    AcServiceClient::setDefault(null);
    unset($_SESSION['kc_sub'], $_SESSION['kc_username']);
}

// PFA-011: non-string / nested array inputs do not trigger TypeError or 'Array' stringification.
assertSame(false, crShortInput(['nested']), 'crShortInput rejects array without warning/TypeError');
assertSame(null, crShortInput(null), 'crShortInput treats null as empty');
assertSame([], crLocaleChanges(['en_US' => 'Old'], ['en_US' => ['nested']]), 'crLocaleChanges skips non-string locale input');

// PFA-015: rulings.php mounts the Angular SPA.
$rulingsSrc = (string)file_get_contents(dirname(__DIR__) . '/admin/rulings.php');
assertTrue(str_contains($rulingsSrc, "crRenderSpaAdminSection('cardref-rulings')"), 'rulings.php mounts the Angular SPA');

// FAN_ ban-list entries & catalog change targets.
assertSame('print', crBanEntryKind('FAN_RUA1_B_AX_01_C'), 'ban kind: FAN_ print');
assertSame('unique', crBanEntryKind('FAN_RUA1_B_AX_01_U_42'), 'ban kind: FAN_ unique');
assertSame(['cardref-catalog', []], crChangeTarget('set', 'RUA1'), 'target: set -> catalog');
assertSame(['cardref-catalog', []], crChangeTarget('artist', '15'), 'target: artist -> catalog');
