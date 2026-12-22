<?php
// Admin > Referential · Ban lists. The ban lists of CardApi: each group's list (formats sharing one, e.g. NUC + Standard +
// Frontier), each format's own list and each season's (&list=group:<code> | <format> | <format>:<season>, CardApi's
// name of the list in the history). Formats that allow banned and suspended cards (sandbox, sealed) are not listed.
// Each kind (banned, suspended) is its own form: entries to remove are ticked, entries to add typed in, one call to
// CardApi (POST /api/admin/banlist-groups/{group}/banlist or /api/admin/formats/{format}/banlist), which checks every
// entry designates existing cards. DeckApi applies the lists once the formats are published (admin/formats.php).
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';

const CR_SECTION_BANLISTS = 'cardref-banlists';
const CR_BAN_KINDS = ['Banned' => 'banned', 'Suspended' => 'suspended'];

$canEdit = adminCanEdit();
$listKey = is_string($_GET['list'] ?? null) ? $_GET['list'] : '';
if ($listKey === 'shared') $listKey = 'group:constructed'; // links of the history before the groups
$errors  = [];
$posted  = []; // kind => the "add" field sent, shown again after an error

// The lists are read before a write too: the posted list must be one CardApi has.
$document = crConfigured() ? crGet('/api/formats') : ['ok' => false, 'data' => null, 'error' => null];
$lists    = $document['ok'] ? crBanlists(is_array($document['data']) ? $document['data'] : []) : [];
$list     = crFindBanlist($lists, $listKey !== '' ? $listKey : (string) ($lists[0]['key'] ?? ''));

if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured() && ($_POST['action'] ?? '') === 'save_banlist') {
    $kind   = is_string($_POST['kind'] ?? null) ? $_POST['kind'] : '';
    $addRaw = is_string($_POST['add'] ?? null) ? $_POST['add'] : '';
    $add    = crParseBanEntries($addRaw);
    $rawRem = is_array($_POST['remove'] ?? null)
        ? array_filter($_POST['remove'], 'is_scalar')
        : (is_scalar($_POST['remove'] ?? null) ? [$_POST['remove']] : []);
    $remove = array_values(array_filter(array_map('strval', $rawRem), 'strlen'));
    $reason = is_string($_POST['reason'] ?? null) ? trim($_POST['reason']) : '';
    $posted[$kind] = $addRaw;
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } elseif ($list === null) {
        $errors[] = crT('banlist_unknown');
    } elseif (!isset(CR_BAN_KINDS[$kind]) || !in_array($kind, $list['kinds'], true)) {
        $errors[] = crT('banlist_kind_invalid');
    } elseif ($add === [] && $remove === []) {
        flash(crT('flash_no_change'));
        redirect(crAdminUrl(CR_SECTION_BANLISTS, ['list' => $list['key']]));
    } else {
        $r = crRequest('POST', $list['route'], [], [
            'kind'   => $kind,
            'season' => $list['season'],
            'add'    => $add,
            'remove' => $remove,
            'reason' => $reason !== '' ? $reason : null,
        ]);
        if ($r['ok']) {
            $before = $list[CR_BAN_KINDS[$kind]];
            $after  = is_array($r['data'][CR_BAN_KINDS[$kind]] ?? null) ? $r['data'][CR_BAN_KINDS[$kind]] : [];
            $title  = $list['season'] !== null ? $list['formatLabel'] . ' ' . $list['label'] : $list['label'];
            flash(crT('flash_banlist_saved', $title, crT('flag_is' . $kind),
                count(array_diff($after, $before)), count(array_diff($before, $after))));
            redirect(crAdminUrl(CR_SECTION_BANLISTS, ['list' => $list['key']]));
        }
        $errors[] = $r['error'];
    }
}

$formatsUrl = crAdminUrl('cardref-formats');
$banlistActions = '<a class="ac-button ac-button--ghost ac-button--sm" href="' . h($formatsUrl) . '">' . ac_icon('list-checks', 'ac-icon--14') . ' ' . h(crT('formats_title')) . '</a>';
if (adminHasSection('cardref-history')) {
    $blHistParams = $list !== null
        ? ['domain' => 'formats_banlists', 'entityType' => 'banlist', 'entityKey' => $list['key']]
        : ['domain' => 'formats_banlists', 'entityType' => 'banlist'];
    $banlistActions = '<a class="ac-button ac-button--secondary ac-button--sm" href="' . h(crAdminUrl('cardref-history', $blHistParams)) . '">' . ac_icon('history', 'ac-icon--14') . ' ' . h(crT('tab_history')) . '</a> ' . $banlistActions;
}
if (!crPageStart(crT('banlists_title'), 'ban', crT('banlists_subtitle'), $banlistActions)) return;

if (!$document['ok']) {
    echo crNotice('danger', (string) $document['error'], null, 'circle-alert');
    crPageEnd();
    return;
}
if ($lists === []) {
    echo crNotice('warning', crT('formats_empty'), null, 'circle-alert');
    crPageEnd();
    return;
}
if ($list === null) {
    echo crNotice('warning', crT('banlist_unknown'), null, 'circle-alert');
    $list = $lists[0];
}

$res = crGetMany([
    'publication' => ['/api/admin/formats/publication', []],
    'changes'     => ['/api/admin/changes', ['entityType' => 'banlist', 'entityKey' => $list['key']]],
    'entries'     => ['/api/admin/formats/banlist-entries', ['entries' => implode(',', array_merge($list['banned'], $list['suspended']))]],
]);
// Card names: an older CardApi without the route (404) shows the codes only.
$cards = [];
foreach ($res['entries']['ok'] && is_array($res['entries']['data']) ? $res['entries']['data'] : [] as $e) {
    $cards[(string) ($e['entry'] ?? '')] = $e;
}

echo crErrors($errors);

// ── Which list ────────────────────────────────────────────────────────────────────────────────────────────────
$current   = $list['tab'];
$topLevel  = array_values(array_filter($lists, static fn($l) => $l['season'] === null));
$seasonsOf = array_values(array_filter($lists, static fn($l) => $l['tab'] === $current));
$tabCount  = static fn(array $l) => '<span class="ac-tabs__count">' . (count($l['banned']) + count($l['suspended'])) . '</span>';
?>
<nav class="ac-tabs ac-tabs--underline" aria-label="<?= h(crT('banlists_nav')) ?>">
    <?php foreach ($topLevel as $l): ?>
    <a href="<?= h(crAdminUrl(CR_SECTION_BANLISTS, ['list' => $l['key']])) ?>"<?= $l['tab'] === $current ? ' aria-current="page"' : '' ?>><?= h($l['label']) ?> <?= $tabCount($l) ?></a>
    <?php endforeach; ?>
</nav>
<?php if (count($seasonsOf) > 1): ?>
<nav class="ac-tabs ac-tabs--pill" aria-label="<?= h(crT('banlist_seasons_nav', (string) $list['formatLabel'])) ?>">
    <?php foreach ($seasonsOf as $l): ?>
    <a href="<?= h(crAdminUrl(CR_SECTION_BANLISTS, ['list' => $l['key']])) ?>"<?= $l['key'] === $list['key'] ? ' aria-current="page"' : '' ?>><?= h($l['season'] === null ? crT('banlist_format_own') : $l['label']) ?> <?= $tabCount($l) ?></a>
    <?php endforeach; ?>
</nav>
<?php endif; ?>

<?php
// ── What the list applies to, and whether DeckApi has it ──────────────────────────────────────────────────────
$publication = $res['publication']['ok'] && is_array($res['publication']['data']) ? $res['publication']['data'] : null;
?>
<section class="ac-card ac-stack ac-stack--sm">
    <div class="ac-row ac-row--between">
        <p class="mb-0"><?= h(match (true) {
            $list['members'] !== [] || $list['formatLabel'] === null => crT('banlist_scope_group', implode(', ', $list['members'])),
            $list['season'] === null && $list['group'] !== null => crT('banlist_scope_format_group', (string) $list['label'], crBanlistGroupLabel($lists, $list['group'])),
            $list['season'] === null => crT('banlist_scope_format', (string) $list['label']),
            default => crT('banlist_scope_season', (string) $list['label'], (string) $list['formatLabel']),
        }) ?></p>
        <?php if ($publication !== null): ?><?= crPublicationBadge(!empty($publication['upToDate']), !empty($publication['published'])) ?><?php endif; ?>
    </div>
    <?php if (!empty($list['allowBanned'])): ?><?= crNotice('neutral', crT('banlist_allows_banned', (string) $list['formatLabel'])) ?><?php endif; ?>
    <?php if (!empty($list['allowSuspended'])): ?><?= crNotice('neutral', crT('banlist_allows_suspended', (string) $list['formatLabel'])) ?><?php endif; ?>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('banlist_publish_text')) ?>
        <a href="<?= h($formatsUrl) ?>"><?= h(crT('banlist_publish_link')) ?></a></p>
    <?php if (!$res['entries']['ok'] && $res['entries']['status'] !== 404): ?>
        <?= crNotice('warning', crT('banlist_names_error', (string) $res['entries']['error']), null, 'circle-alert') ?>
    <?php endif; ?>
</section>

<?php
// ── Banned, suspended ─────────────────────────────────────────────────────────────────────────────────────────
?>
<div class="cr-two-cols">
<?php foreach (CR_BAN_KINDS as $kind => $field):
    if (!in_array($kind, $list['kinds'], true)) continue;
    $entries = $list[$field];
    $formId  = 'cr-banlist-' . $field;
    $title   = crT('flag_is' . $kind);
?>
    <section class="ac-card ac-stack ac-stack--sm">
        <h2 class="ac-section-title mb-0">
            <span class="ac-badge ac-badge--<?= $kind === 'Banned' ? 'red' : 'orange' ?>"><?= h($title) ?></span>
            <span class="ac-text-muted"><?= count($entries) ?></span>
        </h2>
        <form method="post" action="<?= h(crAdminUrl(CR_SECTION_BANLISTS, ['list' => $list['key']])) ?>" id="<?= h($formId) ?>" class="ac-stack ac-stack--sm">
            <?= crCsrfField() ?>
            <input type="hidden" name="action" value="save_banlist">
            <input type="hidden" name="kind" value="<?= h($kind) ?>">
            <?php if ($entries === []): ?>
                <div class="ac-empty"><p class="ac-empty__title"><?= h(crT('banlist_empty')) ?></p></div>
            <?php else: ?>
            <div class="ac-table-wrap">
                <table class="ac-table">
                    <thead><tr>
                        <?php if ($canEdit): ?><th scope="col" class="cr-banlist__remove"><?= h(crT('banlist_remove')) ?></th><?php endif; ?>
                        <th scope="col"><?= h(crT('banlist_entry')) ?></th>
                        <th scope="col"><?= h(crT('banlist_card')) ?></th>
                    </tr></thead>
                    <tbody>
                    <?php foreach ($entries as $i => $entry):
                        $entry = (string) $entry;
                        $card  = $cards[$entry] ?? null;
                        $name  = $card !== null ? crLoc($card['name'] ?? null) : '';
                        $id    = $formId . '-' . $i;
                        $wasTicked = in_array($entry, (array) ($_POST['remove'] ?? []), true) && ($_POST['kind'] ?? '') === $kind;
                    ?>
                        <tr>
                            <?php if ($canEdit): ?>
                            <td class="cr-banlist__remove"><input type="checkbox" id="<?= h($id) ?>" name="remove[]" value="<?= h($entry) ?>"<?= $wasTicked ? ' checked' : '' ?>
                                aria-label="<?= h(crT('banlist_remove') . ' ' . $entry) ?>"></td>
                            <?php endif; ?>
                            <td><code><?= h($entry) ?></code><br><span class="ac-text-small ac-text-muted"><?= h(crT('ban_kind_' . crBanEntryKind($entry))) ?></span></td>
                            <td>
                                <?php if ($name !== '' && !empty($card['familyId'])): ?>
                                    <a href="<?= h(crAdminUrl('cardref-cards', ['family' => (string) $card['familyId']])) ?>"><?= h($name) ?></a>
                                <?php elseif ($card !== null && empty($card['familyId'])): ?>
                                    <span class="ac-badge ac-badge--orange"><?= ac_icon('circle-alert', 'ac-icon--14') ?> <?= h(crT('banlist_no_card')) ?></span>
                                <?php endif; ?>
                            </td>
                        </tr>
                    <?php endforeach; ?>
                    </tbody>
                </table>
            </div>
            <?php endif; ?>

            <?php if ($canEdit): ?>
            <div class="ac-field">
                <label class="ac-field__label" for="<?= h($formId) ?>-add"><?= h(crT('banlist_add')) ?></label>
                <textarea class="ac-textarea" id="<?= h($formId) ?>-add" name="add" rows="3" spellcheck="false" autocomplete="off"
                    aria-describedby="<?= h($formId) ?>-add-hint"><?= h($posted[$kind] ?? '') ?></textarea>
                <p class="ac-field__hint" id="<?= h($formId) ?>-add-hint"><?= h(crT('banlist_add_hint')) ?></p>
            </div>
            <?= crReasonField($formId . '-reason') ?>
            <div><button type="submit" class="ac-button"><?= ac_icon('save') ?> <?= h(crT('banlist_save', $title)) ?></button></div>
            <?php endif; ?>
        </form>
    </section>
<?php endforeach; ?>
</div>
<?php if (!$canEdit): ?><?= crNotice('neutral', crT('readonly_text')) ?><?php endif; ?>

<?php
// ── History ───────────────────────────────────────────────────────────────────────────────────────────────────
?>
<section class="ac-card ac-stack ac-stack--sm">
    <h2 class="ac-section-title mb-0"><?= ac_icon('history', 'me-1') ?><?= h(crT('banlist_history')) ?></h2>
    <?php if (!$res['changes']['ok']): ?>
        <?= crNotice('danger', (string) $res['changes']['error'], null, 'circle-alert') ?>
    <?php else: ?>
        <?= crChangeList($res['changes']['data']['items'] ?? []) ?>
    <?php endif; ?>
</section>
<?php
crPageEnd();
