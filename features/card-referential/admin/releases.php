<?php
// Admin > Referential · Releases. The changes not published yet (before / after of every field) and the releases:
// publishing one exports the whole referential to the CardsData git repo (one commit, tag vN) with every pending
// change. The page follows a running release on its own.
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/proxy.php';
require_once dirname(__DIR__) . '/includes/ui.php';

const CR_SECTION_RELEASES = 'cardref-releases';
const CR_ENTITY_TYPES = ['cardFamily', 'print', 'uniquePrint', 'printEffects', 'effectFragment', 'keyword', 'reminder', 'fragmentReminder', 'effectDecomposition', 'organization', 'set', 'artist', 'loreStory', 'ruling', 'format', 'banlist', 'banlistGroup', 'formatSeason', 'uniqueAllowlist', 'erratum'];

$canEdit      = adminCanEdit();
$canEditIndex = crProxyHasWritePerm('cardref-index', false);
$errors       = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured()) {
    $postAction = is_string($_POST['action'] ?? null) ? $_POST['action'] : '';
    if ($postAction === 'publish') {
        if (($e = crPostError()) !== null) {
            $errors[] = $e;
        } else {
            $notes = is_string($_POST['notes'] ?? null) ? trim($_POST['notes']) : '';
            $autoIndex = !empty($_POST['autoIndex']);
            $allowStaleVisuals = !empty($_POST['allowStaleVisuals']);
            $r = crRequest('POST', '/api/admin/releases', [], [
                'notes'             => $notes !== '' ? $notes : null,
                'autoIndex'         => $autoIndex,
                'allowStaleVisuals' => $allowStaleVisuals,
            ]);
            if ($r['ok']) {
                flash(crT('flash_release_queued', (int) ($r['data']['version'] ?? 0)));
                redirect(crAdminUrl(CR_SECTION_RELEASES, ['tab' => 'releases']));
            }
            $errors[] = $r['error'];
        }
    } elseif ($postAction === 'reindex') {
        $token = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';
        if (!csrfValid($token)) {
            $errors[] = crT('err_token');
        } elseif (!$canEditIndex) {
            $errors[] = crT('err_readonly');
        } else {
            $r = crRequest('POST', '/api/admin/search-index', [], ['mode' => 'nonunique']);
            if ($r['ok']) {
                flash(crT('flash_index_queued', (int) ($r['data']['id'] ?? 0), (int) ($r['data']['releaseVersion'] ?? 0)));
                redirect(crAdminUrl(CR_SECTION_RELEASES, ['tab' => 'releases']));
            }
            $errors[] = $r['error'];
        }
    }
}

if (!crPageStart(crT('releases_title'), 'git-branch', crT('releases_subtitle'))) return;
$tab        = ($_GET['tab'] ?? '') === 'releases' ? 'releases' : 'pending';
$page       = max(1, (int) ($_GET['page'] ?? 1));
$entityType = in_array($_GET['type'] ?? '', CR_ENTITY_TYPES, true) ? $_GET['type'] : '';
$actorId    = crActorId();
$mine       = !empty($_GET['mine']) && $actorId !== '';

$requests = [
    'releases'    => ['/api/admin/releases', []],
    'stale'       => ['/api/admin/prints/stale', []],
    'searchIndex' => ['/api/admin/search-index', []],
];
if ($tab === 'pending') {
    $requests['changes'] = ['/api/admin/changes', ['pending' => 'true', 'entityType' => $entityType, 'actorId' => $mine ? $actorId : null, 'page' => $page]];
}
$res = crGetMany($requests);
if (!$res['releases']['ok']) {
    echo crNotice('danger', (string) $res['releases']['error'], null, 'circle-alert');
    crPageEnd();
    return;
}
$pending     = (int) ($res['releases']['data']['pendingChanges'] ?? 0);
$releases    = $res['releases']['data']['releases'] ?? [];
$running     = array_filter($releases, static fn($r) => in_array($r['status'] ?? '', ['Queued', 'Publishing'], true));
$latestRel   = max([0, ...array_map(static fn($r) => ($r['status'] ?? '') === 'Published' ? (int) $r['version'] : 0, $releases)]);
$next        = 1 + $latestRel;
$repo        = crCardsDataRepoUrl();

$stalePrints = !empty($res['stale']['ok']) ? (array) ($res['stale']['data']['items'] ?? []) : [];
$staleCount  = count($stalePrints);
$builds      = !empty($res['searchIndex']['ok']) ? (array) ($res['searchIndex']['data']['builds'] ?? []) : [];
$runningIdx  = array_filter($builds, static fn($b) => in_array($b['status'] ?? '', ['Queued', 'Building'], true));
$latestIdx   = max([0, ...array_map(static fn($b) => ($b['status'] ?? '') === 'Published' ? (int) ($b['releaseVersion'] ?? 0) : 0, $builds)]);
$indexBehind = $latestRel > 0 && $latestIdx < $latestRel;

$cdnUrl          = function_exists('spaPublicServiceUrl') ? spaPublicServiceUrl('CDN') : '';
$communityCdnUrl = crCommunityCdnUrl($cdnUrl);
$releaseJsConfig = [
    'apiBase'         => BASE_URL . '/api/card-referential',
    'assetsBaseUrl'   => BASE_URL . '/assets/card-renderer',
    'cdnUrl'          => $cdnUrl,
    'communityCdnUrl' => $communityCdnUrl,
    'csrfToken'       => csrfToken(),
    'staleItems'      => array_values(array_map(static fn(array $p): array => [
        'reference' => (string) ($p['reference'] ?? ''),
        'artConfig' => $p['artConfig'] ?? null,
        'set'       => $p['set'] ?? null,
    ], $stalePrints)),
    'labels'          => [
        'loadingRefs'     => crT('release_js_loading_refs'),
        'regenStep'       => crT('release_js_regen_step'),
        'submitting'      => crT('release_js_submitting'),
        'regenError'      => crT('release_js_regen_error'),
        'rendererMissing' => crT('release_js_renderer_missing'),
        'confirmVisuals'  => crT('publish_confirm_text_visuals', $staleCount, $pending, $next),
        'confirmSkip'     => crT('publish_confirm_text', $pending, $next),
    ],
];

echo crErrors($errors);
?>
<section class="ac-card ac-stack ac-stack--sm">
    <div class="ac-row ac-row--between ac-row--wrap">
        <h2 class="ac-section-title mb-0"><?= ac_icon('rocket', 'me-1') ?><?= h(crT('publish_title', $next)) ?></h2>
        <div class="ac-row ac-row--wrap">
            <span class="ac-badge<?= $pending > 0 ? ' ac-badge--orange' : '' ?>"><?= h(crT('pending_count', $pending)) ?></span>
            <?php if ($staleCount > 0): ?>
                <span class="ac-badge ac-badge--blue"><?= ac_icon('image', 'ac-icon--14') ?> <?= h(crT('stale_visuals_count', $staleCount)) ?></span>
            <?php endif; ?>
            <?php if ($indexBehind && !$runningIdx): ?>
                <span class="ac-badge ac-badge--orange"><?= h(crT('index_behind_badge', $latestIdx, $latestRel)) ?></span>
            <?php endif; ?>
        </div>
    </div>
    <?php if ($running): $r = reset($running); ?>
        <?= crNotice('', crT('release_running', (int) $r['version']), null, 'loader-circle') ?>
        <?= crAutoRefresh(3) ?>
    <?php elseif ($runningIdx): $b = reset($runningIdx); ?>
        <?= crNotice('', crT('index_running_release', (int) ($b['id'] ?? 0), (int) ($b['releaseVersion'] ?? 0)), null, 'loader-circle') ?>
        <?= crAutoRefresh(3) ?>
    <?php elseif ($pending === 0 && $staleCount === 0 && !$indexBehind): ?>
        <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('publish_nothing')) ?></p>
    <?php elseif (!$canEdit): ?>
        <?= crNotice('neutral', crT('readonly_text')) ?>
    <?php elseif ($pending === 0 && $staleCount === 0 && $indexBehind): ?>
        <?= crNotice('warning', crT('index_behind', $latestIdx, $latestRel), null, 'circle-alert') ?>
        <?php if ($canEditIndex): ?>
        <form method="post" class="ac-row">
            <?= crCsrfField() ?>
            <input type="hidden" name="action" value="reindex">
            <button type="submit" class="ac-button"><?= ac_icon('refresh-cw') ?> <?= h(crT('index_sync_now', $latestRel)) ?></button>
        </form>
        <?php else: ?>
            <?= crNotice('neutral', crT('readonly_text')) ?>
        <?php endif; ?>
    <?php else: ?>
        <?php if ($staleCount > 0): ?>
            <div class="ac-notice" role="status">
                <?= ac_icon('image') ?>
                <div>
                    <p class="mb-0"><?= h(crT('stale_visuals_notice', $staleCount)) ?></p>
                    <p class="ac-text-small ac-text-muted mb-0">
                        <?php
                        $shownRefs = array_slice(array_map(static fn(array $p): string => (string) ($p['reference'] ?? ''), $stalePrints), 0, 8);
                        echo implode(', ', array_map(static fn(string $ref): string => '<code>' . h($ref) . '</code>', $shownRefs));
                        if ($staleCount > 8) {
                            echo ' +' . ($staleCount - 8);
                        }
                        ?>
                    </p>
                </div>
            </div>
        <?php endif; ?>
        <form
            method="post"
            id="cr-publish-form"
            class="ac-stack ac-stack--sm"
            data-cr-release-config="<?= h(json_encode($releaseJsConfig, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG)) ?>"
        >
            <?= crCsrfField() ?>
            <input type="hidden" name="action" value="publish">
            <div class="ac-field">
                <label class="ac-field__label" for="cr-notes"><?= h(crT('release_notes')) ?></label>
                <textarea class="ac-textarea" id="cr-notes" name="notes" rows="3" maxlength="2000" aria-describedby="cr-notes-hint"></textarea>
                <p class="ac-field__hint" id="cr-notes-hint"><?= h(crT('release_notes_hint')) ?></p>
            </div>
            <label class="ac-check">
                <input type="checkbox" name="autoIndex" value="1" checked>
                <span><?= h(crT('auto_index_label')) ?></span>
            </label>
            <?php if ($staleCount > 0): ?>
            <label class="ac-check">
                <input type="checkbox" name="allowStaleVisuals" value="1">
                <span><?= h(crT('allow_stale_visuals_label')) ?></span>
            </label>
            <?php endif; ?>
            <div id="cr-publish-progress" hidden></div>
            <div><button type="button" class="ac-button" data-cr-open="cr-publish-dialog"><?= ac_icon('rocket') ?> <?= h(crT('publish_button', $next)) ?></button></div>
        </form>
        <?php
        $confirmText = $staleCount > 0
            ? crT('publish_confirm_text_visuals', $staleCount, $pending, $next)
            : crT('publish_confirm_text', $pending, $next);
        echo crConfirmDialog('cr-publish-dialog', crT('publish_confirm_title', $next), $confirmText, 'cr-publish-form', crT('publish_button', $next), 'rocket');
        $rendererPath = dirname(__DIR__, 3) . '/assets/js/card-renderer/altered-card.js';
        $publishPath  = dirname(__DIR__) . '/assets/releases-publish.js';
        $rendererVer  = is_file($rendererPath) ? (string) filemtime($rendererPath) : '1';
        $publishVer   = is_file($publishPath) ? (string) filemtime($publishPath) : '1';
        ?>
        <script src="<?= h(BASE_URL . '/assets/js/card-renderer/altered-card.js?v=' . $rendererVer) ?>"></script>
        <script src="<?= h(BASE_URL . '/features/' . CR_FEATURE . '/assets/releases-publish.js?v=' . $publishVer) ?>"></script>
    <?php endif; ?>
</section>

<nav class="ac-tabs ac-tabs--underline" aria-label="<?= h(crT('releases_title')) ?>">
    <a href="<?= h(crAdminUrl(CR_SECTION_RELEASES)) ?>"<?= $tab === 'pending' ? ' aria-current="page"' : '' ?>><?= h(crT('tab_pending')) ?> <span class="ac-tabs__count"><?= $pending ?></span></a>
    <a href="<?= h(crAdminUrl(CR_SECTION_RELEASES, ['tab' => 'releases'])) ?>"<?= $tab === 'releases' ? ' aria-current="page"' : '' ?>><?= h(crT('tab_releases')) ?></a>
</nav>
<?php

if ($tab === 'pending'):
    ?>
    <?php if (adminHasSection('cardref-history')): ?>
        <div class="ac-notice" role="status">
            <?= ac_icon('history') ?>
            <div class="ac-row ac-row--between ac-row--wrap" style="flex:1">
                <p class="mb-0"><?= h(crT('pending_count', $pending)) ?></p>
                <a class="ac-button ac-button--secondary ac-button--sm" href="<?= h(crAdminUrl('cardref-history', ['status' => 'draft'])) ?>">
                    <?= ac_icon('history', 'ac-icon--14') ?> <?= h(crT('view_in_history')) ?>
                </a>
            </div>
        </div>
    <?php endif; ?>
    <div class="ac-row ac-row--between ac-row--wrap">
        <form method="get" action="<?= h(BASE_URL . '/admin/feature') ?>" class="ac-row ac-row--lg">
            <input type="hidden" name="section" value="<?= h(CR_SECTION_RELEASES) ?>">
            <div class="ac-field">
                <label class="ac-field__label" for="cr-type"><?= h(crT('entity_type')) ?></label>
                <select class="ac-select" id="cr-type" name="type" onchange="this.form.submit()">
                    <option value=""><?= h(crT('all_entities')) ?></option>
                    <?php foreach (CR_ENTITY_TYPES as $t): ?>
                    <option value="<?= h($t) ?>"<?= $t === $entityType ? ' selected' : '' ?>><?= h(crT('entity_' . $t)) ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <?php if ($actorId !== ''): ?>
            <label class="ac-check"><input type="checkbox" name="mine" value="1"<?= $mine ? ' checked' : '' ?> onchange="this.form.submit()"> <?= h(crT('only_mine')) ?></label>
            <?php endif; ?>
            <noscript><button type="submit" class="ac-button ac-button--secondary ac-button--sm"><?= h(crT('filter')) ?></button></noscript>
        </form>
    </div>
    <?php
    $changes = $res['changes'];
    if (!$changes['ok']) {
        echo crNotice('danger', (string) $changes['error'], null, 'circle-alert');
    } else {
        echo crChangeList($changes['data']['items'] ?? []);
        echo crPagination((int) $changes['data']['total'], $page, (int) $changes['data']['pageSize'],
            static fn(int $p) => crAdminUrl(CR_SECTION_RELEASES, ['type' => $entityType, 'mine' => $mine ? 1 : null, 'page' => $p]));
    }

else:
    if ($releases === []):
        echo '<div class="ac-empty"><p class="ac-empty__title">' . h(crT('releases_none')) . '</p></div>';
    else: ?>
    <div class="ac-table-wrap">
        <table class="ac-table">
            <thead><tr>
                <th scope="col"><?= h(crT('version')) ?></th><th scope="col"><?= h(crT('status')) ?></th><th scope="col"><?= h(crT('release_notes')) ?></th>
                <th scope="col"><?= h(crT('by')) ?></th><th scope="col"><?= h(crT('published_at')) ?></th>
                <th scope="col" class="ac-table__num"><?= h(crT('changes')) ?></th><th scope="col"><?= h(crT('commit')) ?></th>
            </tr></thead>
            <tbody>
            <?php foreach ($releases as $r): $v = (int) $r['version']; ?>
                <tr>
                    <td><strong>v<?= $v ?></strong></td>
                    <td><?= crStatusBadge((string) $r['status']) ?><?php if ((int) ($r['attempts'] ?? 0) > 1): ?> <span class="ac-text-caption ac-text-muted"><?= h(crT('attempts', (int) $r['attempts'])) ?></span><?php endif; ?></td>
                    <td>
                        <span class="cr-wrap"><?= h((string) ($r['notes'] ?? '')) ?></span>
                        <?php if (($r['status'] ?? '') === 'Failed' && !empty($r['error'])): ?><p class="ac-field__error mb-0"><?= h((string) $r['error']) ?></p><?php endif; ?>
                    </td>
                    <td><?= h((string) ($r['actor'] ?? '')) ?></td>
                    <td><?= h(crDate($r['publishedAt'] ?? null) ?: crDate($r['createdAt'] ?? null)) ?></td>
                    <td class="ac-table__num">
                        <?php if (($r['status'] ?? '') === 'Published'): ?>
                            <?php if (adminHasSection('cardref-history')): ?>
                                <a href="<?= h(crAdminUrl('cardref-history', ['release' => $v])) ?>" title="<?= h(crT('view_in_history')) ?>"><?= (int) ($r['changeCount'] ?? 0) ?></a>
                            <?php else: ?>
                                <?= (int) ($r['changeCount'] ?? 0) ?>
                            <?php endif; ?>
                        <?php endif; ?>
                    </td>
                    <td>
                        <?php if (($r['status'] ?? '') === 'Published'): ?>
                        <a href="<?= h($repo . '/releases/tag/v' . $v) ?>" target="_blank" rel="noopener"><?= ac_icon('tag', 'ac-icon--14') ?> v<?= $v ?></a>
                        <?php if (!empty($r['commitSha'])): ?>
                        · <a href="<?= h($repo . '/commit/' . $r['commitSha']) ?>" target="_blank" rel="noopener"><code><?= h(substr((string) $r['commitSha'], 0, 7)) ?></code></a>
                        <?php else: ?>
                        · <span class="ac-text-caption ac-text-muted"><?= h(crT('no_diff')) ?></span>
                        <?php endif; ?>
                        <?php endif; ?>
                    </td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
    <?php endif;
endif;
crPageEnd();
