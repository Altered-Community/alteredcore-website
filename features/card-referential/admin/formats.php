<?php
// Admin > Referential · Formats. Publishes what the deck tools read from the public bucket:
//   - the format rules and ban lists (deck-formats.json): CardApi then asks DeckApi to reload them, and DeckApi
//     revalidates the decks of the formats whose rules changed;
//   - the Deckfmt codec tables (deckfmt/manifest.json + one file per table), with a new table when the referential
//     has sets the latest one does not know.
//   - the current season of a format with seasons (Frontier): CardApi switches it (the previous one ends now) and
//     tells DeckApi; the site's Frontier filter follows (uniquesFrontierFormat()).
// Ban lists are edited in admin/banlists.php; editing the formats' rules and seasons comes with the next admin screens.
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';

const CR_SECTION_FORMATS = 'cardref-formats';
const CR_FORMATS_OUTCOME = 'cr_formats_outcome'; // session key: the last publication's result, shown once after the redirect

$canEdit = adminCanEdit();
$errors  = [];
$action  = is_string($_POST['action'] ?? null) ? $_POST['action'] : '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured() && in_array($action, ['publish_formats', 'publish_deckfmt'], true)) {
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } else {
        $r = crRequest('POST', $action === 'publish_formats' ? '/api/admin/formats/publish' : '/api/admin/deckfmt/publish', [], new stdClass());
        if ($r['ok']) {
            $data = is_array($r['data']) ? $r['data'] : [];
            if ($action === 'publish_formats') {
                [$tone, $text] = crFormatsPublishOutcome($data);
                crSessionSet(CR_FORMATS_OUTCOME, ['tone' => $tone, 'text' => $text, 'url' => null]);
            } else {
                crSessionSet(CR_FORMATS_OUTCOME, ['tone' => 'success', 'text' => crDeckfmtPublishOutcome($data), 'url' => $data['manifestUrl'] ?? null]);
            }
            redirect(crAdminUrl(CR_SECTION_FORMATS));
        }
        $errors[] = $r['error'];
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured() && $action === 'activate_season') {
    $format = is_string($_POST['format'] ?? null) ? $_POST['format'] : '';
    $season = is_string($_POST['season'] ?? null) ? $_POST['season'] : '';
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } elseif (preg_match('/^[A-Za-z0-9_-]{1,40}$/', $format) !== 1 || preg_match('/^[A-Za-z0-9_-]{1,40}$/', $season) !== 1) {
        $errors[] = crT('season_invalid');
    } else {
        $r = crRequest('POST', '/api/admin/formats/' . rawurlencode($format) . '/seasons/' . rawurlencode($season) . '/activate', [], new stdClass());
        if ($r['ok']) {
            $data = is_array($r['data']) ? $r['data'] : [];
            // The site's Frontier filter switches now rather than at its next sync with CardApi.
            $pool = (string) ($data['allowlistId'] ?? '');
            if ($format === 'frontier' && isUniquesFormatId($pool)) {
                saveSetting('uniques_frontier_format', $pool);
                saveSetting('uniques_frontier_format_synced_at', (string) time());
            }
            [$tone, $text] = crSeasonActivationOutcome($data);
            crSessionSet(CR_FORMATS_OUTCOME, ['tone' => $tone, 'text' => $text, 'url' => null]);
            redirect(crAdminUrl(CR_SECTION_FORMATS));
        }
        $errors[] = $r['error'];
    }
}

$formatsActions = adminHasSection('cardref-history')
    ? '<a class="ac-button ac-button--secondary ac-button--sm" href="' . h(crAdminUrl('cardref-history', ['domain' => 'formats_banlists'])) . '">' . ac_icon('history', 'ac-icon--14') . ' ' . h(crT('tab_history')) . '</a>'
    : '';
if (!crPageStart(crT('formats_title'), 'list-checks', crT('formats_subtitle'), $formatsActions)) return;

$outcome = crSessionPull(CR_FORMATS_OUTCOME);

$res = crGetMany([
    'formats'    => ['/api/formats', []],
    'allowlists' => ['/api/admin/allowlists', []],
    'plan'       => ['/api/admin/deckfmt/plan', []],
    'formatsPub' => ['/api/admin/formats/publication', []],
    'deckfmtPub' => ['/api/admin/deckfmt/publication', []],
]);
// What the public bucket holds; a CardApi without these routes (404) shows no status.
$formatsPub = $res['formatsPub']['ok'] ? $res['formatsPub']['data'] : null;
$deckfmtPub = $res['deckfmtPub']['ok'] ? $res['deckfmtPub']['data'] : null;
$pubError   = static fn(array $r): string => !$r['ok'] && $r['status'] !== 404 ? crNotice('danger', (string) $r['error'], null, 'circle-alert') : '';

if (is_array($outcome)) {
    echo crNotice((string) $outcome['tone'], (string) $outcome['text'], null, $outcome['tone'] === 'success' ? 'circle-check' : 'info');
    $safeOutcomeUrl = crSafeHttpUrl($outcome['url'] ?? null);
    if ($safeOutcomeUrl !== null) {
        echo '<p class="ac-text-small mb-0"><a href="' . h($safeOutcomeUrl) . '" target="_blank" rel="noopener noreferrer">'
            . ac_icon('external-link', 'ac-icon--14') . ' ' . h(crT('deckfmt_manifest')) . '</a></p>';
    }
}
echo crErrors($errors);

// ── Formats and ban lists ─────────────────────────────────────────────────────────────────────────────────────
$formats = $res['formats']['data']['formats'] ?? [];
$groups  = $res['formats']['data']['banlistGroups'] ?? [];
$groupOf = [];
foreach ($groups as $g) $groupOf[(string) ($g['code'] ?? '')] = (string) ($g['label'] ?? $g['code'] ?? '');
?>
<section class="ac-card ac-stack ac-stack--sm">
    <div class="ac-row ac-row--between">
        <h2 class="ac-section-title mb-0"><?= ac_icon('list-checks', 'me-1') ?><?= h(crT('formats_section')) ?></h2>
        <?php if (is_array($formatsPub)): ?><?= crPublicationBadge(!empty($formatsPub['upToDate']), !empty($formatsPub['published'])) ?><?php endif; ?>
    </div>
    <?php if (is_array($formatsPub)): ?>
        <p class="mb-0">
            <?php if (!empty($formatsPub['published'])): ?>
                <?= h(crT('formats_published_line', (int) ($formatsPub['version'] ?? 0), crDate($formatsPub['publishedAt'] ?? null), (string) ($formatsPub['publishedBy'] ?? ''))) ?>
                <?php $safeFormatsUrl = crSafeHttpUrl($formatsPub['url'] ?? null); if ($safeFormatsUrl !== null): ?>
                · <a href="<?= h($safeFormatsUrl) ?>" target="_blank" rel="noopener noreferrer"><?= ac_icon('external-link', 'ac-icon--14') ?> deck-formats.json</a>
                <?php endif; ?>
                <?php if (empty($formatsPub['upToDate'])): ?><br><span class="ac-text-small"><?= h(crT('formats_pending_text')) ?></span><?php endif; ?>
            <?php else: ?>
                <?= h(crT('formats_never')) ?>
            <?php endif; ?>
        </p>
    <?php endif; ?>
    <?= $pubError($res['formatsPub']) ?>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('formats_hint')) ?></p>
    <?php if (!$res['formats']['ok']): ?>
        <?= crNotice('danger', (string) $res['formats']['error'], null, 'circle-alert') ?>
    <?php elseif ($formats === []): ?>
        <?= crNotice('warning', crT('formats_empty'), null, 'circle-alert') ?>
    <?php else:
        $pools = $res['allowlists']['ok'] ? crUnpublishedPools($formats, $res['allowlists']['data'] ?? []) : [];
    ?>
        <div class="ac-table-wrap">
            <table class="ac-table">
                <thead><tr>
                    <th scope="col"><?= h(crT('format')) ?></th><th scope="col"><?= h(crT('name')) ?></th>
                    <th scope="col" class="ac-table__num"><?= h(crT('flag_isBanned')) ?></th><th scope="col" class="ac-table__num"><?= h(crT('flag_isSuspended')) ?></th>
                    <th scope="col"><?= h(crT('seasons')) ?></th>
                </tr></thead>
                <tbody>
                <?php foreach ($groups as $g): ?>
                    <tr>
                        <td><a href="<?= h(crAdminUrl('cardref-banlists', ['list' => 'group:' . (string) $g['code']])) ?>"><code>group:<?= h((string) $g['code']) ?></code></a></td>
                        <td><?= h(crT('formats_group', (string) ($g['label'] ?? $g['code']))) ?></td>
                        <td class="ac-table__num"><?= count($g['banned'] ?? []) ?></td><td class="ac-table__num"><?= count($g['suspended'] ?? []) ?></td>
                        <td></td>
                    </tr>
                <?php endforeach; ?>
                <?php foreach ($formats as $f):
                    $seasons    = $f['seasons'] ?? [];
                    $allowsAll  = !empty($f['allowBanned']) && !empty($f['allowSuspended']);
                    $group      = isset($f['banlistGroup']) ? ($groupOf[(string) $f['banlistGroup']] ?? (string) $f['banlistGroup']) : null;
                ?>
                    <tr>
                        <td><?php if ($allowsAll): ?><code><?= h((string) $f['code']) ?></code>
                            <?php else: ?><a href="<?= h(crAdminUrl('cardref-banlists', ['list' => (string) $f['code']])) ?>"><code><?= h((string) $f['code']) ?></code></a><?php endif; ?></td>
                        <td><?= h((string) ($f['label'] ?? '')) ?>
                            <?php if (!empty($f['hidden'])): ?> <span class="ac-badge"><?= h(crT('format_hidden')) ?></span><?php endif; ?>
                            <?php if (!empty($f['aliases'])): ?> <span class="ac-text-small ac-text-muted"><?= h(implode(', ', $f['aliases'])) ?></span><?php endif; ?>
                            <?php if ($group !== null): ?><br><span class="ac-text-small ac-text-muted"><?= h(crT('formats_in_group', $group)) ?></span><?php endif; ?>
                            <?php if ($allowsAll): ?><br><span class="ac-text-small ac-text-muted"><?= h(crT('formats_no_banlist')) ?></span><?php endif; ?>
                        </td>
                        <td class="ac-table__num"><?= $allowsAll || !empty($f['allowBanned']) ? '–' : count($f['banned'] ?? []) ?></td>
                        <td class="ac-table__num"><?= $allowsAll || !empty($f['allowSuspended']) ? '–' : count($f['suspended'] ?? []) ?></td>
                        <td><?php if ($seasons !== []): ?>
                            <?= h(crT('seasons_count', count($seasons))) ?>
                            <?php if (!empty($f['currentSeason'])): ?> · <span class="ac-badge ac-badge--green"><?= h(crT('season_current', (string) $f['currentSeason'])) ?></span><?php endif; ?>
                        <?php endif; ?></td>
                    </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
        <?php if (!$res['allowlists']['ok']): ?>
            <?= crNotice('danger', (string) $res['allowlists']['error'], null, 'circle-alert') ?>
        <?php elseif ($pools !== []): ?>
            <?= crNotice('warning', crT('formats_pools_unpublished', implode(', ', $pools)), null, 'circle-alert') ?>
        <?php elseif (!$canEdit): ?>
            <?= crNotice('neutral', crT('readonly_text')) ?>
        <?php else: ?>
            <form method="post" id="cr-publish-formats">
                <?= crCsrfField() ?>
                <input type="hidden" name="action" value="publish_formats">
                <button type="button" class="ac-button" data-cr-open="cr-publish-formats-dialog"><?= ac_icon('upload') ?> <?= h(crT('formats_publish')) ?></button>
            </form>
            <?= crConfirmDialog('cr-publish-formats-dialog', crT('formats_publish_confirm_title'), crT('formats_publish_confirm_text'),
                'cr-publish-formats', crT('formats_publish'), 'upload') ?>
        <?php endif; ?>
    <?php endif; ?>
</section>

<?php
// ── Seasons ───────────────────────────────────────────────────────────────────────────────────────────────────
$seasonal = array_values(array_filter($formats, static fn($f) => !empty($f['seasons'])));
if ($seasonal !== [] && $res['allowlists']['ok']):
?>
<section class="ac-card ac-stack ac-stack--sm">
    <h2 class="ac-section-title mb-0"><?= ac_icon('calendar', 'me-1') ?><?= h(crT('seasons_section')) ?></h2>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('seasons_hint')) ?></p>
    <?php foreach ($seasonal as $f):
        $code    = (string) $f['code'];
        $options = crSeasonOptions($f, $res['allowlists']['data'] ?? []);
        $current = array_values(array_filter($options, static fn($o) => $o['current']))[0] ?? null;
        $formId  = 'cr-season-' . $code;
    ?>
        <div class="ac-stack ac-stack--sm">
            <p class="mb-0"><strong><?= h((string) ($f['label'] ?? $code)) ?></strong> ·
                <?php if ($current !== null): ?>
                    <?= h(crT('season_now', $current['label'], $current['pool'])) ?>
                <?php else: ?>
                    <?= h(crT('season_none')) ?>
                <?php endif; ?>
            </p>
            <?php if (!$canEdit): ?>
                <?= crNotice('neutral', crT('readonly_text')) ?>
            <?php else: ?>
            <form method="post" id="<?= h($formId) ?>" class="ac-row ac-row--lg cr-align-end">
                <?= crCsrfField() ?>
                <input type="hidden" name="action" value="activate_season">
                <input type="hidden" name="format" value="<?= h($code) ?>">
                <div class="ac-field">
                    <label class="ac-field__label" for="<?= h($formId) ?>-select"><?= h(crT('season_choose')) ?></label>
                    <select class="ac-select" id="<?= h($formId) ?>-select" name="season">
                        <?php foreach (array_reverse($options) as $o): ?>
                        <option value="<?= h($o['code']) ?>"<?= $o['current'] ? ' selected' : '' ?><?= $o['published'] ? '' : ' disabled' ?>>
                            <?= h($o['label'] . ' (' . $o['code'] . ($o['pool'] !== '' ? ', ' . $o['pool'] : '') . ')'
                                . ($o['current'] ? ' — ' . crT('season_current_option') : '')
                                . ($o['published'] ? '' : ' — ' . crT('season_pool_unpublished'))) ?>
                        </option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div><button type="button" class="ac-button" data-cr-open="<?= h($formId) ?>-dialog"><?= ac_icon('play') ?> <?= h(crT('season_activate')) ?></button></div>
            </form>
            <?= crConfirmDialog($formId . '-dialog', crT('season_activate_confirm_title'), crT('season_activate_confirm_text', (string) ($f['label'] ?? $code)),
                $formId, crT('season_activate'), 'play') ?>
            <?php endif; ?>
        </div>
    <?php endforeach; ?>
</section>
<?php endif; ?>

<?php
// ── Deckfmt tables ────────────────────────────────────────────────────────────────────────────────────────────
$plan = $res['plan']['data'] ?? [];
?>
<section class="ac-card ac-stack ac-stack--sm">
    <div class="ac-row ac-row--between">
        <h2 class="ac-section-title mb-0"><?= ac_icon('binary', 'me-1') ?><?= h(crT('deckfmt_section')) ?></h2>
        <?php if (is_array($deckfmtPub)): ?><?= crPublicationBadge(!empty($deckfmtPub['upToDate']), !empty($deckfmtPub['publishedAt'])) ?><?php endif; ?>
    </div>
    <?php if (is_array($deckfmtPub)): ?>
        <p class="mb-0">
            <?php if (!empty($deckfmtPub['publishedAt'])): ?>
                <?= h(crT('deckfmt_published_line', crDate($deckfmtPub['publishedAt']))) ?>
                <?php $safeManifestUrl = crSafeHttpUrl($deckfmtPub['manifestUrl'] ?? null); if ($safeManifestUrl !== null): ?>
                · <a href="<?= h($safeManifestUrl) ?>" target="_blank" rel="noopener noreferrer"><?= ac_icon('external-link', 'ac-icon--14') ?> <?= h(crT('deckfmt_manifest')) ?></a>
                <?php endif; ?>
            <?php else: ?>
                <?= h(crT('deckfmt_never')) ?>
            <?php endif; ?>
            <?php if (!empty($deckfmtPub['unpublished'])): ?>
                <br><span class="ac-text-small"><?= h(crT('deckfmt_unpublished', implode(', ', $deckfmtPub['unpublished']))) ?></span>
            <?php endif; ?>
        </p>
    <?php endif; ?>
    <?= $pubError($res['deckfmtPub']) ?>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('deckfmt_hint')) ?></p>
    <?php if (!$res['plan']['ok']): ?>
        <?= crNotice('danger', (string) $res['plan']['error'], null, 'circle-alert') ?>
    <?php else:
        $kind = (string) ($plan['kind'] ?? 'none');
        $next = 'v' . (int) ($plan['version'] ?? 0) . '.r' . (int) ($plan['revision'] ?? 0);
    ?>
        <?php if (!empty($plan['errors'])): ?>
            <?= crNotice('danger', implode(' ', array_map('strval', $plan['errors'])), crT('deckfmt_errors'), 'circle-alert') ?>
        <?php elseif ($kind === 'version'): ?>
            <?= crNotice('warning', crT('deckfmt_plan_version', implode(', ', $plan['widenedSets'] ?? []), $next), null, 'circle-alert') ?>
        <?php elseif ($kind === 'revision'): ?>
            <?= crNotice('', crT('deckfmt_plan_revision', implode(', ', $plan['addedSets'] ?? []), $next)) ?>
        <?php else: ?>
            <p class="mb-0"><?= h(crT('deckfmt_plan_none', $next)) ?></p>
        <?php endif; ?>

        <?php if (!empty($plan['errors'])): ?>
        <?php elseif (!$canEdit): ?>
            <?= crNotice('neutral', crT('readonly_text')) ?>
        <?php else: ?>
            <form method="post" id="cr-publish-deckfmt">
                <?= crCsrfField() ?>
                <input type="hidden" name="action" value="publish_deckfmt">
                <button type="button" class="ac-button" data-cr-open="cr-publish-deckfmt-dialog"><?= ac_icon('upload') ?> <?= h(crT('deckfmt_publish')) ?></button>
            </form>
            <?= crConfirmDialog('cr-publish-deckfmt-dialog', crT('deckfmt_publish_confirm_title'),
                crT($kind === 'none' ? 'deckfmt_publish_confirm_text' : 'deckfmt_publish_confirm_text_new', $next),
                'cr-publish-deckfmt', crT('deckfmt_publish'), 'upload') ?>
        <?php endif; ?>
    <?php endif; ?>
</section>
<?php
crPageEnd();
