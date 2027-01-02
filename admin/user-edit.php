<?php
$adminPageTitle = 'Edit user';
$adminSection   = 'users';
require_once __DIR__ . '/includes/header.php';

$db          = getDB();
$id          = isset($_GET['id']) && is_scalar($_GET['id']) ? (int)$_GET['id'] : 0;
$isTrueSa    = adminIsTrueSuperAdmin();
$callerGroup = $isTrueSa ? null : adminGetUserGroup();
$selfAdminId = adminSessionIsValid() ? (int)($_SESSION['user_id'] ?? 0) : 0;
$selfKcId    = kcCurrentUserId();

if ($id === 0) {
    if (!adminCanCreate() || !$isTrueSa) {
        flash('Only a Super Admin can create local admin accounts.', 'error');
        redirect(BASE_URL . '/admin/users');
    }
} else {
    if (!adminCanEdit()) {
        flash('You do not have permission to edit users.', 'error');
        redirect(BASE_URL . '/admin/users');
    }
}

// Load groups with permissions in one query (non-SA only sees groups within their own privilege bounds)
$allGroupsFull = adminFetchAllGroupsWithSections($db);
if ($isTrueSa) {
    $allGroups = array_values($allGroupsFull);
} else {
    $allGroups = [];
    foreach ($allGroupsFull as $_full) {
        if (adminGroupExceedsCaller($_full, $_full['sections'], $callerGroup) === null) {
            $allGroups[] = $_full;
        }
    }
}

// Default row for new admin creation
$row = ['id' => 0, 'kc_sub' => null, 'email' => '', 'username' => '',
        'is_admin' => 1, 'admin_username' => '', 'lang_pref' => '', 'group_id' => null];
$isNewAdmin = true;

if ($id) {
    $stmt = $db->prepare(q("SELECT id, kc_sub, email, username, is_admin, admin_username, lang_pref, group_id FROM {users} WHERE id = :id"));
    $stmt->execute([':id' => $id]);
    $found = $stmt->fetch();
    if ($found) {
        if (!empty($found['is_admin']) && !$isTrueSa) {
            flash('Only a Super Admin can edit an admin account.', 'error');
            redirect(BASE_URL . '/admin/users');
        }
        if (!$isTrueSa && $found['group_id'] !== null) {
            $_origGrp = $allGroupsFull[(int)$found['group_id']] ?? adminFetchGroupWithSections($db, (int)$found['group_id']);
            if ($_origGrp !== null && adminGroupExceedsCaller($_origGrp, $_origGrp['sections'], $callerGroup) !== null) {
                flash('You cannot edit a user with higher privileges than your own.', 'error');
                redirect(BASE_URL . '/admin/users');
            }
        }
        $row        = $found;
        $isNewAdmin = false;
    } else {
        flash('User not found.', 'error');
        redirect(BASE_URL . '/admin/users');
    }
}

$isEditingSelf = $id > 0 && ($id === $selfAdminId || $id === $selfKcId);

// Email/username fields are read-only for KC users when STORE_KC_USER_DATA is off
$kcDataLocked = !STORE_KC_USER_DATA && !$isNewAdmin && !empty($row['kc_sub']);

// Admin login credentials: visible only to a true local Super Admin (never during group preview)
$showAdminCreds = $isTrueSa && ($isNewAdmin || !empty($row['admin_username']));

$errors = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if ($isNewAdmin && (!adminCanCreate() || !$isTrueSa)) {
        flash('Only a Super Admin can create local admin accounts.', 'error');
        redirect(BASE_URL . '/admin/users');
    }
    if (!$isNewAdmin && !adminCanEdit()) {
        flash('You do not have permission to edit users.', 'error');
        redirect(BASE_URL . '/admin/users');
    }
    if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        $errors[] = 'Invalid form token.';
    } else {
        $username      = trim(acScalarStr($_POST['username'] ?? ''));
        $email         = trim(acScalarStr($_POST['email'] ?? ''));
        $rawLang       = acScalarStr($_POST['lang_pref'] ?? '');
        $langPref      = in_array($rawLang, ['en','fr','es','it','de',''], true) ? $rawLang : '';
        $isAdmin       = $isTrueSa ? (isset($_POST['is_admin']) ? 1 : 0) : (int)$row['is_admin'];
        $adminUsername = $isTrueSa ? trim(acScalarStr($_POST['admin_username'] ?? '')) : (string)($row['admin_username'] ?? '');
        $password      = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
        $confirm       = is_string($_POST['confirm'] ?? null) ? $_POST['confirm'] : '';
        $rawGroupId    = trim(acScalarStr($_POST['group_id'] ?? ''));
        $groupId       = $rawGroupId !== '' ? (int)$rawGroupId : null;

        // Enforce server-side self-demotion protection.
        if ($isEditingSelf && !empty($row['is_admin'])) {
            $isAdmin = 1;
        }

        // Prevent non-SA from tampering with admin credentials or existing is_admin accounts.
        if (!$isTrueSa && (!empty($row['is_admin']) || $password !== '' || trim(acScalarStr($_POST['admin_username'] ?? '')) !== '')) {
            $errors[] = 'Only a Super Admin can manage local admin credentials.';
        }

        if (!$kcDataLocked && $username === '') {
            $errors[] = 'Username is required.';
        }
        if (!$kcDataLocked && $email === '') {
            $errors[] = 'Email is required.';
        } elseif (!$kcDataLocked && filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $errors[] = 'Please enter a valid email address.';
        }

        // Validate group existence and privilege hierarchy.
        if ($groupId !== null) {
            $targetGroup = adminFetchGroupWithSections($db, $groupId);
            if ($targetGroup === null) {
                $errors[] = 'Selected group does not exist.';
            } elseif (!$isTrueSa) {
                $hierErr = adminGroupExceedsCaller($targetGroup, $targetGroup['sections'], $callerGroup);
                if ($hierErr !== null) {
                    $errors[] = $hierErr;
                }
            }
        }
        if (!$isTrueSa && !$isNewAdmin) {
            $origGid = $row['group_id'] !== null ? (int)$row['group_id'] : null;
            if ($origGid !== null) {
                $origGroup = $allGroupsFull[$origGid] ?? adminFetchGroupWithSections($db, $origGid);
                if ($origGroup !== null && adminGroupExceedsCaller($origGroup, $origGroup['sections'], $callerGroup) !== null) {
                    $errors[] = 'You cannot edit a user with higher privileges than your own.';
                }
            }
            if ($isEditingSelf && $groupId !== $origGid) {
                $errors[] = 'You cannot change your own group.';
            }
        }

        // Always validate admin credentials & password whenever creating a local admin or setting a password.
        if ($isNewAdmin) {
            if (!$isTrueSa) {
                $errors[] = 'Only a Super Admin can create local admin accounts.';
            }
            if ($adminUsername === '') {
                $errors[] = 'Admin login is required for new accounts.';
            } elseif (strlen($adminUsername) < 3 || strlen($adminUsername) > 50) {
                $errors[] = 'Admin login must be between 3 and 50 characters.';
            }
            $pwErr = adminValidatePassword($password);
            if ($pwErr !== null) {
                $errors[] = $pwErr;
            }
            if ($password !== $confirm) {
                $errors[] = 'Passwords do not match.';
            }
        } elseif ($showAdminCreds) {
            if ($adminUsername !== '' && (strlen($adminUsername) < 3 || strlen($adminUsername) > 50)) {
                $errors[] = 'Admin login must be between 3 and 50 characters.';
            }
            if ($password !== '') {
                $pwErr = adminValidatePassword($password);
                if ($pwErr !== null) {
                    $errors[] = $pwErr;
                }
                if ($password !== $confirm) {
                    $errors[] = 'Passwords do not match.';
                }
            }
        } elseif ($password !== '') {
            $pwErr = adminValidatePassword($password);
            if ($pwErr !== null) {
                $errors[] = $pwErr;
            }
            $errors[] = 'Only a Super Admin can set an admin password.';
        }

        if (empty($errors)) {
            if ($isNewAdmin) {
                $hash = password_hash($password, PASSWORD_DEFAULT);
                try {
                    $db->prepare(q(
                        "INSERT INTO {users} (kc_sub, email, username, is_admin, admin_username, admin_password_hash, lang_pref, group_id)
                         VALUES (NULL, :email, :uname, 1, :admin_u, :hash, :lang, :gid)"
                    ))->execute([
                        ':email'   => $email ?: ($adminUsername . '@local'),
                        ':uname'   => $username ?: $adminUsername,
                        ':admin_u' => $adminUsername,
                        ':hash'    => $hash,
                        ':lang'    => $langPref ?: null,
                        ':gid'     => $groupId,
                    ]);
                    flash('Admin account created.');
                } catch (PDOException $e) {
                    $errors[] = 'That username or email is already taken.';
                }
            } else {
                // Build update
                $params = [
                    ':lang_pref' => $langPref ?: null,
                    ':is_admin'  => $isAdmin,
                    ':group_id'  => $groupId,
                    ':id'        => $id,
                ];
                $profileSql = '';
                if (!$kcDataLocked) {
                    $params[':username'] = $username;
                    $params[':email']    = $email;
                    $profileSql = 'username=:username, email=:email,';
                }

                // Admin login: update ONLY when caller is a true Super Admin
                $adminLoginSql = '';
                $passwordSql   = '';
                if ($isTrueSa && $showAdminCreds) {
                    if ($adminUsername !== '') {
                        $params[':admin_u'] = $adminUsername;
                        $adminLoginSql = ', admin_username = :admin_u';
                    } elseif ($row['admin_username'] !== '' && $row['admin_username'] !== null) {
                        // Field was cleared — remove admin login AND stored hash
                        $params[':admin_u'] = null;
                        $adminLoginSql = ', admin_username = :admin_u, admin_password_hash = NULL';
                    }
                    if ($password !== '' && $adminUsername !== '') {
                        $params[':hash'] = password_hash($password, PASSWORD_DEFAULT);
                        $passwordSql = ', admin_password_hash = :hash';
                    }
                }

                try {
                    $db->prepare(q(
                        "UPDATE {users} SET $profileSql lang_pref=:lang_pref,
                         is_admin=:is_admin, group_id=:group_id $adminLoginSql $passwordSql WHERE id=:id"
                    ))->execute($params);
                    flash('User updated.');
                } catch (PDOException $e) {
                    $errors[] = 'That username or email is already taken.';
                }
            }

            if (empty($errors)) {
                redirect(BASE_URL . '/admin/users');
            }
        }

        // Re-fill form on error
        $refill = [
            'lang_pref'      => $langPref,
            'is_admin'       => $isAdmin,
            'admin_username' => $adminUsername,
            'group_id'       => $groupId,
        ];
        if (!$kcDataLocked) {
            $refill['username'] = $username;
            $refill['email']    = $email;
        }
        $row = array_merge($row, $refill);
    }
}
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-user-pen me-2"></i><?= $isNewAdmin ? 'Create admin account' : 'Edit user — ' . h($row['username'] ?: ($row['kc_sub'] ? 'KC:' . substr($row['kc_sub'], 0, 8) . '…' : '#' . $row['id'])) ?></h1>
    <a href="<?= BASE_URL ?>/admin/users" class="btn btn-outline-secondary btn-sm">← Back</a>
</div>

<?php if ($errors): ?>
    <div class="alert alert-danger">
        <ul class="mb-0"><?php foreach ($errors as $e): ?><li><?= h($e) ?></li><?php endforeach; ?></ul>
    </div>
<?php endif; ?>

<form method="post" novalidate>
    <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">

    <div class="row g-4" style="max-width:800px">

        <!-- Profile -->
        <div class="col-md-6">
            <div class="card-altered p-3">
                <h6 class="fw-bold mb-3">Profile</h6>
                <div class="mb-3">
                    <label class="form-label">
                        Username <?= $kcDataLocked ? '' : '<span class="text-danger">*</span>' ?>
                    </label>
                    <input type="text" name="username" class="form-control"
                           value="<?= h($row['username'] ?? '') ?>" autocomplete="off"
                           <?= $kcDataLocked ? 'disabled title="Managed by Keycloak"' : '' ?>>
                </div>
                <div class="mb-3">
                    <label class="form-label">
                        Email <?= $kcDataLocked ? '' : '<span class="text-danger">*</span>' ?>
                    </label>
                    <input type="email" name="email" class="form-control"
                           value="<?= h($row['email'] ?? '') ?>" autocomplete="off"
                           <?= $kcDataLocked ? 'disabled title="Managed by Keycloak"' : '' ?>>
                </div>
                <?php if ($kcDataLocked): ?>
                    <p class="text-muted small mb-3">
                        <i class="fa-solid fa-lock me-1"></i>
                        Username and email are managed by Keycloak and not stored locally.
                    </p>
                <?php endif; ?>
                <div class="mb-3">
                    <label class="form-label">Language preference</label>
                    <select name="lang_pref" class="form-select">
                        <option value="" <?= ($row['lang_pref'] ?? '') === '' ? 'selected' : '' ?>>Auto (browser)</option>
                        <option value="en" <?= ($row['lang_pref'] ?? '') === 'en' ? 'selected' : '' ?>>🇬🇧 English</option>
                        <option value="fr" <?= ($row['lang_pref'] ?? '') === 'fr' ? 'selected' : '' ?>>🇫🇷 French</option>
                        <option value="es" <?= ($row['lang_pref'] ?? '') === 'es' ? 'selected' : '' ?>>🇪🇸 Español</option>
                        <option value="it" <?= ($row['lang_pref'] ?? '') === 'it' ? 'selected' : '' ?>>🇮🇹 Italiano</option>
                        <option value="de" <?= ($row['lang_pref'] ?? '') === 'de' ? 'selected' : '' ?>>🇩🇪 Deutsch</option>
                    </select>
                </div>
                <?php if ($isTrueSa): ?>
                <div class="form-check">
                    <input class="form-check-input" type="checkbox" name="is_admin" id="is_admin"
                           value="1" <?= $row['is_admin'] ? 'checked' : '' ?>
                           <?= ($isEditingSelf && !empty($row['is_admin'])) ? 'disabled' : '' ?>>
                    <label class="form-check-label" for="is_admin">Admin</label>
                    <?php if ($isEditingSelf && !empty($row['is_admin'])): ?>
                        <input type="hidden" name="is_admin" value="1">
                        <div class="form-text">You cannot remove your own admin status.</div>
                    <?php endif; ?>
                </div>
                <?php endif; ?>
                <div class="mt-3">
                    <label class="form-label">Group</label>
                    <select name="group_id" class="form-select"<?= (!$isTrueSa && $isEditingSelf) ? ' disabled' : '' ?>>
                        <option value="">— none —</option>
                        <?php foreach ($allGroups as $grp): ?>
                        <option value="<?= (int)$grp['id'] ?>"
                            <?= (int)($row['group_id'] ?? 0) === (int)$grp['id'] ? 'selected' : '' ?>>
                            <?= h($grp['name']) ?>
                        </option>
                        <?php endforeach; ?>
                    </select>
                    <?php if (!$isTrueSa && $isEditingSelf && $row['group_id'] !== null): ?>
                        <input type="hidden" name="group_id" value="<?= (int)$row['group_id'] ?>">
                        <div class="form-text">You cannot change your own group.</div>
                    <?php endif; ?>
                </div>
                <?php if ($row['kc_sub']): ?>
                    <div class="mt-3 p-2 rounded" style="background:var(--ac-color-track);font-size:.8rem">
                        <i class="fa-solid fa-key me-1 text-muted"></i>
                        <span class="text-muted">Keycloak sub:</span> <code><?= h($row['kc_sub']) ?></code>
                    </div>
                <?php endif; ?>
            </div>
        </div>

        <!-- Admin login — superadmin only, for superadmin users -->
        <?php if ($showAdminCreds): ?>
        <div class="col-md-6">
            <div class="card-altered p-3">
                <h6 class="fw-bold mb-3">Admin login credentials</h6>
                <p class="text-muted small mb-3">
                    Leave blank to keep existing credentials. Clear the login field to remove admin login access.
                </p>
                <div class="mb-3">
                    <label class="form-label">
                        Admin login <?= $isNewAdmin ? '<span class="text-danger">*</span>' : '' ?>
                    </label>
                    <input type="text" name="admin_username" class="form-control"
                           value="<?= h($row['admin_username'] ?? '') ?>"
                           autocomplete="off"
                           placeholder="<?= $isNewAdmin ? '' : 'Leave blank to keep current' ?>">
                </div>
                <div class="mb-3">
                    <label class="form-label">
                        Password
                        <?= $isNewAdmin
                            ? '<span class="text-danger">*</span>'
                            : '<small class="text-muted">(leave blank to keep current)</small>' ?>
                    </label>
                    <input type="password" name="password" class="form-control" autocomplete="new-password">
                </div>
                <div class="mb-3">
                    <label class="form-label">Confirm password</label>
                    <input type="password" name="confirm" class="form-control" autocomplete="new-password">
                </div>
            </div>
        </div>
        <?php endif; ?>

    </div>

    <div class="mt-4 d-flex gap-2">
        <button type="submit" class="btn btn-sm btn-primary-altered">
            <i class="fa-solid fa-floppy-disk me-1"></i> Save
        </button>
        <a href="<?= BASE_URL ?>/admin/users" class="btn btn-sm btn-outline-secondary">Cancel</a>
    </div>
</form>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
