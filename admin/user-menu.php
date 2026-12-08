<?php
$adminPageTitle = 'User Menu';
$adminSection   = 'user-menu';
require_once __DIR__ . '/includes/header.php';

$db               = getDB();
$canCreate        = adminCanCreate();
$canEdit          = adminCanEdit();
$canPub           = adminCanPublish();
$hasAdminOnlyCol  = acUserMenuHasAdminOnlyColumn($db);

// Auto-seed new built-in system items (`admin`, `theme`, `language`) if missing on an unmigrated DB.
if ($canCreate || $canEdit) {
    $existingRows = $db->query(q("SELECT id, type, system_key, sort_order FROM {user_menu_items} ORDER BY sort_order, id"))->fetchAll();
    $existingKeys = [];
    foreach ($existingRows as $_er) {
        if (($_er['type'] ?? '') === 'system' && !empty($_er['system_key'])) {
            $existingKeys[(string)$_er['system_key']] = true;
        }
    }
    $needAdmin = !isset($existingKeys['admin']);
    $needTheme = !isset($existingKeys['theme']);
    $needLang  = !isset($existingKeys['language']);
    if ($needAdmin || $needTheme || $needLang) {
        $insertCols = $hasAdminOnlyCol
            ? '(type, system_key, label_en, label_fr, icon, sort_order, is_visible, admin_only)'
            : '(type, system_key, label_en, label_fr, icon, sort_order, is_visible)';
        $insertVals = $hasAdminOnlyCol
            ? '(:type, :sys, :en, :fr, :icon, :sort, 1, :ao)'
            : '(:type, :sys, :en, :fr, :icon, :sort, 1)';
        $insStmt = $db->prepare(q("INSERT INTO {user_menu_items} {$insertCols} VALUES {$insertVals}"));
        $updStmt = $db->prepare(q("UPDATE {user_menu_items} SET sort_order = :s WHERE id = :id"));

        $plan = [];
        foreach ($existingRows as $_er) {
            $plan[] = ['id' => (int)$_er['id'], 'type' => (string)$_er['type'], 'system_key' => $_er['system_key'] ?? null];
        }
        if ($needAdmin) {
            $insertAt = null;
            foreach ($plan as $_idx => $_p) {
                if ($_p['type'] === 'system' && $_p['system_key'] === 'account') { $insertAt = $_idx + 1; break; }
            }
            if ($insertAt === null) {
                foreach ($plan as $_idx => $_p) {
                    if ($_p['type'] === 'system' && $_p['system_key'] === 'email_display') { $insertAt = $_idx + 1; break; }
                }
            }
            array_splice($plan, $insertAt ?? 0, 0, [[
                'id' => 0, 'type' => 'system', 'system_key' => 'admin',
                'label_en' => 'Admin', 'label_fr' => 'Admin', 'icon' => 'gauge', 'admin_only' => 1,
            ]]);
        }
        if ($needTheme || $needLang) {
            $logoutIdx = null;
            foreach ($plan as $_idx => $_p) {
                if ($_p['type'] === 'system' && $_p['system_key'] === 'logout') { $logoutIdx = $_idx; break; }
            }
            $insertAt  = $logoutIdx ?? count($plan);
            $batch     = [];
            $prevIsSep = $insertAt > 0 && ($plan[$insertAt - 1]['type'] === 'separator');
            if ($insertAt > 0 && !$prevIsSep) {
                $batch[] = ['id' => 0, 'type' => 'separator', 'system_key' => null, 'label_en' => null, 'label_fr' => null, 'icon' => null, 'admin_only' => 0];
            }
            if ($needTheme) {
                $batch[] = ['id' => 0, 'type' => 'system', 'system_key' => 'theme', 'label_en' => 'Theme', 'label_fr' => 'Thème', 'icon' => 'contrast', 'admin_only' => 0];
            }
            if ($needLang) {
                $batch[] = ['id' => 0, 'type' => 'system', 'system_key' => 'language', 'label_en' => 'Language', 'label_fr' => 'Langue', 'icon' => 'globe', 'admin_only' => 0];
            }
            if ($logoutIdx !== null) {
                $batch[] = ['id' => 0, 'type' => 'separator', 'system_key' => null, 'label_en' => null, 'label_fr' => null, 'icon' => null, 'admin_only' => 0];
            }
            array_splice($plan, $insertAt, 0, $batch);
        }

        $db->beginTransaction();
        try {
            foreach ($plan as $_idx => $_p) {
                $order = ($_idx + 1) * 10;
                if ($_p['id'] > 0) {
                    $updStmt->execute([':s' => $order, ':id' => $_p['id']]);
                } else {
                    $params = [
                        ':type' => $_p['type'],
                        ':sys'  => $_p['system_key'],
                        ':en'   => $_p['label_en'],
                        ':fr'   => $_p['label_fr'],
                        ':icon' => $_p['icon'],
                        ':sort' => $order,
                    ];
                    if ($hasAdminOnlyCol) {
                        $params[':ao'] = $_p['admin_only'];
                    }
                    $insStmt->execute($params);
                }
            }
            $db->commit();
        } catch (Throwable $e) {
            if ($db->inTransaction()) {
                $db->rollBack();
            }
            throw $e;
        }
    }
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        flash('Invalid token.', 'error');
        redirect(BASE_URL . '/admin/user-menu');
    }

    $action = acScalarStr($_POST['action'] ?? '');
    $mid    = is_scalar($_POST['item_id'] ?? null) ? (int)$_POST['item_id'] : 0;

    if ($action === 'delete' && $mid) {
        if (!adminCanDelete()) {
            flash('You do not have permission to delete.', 'error');
            redirect(BASE_URL . '/admin/user-menu');
        }
        // Only delete non-system items
        $db->prepare(q("DELETE FROM {user_menu_items} WHERE id = :id AND type != 'system'"))->execute([':id' => $mid]);
        flash('Item deleted.');
        redirect(BASE_URL . '/admin/user-menu');
    }

    if (($action === 'move_up' || $action === 'move_down') && $mid) {
        if (!$canEdit) {
            flash('You do not have permission to reorder items.', 'error');
            redirect(BASE_URL . '/admin/user-menu');
        }
        $items = $db->query(q("SELECT id, sort_order FROM {user_menu_items} ORDER BY sort_order, id"))->fetchAll();
        $ids   = array_map('intval', array_column($items, 'id'));
        $pos   = array_search($mid, $ids, true);
        if ($pos !== false) {
            $swapPos = $action === 'move_up' ? $pos - 1 : $pos + 1;
            if (isset($ids[$swapPos])) {
                $tmp           = $ids[$pos];
                $ids[$pos]     = $ids[$swapPos];
                $ids[$swapPos] = $tmp;
                $updStmt = $db->prepare(q("UPDATE {user_menu_items} SET sort_order = :s WHERE id = :id"));
                $db->beginTransaction();
                try {
                    foreach ($ids as $idx => $rowId) {
                        $updStmt->execute([':s' => ($idx + 1) * 10, ':id' => $rowId]);
                    }
                    $db->commit();
                } catch (Throwable $e) {
                    if ($db->inTransaction()) {
                        $db->rollBack();
                    }
                    throw $e;
                }
            }
        }
        redirect(BASE_URL . '/admin/user-menu');
    }

    if ($action === 'add_separator') {
        if (!$canCreate) {
            flash('You do not have permission to add items.', 'error');
            redirect(BASE_URL . '/admin/user-menu');
        }
        $max = (int)$db->query(q("SELECT COALESCE(MAX(sort_order), 0) FROM {user_menu_items}"))->fetchColumn();
        $db->prepare(q("INSERT INTO {user_menu_items} (type, sort_order) VALUES ('separator', :s)"))->execute([':s' => $max + 10]);
        flash('Separator added. Use the arrows to position it between visible items.');
        redirect(BASE_URL . '/admin/user-menu');
    }

    if ($action === 'toggle_visible' && $mid) {
        if (!$canPub) {
            flash('You do not have permission to change visibility.', 'error');
            redirect(BASE_URL . '/admin/user-menu');
        }
        $db->prepare(q("UPDATE {user_menu_items} SET is_visible = 1 - is_visible WHERE id = :id"))->execute([':id' => $mid]);
        redirect(BASE_URL . '/admin/user-menu');
    }
}

$items = $db->query(q("SELECT * FROM {user_menu_items} ORDER BY sort_order, id"))->fetchAll();
// Graceful fallback if is_visible / admin_only columns not yet migrated on live DB
foreach ($items as &$_it) {
    if (!array_key_exists('is_visible', $_it)) $_it['is_visible'] = 1;
    if (!array_key_exists('admin_only', $_it)) $_it['admin_only'] = (($_it['type'] ?? '') === 'system' && ($_it['system_key'] ?? '') === 'admin') ? 1 : 0;
}
unset($_it);
$total = count($items);
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-user-gear me-2"></i>User Menu</h1>
    <?php if ($canCreate): ?>
    <div class="d-flex gap-2">
        <form method="post" class="d-inline">
            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
            <input type="hidden" name="action" value="add_separator">
            <button type="submit" class="btn btn-outline-secondary btn-sm">
                <i class="fa-solid fa-minus me-1"></i> Add separator
            </button>
        </form>
        <a href="<?= BASE_URL ?>/admin/user-menu-edit" class="btn btn-primary-altered btn-sm">
            <i class="fa-solid fa-plus me-1"></i> Add link
        </a>
    </div>
    <?php endif; ?>
</div>

<p class="text-muted small mb-3">
    <i class="fa-solid fa-lock me-1"></i>
    System items <span class="badge bg-secondary">system</span> can be reordered and hidden, but not deleted or renamed.
    Items render in this exact order (<code>email_display</code> appears in the menu header when placed first, or inline when moved lower; leading, trailing, or duplicate separators collapse automatically).
</p>

<div class="card-altered">
    <?php if (empty($items)): ?>
        <p class="text-muted p-3 mb-0">No items.</p>
    <?php else: ?>
    <div class="table-responsive">
    <table class="table table-hover table-altered mb-0">
        <thead>
            <tr>
                <th style="width:40px">Order</th>
                <th>Type</th>
                <th>Audience</th>
                <th>Preview</th>
                <th class="text-end">Actions</th>
            </tr>
        </thead>
        <tbody>
            <?php foreach ($items as $i => $item): ?>
            <?php
                $isSys     = $item['type'] === 'system';
                $sysKey    = (string)($item['system_key'] ?? '');
                $isAdminIt = !empty($item['admin_only']) || ($isSys && $sysKey === 'admin');
                $isAllVis  = $isSys && in_array($sysKey, ['theme', 'language'], true);
            ?>
            <tr<?= !$item['is_visible'] ? ' style="opacity:.45"' : '' ?>>
                <td class="text-muted small"><?= (int)$item['sort_order'] ?></td>
                <td>
                    <?php if ($isSys): ?>
                        <span class="badge bg-secondary">system</span>
                        <code class="small ms-1"><?= h($sysKey) ?></code>
                    <?php elseif ($item['type'] === 'separator'): ?>
                        <span class="badge bg-light text-dark border">separator</span>
                    <?php else: ?>
                        <span class="badge bg-primary-subtle text-primary-emphasis">link</span>
                    <?php endif; ?>
                </td>
                <td>
                    <?php if ($item['type'] === 'separator'): ?>
                        <span class="text-muted small">—</span>
                    <?php elseif ($isAdminIt): ?>
                        <span class="badge bg-warning-subtle text-warning-emphasis">admin only</span>
                    <?php elseif ($isAllVis): ?>
                        <span class="badge bg-info-subtle text-info-emphasis">all users</span>
                    <?php else: ?>
                        <span class="badge bg-light text-dark border">signed-in</span>
                    <?php endif; ?>
                </td>
                <td style="font-size:.85rem">
                    <?php if ($isSys && $sysKey === 'email_display'): ?>
                        <span class="text-muted fst-italic">user@email.com</span>
                        <span class="text-muted small ms-1">(header when first, else inline)</span>
                    <?php elseif ($isSys && $sysKey === 'theme'): ?>
                        <?= ac_icon('contrast', 'me-1') ?>
                        <?= h($item['label_en'] ?: 'Theme') ?>
                        <span class="text-muted ms-1">(Light / Dark switcher)</span>
                    <?php elseif ($isSys && $sysKey === 'language'): ?>
                        <?= ac_icon('globe', 'me-1') ?>
                        <?= h($item['label_en'] ?: 'Language') ?>
                        <span class="text-muted ms-1">(Language switcher)</span>
                    <?php elseif ($isSys && $sysKey === 'admin'): ?>
                        <?= ac_icon('gauge', 'me-1') ?>
                        <?= h($item['label_en'] ?: 'Admin') ?>
                        <span class="text-muted ms-1">(/admin/)</span>
                    <?php elseif ($isSys && $sysKey === 'account'): ?>
                        <?= ac_icon('circle-user', 'me-1') ?>
                        <?= h($item['label_en'] ?: 'My account') ?>
                        <span class="text-muted ms-1">(/pages/account)</span>
                    <?php elseif ($isSys && $sysKey === 'logout'): ?>
                        <?= ac_icon('log-out', 'me-1') ?>
                        <?= h($item['label_en'] ?: 'Sign out') ?>
                    <?php elseif ($item['type'] === 'separator'): ?>
                        <hr class="my-0" style="border-top:2px solid var(--ac-color-border-control);opacity:1">
                    <?php else: ?>
                        <?php if ($item['icon']): ?><?= ac_icon((string)($item['icon']), 'me-1') ?><?php endif; ?>
                        <?= h($item['label_en'] ?: '—') ?>
                        <?php if (!empty($item['label_fr']) && $item['label_fr'] !== $item['label_en']): ?>
                            <span class="text-muted small">/ <?= h($item['label_fr']) ?></span>
                        <?php endif; ?>
                        <?php if ($item['url']): ?>
                            <span class="text-muted ms-1">(<?= h($item['url']) ?>)</span>
                        <?php endif; ?>
                    <?php endif; ?>
                </td>
                <td class="text-end" style="white-space:nowrap">
                    <?php if ($canPub): ?>
                    <!-- Toggle -->
                    <form method="post" class="d-inline">
                        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                        <input type="hidden" name="action" value="toggle_visible">
                        <input type="hidden" name="item_id" value="<?= $item['id'] ?>">
                        <button type="submit" class="btn btn-sm <?= $item['is_visible'] ? 'btn-outline-secondary' : 'btn-outline-warning' ?>"
                                title="<?= $item['is_visible'] ? 'Hide' : 'Show' ?>">
                            <i class="fa-solid <?= $item['is_visible'] ? 'fa-eye' : 'fa-eye-slash' ?>"></i>
                        </button>
                    </form>
                    <?php endif; ?>
                    <?php if ($canEdit): ?>
                    <!-- Move up -->
                    <form method="post" class="d-inline">
                        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                        <input type="hidden" name="action" value="move_up">
                        <input type="hidden" name="item_id" value="<?= $item['id'] ?>">
                        <button type="submit" class="btn btn-outline-secondary btn-sm" <?= $i === 0 ? 'disabled' : '' ?> title="Move up">
                            <i class="fa-solid fa-chevron-up"></i>
                        </button>
                    </form>
                    <!-- Move down -->
                    <form method="post" class="d-inline">
                        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                        <input type="hidden" name="action" value="move_down">
                        <input type="hidden" name="item_id" value="<?= $item['id'] ?>">
                        <button type="submit" class="btn btn-outline-secondary btn-sm" <?= $i === $total - 1 ? 'disabled' : '' ?> title="Move down">
                            <i class="fa-solid fa-chevron-down"></i>
                        </button>
                    </form>
                    <!-- Edit — link type only, invisible placeholder for others -->
                    <?php if ($item['type'] === 'link'): ?>
                        <a href="<?= BASE_URL ?>/admin/user-menu-edit?id=<?= $item['id'] ?>"
                           class="btn btn-outline-primary btn-sm" title="Edit">
                            <i class="fa-solid fa-pen"></i>
                        </a>
                    <?php else: ?>
                        <span class="btn btn-outline-primary btn-sm invisible" aria-hidden="true"><i class="fa-solid fa-pen"></i></span>
                    <?php endif; ?>
                    <?php endif; ?>
                    <!-- Delete — link + separator only, invisible placeholder for system -->
                    <?php if ($item['type'] !== 'system' && adminCanDelete()): ?>
                        <form method="post" class="d-inline" onsubmit="return confirm('Delete this item?')">
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="action" value="delete">
                            <input type="hidden" name="item_id" value="<?= $item['id'] ?>">
                            <button type="submit" class="btn btn-outline-danger btn-sm" title="Delete">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </form>
                    <?php elseif (adminCanDelete()): ?>
                        <span class="btn btn-outline-danger btn-sm invisible" aria-hidden="true"><i class="fa-solid fa-trash"></i></span>
                    <?php endif; ?>
                </td>
            </tr>
            <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <?php endif; ?>
</div>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
