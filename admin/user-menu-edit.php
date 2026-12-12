<?php
$adminPageTitle = 'User menu link';
$adminSection   = 'user-menu';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/icon-field.php';

$db              = getDB();
$hasAdminOnlyCol = acUserMenuHasAdminOnlyColumn($db);
$id              = isset($_GET['id']) && is_scalar($_GET['id']) ? (int)$_GET['id'] : 0;
if ($id === 0 && !adminCanCreate()) {
    flash('You do not have permission to create user menu links.', 'error');
    redirect(BASE_URL . '/admin/user-menu');
}
if ($id > 0 && !adminCanEdit()) {
    flash('You do not have permission to edit user menu links.', 'error');
    redirect(BASE_URL . '/admin/user-menu');
}
$row = ['id' => 0, 'label_en' => '', 'label_fr' => '', 'url' => '', 'icon' => '', 'sort_order' => 0, 'admin_only' => 0];
if (!$id) {
    $row['sort_order'] = (int)$db->query(q("SELECT COALESCE(MAX(sort_order), 0) + 10 FROM {user_menu_items}"))->fetchColumn();
}
if ($id) {
    $stmt = $db->prepare(q("SELECT * FROM {user_menu_items} WHERE id = :id AND type = 'link'"));
    $stmt->execute([':id' => $id]);
    $found = $stmt->fetch();
    if ($found) {
        $row = array_merge($row, $found);
    } else {
        flash('Item not found.', 'error');
        redirect(BASE_URL . '/admin/user-menu');
    }
}

$errors = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (($id === 0 && !adminCanCreate()) || ($id > 0 && !adminCanEdit())) {
        flash('You do not have permission to save user menu links.', 'error');
        redirect(BASE_URL . '/admin/user-menu');
    }
    if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        $errors[] = 'Invalid form token.';
    } else {
        $adminOnly = !empty($_POST['admin_only']) ? 1 : 0;
        $data = [
            ':label_en'   => trim(acScalarStr($_POST['label_en'] ?? '')),
            ':label_fr'   => trim(acScalarStr($_POST['label_fr'] ?? '')),
            ':url'        => trim(acScalarStr($_POST['url']      ?? '')),
            ':icon'       => trim(acScalarStr($_POST['icon']     ?? '')),
            ':sort_order' => max(-32768, min(32767, is_scalar($_POST['sort_order'] ?? null) ? (int)$_POST['sort_order'] : 0)),
        ];

        if ($data[':label_en'] === '') $errors[] = 'English label is required.';
        if ($data[':url'] !== '' && !adminIsSafeUrl($data[':url'], true, true, false)) {
            $errors[] = 'URL must be an http(s) URL, a safe relative path starting with "/", or "#".';
        }

        if (empty($errors)) {
            if ($hasAdminOnlyCol) {
                $data[':admin_only'] = $adminOnly;
            }
            if ($id) {
                $data[':id'] = $id;
                $sql = $hasAdminOnlyCol
                    ? "UPDATE {user_menu_items} SET label_en=:label_en, label_fr=:label_fr,
                       url=:url, icon=:icon, sort_order=:sort_order, admin_only=:admin_only WHERE id=:id"
                    : "UPDATE {user_menu_items} SET label_en=:label_en, label_fr=:label_fr,
                       url=:url, icon=:icon, sort_order=:sort_order WHERE id=:id";
                $db->prepare(q($sql))->execute($data);
            } else {
                $sql = $hasAdminOnlyCol
                    ? "INSERT INTO {user_menu_items} (type, label_en, label_fr, url, icon, sort_order, admin_only)
                       VALUES ('link', :label_en, :label_fr, :url, :icon, :sort_order, :admin_only)"
                    : "INSERT INTO {user_menu_items} (type, label_en, label_fr, url, icon, sort_order)
                       VALUES ('link', :label_en, :label_fr, :url, :icon, :sort_order)";
                $db->prepare(q($sql))->execute($data);
            }
            flash($id ? 'Link updated.' : 'Link added.');
            redirect(BASE_URL . '/admin/user-menu');
        }

        $row = array_merge($row, [
            'label_en'   => $data[':label_en'],
            'label_fr'   => $data[':label_fr'],
            'url'        => $data[':url'],
            'icon'       => $data[':icon'],
            'sort_order' => $data[':sort_order'],
            'admin_only' => $adminOnly,
        ]);
    }
}
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-user-gear me-2"></i><?= $id ? 'Edit link' : 'Add link' ?></h1>
    <a href="<?= BASE_URL ?>/admin/user-menu" class="btn btn-outline-secondary btn-sm">← Back</a>
</div>

<?php if ($errors): ?>
    <div class="alert alert-danger">
        <ul class="mb-0"><?php foreach ($errors as $e): ?><li><?= h($e) ?></li><?php endforeach; ?></ul>
    </div>
<?php endif; ?>

<div class="card-altered p-3" style="max-width:600px">
    <form method="post" novalidate>
        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
        <div class="row g-3 mb-3">
            <div class="col-md-6">
                <label class="form-label">Label English 🇬🇧 <span class="text-danger">*</span></label>
                <input type="text" name="label_en" class="form-control" value="<?= h($row['label_en']) ?>">
            </div>
            <div class="col-md-6">
                <label class="form-label">Label French 🇫🇷</label>
                <input type="text" name="label_fr" class="form-control" value="<?= h($row['label_fr']) ?>">
                <div class="form-text">Leave blank to use English label.</div>
            </div>
            <div class="col-md-8">
                <label class="form-label">URL</label>
                <input type="text" name="url" class="form-control"
                       placeholder="/pages/account or https://..."
                       value="<?= h($row['url']) ?>">
            </div>
            <div class="col-md-4">
                <label class="form-label">Order</label>
                <input type="number" name="sort_order" class="form-control" value="<?= (int)$row['sort_order'] ?>">
            </div>
            <div class="col-12">
                <?php adminIconField((string)$row['icon'], ['fallback' => 'link', 'placeholder' => 'link']); ?>
            </div>
            <?php if ($hasAdminOnlyCol): ?>
            <div class="col-12">
                <div class="form-check">
                    <input class="form-check-input" type="checkbox" id="admin_only" name="admin_only" value="1"
                           <?= !empty($row['admin_only']) ? 'checked' : '' ?>>
                    <label class="form-check-label" for="admin_only">Admin only</label>
                    <div class="form-text">Only displayed to users who can access the admin panel.</div>
                </div>
            </div>
            <?php endif; ?>
        </div>
        <div class="d-flex gap-2">
            <button type="submit" class="btn btn-sm btn-primary-altered">
                <i class="fa-solid fa-floppy-disk me-1"></i> Save
            </button>
            <a href="<?= BASE_URL ?>/admin/user-menu" class="btn btn-sm btn-outline-secondary">Cancel</a>
        </div>
    </form>
</div>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
