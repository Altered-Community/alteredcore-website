<?php
$adminPageTitle = 'Navigation item';
$adminSection   = 'nav';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/icon-field.php';

$db  = getDB();
$id  = isset($_GET['id']) && is_scalar($_GET['id']) ? (int)$_GET['id'] : 0;
if ($id === 0 && !adminCanCreate()) {
    flash('You do not have permission to create navigation items.', 'error');
    redirect(BASE_URL . '/admin/nav');
}
if ($id > 0 && !adminCanEdit()) {
    flash('You do not have permission to edit navigation items.', 'error');
    redirect(BASE_URL . '/admin/nav');
}
$row = ['id' => 0, 'parent_id' => null, 'label_en' => '', 'label_fr' => '', 'description_en' => '', 'description_fr' => '', 'url' => '#',
        'icon' => 'link', 'sort_order' => 0, 'is_visible' => 1, 'is_iframe' => 0, 'is_blank' => 0,
        'is_fullwidth' => 0, 'hide_label' => 0, 'is_separator' => 0, 'is_section_header' => 0];
$topLevelItems = $db->query(q("SELECT id, label_en FROM {nav_items} WHERE parent_id IS NULL ORDER BY sort_order, id"))->fetchAll();
if (!$id) {
    $row['sort_order'] = (int)$db->query(q("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM {nav_items}"))->fetchColumn();
}
if ($id) {
    $stmt = $db->prepare(q("SELECT * FROM {nav_items} WHERE id = :id"));
    $stmt->execute([':id' => $id]);
    $found = $stmt->fetch();
    if ($found) {
        $row = $found;
    } else {
        flash('Item not found.', 'error');
        redirect(BASE_URL . '/admin/nav');
    }
}

$errors = [];
$canPub = adminCanPublish();
$topLevelIds = array_map('intval', array_column($topLevelItems, 'id'));

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (($id === 0 && !adminCanCreate()) || ($id > 0 && !adminCanEdit())) {
        flash('You do not have permission to save navigation items.', 'error');
        redirect(BASE_URL . '/admin/nav');
    }
    if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        $errors[] = 'Invalid form token.';
    } else {
        $itemType = acScalarStr($_POST['item_type'] ?? 'link');
        $isSep    = $itemType === 'separator'      ? 1 : 0;
        $isHdr    = $itemType === 'section_header' ? 1 : 0;
        $rawDescEn = trim(acScalarStr($_POST['description_en'] ?? ''));
        $rawDescFr = trim(acScalarStr($_POST['description_fr'] ?? ''));
        $descEn    = $isSep || $isHdr ? '' : (function_exists('mb_substr') ? mb_substr($rawDescEn, 0, 160) : substr($rawDescEn, 0, 160));
        $descFr    = $isSep || $isHdr ? '' : (function_exists('mb_substr') ? mb_substr($rawDescFr, 0, 160) : substr($rawDescFr, 0, 160));

        $data = [
            ':label_en'          => trim(acScalarStr($_POST['label_en'] ?? '')),
            ':label_fr'          => trim(acScalarStr($_POST['label_fr'] ?? '')),
            ':description_en'    => $descEn,
            ':description_fr'    => $descFr,
            ':url'               => ($isSep || $isHdr) ? '#' : trim(acScalarStr($_POST['url'] ?? '')),
            ':icon'              => trim(acScalarStr($_POST['icon'] ?? 'link')),
            ':sort_order'        => max(-32768, min(32767, is_scalar($_POST['sort_order'] ?? null) ? (int)$_POST['sort_order'] : 0)),
            ':is_visible'        => $canPub ? (isset($_POST['is_visible']) ? 1 : 0) : 0,
            ':is_iframe'         => $isSep || $isHdr ? 0 : (isset($_POST['is_iframe'])    ? 1 : 0),
            ':is_blank'          => $isSep || $isHdr ? 0 : (isset($_POST['is_blank'])     ? 1 : 0),
            ':is_fullwidth'      => $isSep || $isHdr ? 0 : (isset($_POST['is_fullwidth']) ? 1 : 0),
            ':hide_label'        => $isSep           ? 0 : (isset($_POST['hide_label'])   ? 1 : 0),
            ':is_separator'      => $isSep,
            ':is_section_header' => $isHdr,
        ];

        $rawParent = trim(acScalarStr($_POST['parent_id'] ?? ''));
        $parentId  = $rawParent !== '' ? (int)$rawParent : null;
        if ($parentId === $id || ($parentId !== null && !in_array($parentId, $topLevelIds, true))) {
            $parentId = null;
        }
        $data[':parent_id'] = $parentId;

        if (!empty($row['is_sidebar_toggle'])) $data[':url'] = '#';

        if (!$isSep && $data[':label_en'] === '') $errors[] = 'English label is required.';
        if (!$isSep && $data[':label_fr'] === '') $errors[] = 'French label is required.';
        if (!$isSep && !$isHdr && empty($row['is_sidebar_toggle']) && $data[':url'] !== '') {
            if ($data[':is_iframe']) {
                if (!adminIsSafeHttpUrl($data[':url'])) {
                    $errors[] = 'Iframe URL must be a valid http(s) URL.';
                }
            } elseif (!adminIsSafeUrl($data[':url'], true, true, false)) {
                $errors[] = 'URL must be an http(s) URL, a safe relative path starting with "/", or "#".';
            }
        }

        if (empty($errors)) {
            if ($id) {
                $data[':id'] = $id;
                $db->prepare(q(
                    "UPDATE {nav_items} SET parent_id=:parent_id, label_en=:label_en, label_fr=:label_fr,
                     description_en=:description_en, description_fr=:description_fr, url=:url, icon=:icon, sort_order=:sort_order, is_visible=:is_visible,
                     is_iframe=:is_iframe, is_blank=:is_blank, is_fullwidth=:is_fullwidth,
                     hide_label=:hide_label, is_separator=:is_separator, is_section_header=:is_section_header
                     WHERE id=:id"
                ))->execute($data);
            } else {
                $db->prepare(q(
                    "INSERT INTO {nav_items} (parent_id, label_en, label_fr, description_en, description_fr, url, icon, sort_order, is_visible, is_iframe, is_blank, is_fullwidth, hide_label, is_separator, is_section_header)
                     VALUES (:parent_id, :label_en, :label_fr, :description_en, :description_fr, :url, :icon, :sort_order, :is_visible, :is_iframe, :is_blank, :is_fullwidth, :hide_label, :is_separator, :is_section_header)"
                ))->execute($data);
            }
            flash($id ? 'Item updated.' : 'Item added.');
            redirect(BASE_URL . '/admin/nav');
        }

        $row = array_merge($row, [
            'label_en'          => $data[':label_en'],
            'label_fr'          => $data[':label_fr'],
            'description_en'    => $data[':description_en'],
            'description_fr'    => $data[':description_fr'],
            'url'               => $data[':url'],
            'icon'              => $data[':icon'],
            'sort_order'        => $data[':sort_order'],
            'parent_id'         => $data[':parent_id'],
            'is_visible'        => $data[':is_visible'],
            'is_iframe'         => $data[':is_iframe'],
            'is_blank'          => $data[':is_blank'],
            'is_fullwidth'      => $data[':is_fullwidth'],
            'hide_label'        => $data[':hide_label'],
            'is_separator'      => $data[':is_separator'],
            'is_section_header' => $data[':is_section_header'],
        ]);
    }
}
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-bars me-2"></i><?= $id ? 'Edit item' : 'Add item' ?></h1>
    <a href="<?= BASE_URL ?>/admin/nav" class="btn btn-outline-secondary btn-sm">← Back</a>
</div>

<?php if ($errors): ?>
    <div class="alert alert-danger">
        <ul class="mb-0"><?php foreach ($errors as $e): ?><li><?= h($e) ?></li><?php endforeach; ?></ul>
    </div>
<?php endif; ?>

<div class="card-altered p-3" style="max-width:640px">
    <form method="post" novalidate>
        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">

        <?php
        $__itemType = !empty($row['is_separator']) ? 'separator' : (!empty($row['is_section_header']) ? 'section_header' : 'link');
        ?>
        <input type="hidden" name="item_type" id="item_type_val" value="<?= h($__itemType) ?>">

        <div class="mb-3">
            <label class="form-label">Item type</label>
            <div class="d-flex gap-2">
                <?php foreach (['link' => 'Link', 'separator' => 'Separator', 'section_header' => 'Section header'] as $__tv => $__tl): ?>
                <div class="form-check form-check-inline">
                    <input class="form-check-input" type="radio" name="item_type_radio"
                           id="itype_<?= $__tv ?>" value="<?= $__tv ?>"
                           <?= $__itemType === $__tv ? 'checked' : '' ?>>
                    <label class="form-check-label" for="itype_<?= $__tv ?>"><?= $__tl ?></label>
                </div>
                <?php endforeach; ?>
            </div>
            <div class="form-text text-muted">Separator and Section header only apply inside dropdown menus (child items).</div>
        </div>

        <div class="row g-3 mb-3">
            <div class="col-12">
                <label class="form-label">Parent item <small class="text-muted">(makes this a dropdown child)</small></label>
                <select name="parent_id" class="form-select" style="max-width:320px">
                    <option value="">— None (top-level) —</option>
                    <?php foreach ($topLevelItems as $tl):
                        if ((int)$tl['id'] === $id) continue; ?>
                        <option value="<?= $tl['id'] ?>" <?= (int)($row['parent_id'] ?? 0) === (int)$tl['id'] ? 'selected' : '' ?>>
                            <?= h($tl['label_en']) ?>
                        </option>
                    <?php endforeach; ?>
                </select>
            </div>
            <div id="row-labels" class="col-12 row g-3 m-0 p-0">
                <div class="col-md-6">
                    <label class="form-label">Label English 🇬🇧 <span class="text-danger">*</span></label>
                    <input type="text" name="label_en" class="form-control" value="<?= h($row['label_en']) ?>">
                </div>
                <div class="col-md-6">
                    <label class="form-label">Label French 🇫🇷 <span class="text-danger">*</span></label>
                    <input type="text" name="label_fr" class="form-control" value="<?= h($row['label_fr']) ?>">
                </div>
            </div>
            <div id="row-descriptions" class="col-12 row g-3 m-0 p-0">
                <div class="col-md-6">
                    <label class="form-label">Description English 🇬🇧 <small class="text-muted">(optional)</small></label>
                    <input type="text" name="description_en" class="form-control" maxlength="160" value="<?= h($row['description_en'] ?? '') ?>">
                </div>
                <div class="col-md-6">
                    <label class="form-label">Description French 🇫🇷 <small class="text-muted">(optional)</small></label>
                    <input type="text" name="description_fr" class="form-control" maxlength="160" value="<?= h($row['description_fr'] ?? '') ?>">
                </div>
                <div class="col-12 form-text mt-1">One line shown under dropdown links in the azure theme's mega menu.</div>
            </div>
            <div id="row-url" class="col-md-8">
                <label class="form-label">URL</label>
                <input type="text" name="url" class="form-control"
                       placeholder="/pages/cards or https://... (use # for dropdown parent)"
                       value="<?= h($row['url']) ?>"
                       <?= !empty($row['is_sidebar_toggle']) ? 'disabled title="The sidebar toggle button always uses #"' : '' ?>>
                <?php if (!empty($row['is_sidebar_toggle'])): ?>
                <div class="form-text text-muted">Fixed to <code>#</code> — this button opens the sidebar, not a URL.</div>
                <?php endif; ?>
            </div>
            <div class="col-md-4">
                <label class="form-label">Order <small class="text-muted">(lower = first)</small></label>
                <input type="number" name="sort_order" class="form-control" value="<?= (int)$row['sort_order'] ?>">
            </div>
            <div class="col-12">
                <?php adminIconField((string)$row['icon']); ?>
            </div>
            <div class="col-12">
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" name="is_visible" id="is_visible"
                           value="1" <?= ($canPub && $row['is_visible']) ? 'checked' : '' ?> <?= $canPub ? '' : 'disabled' ?>>
                    <label class="form-check-label" for="is_visible">Visible in menu</label>
                    <?php if (!$canPub): ?>
                    <div class="form-text text-warning">Requires <em>Can publish</em></div>
                    <?php endif; ?>
                </div>
            </div>
            <div id="row-options" class="col-12">
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" name="is_iframe" id="is_iframe"
                           value="1" <?= !empty($row['is_iframe']) ? 'checked' : '' ?>>
                    <label class="form-check-label" for="is_iframe">
                        Open in iframe <small class="text-muted">(displays the URL within the site layout instead of navigating directly)</small>
                    </label>
                </div>
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" name="is_blank" id="is_blank"
                           value="1" <?= !empty($row['is_blank']) ? 'checked' : '' ?>>
                    <label class="form-check-label" for="is_blank">
                        Open in new tab <small class="text-muted">(target="_blank", ignored when iframe is checked)</small>
                    </label>
                </div>
                <div class="form-check mb-2">
                    <input class="form-check-input" type="checkbox" name="is_fullwidth" id="is_fullwidth"
                           value="1" <?= !empty($row['is_fullwidth']) ? 'checked' : '' ?>>
                    <label class="form-check-label" for="is_fullwidth">
                        Full width <small class="text-muted">(removes max-width constraint — for pages that need the full browser width)</small>
                    </label>
                </div>
                <div class="form-check">
                    <input class="form-check-input" type="checkbox" name="hide_label" id="hide_label"
                           value="1" <?= !empty($row['hide_label']) ? 'checked' : '' ?>>
                    <label class="form-check-label" for="hide_label">
                        Hide label <small class="text-muted">(show icon only — the label is still used for accessibility)</small>
                    </label>
                </div>
            </div>
        </div>

        <div class="d-flex gap-2">
            <button type="submit" class="btn btn-sm btn-primary-altered">
                <i class="fa-solid fa-floppy-disk me-1"></i> Save
            </button>
            <a href="<?= BASE_URL ?>/admin/nav" class="btn btn-sm btn-outline-secondary">Cancel</a>
        </div>
    </form>
</div>

<script>
(function() {
    var radios   = document.querySelectorAll('[name="item_type_radio"]');
    var hidden   = document.getElementById('item_type_val');
    var rowLabel = document.getElementById('row-labels');
    var rowUrl   = document.getElementById('row-url');
    var rowDesc  = document.getElementById('row-descriptions');
    var rowOpts  = document.getElementById('row-options');

    function applyType(type) {
        hidden.value = type;
        var isSep = type === 'separator';
        var isHdr = type === 'section_header';
        if (rowLabel) rowLabel.style.display = isSep ? 'none' : '';
        if (rowUrl)   rowUrl.style.display   = (isSep || isHdr) ? 'none' : '';
        if (rowDesc)  rowDesc.style.display  = (isSep || isHdr) ? 'none' : '';
        if (rowOpts)  rowOpts.style.display  = (isSep || isHdr) ? 'none' : '';
    }

    radios.forEach(function(r) {
        r.addEventListener('change', function() { applyType(this.value); });
    });

    applyType(hidden.value);
})();
</script>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
