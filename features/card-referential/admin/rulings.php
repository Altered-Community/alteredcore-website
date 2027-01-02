<?php
// Admin > Referential · Rulings. Rulings of CardApi (a rules question and its answer about a card family):
// list (text search, &family=<id>), create (&new=1, &family=<id> to start from a family), edit and delete (&id=<uuid>),
// with the ruling's change history. The scope narrows a ruling to some rarities of the family (none: every card,
// uniques included); the texts are in the five card languages, English required.
require_once dirname(__DIR__) . '/includes/client.php';
require_once dirname(__DIR__) . '/includes/ui.php';
require_once dirname(__DIR__, 3) . '/includes/text-search.php';

const CR_SECTION_RULINGS = 'cardref-rulings';
const CR_RULING_TEXTS = ['title', 'question', 'answer'];

$canEdit  = adminCanEdit();
$rulingId = preg_match('/^[0-9a-f-]{36}$/i', (string) ($_GET['id'] ?? '')) ? strtolower((string) $_GET['id']) : '';
$isNew    = !empty($_GET['new']);

// ── Writes ────────────────────────────────────────────────────────────────────────────────────────────────────
$errors = [];
$posted = null;
if ($_SERVER['REQUEST_METHOD'] === 'POST' && crConfigured()) {
    $action = (string) ($_POST['action'] ?? '');
    $reason = trim((string) ($_POST['reason'] ?? ''));
    if (($e = crPostError()) !== null) {
        $errors[] = $e;
    } elseif ($action === 'delete' && $rulingId !== '') {
        $r = crRequest('DELETE', '/api/admin/rulings/' . $rulingId, ['reason' => $reason]);
        if ($r['ok']) {
            flash(crT('flash_ruling_deleted'));
            redirect(crAdminUrl(CR_SECTION_RULINGS));
        }
        $errors[] = $r['error'];
    } elseif ($action === 'save' && ($rulingId !== '' || $isNew)) {
        $current = [];
        if ($rulingId !== '') {
            $c = crGet('/api/admin/rulings/' . $rulingId);
            if (!$c['ok']) {
                $errors[] = (string) ($c['error'] ?? 'Could not load current ruling.');
            } else {
                $current = is_array($c['data']['ruling'] ?? null) ? $c['data']['ruling'] : [];
            }
        }
        $body = crRulingBody($_POST, $current);
        if ($body['cardFamilyId'] === false) {
            $errors[] = crT('err_family_id');
            unset($body['cardFamilyId']);
        }
        if ($body['date'] !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $body['date'])) $errors[] = crT('err_ruling_date');
        $body['reason'] = $reason !== '' ? $reason : null;
        $posted = $body;

        if ($errors === []) {
            $r = $rulingId !== ''
                ? crRequest('PUT', '/api/admin/rulings/' . $rulingId, [], $body)
                : crRequest('POST', '/api/admin/rulings', [], $body);
            if ($r['ok']) {
                flash(crT('flash_ruling_saved'));
                redirect(crAdminUrl(CR_SECTION_RULINGS, ['id' => $rulingId !== '' ? $rulingId : ($r['data']['id'] ?? '')]));
            }
            $errors[] = $r['error'];
        }
    }
}

/**
 * The request of the ruling form: family (false when not a number), scope (the boxes ticked: none is the whole family),
 * date, source, and the texts of each locale that changed against $current ("" removes a locale).
 */
function crRulingBody(array $post, array $current): array {
    $family = is_scalar($post['cardFamilyId'] ?? null) ? trim((string) $post['cardFamilyId']) : '';
    $rawScope = is_array($post['scope'] ?? null) ? array_filter($post['scope'], 'is_scalar') : [];
    $body = [
        'cardFamilyId' => $family === '' ? null : (ctype_digit($family) ? (int) $family : false),
        'scope'        => array_values(array_filter(array_map('strval', $rawScope), static fn($s) => $s !== '')),
        'date'         => is_string($post['date'] ?? null) ? trim($post['date']) : '',
        'source'       => is_string($post['source'] ?? null) ? trim($post['source']) : '',
    ];
    foreach (CR_RULING_TEXTS as $field) {
        $texts = is_array($post[$field] ?? null) ? $post[$field] : [];
        $body[$field] = crLocaleChanges(is_array($current[$field] ?? null) ? $current[$field] : [], $texts);
    }
    if ($body['cardFamilyId'] === null) unset($body['cardFamilyId']);
    return $body;
}

/** Label of a scope entry: the rarity in words, its faction and the entry (AX_06_R2). */
function crScopeLabel(array $choice, array $refs): string {
    $rarity = match ($choice['rarity'] ?? '') {
        'C'  => crRefName($refs['rarities'] ?? [], 'C'),
        'R1' => crT('ruling_rarity_r1'),
        'R2' => crT('ruling_rarity_r2'),
        'E'  => crRefName($refs['rarities'] ?? [], 'E'),
        'U'  => crRefName($refs['rarities'] ?? [], 'U'),
        default => (string) ($choice['rarity'] ?? ''),
    };
    return $rarity . ' · ' . crRefName($refs['factions'] ?? [], $choice['faction'] ?? null) . ' · ' . ($choice['entry'] ?? '');
}

// ── Suggestions for the form's script (JSON): &suggest=families&q=<name>, &suggest=scope&family=<id> ───────────
$suggest = is_string($_GET['suggest'] ?? null) ? $_GET['suggest'] : '';
if (in_array($suggest, ['families', 'scope'], true) && crConfigured()) {
    $refs = crGet('/api/referentials')['data'] ?? [];
    $out = [];
    if ($suggest === 'families') {
        $q = is_string($_GET['q'] ?? null) ? trim($_GET['q']) : '';
        $r = $q === '' ? null : crGet('/api/families', ['q' => $q, 'pageSize' => 20]);
        foreach ($r['data']['items'] ?? [] as $f) {
            $out[] = ['id' => (int) $f['id'], 'name' => crLoc($f['name'] ?? null),
                      'type' => crRefName($refs['cardTypes'] ?? [], $f['cardTypeReference'] ?? null)];
        }
        $qNorm = acNormalizeSearchText($q);
        usort($out, static fn($a, $b) => [!str_starts_with(acNormalizeSearchText($a['name']), $qNorm), $a['name'], $a['id']] <=> [!str_starts_with(acNormalizeSearchText($b['name']), $qNorm), $b['name'], $b['id']]);
    } else {
        $r = crGet('/api/admin/rulings/scope-choices', ['familyId' => (int) ($_GET['family'] ?? 0)]);
        foreach ($r['data'] ?? [] as $c) {
            $out[] = ['entry' => $c['entry'], 'label' => crScopeLabel($c, $refs), 'prints' => count($c['prints'] ?? [])];
        }
    }
    while (ob_get_level() > 0) ob_end_clean();
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($out, JSON_UNESCAPED_UNICODE);
    exit;
}

$rulingHistParams = $rulingId !== ''
    ? ['domain' => 'lore_rulings', 'entityType' => 'ruling', 'entityKey' => $rulingId]
    : ['domain' => 'lore_rulings', 'entityType' => 'ruling'];
$rulingActions = adminHasSection('cardref-history')
    ? '<a class="ac-button ac-button--secondary ac-button--sm" href="' . h(crAdminUrl('cardref-history', $rulingHistParams)) . '">' . ac_icon('history', 'ac-icon--14') . ' ' . h(crT('tab_history')) . '</a>'
    : '';
if (!crPageStart(crT('rulings_title'), 'message-circle-question', $rulingId === '' && !$isNew ? crT('rulings_subtitle') : null, $rulingActions)) return;
$refs = crGet('/api/referentials')['data'] ?? [];

// ── Create / edit ─────────────────────────────────────────────────────────────────────────────────────────────
if ($rulingId !== '' || $isNew) {
    $ruling = ['cardFamilyId' => isset($_GET['family']) && is_scalar($_GET['family']) && ctype_digit((string) $_GET['family']) ? (int) $_GET['family'] : null,
               'scope' => [], 'date' => date('Y-m-d'), 'source' => '', 'title' => [], 'question' => [], 'answer' => []];
    $choices = [];
    $history = null;
    $versions = [];
    if ($rulingId !== '') {
        $res = crGetMany([
            'ruling'   => ['/api/admin/rulings/' . $rulingId, []],
            'changes'  => ['/api/admin/changes', ['entityType' => 'ruling', 'entityKey' => $rulingId]],
            'releases' => ['/api/admin/releases', []],
        ]);
        if (!$res['ruling']['ok']) {
            echo crBreadcrumb([[crT('rulings_title'), crAdminUrl(CR_SECTION_RULINGS)], [$rulingId, null]]);
            echo crNotice('danger', $res['ruling']['status'] === 404 ? crT('ruling_not_found', $rulingId) : (string) $res['ruling']['error'], null, 'circle-alert');
            crPageEnd();
            return;
        }
        $ruling  = $res['ruling']['data']['ruling'];
        $choices = $res['ruling']['data']['scopeChoices'] ?? [];
        $history = $res['changes'];
        $versions = array_column($res['releases']['data']['releases'] ?? [], 'version', 'id');
    } elseif (!empty($ruling['cardFamilyId'])) {
        $choices = crGet('/api/admin/rulings/scope-choices', ['familyId' => $ruling['cardFamilyId']])['data'] ?? [];
    }
    // Keep what was typed when CardApi refused it (texts: the locales sent over the stored ones).
    if ($posted !== null) {
        foreach (CR_RULING_TEXTS as $field) $ruling[$field] = $posted[$field] + ($ruling[$field] ?? []);
        foreach (['cardFamilyId', 'scope', 'date', 'source'] as $field) if (array_key_exists($field, $posted)) $ruling[$field] = $posted[$field];
    }
    $familyName = crLoc($ruling['familyName'] ?? null);
    if ($familyName === '' && !empty($ruling['cardFamilyId'])) {
        $f = crGet('/api/families/' . (int) $ruling['cardFamilyId']);
        $familyName = $f['ok'] ? crLoc($f['data']['family']['name'] ?? null) : '';
    }
    $scope = array_map('strval', $ruling['scope'] ?? []);
    $suggestUrl = crAdminUrl(CR_SECTION_RULINGS, ['suggest' => 'families']);
    $scopeUrl   = crAdminUrl(CR_SECTION_RULINGS, ['suggest' => 'scope']);
    $familyUrl  = crAdminUrl('cardref-cards', ['family' => '__ID__', 'tab' => 'rulings']);
    $title = $rulingId !== '' ? ($familyName !== '' ? $familyName : crT('ruling_untitled')) : crT('ruling_new');

    echo crBreadcrumb([[crT('rulings_title'), crAdminUrl(CR_SECTION_RULINGS)], [$title, null]]);
    echo crErrors($errors);
    ?>
    <form method="post" id="cr-ruling-form" class="ac-card ac-stack">
        <?= crCsrfField() ?>
        <input type="hidden" name="action" value="save">
        <?php if (!$canEdit): ?><?= crNotice('neutral', crT('readonly_text')) ?><?php endif; ?>
        <fieldset class="ac-stack" <?= $canEdit ? '' : 'disabled' ?>>
            <div class="ac-grid" style="--ac-grid-min: 220px">
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-family-search"><?= h(crT('lore_family')) ?></label>
                    <input type="hidden" id="cr-family" name="cardFamilyId" value="<?= h((string) ($ruling['cardFamilyId'] ?? '')) ?>">
                    <div class="cr-suggest">
                        <div class="ac-input-icon"><?= ac_icon('search') ?><input class="ac-input" id="cr-family-search" value="<?= h($familyName !== '' ? $familyName : (string) ($ruling['cardFamilyId'] ?? '')) ?>"
                            placeholder="<?= h(crT('lore_family_placeholder')) ?>" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false"
                            aria-controls="cr-family-list" aria-describedby="cr-family-hint" <?= $rulingId === '' ? 'required' : '' ?>
                            data-suggest="<?= h($suggestUrl) ?>" data-scope="<?= h($scopeUrl) ?>" data-family-url="<?= h($familyUrl) ?>" data-open="<?= h(crT('lore_family_open', '__ID__')) ?>" data-empty="<?= h(crT('lore_family_none')) ?>"></div>
                        <div class="ac-listbox__panel ac-listbox__panel--suggestions" id="cr-family-panel" hidden>
                            <div class="ac-listbox__list" id="cr-family-list" role="listbox" aria-label="<?= h(crT('lore_family')) ?>"></div>
                        </div>
                    </div>
                    <p class="ac-field__hint" id="cr-family-hint">
                        <?= h(crT('lore_family_hint_field')) ?><span id="cr-family-link"<?= empty($ruling['cardFamilyId']) ? ' hidden' : '' ?>> ·
                        <a href="<?= h(str_replace('__ID__', (string) ($ruling['cardFamilyId'] ?? ''), $familyUrl)) ?>"><?= h(crT('lore_family_open', (string) ($ruling['cardFamilyId'] ?? ''))) ?></a></span>
                    </p>
                </div>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-date"><?= h(crT('ruling_date')) ?></label>
                    <input class="ac-input" type="date" id="cr-date" name="date" value="<?= h((string) ($ruling['date'] ?? '')) ?>">
                </div>
                <div class="ac-field">
                    <label class="ac-field__label" for="cr-source"><?= h(crT('ruling_source')) ?></label>
                    <input class="ac-input" id="cr-source" name="source" maxlength="500" value="<?= h((string) ($ruling['source'] ?? '')) ?>" aria-describedby="cr-source-hint">
                    <p class="ac-field__hint" id="cr-source-hint"><?= h(crT('ruling_source_hint')) ?></p>
                </div>
            </div>

            <fieldset class="ac-field" id="cr-scope" aria-describedby="cr-scope-hint">
                <legend class="ac-field__label"><?= h(crT('ruling_scope')) ?></legend>
                <div class="ac-row ac-row--wrap" id="cr-scope-boxes">
                    <?php foreach ($choices as $c): ?>
                    <label class="ac-check"><input type="checkbox" name="scope[]" value="<?= h($c['entry']) ?>"<?= in_array($c['entry'], $scope, true) ? ' checked' : '' ?>> <?= h(crScopeLabel($c, $refs)) ?></label>
                    <?php endforeach; ?>
                    <?php foreach (array_diff($scope, array_column($choices, 'entry')) as $other): // a reference, or an entry the family no longer has ?>
                    <label class="ac-check"><input type="checkbox" name="scope[]" value="<?= h($other) ?>" checked> <?= h($other) ?></label>
                    <?php endforeach; ?>
                </div>
                <p class="ac-field__hint" id="cr-scope-hint"><?= h(crT('ruling_scope_hint')) ?></p>
            </fieldset>

            <?php foreach (CR_LOCALES as $i => $locale):
                $open = in_array($locale, ['en_US', 'fr_FR'], true) || ($ruling['question'][$locale] ?? '') !== '';
                ?>
            <details class="cr-locale"<?= $open ? ' open' : '' ?>>
                <summary class="ac-field__label"><?= h(crT('ruling_texts', strtoupper(substr($locale, 0, 2)))) ?><?= $locale === 'en_US' ? ' · ' . h(crT('ruling_required')) : '' ?></summary>
                <div class="ac-stack ac-stack--sm">
                    <div class="ac-field">
                        <label class="ac-field__label" for="cr-title-<?= h($locale) ?>"><?= h(crT('ruling_title')) ?></label>
                        <input class="ac-input" id="cr-title-<?= h($locale) ?>" name="title[<?= h($locale) ?>]" maxlength="300" value="<?= h((string) ($ruling['title'][$locale] ?? '')) ?>">
                    </div>
                    <div class="cr-two-cols">
                        <div class="ac-field">
                            <label class="ac-field__label" for="cr-question-<?= h($locale) ?>"><?= h(crT('ruling_question')) ?></label>
                            <textarea class="ac-textarea" id="cr-question-<?= h($locale) ?>" name="question[<?= h($locale) ?>]" rows="4"<?= $locale === 'en_US' ? ' required' : '' ?>><?= h((string) ($ruling['question'][$locale] ?? '')) ?></textarea>
                        </div>
                        <div class="ac-field">
                            <label class="ac-field__label" for="cr-answer-<?= h($locale) ?>"><?= h(crT('ruling_answer')) ?></label>
                            <textarea class="ac-textarea" id="cr-answer-<?= h($locale) ?>" name="answer[<?= h($locale) ?>]" rows="4"<?= $locale === 'en_US' ? ' required' : '' ?>><?= h((string) ($ruling['answer'][$locale] ?? '')) ?></textarea>
                        </div>
                    </div>
                </div>
            </details>
            <?php endforeach; ?>
            <p class="ac-field__hint mb-0"><?= h(crT('ruling_symbols_hint')) ?></p>

            <?= crReasonField() ?>
            <div class="ac-row ac-row--between">
                <button type="submit" class="ac-button"><?= ac_icon('save') ?> <?= h(crT('save')) ?></button>
                <?php if ($rulingId !== ''): ?>
                <button type="button" class="ac-button ac-button--danger" data-cr-open="cr-ruling-delete"><?= ac_icon('trash-2') ?> <?= h(crT('delete')) ?></button>
                <?php endif; ?>
            </div>
        </fieldset>
    </form>
    <script>
    // Family: searched by name (suggestions, design-system listbox markup); picking one fills the hidden id and loads
    // its rarities into the scope boxes (none ticked: the whole family).
    (function () {
        var input = document.getElementById('cr-family-search');
        if (!input || input.disabled) return;
        var idField = document.getElementById('cr-family'), panel = document.getElementById('cr-family-panel'),
            list = document.getElementById('cr-family-list'), boxes = document.getElementById('cr-scope-boxes'),
            link = document.getElementById('cr-family-link');
        var items = [], active = -1, timer = null, seq = 0, pickSeq = 0, picked = input.value;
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
        function pick(f) {
            close();
            input.value = picked = f.name;
            if (String(f.id) === idField.value) return;
            idField.value = f.id;
            link.hidden = false;
            link.querySelector('a').href = input.dataset.familyUrl.replace('__ID__', f.id);
            link.querySelector('a').textContent = input.dataset.open.replace('__ID__', f.id);
            var pn = ++pickSeq;
            boxes.innerHTML = '';
            getJson(input.dataset.scope + '&family=' + encodeURIComponent(f.id)).then(function (choices) {
                if (pn !== pickSeq || !Array.isArray(choices)) return;
                boxes.innerHTML = choices.map(function (c) {
                    return '<label class="ac-check"><input type="checkbox" name="scope[]" value="' + esc(c.entry) + '"> ' + esc(c.label) + '</label>';
                }).join('');
            }).catch(function () {
                if (pn !== pickSeq) return;
                boxes.innerHTML = '';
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
    <?php if ($rulingId !== '' && $canEdit): ?>
    <form method="post" id="cr-ruling-delete-form" hidden>
        <?= crCsrfField() ?>
        <input type="hidden" name="action" value="delete">
    </form>
    <?= crConfirmDialog('cr-ruling-delete', crT('ruling_delete_title'), crT('ruling_delete_text'), 'cr-ruling-delete-form', crT('delete'), 'trash-2', true) ?>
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
$q        = trim((string) ($_GET['q'] ?? ''));
$familyId = ctype_digit((string) ($_GET['family'] ?? '')) ? (int) $_GET['family'] : null;
$page     = max(1, (int) ($_GET['page'] ?? 1));
$list = crGet('/api/admin/rulings', ['q' => $q, 'familyId' => $familyId, 'page' => $page]);
echo crErrors($errors);
?>
<form method="get" action="<?= h(BASE_URL . '/admin/feature') ?>" class="ac-card">
    <input type="hidden" name="section" value="<?= h(CR_SECTION_RULINGS) ?>">
    <?php if ($familyId !== null): ?><input type="hidden" name="family" value="<?= $familyId ?>"><?php endif; ?>
    <div class="cr-search cr-search--text">
        <div class="ac-field">
            <label class="ac-field__label" for="cr-q"><?= h(crT('search_label')) ?></label>
            <input class="ac-input" type="search" id="cr-q" name="q" value="<?= h($q) ?>" placeholder="<?= h(crT('rulings_search_placeholder')) ?>">
        </div>
        <div class="ac-row">
            <button type="submit" class="ac-button ac-button--secondary"><?= ac_icon('search') ?> <?= h(crT('search')) ?></button>
            <?php if ($canEdit): ?><a class="ac-button" href="<?= h(crAdminUrl(CR_SECTION_RULINGS, ['new' => 1, 'family' => $familyId])) ?>"><?= ac_icon('plus') ?> <?= h(crT('ruling_new')) ?></a><?php endif; ?>
        </div>
    </div>
    <?php if ($familyId !== null): ?>
    <p class="ac-text-small ac-text-muted mb-0 mt-2"><?= h(crT('rulings_of_family', $familyId)) ?> · <a href="<?= h(crAdminUrl(CR_SECTION_RULINGS, ['q' => $q])) ?>"><?= h(crT('rulings_all')) ?></a></p>
    <?php endif; ?>
</form>
<?php
if (!$list['ok']) {
    echo crNotice('danger', (string) $list['error'], null, 'circle-alert');
} elseif ($list['data']['items'] === []) {
    echo '<div class="ac-empty"><p class="ac-empty__title">' . h(crT('rulings_none')) . '</p></div>';
} else {
    ?>
    <p class="ac-text-small ac-text-muted mb-0"><?= h(crT('rulings_count', (int) $list['data']['total'])) ?></p>
    <div class="ac-table-wrap">
        <table class="ac-table">
            <thead><tr>
                <th scope="col"><?= h(crT('lore_name')) ?></th><th scope="col"><?= h(crT('ruling_question')) ?></th>
                <th scope="col"><?= h(crT('ruling_scope')) ?></th><th scope="col"><?= h(crT('ruling_languages')) ?></th><th scope="col"><?= h(crT('ruling_date')) ?></th>
            </tr></thead>
            <tbody>
            <?php foreach ($list['data']['items'] as $r):
                $question = crLoc($r['question'] ?? null);
                ?>
                <tr>
                    <td><a href="<?= h(crAdminUrl('cardref-cards', ['family' => $r['cardFamilyId'], 'tab' => 'rulings'])) ?>"><?= h(crLoc($r['familyName'] ?? null) ?: '#' . $r['cardFamilyId']) ?></a></td>
                    <td><a href="<?= h(crAdminUrl(CR_SECTION_RULINGS, ['id' => $r['id']])) ?>"><?= h(mb_strimwidth($question, 0, 120, '…')) ?></a>
                        <?php if (crLoc($r['title'] ?? null) !== ''): ?><br><span class="ac-text-small ac-text-muted"><?= h(crLoc($r['title'])) ?></span><?php endif; ?></td>
                    <td><?php if (($r['scope'] ?? []) === []): ?><span class="ac-text-small ac-text-muted"><?= h(crT('ruling_scope_all')) ?></span><?php else: foreach ($r['scope'] as $s): ?><span class="ac-badge"><?= h((string) $s) ?></span> <?php endforeach; endif; ?></td>
                    <td><?= h(implode(' ', array_map(static fn($l) => strtoupper(substr((string) $l, 0, 2)), array_keys($r['question'] ?? [])))) ?></td>
                    <td class="text-nowrap"><?= h((string) ($r['date'] ?? '')) ?></td>
                </tr>
            <?php endforeach; ?>
            </tbody>
        </table>
    </div>
    <?php
    echo crPagination((int) $list['data']['total'], $page, (int) $list['data']['pageSize'],
        static fn(int $p) => crAdminUrl(CR_SECTION_RULINGS, ['q' => $q, 'family' => $familyId, 'page' => $p]));
}
crPageEnd();
