<?php
$adminPageTitle = 'Pages';
$adminSection   = 'pages';
require_once __DIR__ . '/includes/header.php';
require_once dirname(__DIR__) . '/includes/core-pages.php';
require_once dirname(__DIR__) . '/includes/text-search.php';

$db       = getDB();
$pagesDir = dirname(__DIR__) . '/pages/';

// quick-action handlers
if ($_SERVER['REQUEST_METHOD'] === 'POST' && csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
    $pid = is_scalar($_POST['id'] ?? null) ? (int)$_POST['id'] : 0;
    if (isset($_POST['toggle_feature_page'])) {
        if (!adminCanPublish()) { flash('You do not have permission.', 'error'); redirect(BASE_URL . '/admin/pages'); }
        $__fslug = is_string($_POST['feature_slug'] ?? null) ? trim($_POST['feature_slug']) : '';
        $__isAdminOnlyFp = false;
        foreach (FeaturePolicy::current()->allPages() as $__fpMeta) {
            if (($__fpMeta['slug'] ?? '') === $__fslug && !empty($__fpMeta['admin_only'])) {
                $__isAdminOnlyFp = true;
                break;
            }
        }
        if ($__isAdminOnlyFp) {
            flash('Admin-only feature pages cannot be toggled publicly.', 'error');
        } elseif ($__fslug !== '' && FeaturePolicy::toggleHiddenPageSlug($__fslug)) {
            flash('Visibility updated.');
        } elseif ($__fslug !== '') {
            flash('Unknown feature page.', 'error');
        }
    } elseif ($pid) {
        $__slugRow = $db->prepare(q("SELECT slug FROM {pages} WHERE id = :id LIMIT 1"));
        $__slugRow->execute([':id' => $pid]);
        $__slug = $__slugRow->fetchColumn() ?: '';
        if ((empty($_SESSION['admin_logged_in']) || saIsPreviewingGroup()) && isset($__corePages[$__slug])) {
            flash('This page is protected and cannot be modified.', 'error');
            redirect(BASE_URL . '/admin/pages');
        }
        if (isset($_POST['toggle_visible'])) {
            if (!adminCanPublish()) { flash('You do not have permission.', 'error'); redirect(BASE_URL . '/admin/pages'); }
            if (isset(spaCoreSpaSlugSet()[$__slug])) {
                flash('Core SPA page visibility cannot be toggled.', 'error');
                redirect(BASE_URL . '/admin/pages');
            }
            $db->prepare(q("UPDATE {pages} SET is_visible = 1 - is_visible WHERE id = :id"))->execute([':id' => $pid]);
            flash('Visibility updated.');
        } elseif (isset($_POST['delete'])) {
            if (!adminCanDelete()) {
                flash('You do not have permission to delete.', 'error');
                redirect(BASE_URL . '/admin/pages');
            }
            $row = $db->prepare(q("SELECT slug, type, file_path FROM {pages} WHERE id = :id"));
            $row->execute([':id' => $pid]);
            $pg = $row->fetch();
            if ($pg) {
                if (isset($__corePages[$pg['slug']]) || isset(spaCoreSpaSlugSet()[$pg['slug']])) {
                    flash('Core pages cannot be deleted.', 'error');
                    redirect(BASE_URL . '/admin/pages');
                }
                if (($pg['type'] ?? 'code') === 'code' && !adminIsTrueSuperAdmin()) {
                    flash('Only a Super Admin can delete PHP code pages.', 'error');
                    redirect(BASE_URL . '/admin/pages');
                }
                if (($pg['type'] ?? 'code') === 'code') {
                    $absPath = realpath($pagesDir . $pg['slug'] . '.php');
                    $realDir = realpath($pagesDir);
                    if ($absPath && $realDir && strpos($absPath, $realDir . DIRECTORY_SEPARATOR) === 0 && is_file($absPath)) {
                        unlink($absPath);
                    }
                }
                $db->prepare(q("DELETE FROM {pages} WHERE id = :id"))->execute([':id' => $pid]);
                flash('Page deleted.');
            }
        }
    }
    redirect(BASE_URL . '/admin/pages' . (!empty($_GET) ? '?' . http_build_query($_GET) : ''));
}

// filters
$search = trim(is_string($_GET['q'] ?? null) ? $_GET['q'] : '');
$status = is_string($_GET['status'] ?? null) ? $_GET['status'] : '';

$where  = [];
$params = [];

if ($search !== '') {
    // Three distinct parameter names because EMULATE_PREPARES=false (native prepared statements)
    // does not allow the same named parameter to appear more than once in a query.
    $where[]       = "(slug LIKE :q1 OR title_en LIKE :q2 OR title_fr LIKE :q3)";
    $params[':q1'] = '%' . $search . '%';
    $params[':q2'] = '%' . $search . '%';
    $params[':q3'] = '%' . $search . '%';
}
if ($status === 'hidden') {
    $where[] = "is_visible = 0";
} elseif ($status === 'visible') {
    $where[] = "is_visible = 1";
}

$whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';

$stmt = $db->prepare(q("SELECT * FROM {pages} $whereSql ORDER BY sort_order ASC, slug ASC"));
$stmt->execute($params);
$allRows    = $stmt->fetchAll();
$customRows = array_values(array_filter($allRows, function ($r) use ($__corePages) {
    return !isset($__corePages[$r['slug']]);
}));
$coreRows   = array_values(array_filter($allRows, function ($r) use ($__corePages) {
    return isset($__corePages[$r['slug']]);
}));
$total = count($customRows);

// Feature pages (built here so the search filter can apply to them too)
$__hiddenFeatureSlugSet = FeaturePolicy::current()->hiddenSlugSet();
$__featurePages         = FeaturePolicy::current()->allPages();
$__coreSpaSlugs         = spaCoreSpaSlugSet();
// Apply search filter
if ($search !== '') {
    $__featurePages = array_values(array_filter($__featurePages, function ($fp) use ($search) {
        return acSearchMatches(
            (string)($fp['slug'] ?? '') . ' ' . (string)($fp['title_en'] ?? '') . ' ' . (string)($fp['title_fr'] ?? ''),
            $search
        );
    }));
}
// Apply status filter
if ($status === 'hidden') {
    $__featurePages = array_values(array_filter($__featurePages, function ($fp) use ($__hiddenFeatureSlugSet) {
        return empty($fp['feature_active']) || isset($__hiddenFeatureSlugSet[$fp['slug']]);
    }));
} elseif ($status === 'visible') {
    $__featurePages = array_values(array_filter($__featurePages, function ($fp) use ($__hiddenFeatureSlugSet) {
        return !empty($fp['feature_active']) && !isset($__hiddenFeatureSlugSet[$fp['slug']]);
    }));
}
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-file-code me-2"></i>Pages</h1>
    <?php if (adminCanCreate()): ?>
    <div class="d-flex gap-2">
        <a href="<?= BASE_URL ?>/admin/page-edit?type=content" class="btn btn-sm btn-primary-altered">
            <i class="fa-solid fa-file-lines me-1"></i> New content page
        </a>
        <?php if (adminCanUsePhpEditor()): ?>
        <a href="<?= BASE_URL ?>/admin/page-edit?type=code" class="btn btn-sm btn-outline-secondary">
            <i class="fa-solid fa-code me-1"></i> New code page
        </a>
        <?php endif; ?>
    </div>
    <?php endif; ?>
</div>

<!-- Filters -->
<form method="get" class="d-flex gap-2 mb-3 flex-wrap align-items-center">
    <input type="text" name="q" class="form-control" style="max-width:260px"
           placeholder="Slug, title…" value="<?= h($search) ?>">
    <select name="status" class="form-select" style="max-width:160px">
        <option value="">All statuses</option>
        <option value="visible" <?= $status === 'visible' ? 'selected' : '' ?>>Visible</option>
        <option value="hidden"  <?= $status === 'hidden'  ? 'selected' : '' ?>>Hidden</option>
    </select>
    <button type="submit" class="btn btn-sm btn-outline-secondary">
        <i class="fa-solid fa-magnifying-glass me-1"></i> Search
    </button>
    <?php if ($search !== '' || $status !== ''): ?>
        <a href="<?= BASE_URL ?>/admin/pages" class="btn btn-sm btn-outline-secondary">✕ Reset</a>
    <?php endif; ?>
</form>

<div class="card-altered">
    <div class="table-responsive">
        <table class="table table-hover table-altered mb-0">
            <thead>
                <tr>
                    <th style="width:44px">#</th>
                    <th>Slug</th>
                    <th>Title EN</th>
                    <th>Title FR</th>
                    <th>File</th>
                    <th>Status</th>
                    <th class="text-end">Actions</th>
                </tr>
            </thead>
            <tbody>
            <?php if (empty($customRows)): ?>
                <tr><td colspan="7" class="text-center text-muted py-4">No pages found.</td></tr>
            <?php else: ?>
                <?php foreach ($customRows as $row): ?>
                <?php
                    $isContent  = ($row['type'] ?? 'code') === 'content';
                    $fileExists = file_exists($pagesDir . $row['slug'] . '.php');
                ?>
                <tr>
                    <td style="color:var(--ac-color-text-muted);font-size:.85rem"><?= $row['id'] ?></td>
                    <td>
                        <code><?= h($row['slug']) ?></code>
                        <?php if ($isContent): ?>
                        <span class="ac-badge ac-badge--blue ms-1">Content</span>
                        <?php endif; ?>
                    </td>
                    <td><?= h($row['title_en']) ?: '<span class="text-muted">—</span>' ?></td>
                    <td><?= h($row['title_fr']) ?: '<span class="text-muted">—</span>' ?></td>
                    <td style="font-size:.8rem;color:var(--ac-color-text-muted)">
                        <?php if ($isContent): ?>
                            <?= ac_icon('circle-check', 'text-success me-1') ?>
                            /pages/<?= h($row['slug']) ?>
                        <?php elseif ($fileExists): ?>
                            <?= ac_icon('circle-check', 'text-success me-1') ?>
                            pages/<?= h($row['slug']) ?>.php
                        <?php else: ?>
                            <?= ac_icon('circle-x', 'text-danger me-1') ?>
                            pages/<?= h($row['slug']) ?>.php
                        <?php endif; ?>
                    </td>
                    <td>
                        <?php if ($row['is_visible']): ?>
                            <span class="badge bg-success">Visible</span>
                        <?php else: ?>
                            <span class="badge bg-secondary">Hidden</span>
                        <?php endif; ?>
                    </td>
                    <td class="text-end" style="white-space:nowrap">
                        <?php if (adminCanPublish()): ?>
                        <form method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= $row['id'] ?>">
                            <button type="submit" name="toggle_visible"
                                    class="btn btn-sm <?= $row['is_visible'] ? 'btn-outline-secondary' : 'btn-outline-warning' ?>"
                                    title="<?= $row['is_visible'] ? 'Hide' : 'Show' ?>"
                                    aria-label="<?= h(($row['is_visible'] ? 'Hide ' : 'Show ') . $row['slug']) ?>">
                                <i class="fa-solid <?= $row['is_visible'] ? 'fa-eye' : 'fa-eye-slash' ?>"></i>
                            </button>
                        </form>
                        <?php endif; ?>
                        <?php if ($isContent || $fileExists): ?>
                        <a href="<?= BASE_URL ?>/pages/<?= h($row['slug']) ?>" target="_blank"
                           class="btn btn-sm btn-outline-secondary" title="View page"
                           aria-label="View <?= h($row['slug']) ?>">
                            <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        </a>
                        <?php endif; ?>
                        <?php if (adminCanEdit() && ($isContent || adminCanUsePhpEditor())): ?>
                        <a href="<?= BASE_URL ?>/admin/page-edit?id=<?= $row['id'] ?>"
                           class="btn btn-sm btn-outline-primary" title="Edit"
                           aria-label="Edit <?= h($row['slug']) ?>">
                            <i class="fa-solid fa-pen"></i>
                        </a>
                        <?php endif; ?>
                        <?php if (adminCanDelete() && ($isContent || adminIsTrueSuperAdmin())): ?>
                        <form method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= $row['id'] ?>">
                            <button type="submit" name="delete" class="btn btn-sm btn-outline-danger" title="Delete"
                                    aria-label="Delete <?= h($row['slug']) ?>"
                                    onclick="return confirm('Delete page &quot;<?= h(addslashes($row['slug'])) ?>&quot;<?= $isContent ? '' : ' and its PHP file' ?>?\nThis cannot be undone.')">
                                <i class="fa-solid fa-trash"></i>
                            </button>
                        </form>
                        <?php endif; ?>
                    </td>
                </tr>
                <?php endforeach; ?>
            <?php endif; ?>
            </tbody>
        </table>
    </div>
</div>

<p class="text-muted small mt-2"><?= $total ?> page<?= $total !== 1 ? 's' : '' ?></p>

<?php
$__noResults = ($search !== '' || $status !== '')
    && empty($customRows) && empty($__featurePages)
    && (empty($coreRows) || empty($_SESSION['admin_logged_in']) || saIsPreviewingGroup());
?>
<?php if ($__noResults): ?>
<p class="text-muted text-center py-4">No pages match your search.</p>
<?php endif; ?>

<?php if (!empty($__featurePages)): ?>
<div class="mt-4">
    <h6 class="text-muted mb-2" style="font-size:.8rem;letter-spacing:.05em;text-transform:uppercase">
        <?= ac_icon('layers', 'me-1') ?> Feature pages
    </h6>
    <div class="card-altered">
        <div class="table-responsive">
            <table class="table table-hover table-altered mb-0">
                <thead>
                    <tr>
                        <th>Feature</th>
                        <th>Slug</th>
                        <th>Title EN</th>
                        <th>Title FR</th>
                        <th>Status</th>
                        <th class="text-end">Actions</th>
                    </tr>
                </thead>
                <tbody>
                <?php foreach ($__featurePages as $__fp):
                    $__fpHidden    = isset($__hiddenFeatureSlugSet[$__fp['slug']]);
                    $__fpActive    = (bool)($__fp['feature_active'] ?? true);
                    $__fpAdminOnly = !empty($__fp['admin_only']);
                ?>
                <tr <?= !$__fpActive ? 'style="opacity:.7"' : '' ?>>
                    <td style="white-space:nowrap">
                        <?= ac_icon((string)($__fp['feature_icon']), 'me-1 text-muted') ?>
                        <?= h($__fp['feature_name']) ?>
                        <?php if (!$__fpActive): ?>
                            <span class="badge bg-warning text-dark ms-1">Inactive</span>
                        <?php endif; ?>
                    </td>
                    <td><code><?= h($__fp['slug']) ?></code><?php if ($__fpAdminOnly): ?> <span class="badge bg-secondary ms-1">Admin only</span><?php endif; ?></td>
                    <td><?= h($__fp['title_en']) ?: '<span class="text-muted">—</span>' ?></td>
                    <td><?= h($__fp['title_fr']) ?: '<span class="text-muted">—</span>' ?></td>
                    <td>
                        <?php if (!$__fpActive): ?>
                            <span class="badge bg-warning text-dark">Feature inactive</span>
                        <?php elseif ($__fpAdminOnly): ?>
                            <span class="badge bg-secondary">Admin only</span>
                        <?php elseif ($__fpHidden): ?>
                            <span class="badge bg-secondary">Hidden</span>
                        <?php else: ?>
                            <span class="badge bg-success">Visible</span>
                        <?php endif; ?>
                    </td>
                    <td class="text-end" style="white-space:nowrap">
                        <?php if ($__fpActive): ?>
                            <?php if (!$__fpAdminOnly): ?>
                                <?php if (adminCanPublish()): ?>
                                <form method="post" class="d-inline">
                                    <input type="hidden" name="csrf_token"    value="<?= h(csrfToken()) ?>">
                                    <input type="hidden" name="feature_slug"  value="<?= h($__fp['slug']) ?>">
                                    <button type="submit" name="toggle_feature_page"
                                            class="btn btn-sm <?= $__fpHidden ? 'btn-outline-warning' : 'btn-outline-secondary' ?>"
                                            title="<?= $__fpHidden ? 'Show' : 'Hide' ?>"
                                            aria-label="<?= h(($__fpHidden ? 'Show ' : 'Hide ') . $__fp['slug']) ?>">
                                        <?= ac_icon($__fpHidden ? 'eye-off' : 'eye') ?>
                                    </button>
                                </form>
                                <?php endif; ?>
                                <a href="<?= BASE_URL ?>/pages/<?= h($__fp['slug']) ?>" target="_blank"
                                   class="btn btn-sm btn-outline-secondary" title="View page"
                                   aria-label="View <?= h($__fp['slug']) ?>">
                                    <?= ac_icon('external-link') ?>
                                </a>
                            <?php endif; ?>
                        <?php elseif (adminHasSection('features')): ?>
                            <a href="<?= BASE_URL ?>/admin/features" class="btn btn-sm btn-outline-secondary" title="Manage features"
                               aria-label="Manage features">
                                <?= ac_icon('blocks') ?>
                            </a>
                        <?php endif; ?>
                    </td>
                </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
    </div>
</div>
<?php endif; ?>

<?php if (!empty($_SESSION['admin_logged_in']) && !saIsPreviewingGroup() && !empty($coreRows)): ?>
<div class="mt-4">
    <h6 class="text-muted mb-2" style="font-size:.8rem;letter-spacing:.05em;text-transform:uppercase">
        <i class="fa-solid fa-lock me-1"></i> Core pages
    </h6>
    <div class="card-altered">
        <div class="table-responsive">
            <table class="table table-hover table-altered mb-0">
                <thead>
                    <tr>
                        <th style="width:44px">#</th>
                        <th>Slug</th>
                        <th>Title EN</th>
                        <th>Title FR</th>
                        <th>File</th>
                        <th>Status</th>
                        <th class="text-end">Actions</th>
                    </tr>
                </thead>
                <tbody>
                <?php foreach ($coreRows as $row):
                    $fileExists = file_exists($pagesDir . $row['slug'] . '.php');
                    $isSpaCore  = isset($__coreSpaSlugs[$row['slug']]);
                ?>
                <tr>
                    <td style="color:var(--ac-color-text-muted);font-size:.85rem"><?= $row['id'] ?></td>
                    <td>
                        <code><?= h($row['slug']) ?></code>
                        <?php if ($isSpaCore): ?>
                        <span class="ac-badge ac-badge--blue ms-1">SPA</span>
                        <?php endif; ?>
                    </td>
                    <td><?= h($row['title_en']) ?: '<span class="text-muted">—</span>' ?></td>
                    <td><?= h($row['title_fr']) ?: '<span class="text-muted">—</span>' ?></td>
                    <td style="font-size:.8rem;color:var(--ac-color-text-muted)">
                        <?php if ($isSpaCore): ?>
                            <?= ac_icon('circle-check', 'text-success me-1') ?>
                            SPA-managed (/pages/<?= h($row['slug']) ?>)
                        <?php elseif ($fileExists): ?>
                            <?= ac_icon('circle-check', 'text-success me-1') ?>
                            pages/<?= h($row['slug']) ?>.php
                        <?php else: ?>
                            <?= ac_icon('circle-x', 'text-danger me-1') ?>
                            pages/<?= h($row['slug']) ?>.php
                        <?php endif; ?>
                    </td>
                    <td>
                        <?php if ($row['is_visible']): ?>
                            <span class="badge bg-success">Visible</span>
                        <?php else: ?>
                            <span class="badge bg-secondary">Hidden</span>
                        <?php endif; ?>
                    </td>
                    <td class="text-end" style="white-space:nowrap">
                        <?php if (adminCanPublish() && !$isSpaCore): ?>
                        <form method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="id" value="<?= $row['id'] ?>">
                            <button type="submit" name="toggle_visible"
                                    class="btn btn-sm <?= $row['is_visible'] ? 'btn-outline-secondary' : 'btn-outline-warning' ?>"
                                    title="<?= $row['is_visible'] ? 'Hide' : 'Show' ?>"
                                    aria-label="<?= h(($row['is_visible'] ? 'Hide ' : 'Show ') . $row['slug']) ?>">
                                <i class="fa-solid <?= $row['is_visible'] ? 'fa-eye' : 'fa-eye-slash' ?>"></i>
                            </button>
                        </form>
                        <?php endif; ?>
                        <?php if ($isSpaCore || ($fileExists && !empty($__corePages[$row['slug']]['public']))): ?>
                        <a href="<?= BASE_URL ?>/pages/<?= h($row['slug']) ?>" target="_blank"
                           class="btn btn-sm btn-outline-secondary" title="View page"
                           aria-label="View <?= h($row['slug']) ?>">
                            <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        </a>
                        <?php endif; ?>
                        <?php if ($isSpaCore || ($row['type'] ?? 'code') === 'content' || adminCanUsePhpEditor()): ?>
                        <a href="<?= BASE_URL ?>/admin/page-edit?id=<?= $row['id'] ?>"
                           class="btn btn-sm btn-outline-primary" title="Edit"
                           aria-label="Edit <?= h($row['slug']) ?>">
                            <i class="fa-solid fa-pen"></i>
                        </a>
                        <?php endif; ?>
                    </td>
                </tr>
                <?php endforeach; ?>
                </tbody>
            </table>
        </div>
    </div>
</div>
<?php endif; ?>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
