<?php
// Admin > Referential · Lore. Lore stories of CardApi: list (text search, stories not linked to a card),
// create (&new=1, &family=<id> to link it; the family is searched by name, the override picked among its cards), edit and delete (&id=<uuid>), with the story's change history.
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';
require_once dirname(__DIR__, 3) . '/includes/text-search.php';

const CR_SECTION_LORE = 'cardref-lore';
const CR_LORE_TEXTS = ['cardReference', 'date', 'narrator', 'author','flavorTextEn', 'flavorTextFr', 'inspirationEn', 'inspirationFr', 'storyEn', 'storyFr'];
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
        $body = [];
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

/** The cards of a family an override can name: one per reference without its rarity, with the name of its set. */
function crLoreCards(array $prints, array $sets): array {
    $cards = [];
    foreach ($prints as $p) {
        $parts = explode('_', (string) ($p['reference'] ?? ''));
        if (count($parts) < 5 || $parts[0] !== 'ALT') continue;
        $key = implode('_', array_slice($parts, 0, 5));
        $cards[$key] ??= ['key' => $key, 'label' => $key . ' · ' . crRefName($sets, $p['setReference'] ?? null)];
    }
    return array_values($cards);
}

// ── Suggestions for the form's script (JSON): &suggest=families&q=<name>, &suggest=cards&family=<id> ───────────
$suggest = (string) ($_GET['suggest'] ?? '');
if (in_array($suggest, ['families', 'cards'], true) && crConfigured()) {
    $refs = crGet('/api/referentials')['data'] ?? [];
    $out = [];
    if ($suggest === 'families') {
        $q = trim((string) ($_GET['q'] ?? ''));
        $r = $q === '' ? null : crGet('/api/families', ['q' => $q, 'pageSize' => 20]);
        foreach ($r['data']['items'] ?? [] as $f) {
            $out[] = ['id' => (int) $f['id'], 'name' => crLoc($f['name'] ?? null),
                      'type' => crRefName($refs['cardTypes'] ?? [], $f['cardTypeReference'] ?? null)];
        }
        // The names that start with what was typed first, then by name.
        $qNorm = acNormalizeSearchText($q);
        usort($out, static fn($a, $b) => [!str_starts_with(acNormalizeSearchText($a['name']), $qNorm), $a['name'], $a['id']] <=> [!str_starts_with(acNormalizeSearchText($b['name']), $qNorm), $b['name'], $b['id']]);
    } else {
        $r = crGet('/api/families/' . (int) ($_GET['family'] ?? 0));
        $out = crLoreCards($r['data']['prints'] ?? [], $refs['sets'] ?? []);
    }
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($out, JSON_UNESCAPED_UNICODE);
    exit;
}

$loreHistParams = $loreId !== ''
    ? ['domain' => 'lore_rulings', 'entityType' => 'loreStory', 'entityKey' => $loreId]
    : ['domain' => 'lore_rulings', 'entityType' => 'loreStory'];
$loreActions = adminHasSection('cardref-history')
    ? '<a class="ac-button ac-button--secondary ac-button--sm" href="' . h(crAdminUrl('cardref-history', $loreHistParams)) . '">' . ac_icon('history', 'ac-icon--14') . ' ' . h(crT('tab_history')) . '</a>'
    : '';
if (!crPageStart(crT('lore_title'), 'book-open', $loreId === '' && !$isNew ? crT('lore_subtitle') : null, $loreActions)) return;
$refs = crGet('/api/referentials')['data'] ?? [];
$sets = $refs['sets'] ?? [];

// ── Create / edit ─────────────────────────────────────────────────────────────────────────────────────────────
if ($loreId !== '' || $isNew) {
    // A new lore is Yoshi's unless typed otherwise, like all the lore written so far.
    $lore = ['author' => 'Yoshi','cardFamilyId' => isset($_GET['family']) ? (int) $_GET['family'] : null];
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
    $cards = [];
    if (!empty($lore['cardFamilyId'])) {
        $f = crGet('/api/families/' . (int) $lore['cardFamilyId']);
        $familyName = $f['ok'] ? crLoc($f['data']['family']['name'] ?? null) : null;
        $cards = crLoreCards($f['data']['prints'] ?? [], $sets);
    }
    // An override whose card the family no longer lists stays selectable, so that saving keeps it.
    $card = (string) ($lore['cardReference'] ?? '');
    if ($card !== '' && !in_array($card, array_column($cards, 'key'), true)) $cards[] = ['key' => $card, 'label' => $card];
    $suggestUrl = crAdminUrl(CR_SECTION_LORE, ['suggest' => 'families']);
    $cardsUrl   = crAdminUrl(CR_SECTION_LORE, ['suggest' => 'cards']);
    $familyUrl  = crAdminUrl('cardref-cards', ['family' => '__ID__']);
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
                    <label class="ac-field__label" for="cr-family-search"><?= h(crT('lore_family')) ?></label>
                    <input type="hidden" id="cr-family" name="cardFamilyId" value="<?= h((string) ($lore['cardFamilyId'] ?? '')) ?>">
                    <div class="cr-suggest">
                        <div class="ac-input-icon"><?= ac_icon('search') ?><input class="ac-input" id="cr-family-search" value="<?= h((string) ($familyName ?? ($lore['cardFamilyId'] ?? ''))) ?>"
                            placeholder="<?= h(crT('lore_family_placeholder')) ?>" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false"
                            aria-controls="cr-family-list" aria-describedby="cr-family-hint"
                            data-suggest="<?= h($suggestUrl) ?>" data-cards="<?= h($cardsUrl) ?>" data-family-url="<?= h($familyUrl) ?>" data-open="<?= h(crT('lore_family_open', '__ID__')) ?>" data-empty="<?= h(crT('lore_family_none')) ?>"></div>
                        <div class="ac-listbox__panel ac-listbox__panel--suggestions" id="cr-family-panel" hidden>
                            <div class="ac-listbox__list" id="cr-family-list" role="listbox" aria-label="<?= h(crT('lore_family')) ?>"></div>
                        </div>
                    </div>
                    <p class="ac-field__hint" id="cr-family-hint">
                        <?= h(crT('lore_family_hint_field')) ?><span id="cr-family-link"<?= empty($lore['cardFamilyId']) ? ' hidden' : '' ?>> ·
                        <a href="<?= h(str_replace('__ID__', (string) ($lore['cardFamilyId'] ?? ''), $familyUrl)) ?>"><?= h(crT('lore_family_open', (string) ($lore['cardFamilyId'] ?? ''))) ?></a></span>
                        <?php if (!empty($lore['unresolvedCardReference'])): ?> · <?= h(crT('lore_unresolved', $lore['unresolvedCardReference'])) ?><?php endif; ?>
                    </p>
                </div>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-cardReference"><?= h(crT('lore_card')) ?></label>
                    <select class="ac-select" id="cr-cardReference" name="cardReference" aria-describedby="cr-card-hint"<?= empty($lore['cardFamilyId']) ? ' disabled' : '' ?>>
                        <option value=""><?= h(crT('lore_card_family')) ?></option>
                        <?php foreach ($cards as $c): ?>
                        <option value="<?= h($c['key']) ?>"<?= $c['key'] === $card ? ' selected' : '' ?>><?= h($c['label']) ?></option>
                        <?php endforeach; ?>
                    </select>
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
                <?php foreach (['date', 'narrator', 'author'] as $field): ?>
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
    <script>
    // Family: searched by name (suggestions, design-system listbox markup); picking one fills the hidden id and
    // loads its cards into the override list. A family can be changed, not removed: leaving the field without
    // picking puts the current family's name back.
    (function () {
        var input = document.getElementById('cr-family-search');
        if (!input || input.disabled) return;
        var idField = document.getElementById('cr-family'), panel = document.getElementById('cr-family-panel'),
            list = document.getElementById('cr-family-list'), select = document.getElementById('cr-cardReference'),
            link = document.getElementById('cr-family-link');
        var items = [], active = -1, timer = null, seq = 0, picked = input.value;
        function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
        function close() {
            panel.hidden = true; active = -1;
            input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant');
        }
        function render() {
            list.innerHTML = items.length ? items.map(function (f, i) {
                return '<div class="ac-listbox__option' + (i === active ? ' is-active' : '') + '" role="option" id="cr-family-o' + i + '" data-i="' + i
                    + '" aria-selected="false"><span class="ac-listbox__label">' + esc(f.name) + '</span><span class="ac-listbox__meta">'
                    + esc((f.type ? f.type + ' · ' : '') + '#' + f.id) + '</span></div>';
            }).join('') : '<div class="ac-listbox__empty">' + esc(input.dataset.empty) + '</div>';
            panel.hidden = false;
            input.setAttribute('aria-expanded', 'true');
            if (active >= 0) input.setAttribute('aria-activedescendant', 'cr-family-o' + active); else input.removeAttribute('aria-activedescendant');
        }
        function getJson(url) { return fetch(url, { credentials: 'same-origin', headers: { Accept: 'application/json' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
        var pickSeq = 0;
        function pick(f) {
            close();
            input.value = picked = f.name;
            if (String(f.id) === idField.value) return;
            idField.value = f.id;
            link.hidden = false;
            link.querySelector('a').href = input.dataset.familyUrl.replace('__ID__', f.id);
            link.querySelector('a').textContent = input.dataset.open.replace('__ID__', f.id);
            var type = document.getElementById('cr-type'), name = document.getElementById('cr-name');
            if (type) type.value = f.type;
            if (name) name.value = f.name;
            var pn = ++pickSeq;
            select.disabled = true;
            getJson(input.dataset.cards + '&family=' + encodeURIComponent(f.id)).then(function (cards) {
                if (pn !== pickSeq) return;
                select.length = 1; // keeps "the whole family"
                if (Array.isArray(cards)) cards.forEach(function (c) { select.add(new Option(c.label, c.key)); });
                select.value = '';
                select.disabled = false;
            }).catch(function () {
                if (pn !== pickSeq) return;
                select.length = 1;
                select.value = '';
                select.disabled = false;
            });
        }
        input.addEventListener('input', function () {
            clearTimeout(timer);
            var q = input.value.trim();
            if (q.length < 2) { close(); return; }
            timer = setTimeout(function () {
                var n = ++seq;
                getJson(input.dataset.suggest + '&q=' + encodeURIComponent(q)).then(function (found) {
                    if (n !== seq) return; // an older answer
                    items = found; active = -1; render();
                }, close);
            }, 200);
        });
        input.addEventListener('keydown', function (e) {
            if (panel.hidden) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                if (!items.length) return;
                active = (active + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                render();
                list.children[active].scrollIntoView({ block: 'nearest' });
            } else if (e.key === 'Enter') {
                e.preventDefault();
                if (items.length) pick(items[Math.max(active, 0)]);
            } else if (e.key === 'Escape') {
                close();
            }
        });
        list.addEventListener('mousedown', function (e) {
            var option = e.target.closest('[data-i]');
            if (option) { e.preventDefault(); pick(items[+option.dataset.i]); }
        });
        input.addEventListener('blur', function () { clearTimeout(timer); seq++; close(); input.value = picked; });
    })();
    </script>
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
$q          = trim((string) ($_GET['q'] ?? ''));
$unresolved = !empty($_GET['unresolved']);
$page       = max(1, (int) ($_GET['page'] ?? 1));
$list = crGet('/api/admin/lore', ['q' => $q,'unresolved' => $unresolved ? 'true' : null, 'page' => $page]);
echo crErrors($errors);
?>
<form method="get" action="<?= h(BASE_URL . '/admin/feature') ?>" class="ac-card">
    <input type="hidden" name="section" value="<?= h(CR_SECTION_LORE) ?>">
    <div class="cr-search cr-search--text">
        <div class="ac-field">
            <label class="ac-field__label" for="cr-q"><?= h(crT('search_label')) ?></label>
            <input class="ac-input" type="search" id="cr-q" name="q" value="<?= h($q) ?>" placeholder="<?= h(crT('lore_search_placeholder')) ?>">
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
                <th scope="col"><?= h(crT('lore_name')) ?></th><th scope="col"><?= h(crT('lore_type')) ?></th>
                <th scope="col"><?= h(crT('lore_family')) ?></th><th scope="col"><?= h(crT('lore_narrator')) ?></th>
            </tr></thead>
            <tbody>
            <?php foreach ($list['data']['items'] as $l): ?>
                <tr>
                    <td><a href="<?= h(crAdminUrl(CR_SECTION_LORE, ['id' => $l['id']])) ?>"><?= h((string) ($l['name'] ?? $l['unresolvedCardReference'] ?? '') ?: crT('lore_untitled')) ?></a>
                        <?php if (!empty($l['cardReference'])): ?> <span class="ac-badge" title="<?= h(crT('lore_card_hint')) ?>"><?= h((string) $l['cardReference']) ?></span><?php endif; ?></td>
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
        static fn(int $p) => crAdminUrl(CR_SECTION_LORE, ['q' => $q, 'unresolved' => $unresolved ? 1 : null, 'page' => $p]));
}
crPageEnd();
