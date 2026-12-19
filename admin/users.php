<?php
$adminPageTitle = 'Users';
$adminSection   = 'users';
require_once __DIR__ . '/includes/header.php';

$db          = getDB();
$isTrueSa    = adminIsTrueSuperAdmin();
$callerGroup = $isTrueSa ? null : adminGetUserGroup();
$selfAdminId = adminSessionIsValid() ? (int)($_SESSION['user_id'] ?? 0) : 0;
$selfKcId    = kcCurrentUserId();
$isSelfUser  = static function (int $candidateId) use ($selfAdminId, $selfKcId): bool {
    return $candidateId > 0 && ($candidateId === $selfAdminId || $candidateId === $selfKcId);
};

// actions POST
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        flash('Invalid token.', 'error');
        redirect(BASE_URL . '/admin/users');
    }

    $action = acScalarStr($_POST['action'] ?? '');
    $uid    = is_scalar($_POST['user_id'] ?? null) ? (int)$_POST['user_id'] : 0;

    if ($action === 'delete' && $uid) {
        if (!adminCanDelete()) {
            flash('You do not have permission to delete.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        if ($isSelfUser($uid)) {
            flash('You cannot delete your own account.', 'error');
        } else {
            $tStmt = $db->prepare(q("SELECT id, is_admin, group_id FROM {users} WHERE id = :id"));
            $tStmt->execute([':id' => $uid]);
            $targetUser = $tStmt->fetch();
            if (!$targetUser) {
                flash('User not found.', 'error');
            } elseif (!empty($targetUser['is_admin']) && !$isTrueSa) {
                flash('Only a Super Admin can delete an admin account.', 'error');
            } else {
                $blocked = false;
                if (!$isTrueSa && $targetUser['group_id'] !== null) {
                    $tg = adminFetchGroupWithSections($db, (int)$targetUser['group_id']);
                    if ($tg !== null && adminGroupExceedsCaller($tg, $tg['sections'], $callerGroup) !== null) {
                        flash('You cannot delete a user with higher privileges than your own.', 'error');
                        $blocked = true;
                    }
                }
                if (!$blocked) {
                    foreach (['plugin_cac_favorites', 'plugin_dcv_votes'] as $_tbl) {
                        try {
                            $db->prepare(q("DELETE FROM {{$_tbl}} WHERE user_id = :id"))->execute([':id' => $uid]);
                        } catch (\PDOException $e) {
                            // Optional plugin table may not be installed on this instance.
                        }
                    }
                    $db->prepare(q("DELETE FROM {users} WHERE id = :id"))->execute([':id' => $uid]);
                    flash('User deleted.');
                }
            }
        }
        $qs = array_filter([
            'q'     => is_string($_GET['q'] ?? null) ? $_GET['q'] : '',
            'group' => is_string($_GET['group'] ?? null) ? $_GET['group'] : '',
            'page'  => is_scalar($_GET['page'] ?? null) && (int)$_GET['page'] > 1 ? (int)$_GET['page'] : '',
        ], static fn($v) => $v !== '');
        redirect(BASE_URL . '/admin/users' . ($qs ? '?' . http_build_query($qs) : ''));
    }

    if ($action === 'set_group' && $uid) {
        if (!adminCanEdit()) {
            flash('You do not have permission to edit users.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        $tStmt = $db->prepare(q("SELECT id, is_admin, group_id FROM {users} WHERE id = :id"));
        $tStmt->execute([':id' => $uid]);
        $targetUser = $tStmt->fetch();
        if (!$targetUser) {
            flash('User not found.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        if (!empty($targetUser['is_admin']) && !$isTrueSa) {
            flash('Only a Super Admin can modify an admin account.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        if ($isSelfUser($uid) && !$isTrueSa) {
            flash('You cannot change your own group.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        $rawGid   = trim(acScalarStr($_POST['group_id'] ?? ''));
        $newGroup = $rawGid !== '' ? (int)$rawGid : null;
        if ($newGroup !== null) {
            $newGrpFull = adminFetchGroupWithSections($db, $newGroup);
            if ($newGrpFull === null) {
                flash('Selected group does not exist.', 'error');
                redirect(BASE_URL . '/admin/users');
            }
            if (!$isTrueSa) {
                $hierErr = adminGroupExceedsCaller($newGrpFull, $newGrpFull['sections'], $callerGroup);
                if ($hierErr !== null) {
                    flash($hierErr, 'error');
                    redirect(BASE_URL . '/admin/users');
                }
            }
        }
        if (!$isTrueSa && $targetUser['group_id'] !== null) {
            $curGrpFull = adminFetchGroupWithSections($db, (int)$targetUser['group_id']);
            if ($curGrpFull !== null && adminGroupExceedsCaller($curGrpFull, $curGrpFull['sections'], $callerGroup) !== null) {
                flash('You cannot modify the group of a higher-privileged user.', 'error');
                redirect(BASE_URL . '/admin/users');
            }
        }
        $stmt = $db->prepare(q("UPDATE {users} SET group_id = :gid WHERE id = :id"));
        $stmt->execute([':gid' => $newGroup, ':id' => $uid]);
        flash('Group updated.');
        redirect(BASE_URL . '/admin/users');
    }

    if ($action === 'force_logout_all') {
        if (!$isTrueSa) {
            flash('Only a Super Admin can force logout all users.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        // Invalidate all KC & local remember tokens + set force_logout timestamp
        $db->exec(q("UPDATE {users} SET kc_refresh_token = NULL, kc_token_expiry = 0, local_remember_token = NULL, local_remember_expiry = NULL"));
        saveSetting('kc_force_logout_at', (string)time());
        flash('All user sessions have been invalidated.');
        redirect(BASE_URL . '/admin/users');
    }
}

// search & pagination
$perPage     = 25;
$page        = max(1, is_scalar($_GET['page'] ?? null) ? (int)$_GET['page'] : 1);
$search      = trim(acScalarStr($_GET['q'] ?? ''));
$filterGroup = acScalarStr($_GET['group'] ?? '');

$where  = [];
$params = [];

if ($search !== '') {
    $where[]       = "(u.email LIKE :q1 OR u.username LIKE :q2 OR u.admin_username LIKE :q3 OR u.kc_sub LIKE :q4)";
    $qVal          = '%' . $search . '%';
    $params[':q1'] = $qVal;
    $params[':q2'] = $qVal;
    $params[':q3'] = $qVal;
    $params[':q4'] = $qVal;
}

if ($filterGroup === 'none') {
    $where[] = "u.group_id IS NULL";
} elseif ($filterGroup !== '') {
    $where[]           = "u.group_id = :gf";
    $params[':gf']     = (int)$filterGroup;
}

$whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';

$countStmt = $db->prepare(q("SELECT COUNT(*) FROM {users} u $whereSql"));
$countStmt->execute($params);
$total  = (int)$countStmt->fetchColumn();
$pages  = max(1, (int)ceil($total / $perPage));
$page   = min($page, $pages);
$offset = ($page - 1) * $perPage;

$stmt = $db->prepare(q(
    "SELECT u.id, u.kc_sub, u.email, u.username, u.is_admin, u.admin_username, u.lang_pref, u.created_at,
            g.id AS group_id, g.name AS group_name, g.color AS group_color
     FROM {users} u
     LEFT JOIN {user_groups} g ON g.id = u.group_id
     $whereSql
     ORDER BY u.created_at ASC
     LIMIT :limit OFFSET :offset"
));
foreach ($params as $k => $v) $stmt->bindValue($k, $v);
$stmt->bindValue(':limit',  $perPage, PDO::PARAM_INT);
$stmt->bindValue(':offset', $offset,  PDO::PARAM_INT);
$stmt->execute();
$users = $stmt->fetchAll();

// Load groups with permissions in one query for filter/assignment dropdowns (no N+1)
$allGroupsFull = adminFetchAllGroupsWithSections($db);
$allGroups     = array_values($allGroupsFull);
$assignableGroups = $allGroups;
$blockedGroupIds  = [];
if (!$isTrueSa) {
    $assignableGroups = [];
    foreach ($allGroupsFull as $_gid => $_full) {
        if (adminGroupExceedsCaller($_full, $_full['sections'], $callerGroup) === null) {
            $assignableGroups[] = $_full;
        } else {
            $blockedGroupIds[(int)$_gid] = true;
        }
    }
}
$canEditUsers   = adminCanEdit();
$canDeleteUsers = adminCanDelete();

function usersPageUrl(int $p): string {
    $q = array_filter([
        'q'     => is_string($_GET['q'] ?? null) ? $_GET['q'] : '',
        'group' => is_string($_GET['group'] ?? null) ? $_GET['group'] : '',
    ]);
    $q['page'] = $p;
    return '?' . http_build_query($q);
}
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-users me-2"></i>Users <span class="badge bg-secondary ms-1" style="font-size:.75rem"><?= $total ?></span></h1>
    <?php if ($isTrueSa): ?>
    <div class="d-flex gap-2">
        <button type="button" class="btn btn-outline-danger btn-sm" data-bs-toggle="modal" data-bs-target="#forceLogoutModal">
            <i class="fa-solid fa-power-off me-1"></i> Force logout all
        </button>
    </div>
    <?php endif; ?>
</div>

<?php if ($isTrueSa): ?>
<!-- Force logout confirmation modal -->
<div class="modal fade" id="forceLogoutModal" tabindex="-1" aria-hidden="true">
    <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content" style="border:none;border-radius:1rem;overflow:hidden">
            <div class="modal-header" style="border-bottom:1px solid var(--ac-color-border)">
                <h5 class="modal-title"><i class="fa-solid fa-power-off text-danger me-2"></i>Force logout — all users</h5>
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
            </div>
            <div class="modal-body" style="background:var(--ac-color-surface)">
                <p>This will <strong>immediately invalidate all active user sessions</strong> and clear stored refresh tokens.</p>
                <p class="mb-0 text-muted small">Users will be redirected to the login page on their next request. Their accounts are <strong>not</strong> deleted.</p>
            </div>
            <div class="modal-footer" style="border-top:1px solid var(--ac-color-border);background:var(--ac-color-surface)">
                <button type="button" class="btn btn-sm btn-outline-secondary" data-bs-dismiss="modal">Cancel</button>
                <form method="post" class="d-inline">
                    <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                    <input type="hidden" name="action" value="force_logout_all">
                    <button type="submit" class="btn btn-sm btn-danger">
                        <i class="fa-solid fa-power-off me-1"></i> Yes, log everyone out
                    </button>
                </form>
            </div>
        </div>
    </div>
</div>
<?php endif; ?>

<!-- Search bar -->
<form method="get" class="d-flex gap-2 mb-3 flex-wrap">
    <input type="text" name="q" class="form-control" style="max-width:260px"
           placeholder="Email, username or KC sub…" value="<?= h($search) ?>">
    <select name="group" class="form-select form-select-sm" style="max-width:180px">
        <option value="">All groups</option>
        <option value="none" <?= $filterGroup === 'none' ? 'selected' : '' ?>>— No group</option>
        <?php foreach ($allGroups as $grp): ?>
        <option value="<?= $grp['id'] ?>" <?= (string)$filterGroup === (string)$grp['id'] ? 'selected' : '' ?>>
            <?= h($grp['name']) ?>
        </option>
        <?php endforeach; ?>
    </select>
    <button type="submit" class="btn btn-sm btn-outline-secondary">
        <i class="fa-solid fa-magnifying-glass me-1"></i> Search
    </button>
    <?php if ($search !== '' || $filterGroup !== ''): ?>
        <a href="<?= BASE_URL ?>/admin/users" class="btn btn-sm btn-outline-secondary">✕ Reset</a>
    <?php endif; ?>
</form>

<div class="card-altered p-3">
    <?php if (empty($users)): ?>
        <p class="text-muted">No users found.</p>
    <?php else: ?>
    <div class="table-responsive">
    <table class="table table-sm mb-0">
        <thead>
            <tr>
                <th>Username</th>
                <th>Email</th>
                <th>Group</th>
                <th>KC</th>
                <th>Lang</th>
                <th>Created</th>
                <th></th>
            </tr>
        </thead>
        <tbody>
            <?php foreach ($users as $u):
                $rowId           = (int)$u['id'];
                $isSelf          = $isSelfUser($rowId);
                $rowIsAdmin      = !empty($u['is_admin']);
                $rowHighGroup    = !$isTrueSa && $u['group_id'] !== null && isset($blockedGroupIds[(int)$u['group_id']]);
                $canEditRow      = $canEditUsers && ($isTrueSa || (!$rowIsAdmin && !$rowHighGroup));
                $canSetRowGroup  = $canEditRow && ($isTrueSa || (!$isSelf && !$rowHighGroup));
                $canDeleteRow    = $canDeleteUsers && !$isSelf && ($isTrueSa || (!$rowIsAdmin && !$rowHighGroup));
            ?>
            <tr>
                <td class="fw-semibold">
                    <?php if ($u['username'] !== null && $u['username'] !== ''): ?>
                        <?= h($u['username']) ?>
                    <?php elseif ($u['kc_sub']): ?>
                        <span class="text-muted" title="<?= h($u['kc_sub']) ?>">KC:<?= h(substr($u['kc_sub'], 0, 8)) ?>…</span>
                    <?php else: ?>
                        <span class="text-muted">—</span>
                    <?php endif; ?>
                </td>
                <td class="text-muted small"><?= $u['email'] !== null && $u['email'] !== '' ? h($u['email']) : '—' ?></td>
                <td>
                    <?php if ($u['group_name']): ?>
                        <span class="badge" style="background:<?= h($u['group_color'] ?? '') ?>;color:var(--ac-color-on-strong);font-size:.72rem;padding:2px 8px;border-radius:var(--ac-radius-pill)">
                            <?= h($u['group_name']) ?>
                        </span>
                    <?php else: ?>
                        <span class="text-muted small">—</span>
                    <?php endif; ?>
                    <?php if ($canSetRowGroup): ?>
                    <button type="button" class="btn btn-link btn-sm p-0 ms-1 text-muted" style="font-size:.7rem"
                            title="Change group"
                            onclick="toggleGroupForm(this, <?= $rowId ?>, <?= $u['group_id'] !== null ? (int)$u['group_id'] : 'null' ?>)">
                        <i class="fa-solid fa-pen"></i>
                    </button>
                    <div id="gf-<?= $rowId ?>" class="mt-1" style="display:none">
                        <form method="post" class="d-flex gap-1 align-items-center">
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="action" value="set_group">
                            <input type="hidden" name="user_id" value="<?= $rowId ?>">
                            <select name="group_id" class="form-select form-select-sm" style="max-width:130px">
                                <option value="">— none —</option>
                                <?php foreach ($assignableGroups as $grp): ?>
                                <option value="<?= (int)$grp['id'] ?>"
                                    <?= (int)$u['group_id'] === (int)$grp['id'] ? 'selected' : '' ?>>
                                    <?= h($grp['name']) ?>
                                </option>
                                <?php endforeach; ?>
                            </select>
                            <button type="submit" class="btn btn-sm btn-primary-altered">OK</button>
                        </form>
                    </div>
                    <?php endif; ?>
                </td>
                <td class="small text-muted"><?= $u['kc_sub'] ? '<i class="fa-solid fa-check text-success"></i>' : '—' ?></td>
                <td class="small text-muted"><?= $u['lang_pref'] ? h(strtoupper($u['lang_pref'])) : 'auto' ?></td>
                <td class="small text-muted"><?= $u['created_at'] ? h(date('d/m/Y', strtotime($u['created_at']))) : '—' ?></td>
                <td class="text-end">
                    <?php if ($canEditRow): ?>
                    <a href="<?= BASE_URL ?>/admin/user-edit?id=<?= $rowId ?>"
                       class="btn btn-outline-primary btn-sm me-1" title="Edit">
                        <i class="fa-solid fa-pen"></i>
                    </a>
                    <?php endif; ?>
                    <?php if ($isSelf): ?>
                    <span class="text-muted small">(you)</span>
                    <?php elseif ($canDeleteRow): ?>
                    <form method="post" class="d-inline"
                          onsubmit="return confirm('Delete this user?')">
                        <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                        <input type="hidden" name="action" value="delete">
                        <input type="hidden" name="user_id" value="<?= $rowId ?>">
                        <button type="submit" class="btn btn-outline-danger btn-sm" title="Delete" aria-label="Delete user">
                            <i class="fa-solid fa-trash"></i>
                        </button>
                    </form>
                    <?php endif; ?>
                </td>
            </tr>
            <?php endforeach; ?>
        </tbody>
    </table>
    </div>
    <?php endif; ?>
</div>

<!-- Pagination -->
<?php if ($pages > 1): ?>
<nav class="mt-3 d-flex align-items-center gap-2 flex-wrap">
    <span class="text-muted small"><?= $total ?> user<?= $total > 1 ? 's' : '' ?> — page <?= $page ?>/<?= $pages ?></span>
    <ul class="pagination pagination-sm mb-0 ms-2">
        <li class="page-item <?= $page <= 1 ? 'disabled' : '' ?>">
            <a class="page-link" href="<?= h(usersPageUrl($page - 1)) ?>">‹</a>
        </li>
        <?php for ($p = max(1, $page - 3); $p <= min($pages, $page + 3); $p++): ?>
        <li class="page-item <?= $p === $page ? 'active' : '' ?>">
            <a class="page-link" href="<?= h(usersPageUrl($p)) ?>"><?= $p ?></a>
        </li>
        <?php endfor; ?>
        <li class="page-item <?= $page >= $pages ? 'disabled' : '' ?>">
            <a class="page-link" href="<?= h(usersPageUrl($page + 1)) ?>">›</a>
        </li>
    </ul>
</nav>
<?php endif; ?>

<script>
function toggleGroupForm(btn, uid, currentGroupId) {
    var el = document.getElementById('gf-' + uid);
    el.style.display = el.style.display === 'none' ? '' : 'none';
}
</script>
<?php require_once __DIR__ . '/includes/footer.php'; ?>
