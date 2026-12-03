<?php
// Admin > Référentiel · Lore. Lore stories of CardApi: list (set, text search, stories not linked to a card),
// create (&new=1, &family=<id> to link it), edit and delete (&id=<uuid>), with the story's change history.
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';

const CR_SECTION_LORE = 'cardref-lore';
const CR_LORE_TEXTS = ['cardReference', 'date', 'narrator', 'flavorTextEn', 'flavorTextFr', 'inspirationEn', 'inspirationFr', 'storyEn', 'storyFr'];
const CR_LORE_LONG = ['flavorTextEn', 'flavorTextFr', 'inspirationEn', 'inspirationFr', 'storyEn', 'storyFr'];

$canEdit = adminCanEdit();
$loreId  = preg_match('/^[0-9a-f-]{36}$/i', (string) ($_GET['id'] ?? '')) ? strtolower((string) $_GET['id']) : '';
$isNew   = !empty($_GET['new']);

// ── Writes ────────────────────────────────────────────────────────────────────────────────────────────────────
$errors = [];
$posted = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured()) {
    $action = (string) ($_POST['action'] ?? '');
    $reason = trim((string) ($_POST['reason'] ?? ''));
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } elseif ($action === 'delete' && $loreId !== '') {
        $r = crRequest('DELETE', '/api/admin/lore/' . $loreId, ['reason' => $reason]);
        if ($r['ok']) {
            flash(crT('flash_lore_deleted'));
            redirect(crAdminUrl(CR_SECTION_LORE));
        }
        $errors[] = $r['error'];
    } elseif ($action === 'save' && ($loreId !== '' || $isNew)) {
        // Texts are always sent: "" clears a field. The family link can be set or changed, not removed.
        $body = ['setReference' => trim((string) ($_POST['setReference'] ?? ''))];
        foreach (CR_LORE_TEXTS as $field) {
            if (isset($_POST[$field])) $body[$field] = str_replace("\r\n", "\n", trim((string) $_POST[$field]));
        }
        $family = trim((string) ($_POST['cardFamilyId'] ?? ''));
        if ($family !== '' && !ctype_digit($family)) $errors[] = crT('err_family_id');
        if ($family !== '') $body['cardFamilyId'] = (int) $family;
        $body['reason'] = $reason !== '' ? $reason : null;
        $posted = $body;

        if ($errors === []) {
            $r = $loreId !== ''
                ? crRequest('PUT', '/api/admin/lore/' . $loreId, [], $body)
                : crRequest('POST', '/api/admin/lore', [], $body);
            if ($r['ok']) {
                flash(crT('flash_lore_saved'));
                redirect(crAdminUrl(CR_SECTION_LORE, ['id' => $loreId !== '' ? $loreId : ($r['data']['id'] ?? '')]));
            }
            $errors[] = $r['error'];
        }
    }
}

if (!crPageStart(crT('lore_title'), 'book-open', $loreId === '' && !$isNew ? crT('lore_subtitle') : null)) return;
$refs = crGet('/api/referentials')['data'] ?? [];
$sets = $refs['sets'] ?? [];

// ── Create / edit ─────────────────────────────────────────────────────────────────────────────────────────────
if ($loreId !== '' || $isNew) {
    $lore = ['setReference' => '', 'cardFamilyId' => isset($_GET['family']) ? (int) $_GET['family'] : null];
    $history = null;
    if ($loreId !== '') {
        $res = crGetMany([
            'lore'     => ['/api/admin/lore/' . $loreId, []],
            'changes'  => ['/api/admin/changes', ['entityType' => 'loreStory', 'entityKey' => $loreId]],
            'releases' => ['/api/admin/releases', []],
        ]);
        if (!$res['lore']['ok']) {
            echo crBreadcrumb([[crT('lore_title'), crAdminUrl(CR_SECTION_LORE)], [$loreId, null]]);
            echo crNotice('danger', $res['lore']['status'] === 404 ? crT('lore_not_found') : (string) $res['lore']['error'], null, 'circle-alert');
            crPageEnd();
            return;
        }
        $lore    = $res['lore']['data'];
        $history = $res['changes'];
        $versions = array_column($res['releases']['data']['releases'] ?? [], 'version', 'id');
    }
    if ($posted !== null) $lore = $posted + $lore; // keep what was typed when CardApi refused it
    $familyName = null;
    if (!empty($lore['cardFamilyId'])) {
        $f = crGet('/api/families/' . (int) $lore['cardFamilyId']);
        $familyName = $f['ok'] ? crLoc($f['data']['family']['name'] ?? null) : null;
    }
    $title = $loreId !== '' ? ((string) ($lore['name'] ?? $lore['unresolvedCardReference'] ?? '') ?: crT('lore_untitled')) : crT('lore_new');
    if ($loreId !== '' && !empty($lore['cardReference'])) $title .= ' · ' . $lore['cardReference'];

    echo crBreadcrumb([[crT('lore_title'), crAdminUrl(CR_SECTION_LORE)], [$title, null]]);
    echo crErrors($errors);
    ?>
    <form method="post" id="cr-lore-form" class="ac-card ac-stack">
        <?= crCsrfField() ?>
        <input type="hidden" name="action" value="save">
        <?php if (!$canEdit): ?><?= crNotice('neutral', crT('readonly_text')) ?><?php endif; ?>
        <fieldset class="ac-stack" <?= $canEdit ? '' : 'disabled' ?>>
            <div class="ac-grid" style="--ac-grid-min: 220px">
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-set"><?= h(crT('set')) ?> <span class="ac-field__required" aria-hidden="true">*</span></label>
                    <select class="ac-select" id="cr-set" name="setReference" required>
                        <option value="">—</option>
                        <?php foreach ($sets as $s): ?>
                        <option value="<?= h($s['reference']) ?>"<?= $s['reference'] === ($lore['setReference'] ?? '') ? ' selected' : '' ?>><?= h(crRefName($sets, $s['reference']) . ' (' . $s['reference'] . ')') ?></option>
                        <?php endforeach; ?>
                    </select>
                </div>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-family"><?= h(crT('lore_family')) ?></label>
                    <input class="ac-input" id="cr-family" name="cardFamilyId" inputmode="numeric" pattern="[0-9]*" value="<?= h((string) ($lore['cardFamilyId'] ?? '')) ?>" aria-describedby="cr-family-hint">
                    <p class="ac-field__hint" id="cr-family-hint">
                        <?php if ($familyName !== null): ?><a href="<?= h(crAdminUrl('cardref-cards', ['family' => $lore['cardFamilyId']])) ?>"><?= h($familyName) ?></a> · <?php endif; ?>
                        <?php if (!empty($lore['unresolvedCardReference'])): ?><?= h(crT('lore_unresolved', $lore['unresolvedCardReference'])) ?> · <?php endif; ?>
                        <?= h(crT('lore_family_hint_field')) ?>
                    </p>
                </div>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-cardReference"><?= h(crT('lore_card')) ?></label>
                    <input class="ac-input" id="cr-cardReference" name="cardReference" maxlength="100" value="<?= h((string) ($lore['cardReference'] ?? '')) ?>" placeholder="ALT_COREKS_B_AX_04" aria-describedby="cr-card-hint">
                    <p class="ac-field__hint" id="cr-card-hint"><?= h(crT('lore_card_hint')) ?></p>
                </div>
                <?php if (!empty($lore['cardFamilyId'])):
                    // A lore has no name or type of its own: those of its card, shown, not sent.
                    $fromCard = ['type' => crRefName($refs['cardTypes'] ?? [], $lore['type'] ?? null), 'name' => $familyName ?? (string) ($lore['name'] ?? '')];
                    foreach ($fromCard as $field => $value): ?>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-<?= h($field) ?>"><?= h(crT('lore_' . $field)) ?></label>
                    <input class="ac-input" id="cr-<?= h($field) ?>" value="<?= h($value) ?>" readonly aria-describedby="cr-<?= h($field) ?>-hint">
                    <p class="ac-field__hint" id="cr-<?= h($field) ?>-hint"><?= h(crT('lore_from_card')) ?></p>
                </div>
                <?php endforeach; endif; ?>
                <?php foreach (['date', 'narrator'] as $field): ?>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-<?= h($field) ?>"><?= h(crT('lore_' . $field)) ?></label>
                    <input class="ac-input" id="cr-<?= h($field) ?>" name="<?= h($field) ?>" maxlength="500" value="<?= h((string) ($lore[$field] ?? '')) ?>">
                </div>
                <?php endforeach; ?>
            </div>
            <div class="cr-two-cols">
                <?php foreach (CR_LORE_LONG as $field): ?>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-<?= h($field) ?>"><?= h(crT('lore_' . $field)) ?></label>
                    <textarea class="ac-textarea" id="cr-<?= h($field) ?>" name="<?= h($field) ?>" rows="<?= str_starts_with($field, 'story') ? 10 : 3 ?>"><?= h((string) ($lore[$field] ?? '')) ?></textarea>
                </div>
                <?php endforeach; ?>
            </div>
            <?= crReasonField() ?>
            <div class="ac-row ac-row--between">
                <button type="submit" class="ac-button"><?= ac_icon('save') ?> <?= h(crT('save')) ?></button>
                <?php if ($loreId !== ''): ?>
                <button type="button" class="ac-button ac-button--danger" data-cr-open="cr-lore-delete"><?= ac_icon('trash-2') ?> <?= h(crT('delete')) ?></button>
                <?php endif; ?>
            </div>
        </fieldset>
    </form>
    <?php if ($loreId !== '' && $canEdit): ?>
    <form method="post" id="cr-lore-delete-form" hidden>
        <?= crCsrfField() ?>
        <input type="hidden" name="action" value="delete">
    </form>
    <?= crConfirmDialog('cr-lore-delete', crT('lore_delete_title'), crT('lore_delete_text'), 'cr-lore-delete-form', crT('delete'), 'trash-2', true) ?>
    <?php endif; ?>

    <?php if ($history !== null): ?>
    <section class="ac-stack ac-stack--sm">
        <h2 class="ac-section-title mb-0"><?= ac_icon('history', 'me-1') ?><?= h(crT('tab_history')) ?></h2>
        <?= $history['ok'] ? crChangeList($history['data']['items'] ?? [], $versions) : crNotice('danger', (string) $history['error'], null, 'circle-alert') ?>
    </section>
    <?php endif;
    crPageEnd();
    return;
}

// ── List ──────────────────────────────────────────────────────────────────────────────────────────────────────
$set        = trim((string) ($_GET['set'] ?? ''));
$q          = trim((string) ($_GET['q'] ?? ''));
$unresolved = !empty($_GET['unresolved']);
$page       = max(1, (int) ($_GET['page'] ?? 1));
$list = crGet('/api/admin/lore', ['set' => $set, 'q' => $q, 'unresolved' => $unresolved ? 'true' : null, 'page' => $page]);
echo crErrors($errors);
?>
<form method="get" action="<?= h(BASE_URL . '/admin/plugin-page') ?>" class="ac-card">
    <input type="hidden" name="plugin" value="<?= h(CR_PLUGIN) ?>">
    <input type="hidden" name="section" value="<?= h(CR_SECTION_LORE) ?>">
    <div class="cr-search">
        <div class="ac-field">
            <label class="ac-field__label" for="cr-q"><?= h(crT('search_label')) ?></label>
            <input class="ac-input" type="search" id="cr-q" name="q" value="<?= h($q) ?>" placeholder="<?= h(crT('lore_search_placeholder')) ?>">
        </div>
        <div class="ac-field">
            <label class="ac-field__label" for="cr-set"><?= h(crT('set')) ?></label>
            <select class="ac-select" id="cr-set" name="set">
                <option value=""><?= h(crT('all_sets')) ?></option>
                <?php foreach ($sets as $s): ?>
                <option value="<?= h($s['reference']) ?>"<?= $s['reference'] === $set ? ' selected' : '' ?>><?= h(crRefName($sets, $s['reference'])) ?></option>
                <?php endforeach; ?>
            </select>
        </div>
        <label class="ac-check"><input type="checkbox" name="unresolved" value="1"<?= $unresolved ? ' checked' : '' ?>> <?= h(crT('lore_only_unresolved')) ?></label>
        <div class="ac-row">
            <button type="submit" class="ac-button ac-button--secondary"><?= ac_icon('search') ?> <?= h(crT('search')) ?></button>
            <?php if ($canEdit): ?><a class="ac-button" href="<?= h(crAdminUrl(CR_SECTION_LORE, ['new' => 1])) ?>"><?= ac_icon('plus') ?> <?= h(crT('lore_new')) ?></a><?php endif; ?>
        </div>
    </div>
</form>
<?php
if (!$list['ok']) {
    echo crNotice('danger', (string) $list['error'], null, 'circle-alert');
} elseif ($list['data']['items'] === []) {
    echo '<div class="ac-empty"><p class="ac-empty__title">' . h(crT('lore_none')) . '</p></div>';
} else {
    ?>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('lore_count', (int) $list['data']['total'])) ?></p>
    <div class="ac-table-wrap">
        <table class="ac-table">
            <thead><tr>
                <th scope="col"><?= h(crT('lore_name')) ?></th><th scope="col"><?= h(crT('set')) ?></th><th scope="col"><?= h(crT('lore_type')) ?></th>
                <th scope="col"><?= h(crT('lore_family')) ?></th><th scope="col"><?= h(crT('lore_narrator')) ?></th>
            </tr></thead>
            <tbody>
            <?php foreach ($list['data']['items'] as $l): ?>
                <tr>
                    <td><a href="<?= h(crAdminUrl(CR_SECTION_LORE, ['id' => $l['id']])) ?>"><?= h((string) ($l['name'] ?? $l['unresolvedCardReference'] ?? '') ?: crT('lore_untitled')) ?></a>
                        <?php if (!empty($l['cardReference'])): ?> <span class="ac-badge" title="<?= h(crT('lore_card_hint')) ?>"><?= h((string) $l['cardReference']) ?></span><?php endif; ?></td>
                    <td><?= h(crRefName($sets, $l['setReference'] ?? null)) ?></td>
                    <td><?= h(crRefName($refs['cardTypes'] ?? [], $l['type'] ?? null)) ?></td>
                    <td>
                        <?php if (!empty($l['cardFamilyId'])): ?>
                            <a href="<?= h(crAdminUrl('cardref-cards', ['family' => $l['cardFamilyId']])) ?>"><?= h(crLoc($l['familyName'] ?? null) ?: '#' . $l['cardFamilyId']) ?></a>
                        <?php elseif (!empty($l['unresolvedCardReference'])): ?>
                            <span class="ac-badge ac-badge--orange" title="<?= h(crT('lore_unresolved_title')) ?>"><?= h((string) $l['unresolvedCardReference']) ?></span>
                        <?php endif; ?>
                    </td>
                    <td><?= h((string) ($l['narrator'] ?? '')) ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
    <?php
    echo crPagination((int) $list['data']['total'], $page, (int) $list['data']['pageSize'],
        static fn(int $p) => crAdminUrl(CR_SECTION_LORE, ['set' => $set, 'q' => $q, 'unresolved' => $unresolved ? 1 : null, 'page' => $p]));
}
crPageEnd();
