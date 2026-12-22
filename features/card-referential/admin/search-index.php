<?php
// Admin > Referential · Search index. Builds the search index (uniques-search-api's cli-indexer) from a published
// CardsData release: "fast" NonUnique builds (search/nonunique.tar.zst) or Full builds with every unique
// (search/full_index.tar.zst), uploaded to the public bucket and hot-reloaded by the search service (no restart).
// Published non-unique edits are also synced live from CardApi's database on save/publish, independently of releases.
// &build=<id> shows one build and its log.
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';

const CR_SECTION_INDEX = 'cardref-index';

$canEdit = adminCanEdit();
$errors  = [];
if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured() && ($_POST['action'] ?? '') === 'build') {
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } else {
        $version = (int) ($_POST['releaseVersion'] ?? 0);
        $mode = (($_POST['mode'] ?? '') === 'nonunique') ? 'nonunique' : 'full';
        $payload = ['mode' => $mode];
        if ($version > 0) $payload['releaseVersion'] = $version;
        $r = crRequest('POST', '/api/admin/search-index', [], $payload);
        if ($r['ok']) {
            flash(crT('flash_index_queued', (int) ($r['data']['id'] ?? 0), (int) ($r['data']['releaseVersion'] ?? $version)));
            redirect(crAdminUrl(CR_SECTION_INDEX));
        }
        $errors[] = $r['error'];
    }
}

if (!crPageStart(crT('index_title'), 'search', crT('index_subtitle'))) return;
$buildId = (int) ($_GET['build'] ?? 0);

// ── One build ─────────────────────────────────────────────────────────────────────────────────────────────────
if ($buildId > 0) {
    $res = crGet('/api/admin/search-index/' . $buildId);
    echo crBreadcrumb([[crT('index_title'), crAdminUrl(CR_SECTION_INDEX)], [crT('build_n', $buildId), null]]);
    if (!$res['ok']) {
        echo crNotice('danger', $res['status'] === 404 ? crT('build_not_found', $buildId) : (string) $res['error'], null, 'circle-alert');
        crPageEnd();
        return;
    }
    $b = $res['data'];
    $rows = [
        crT('status')          => crStatusBadge((string) $b['status']),
        crT('release')         => 'v' . (int) $b['releaseVersion'],
        crT('by')              => h((string) ($b['actor'] ?? '')),
        crT('created_at')      => h(crDate($b['createdAt'] ?? null)),
        crT('duration')        => h(crDuration($b['startedAt'] ?? null, $b['finishedAt'] ?? null)),
        crT('archive_size')    => h(crBytes(isset($b['archiveBytes']) ? (int) $b['archiveBytes'] : null)),
        crT('index_version')   => h((string) ($b['indexVersion'] ?? '')),
        crT('unique_sets')     => h(implode(', ', $b['uniqueSets'] ?? [])),
        'SHA-256'              => '<code class="cr-wrap">' . h((string) ($b['sha256'] ?? '')) . '</code>',
    ];
    ?>
    <section class="ac-card">
        <dl class="cr-facts">
            <?php foreach ($rows as $label => $html): if ($html === '' || $html === '<code class="cr-wrap"></code>') continue; ?>
            <dt><?= h($label) ?></dt><dd><?= $html ?></dd>
            <?php endforeach; ?>
        </dl>
        <?php if (!empty($b['error'])): ?><?= crNotice('danger', (string) $b['error'], crT('build_failed'), 'circle-alert') ?><?php endif; ?>
    </section>
    <?php if (in_array($b['status'], ['Queued', 'Building'], true)) echo crAutoRefresh(); ?>
    <section class="ac-stack ac-stack--sm">
        <h2 class="ac-section-title mb-0"><?= ac_icon('file-text', 'me-1') ?><?= h(crT('build_log')) ?></h2>
        <?php if (empty($b['log'])): ?>
            <p class="ac-text-small ac-text-muted"><?= h(crT('build_log_empty')) ?></p>
        <?php else: ?>
            <pre class="cr-log"><?= h((string) $b['log']) ?></pre>
        <?php endif; ?>
    </section>
    <?php
    crPageEnd();
    return;
}

// ── Builds ────────────────────────────────────────────────────────────────────────────────────────────────────
$res = crGetMany(['index' => ['/api/admin/search-index', []], 'releases' => ['/api/admin/releases', []]]);
echo crErrors($errors);
if (!$res['index']['ok']) {
    echo crNotice('danger', (string) $res['index']['error'], null, 'circle-alert');
    crPageEnd();
    return;
}
$builds    = $res['index']['data']['builds'] ?? [];
$published = array_values(array_filter($res['releases']['data']['releases'] ?? [], static fn($r) => ($r['status'] ?? '') === 'Published'));
$latest    = $published === [] ? null : max(array_map(static fn($r) => (int) ($r['version'] ?? 0), $published));
$running   = array_filter($builds, static fn($b) => in_array($b['status'] ?? '', ['Queued', 'Building'], true));
$lastOk    = crLatestPublishedBuild($builds);
$lastOkIsFast = $lastOk !== null && (($lastOk['mode'] ?? 'Full') === 'NonUnique');
$safeArchiveUrl = $lastOk === null ? null
    : crSafeHttpUrl($res['index']['data'][$lastOkIsFast ? 'nonUniqueArchiveUrl' : 'archiveUrl'] ?? null);
?>
<section class="ac-card ac-stack ac-stack--sm">
    <h2 class="ac-section-title mb-0"><?= ac_icon('database', 'me-1') ?><?= h(crT('index_current')) ?></h2>
    <?php if ($lastOk === null): ?>
        <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('index_never')) ?></p>
    <?php else: ?>
        <p class="mb-0"><?= h(crT('index_last_build', (int) $lastOk['id'], (int) $lastOk['releaseVersion'], crDate($lastOk['finishedAt'] ?? null))) ?>
            <span class="ac-badge<?= $lastOkIsFast ? ' ac-badge--green' : '' ?>"><?= h(crT($lastOkIsFast ? 'index_mode_fast' : 'index_mode_full')) ?></span>
            <?php if ($safeArchiveUrl !== null): ?>
            · <a href="<?= h($safeArchiveUrl) ?>" target="_blank" rel="noopener noreferrer"><?= ac_icon('external-link', 'ac-icon--14') ?> <?= h(crT($lastOkIsFast ? 'archive_nonunique' : 'archive_full')) ?></a>
            <?php endif; ?>
        </p>
        <?php if (!$running && $latest !== null && (int) $lastOk['releaseVersion'] < (int) $latest): ?>
            <?= crNotice('warning', crT('index_behind', (int) $lastOk['releaseVersion'], (int) $latest), null, 'circle-alert') ?>
        <?php endif; ?>
    <?php endif; ?>
    <?= crNotice('', crT('index_restart_text'), crT('index_restart_title')) ?>

    <?php if ($running): ?>
        <?= crAutoRefresh() ?>
    <?php elseif ($published === []): ?>
        <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('index_no_release')) ?></p>
    <?php elseif (!$canEdit): ?>
        <?= crNotice('neutral', crT('readonly_text')) ?>
    <?php else: ?>
        <form method="post" class="ac-row ac-row--lg cr-align-end">
            <?= crCsrfField() ?>
            <input type="hidden" name="action" value="build">
            <div class="ac-field">
                <label class="ac-field__label" for="cr-release"><?= h(crT('index_from_release')) ?></label>
                <select class="ac-select" id="cr-release" name="releaseVersion">
                    <?php foreach ($published as $r): ?>
                    <option value="<?= (int) $r['version'] ?>"><?= 'v' . (int) $r['version'] . (!empty($r['notes']) ? ' — ' . h(mb_strimwidth((string) $r['notes'], 0, 60, '…')) : '') ?></option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div class="ac-row">
                <button type="submit" name="mode" value="nonunique" class="ac-button"><?= ac_icon('zap') ?> <?= h(crT('index_build_fast')) ?></button>
                <button type="submit" name="mode" value="full" class="ac-button ac-button--secondary"><?= ac_icon('refresh-cw') ?> <?= h(crT('index_build')) ?></button>
            </div>
        </form>
    <?php endif; ?>
</section>

<?php if ($builds === []): ?>
    <div class="ac-empty"><p class="ac-empty__title"><?= h(crT('builds_none')) ?></p></div>
<?php else: ?>
<div class="ac-table-wrap">
    <table class="ac-table">
        <thead><tr>
            <th scope="col" class="ac-table__num">#</th><th scope="col"><?= h(crT('release')) ?></th><th scope="col"><?= h(crT('index_mode')) ?></th><th scope="col"><?= h(crT('status')) ?></th>
            <th scope="col"><?= h(crT('by')) ?></th><th scope="col"><?= h(crT('created_at')) ?></th><th scope="col"><?= h(crT('duration')) ?></th>
            <th scope="col" class="ac-table__num"><?= h(crT('archive_size')) ?></th><th scope="col"></th>
        </tr></thead>
        <tbody>
        <?php foreach ($builds as $b): $isFast = (($b['mode'] ?? 'Full') === 'NonUnique'); ?>
            <tr>
                <td class="ac-table__num"><?= (int) $b['id'] ?></td>
                <td>v<?= (int) $b['releaseVersion'] ?></td>
                <td><span class="ac-badge<?= $isFast ? ' ac-badge--green' : '' ?>"><?= h(crT($isFast ? 'index_mode_fast' : 'index_mode_full')) ?></span></td>
                <td><?= crStatusBadge((string) $b['status']) ?><?php if (!empty($b['error'])): ?><p class="ac-field__error mb-0 cr-wrap"><?= h(mb_strimwidth((string) $b['error'], 0, 160, '…')) ?></p><?php endif; ?></td>
                <td><?= h((string) ($b['actor'] ?? '')) ?></td>
                <td><?= h(crDate($b['createdAt'] ?? null)) ?></td>
                <td><?= h(crDuration($b['startedAt'] ?? null, $b['finishedAt'] ?? null)) ?></td>
                <td class="ac-table__num"><?= h(crBytes(isset($b['archiveBytes']) ? (int) $b['archiveBytes'] : null)) ?></td>
                <td><a href="<?= h(crAdminUrl(CR_SECTION_INDEX, ['build' => $b['id']])) ?>"><?= ac_icon('file-text', 'ac-icon--14') ?> <?= h(crT('details')) ?></a></td>
            </tr>
        <?php endforeach; ?>
        </tbody>
    </table>
</div>
<?php endif;
crPageEnd();
