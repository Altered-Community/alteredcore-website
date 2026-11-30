<?php
$adminPageTitle = 'Features';
$adminSection   = 'features';
require_once __DIR__ . '/includes/header.php';
require_once dirname(__DIR__) . '/includes/spa-shell.php';

$uiLang    = getUiLang();
$features  = featureDefinitions();
$apiRoutes = featureApiRoutes();

// POST handler: activate / deactivate a feature module
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!csrfValid($_POST['csrf_token'] ?? '')) {
        flash('Invalid token.', 'error');
        redirect(BASE_URL . '/admin/features');
    }
    if (!adminCanEdit()) {
        flash('You do not have permission to change feature status.', 'error');
        redirect(BASE_URL . '/admin/features');
    }

    $action    = (string)($_POST['action'] ?? '');
    $featureId = preg_replace('/[^a-z0-9_-]/', '', (string)($_POST['feature_id'] ?? ''));

    if ($featureId === '' || !isset($features[$featureId])) {
        flash('Unknown feature.', 'error');
        redirect(BASE_URL . '/admin/features');
    }

    $fname = $features[$featureId]['name'] ?? $featureId;
    if ($action === 'activate') {
        featureSetActive($featureId, true);
        flash('Feature "' . $fname . '" activated.');
    } elseif ($action === 'deactivate') {
        featureSetActive($featureId, false);
        flash('Feature "' . $fname . '" deactivated.');
    } else {
        flash('Invalid action.', 'error');
    }

    $qs = !empty($_GET) ? '?' . http_build_query($_GET) : '';
    redirect(BASE_URL . '/admin/features' . $qs);
}

// Compute live operational metadata for each feature
$disabledIds   = featureDisabledIds();
$disabledSet   = array_flip($disabledIds);
$hiddenSlugSet = array_flip(spaHiddenFeatureSlugsFromSettings());

$adminSectionsByFeature = [];
foreach (featureAdminSections(false) as $sec) {
    $adminSectionsByFeature[$sec['feature_id']][] = $sec;
}

$totalCount  = count($features);
$activeCount = $totalCount - count($disabledIds);

// Filters
$search = trim((string)($_GET['q'] ?? ''));
$status = (string)($_GET['status'] ?? '');

$rows = [];
foreach ($features as $id => $def) {
    $isActive = !isset($disabledSet[$id]);
    if ($status === 'active' && !$isActive) {
        continue;
    }
    if ($status === 'inactive' && $isActive) {
        continue;
    }
    $desc = $uiLang === 'fr'
        ? (string)($def['description_fr'] ?? $def['description_en'] ?? '')
        : (string)($def['description_en'] ?? $def['description_fr'] ?? '');
    if ($search !== '') {
        $needle = strtolower($search);
        $hay    = strtolower($id . ' ' . ($def['name'] ?? '') . ' ' . $desc);
        foreach ($def['pages'] ?? [] as $pg) {
            $hay .= ' ' . strtolower((string)($pg['slug'] ?? ''));
        }
        if (strpos($hay, $needle) === false) {
            continue;
        }
    }
    $rows[$id] = [
        'id'             => $id,
        'def'            => $def,
        'desc'           => $desc,
        'active'         => $isActive,
        'core'           => !empty($def['core']),
        'pages'          => $def['pages'] ?? [],
        'api_count'      => count($apiRoutes[$id] ?? []),
        'admin_sections' => array_values(array_filter(
            $adminSectionsByFeature[$id] ?? [],
            static fn (array $s): bool => empty($s['hide_in_nav'])
        )),
        'services'       => featureServiceStatuses($id),
    ];
}
?>

<div class="admin-header-bar">
    <h1>
        <?= ac_icon('blocks', 'me-2') ?>Features
        <span class="ac-badge ms-1"><?= $activeCount ?> / <?= $totalCount ?> active</span>
    </h1>
    <?php if (adminHasSection('pages')): ?>
    <a href="<?= BASE_URL ?>/admin/pages" class="btn btn-outline-secondary btn-sm">
        <?= ac_icon('file-code', 'me-1') ?> Per-page visibility
    </a>
    <?php endif; ?>
</div>

<p class="text-muted small mb-3">
    Activate or deactivate built-in feature modules site-wide. Deactivating a feature disables all of its public pages,
    API endpoints, global overlays/hooks, and hides its shortcuts from the admin sidebar while keeping all data and
    group permissions intact. To hide a single page from public visitors while keeping a feature active (previewable by admins),
    use <a href="<?= BASE_URL ?>/admin/pages">Pages</a>.
</p>

<!-- Filters -->
<form method="get" class="d-flex gap-2 mb-3 flex-wrap align-items-center">
    <input type="text" name="q" class="form-control" style="max-width:260px"
           placeholder="Feature, description, slug…" value="<?= h($search) ?>">
    <select name="status" class="form-select" style="max-width:160px">
        <option value="">All statuses</option>
        <option value="active"   <?= $status === 'active'   ? 'selected' : '' ?>>Active</option>
        <option value="inactive" <?= $status === 'inactive' ? 'selected' : '' ?>>Inactive</option>
    </select>
    <button type="submit" class="btn btn-sm btn-outline-secondary">
        <?= ac_icon('search', 'me-1') ?> Filter
    </button>
    <?php if ($search !== '' || $status !== ''): ?>
        <a href="<?= BASE_URL ?>/admin/features" class="btn btn-sm btn-outline-secondary">✕ Reset</a>
    <?php endif; ?>
</form>

<div class="card-altered p-0" style="overflow:hidden">
    <div class="table-responsive">
        <table class="table table-hover table-sm mb-0 align-middle">
            <thead>
                <tr>
                    <th style="width:40px"></th>
                    <th>Feature</th>
                    <th>Pages &amp; API</th>
                    <th>Services</th>
                    <th>Admin</th>
                    <th>Status</th>
                    <th class="text-end">Action</th>
                </tr>
            </thead>
            <tbody>
            <?php if (empty($rows)): ?>
                <tr><td colspan="7" class="text-center text-muted py-4">No features match your filter.</td></tr>
            <?php else: ?>
                <?php foreach ($rows as $row):
                    $id       = $row['id'];
                    $def      = $row['def'];
                    $isActive = $row['active'];
                ?>
                <tr <?= !$isActive ? 'style="opacity:.75"' : '' ?>>
                    <td class="text-center">
                        <?= ac_icon((string)($def['icon'] ?? 'blocks'), 'text-muted') ?>
                    </td>
                    <td>
                        <div class="d-flex align-items-center gap-2 flex-wrap">
                            <span class="fw-semibold"><?= h($def['name']) ?></span>
                            <code class="small"><?= h($id) ?></code>
                            <?php if ($row['core']): ?>
                                <span class="ac-badge ac-badge--blue">Core</span>
                            <?php endif; ?>
                        </div>
                        <?php if ($row['desc'] !== ''): ?>
                            <div class="text-muted small mt-1"><?= h($row['desc']) ?></div>
                        <?php endif; ?>
                    </td>
                    <td>
                        <div class="d-flex flex-wrap gap-1 align-items-center">
                            <?php if (!empty($row['pages'])): ?>
                                <?php foreach ($row['pages'] as $pg):
                                    $slug     = (string)$pg['slug'];
                                    $isHidden = isset($hiddenSlugSet[$slug]);
                                ?>
                                    <?php if ($isActive): ?>
                                    <a href="<?= BASE_URL ?>/pages/<?= h($slug) ?>" target="_blank"
                                       class="badge text-decoration-none <?= $isHidden ? 'bg-secondary' : 'bg-light text-dark border' ?>"
                                       title="<?= h($slug . ($isHidden ? ' (hidden in Pages)' : '')) ?>">
                                        /<?= h($slug) ?><?= $isHidden ? ' · hidden' : '' ?>
                                    </a>
                                    <?php else: ?>
                                    <span class="badge bg-secondary" title="Disabled with feature">
                                        /<?= h($slug) ?>
                                    </span>
                                    <?php endif; ?>
                                <?php endforeach; ?>
                            <?php else: ?>
                                <span class="badge bg-light text-dark border">Global overlay</span>
                            <?php endif; ?>
                            <?php if ($row['api_count'] > 0): ?>
                                <span class="text-muted small ms-1"><?= $row['api_count'] ?> API<?= $row['api_count'] > 1 ? 's' : '' ?></span>
                            <?php endif; ?>
                        </div>
                    </td>
                    <td>
                        <?php if (empty($row['services'])): ?>
                            <span class="text-muted small">—</span>
                        <?php else: ?>
                            <div class="d-flex flex-column gap-1">
                            <?php foreach ($row['services'] as $svc): ?>
                                <span class="small d-inline-flex align-items-center gap-1 <?= $svc['ok'] ? 'text-success' : ($svc['optional'] ? 'text-muted' : 'text-warning') ?>">
                                    <?= ac_icon($svc['ok'] ? 'circle-check' : 'triangle-alert') ?>
                                    <?= h($svc['label']) ?>
                                </span>
                            <?php endforeach; ?>
                            </div>
                        <?php endif; ?>
                    </td>
                    <td>
                        <?php
                        $visibleAdminLinks = array_values(array_filter(
                            $row['admin_sections'],
                            static fn (array $s): bool => adminHasSection($s['section'])
                        ));
                        ?>
                        <?php if (empty($visibleAdminLinks)): ?>
                            <span class="text-muted small">—</span>
                        <?php else: ?>
                            <div class="d-flex flex-wrap gap-1">
                            <?php foreach ($visibleAdminLinks as $sec): ?>
                                <a href="<?= BASE_URL ?>/admin/feature?section=<?= urlencode($sec['section']) ?>"
                                   class="btn btn-sm btn-outline-secondary">
                                    <?= ac_icon((string)($sec['icon'] ?? 'settings'), 'me-1') ?>
                                    <?= h($sec['label_en'] ?? $sec['section']) ?>
                                </a>
                            <?php endforeach; ?>
                            </div>
                        <?php endif; ?>
                    </td>
                    <td>
                        <?php if ($isActive): ?>
                            <span class="badge bg-success">Active</span>
                        <?php else: ?>
                            <span class="badge bg-secondary">Inactive</span>
                        <?php endif; ?>
                    </td>
                    <td class="text-end" style="white-space:nowrap">
                        <?php if (adminCanEdit()): ?>
                        <form method="post" class="d-inline"<?php if ($isActive && $row['core']): ?>
                              onsubmit="return confirm('Deactivate core feature &quot;<?= h(addslashes($def['name'])) ?>&quot;?\nThis will disable its public routes and API endpoints across the site.')"<?php endif; ?>>
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="feature_id" value="<?= h($id) ?>">
                            <?php if ($isActive): ?>
                                <input type="hidden" name="action" value="deactivate">
                                <button type="submit" class="btn btn-sm btn-outline-secondary">Deactivate</button>
                            <?php else: ?>
                                <input type="hidden" name="action" value="activate">
                                <button type="submit" class="btn btn-sm btn-primary-altered">Activate</button>
                            <?php endif; ?>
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

<?php require_once __DIR__ . '/includes/footer.php'; ?>
