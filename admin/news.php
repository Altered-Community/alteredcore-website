<?php
$adminPageTitle = 'News';
$adminSection   = 'news';
require_once __DIR__ . '/includes/header.php';

$db = getDB();

// ─── Toggle pin (POST + CSRF + RBAC, ADM-012) ────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST' && acScalarStr($_POST['action'] ?? '') === 'toggle_pin') {
    if (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        flash('Invalid form token.', 'error');
    } elseif (!adminCanEdit()) {
        flash('You do not have permission to edit news.', 'error');
    } else {
        $pinId = is_scalar($_POST['id'] ?? null) ? (int)$_POST['id'] : 0;
        if ($pinId > 0) {
            $db->prepare(q("UPDATE {news} SET is_pinned = 1 - is_pinned WHERE id = :id"))
               ->execute([':id' => $pinId]);
        }
    }
    $qs = array_filter([
        'q'    => is_string($_POST['q'] ?? null) ? $_POST['q'] : '',
        'date' => is_string($_POST['date'] ?? null) ? $_POST['date'] : '',
        'page' => is_scalar($_POST['page'] ?? null) && (int)$_POST['page'] > 1 ? (int)$_POST['page'] : '',
    ], static fn($v) => $v !== '');
    redirect(BASE_URL . '/admin/news' . ($qs ? '?' . http_build_query($qs) : ''));
}

// search & pagination
$perPage = 20;
$page    = max(1, is_scalar($_GET['page'] ?? null) ? (int)$_GET['page'] : 1);
$search  = trim(acScalarStr($_GET['q']    ?? ''));
$dateQ   = trim(acScalarStr($_GET['date'] ?? ''));

$where  = [];
$params = [];

if ($search !== '') {
    $where[]       = "(n.title_en LIKE :q1 OR n.title_fr LIKE :q2)";
    $params[':q1'] = '%' . $search . '%';
    $params[':q2'] = '%' . $search . '%';
}
if ($dateQ !== '') {
    $where[]            = "(n.published_at LIKE :date1 OR n.created_at LIKE :date2)";
    $params[':date1']   = '%' . $dateQ . '%';
    $params[':date2']   = '%' . $dateQ . '%';
}

$whereSql = $where ? 'WHERE ' . implode(' AND ', $where) : '';

$countStmt = $db->prepare(q("SELECT COUNT(*) FROM {news} n $whereSql"));
$countStmt->execute($params);
$total  = (int)$countStmt->fetchColumn();
$pages  = max(1, (int)ceil($total / $perPage));
$page   = min($page, $pages);
$offset = ($page - 1) * $perPage;

$stmt = $db->prepare(q(
    "SELECT n.id, n.title_en, n.title_fr, n.is_published, n.is_pinned, n.published_at, n.created_at,
            c.name_en AS cat_en
     FROM {news} n
     LEFT JOIN {news_categories} c ON n.category_id = c.id
     $whereSql
     ORDER BY n.is_pinned DESC, COALESCE(n.published_at, n.created_at) DESC
     LIMIT :limit OFFSET :offset"
));
foreach ($params as $k => $v) $stmt->bindValue($k, $v);
$stmt->bindValue(':limit',  $perPage, PDO::PARAM_INT);
$stmt->bindValue(':offset', $offset,  PDO::PARAM_INT);
$stmt->execute();
$rows = $stmt->fetchAll();

// Build pagination URL helper
function newsPageUrl(int $p): string {
    $q = array_filter([
        'q'    => is_string($_GET['q'] ?? null) ? $_GET['q'] : '',
        'date' => is_string($_GET['date'] ?? null) ? $_GET['date'] : '',
    ]);
    $q['page'] = $p;
    return '?' . http_build_query($q);
}
?>

<div class="admin-header-bar">
    <h1><i class="fa-solid fa-newspaper me-2"></i>News</h1>
    <?php if (adminCanCreate()): ?>
    <a href="<?= BASE_URL ?>/admin/news-edit" class="btn btn-sm btn-primary-altered">
        <i class="fa-solid fa-plus me-1"></i> Add news
    </a>
    <?php endif; ?>
</div>

<!-- Search bar -->
<form method="get" class="d-flex gap-2 mb-3 flex-wrap">
    <input type="text" name="q" class="form-control" style="max-width:280px"
           placeholder="Title EN or FR…" value="<?= h($search) ?>">
    <input type="text" name="date" class="form-control" style="max-width:160px"
           placeholder="Date (e.g. 2025-12)" value="<?= h($dateQ) ?>">
    <button type="submit" class="btn btn-sm btn-outline-secondary">
        <i class="fa-solid fa-magnifying-glass me-1"></i> Search
    </button>
    <?php if ($search !== '' || $dateQ !== ''): ?>
        <a href="<?= BASE_URL ?>/admin/news" class="btn btn-sm btn-outline-secondary">✕ Reset</a>
    <?php endif; ?>
</form>

<div class="card-altered">
    <div class="table-responsive">
        <table class="table table-hover table-altered mb-0">
            <thead>
                <tr>
                    <th>#</th>
                    <th>Title (EN)</th>
                    <th>Title (FR)</th>
                    <th>Category</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th class="text-end">Actions</th>
                </tr>
            </thead>
            <tbody>
            <?php if (empty($rows)): ?>
                <tr><td colspan="7" class="text-center text-muted py-4">No news found.</td></tr>
            <?php else: ?>
                <?php foreach ($rows as $row):
                    $date = $row['published_at'] ?? $row['created_at'];
                ?>
                <tr>
                    <td style="width:50px;color:var(--ac-color-text-muted);font-size:.85rem"><?= $row['id'] ?></td>
                    <td>
                        <?php if ($row['is_pinned']): ?>
                            <i class="fa-solid fa-thumbtack me-1" style="color:var(--ac-color-primary);font-size:.8rem" title="Pinned"></i>
                        <?php endif; ?>
                        <?= h($row['title_en']) ?>
                    </td>
                    <td><?= h($row['title_fr']) ?></td>
                    <td><?= h($row['cat_en'] ?? '—') ?></td>
                    <td>
                        <?php if ($row['is_published']): ?>
                            <span class="badge bg-success">Published</span>
                        <?php else: ?>
                            <span class="badge bg-secondary">Draft</span>
                        <?php endif; ?>
                    </td>
                    <td style="white-space:nowrap;font-size:.85rem"><?= date('d/m/Y', strtotime($date)) ?></td>
                    <td class="text-end" style="white-space:nowrap">
                        <a href="<?= BASE_URL ?>/pages/news-detail?id=<?= $row['id'] ?>&preview=1"
                           target="_blank" class="btn btn-sm btn-outline-secondary me-1" title="Preview">
                            <i class="fa-solid fa-eye"></i>
                        </a>
                        <a href="<?= BASE_URL ?>/admin/news-newsletter?id=<?= $row['id'] ?>"
                           class="btn btn-sm btn-outline-secondary me-1" title="Newsletter e-mail" aria-label="Newsletter e-mail">
                            <?= ac_icon('mail') ?>
                        </a>
                        <?php if (adminCanEdit()): ?>
                        <form method="post" class="d-inline">
                            <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
                            <input type="hidden" name="action" value="toggle_pin">
                            <input type="hidden" name="id" value="<?= (int)$row['id'] ?>">
                            <?php if ($search !== ''): ?><input type="hidden" name="q" value="<?= h($search) ?>"><?php endif; ?>
                            <?php if ($dateQ !== ''): ?><input type="hidden" name="date" value="<?= h($dateQ) ?>"><?php endif; ?>
                            <?php if ($page > 1): ?><input type="hidden" name="page" value="<?= $page ?>"><?php endif; ?>
                            <button type="submit"
                                    class="btn btn-sm <?= $row['is_pinned'] ? 'btn-warning' : 'btn-outline-secondary' ?> me-1"
                                    title="<?= $row['is_pinned'] ? 'Unpin' : 'Pin' ?>"
                                    aria-label="<?= $row['is_pinned'] ? 'Unpin' : 'Pin' ?>">
                                <i class="fa-solid fa-thumbtack"></i>
                            </button>
                        </form>
                        <a href="<?= BASE_URL ?>/admin/news-edit?id=<?= (int)$row['id'] ?>"
                           class="btn btn-sm btn-outline-primary me-1" title="Edit">
                            <i class="fa-solid fa-pen"></i>
                        </a>
                        <?php endif; ?>
                        <?php if (adminCanDelete()): ?>
                        <a href="<?= BASE_URL ?>/admin/news-delete?id=<?= $row['id'] ?>"
                           class="btn btn-sm btn-outline-danger" title="Delete"
                           onclick="return confirm('Delete this news?')">
                            <i class="fa-solid fa-trash"></i>
                        </a>
                        <?php endif; ?>
                    </td>
                </tr>
                <?php endforeach; ?>
            <?php endif; ?>
            </tbody>
        </table>
    </div>
</div>

<!-- Pagination -->
<?php if ($pages > 1): ?>
<nav class="mt-3 d-flex align-items-center gap-2 flex-wrap">
    <span class="text-muted small"><?= $total ?> result<?= $total > 1 ? 's' : '' ?> — page <?= $page ?>/<?= $pages ?></span>
    <ul class="pagination pagination-sm mb-0 ms-2">
        <li class="page-item <?= $page <= 1 ? 'disabled' : '' ?>">
            <a class="page-link" href="<?= h(newsPageUrl($page - 1)) ?>">‹</a>
        </li>
        <?php for ($p = max(1, $page - 3); $p <= min($pages, $page + 3); $p++): ?>
        <li class="page-item <?= $p === $page ? 'active' : '' ?>">
            <a class="page-link" href="<?= h(newsPageUrl($p)) ?>"><?= $p ?></a>
        </li>
        <?php endfor; ?>
        <li class="page-item <?= $page >= $pages ? 'disabled' : '' ?>">
            <a class="page-link" href="<?= h(newsPageUrl($page + 1)) ?>">›</a>
        </li>
    </ul>
</nav>
<?php endif; ?>

<?php require_once __DIR__ . '/includes/footer.php'; ?>
