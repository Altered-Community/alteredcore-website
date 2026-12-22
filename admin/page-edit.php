<?php
$adminPageTitle = 'New Page';
$adminSection   = 'pages';
require_once __DIR__ . '/includes/header.php';
require_once __DIR__ . '/includes/content-sanitize.php';
require_once dirname(__DIR__) . '/includes/core-pages.php';

$db            = getDB();
$id            = isset($_GET['id']) ? (int)$_GET['id'] : 0;
$canCodeEditor = adminCanUsePhpEditor();

if ($id === 0 && !adminCanCreate()) {
    flash('You do not have permission to create content.', 'error');
    redirect(BASE_URL . '/admin/pages');
}
if ($id > 0 && !adminCanEdit()) {
    flash('You do not have permission to edit content.', 'error');
    redirect(BASE_URL . '/admin/pages');
}

$pagesDir = dirname(__DIR__) . '/pages/';
$realDir  = realpath($pagesDir);

$reqType = is_string($_GET['type'] ?? null) ? $_GET['type'] : '';
if ($id === 0 && $reqType === 'code' && !$canCodeEditor) {
    flash('Creating PHP code pages requires Super Admin access with ALLOW_ADMIN_PHP_EDITOR enabled.', 'error');
    redirect(BASE_URL . '/admin/pages');
}
$defaultType = in_array($reqType, ['code', 'content'], true)
    ? $reqType
    : 'content';
if ($defaultType === 'code' && !$canCodeEditor) {
    $defaultType = 'content';
}

$page = [
    'id'         => 0,
    'type'       => $defaultType,
    'slug'       => '',
    'title_en'   => '',
    'title_fr'   => '',
    'file_path'  => '',
    'content_en' => '',
    'content_fr' => '',
    'is_visible'    => 1,
    'allow_scripts' => 0,
    'sort_order'    => 0,
];
if (!$id) {
    $page['sort_order'] = (int)$db->query(q("SELECT COALESCE(MAX(sort_order), 0) + 1 FROM {pages}"))->fetchColumn();
}
$_tplCodePath = dirname(__DIR__) . '/pages/template_code.php';
$fileContent  = is_file($_tplCodePath)
    ? (string)file_get_contents($_tplCodePath)
    : "<?php\nrequire_once dirname(__DIR__) . '/config.php';\nrequire_once dirname(__DIR__) . '/includes/functions.php';\n";
$fileExists   = false;
$errors       = [];

if ($id) {
    $stmt = $db->prepare(q("SELECT * FROM {pages} WHERE id = :id"));
    $stmt->execute([':id' => $id]);
    $row = $stmt->fetch();
    if ($row) {
        $page           = $row;
        $adminPageTitle = 'Edit: ' . $page['slug'];
        $absPath        = $realDir ? realpath($pagesDir . $page['slug'] . '.php') : false;
        $fileExists     = $absPath && strpos($absPath, $realDir . DIRECTORY_SEPARATOR) === 0 && file_exists($absPath);
        if ($fileExists && $page['type'] === 'code') {
            $fileContent = file_get_contents($absPath);
        }
        if ((empty($_SESSION['admin_logged_in']) || saIsPreviewingGroup()) && isset($__corePages[$page['slug']])) {
            flash('This page is protected and cannot be edited.', 'error');
            redirect(BASE_URL . '/admin/pages');
        }
    } else {
        flash('Page not found.', 'error');
        redirect(BASE_URL . '/admin/pages');
    }
}

$type             = $page['type'];
$origType         = $page['type'];
$origSlug         = $page['slug'];
$__coreSpaSlugs   = spaCoreSpaSlugSet();
$isEditingCoreSpa = $page['id'] > 0 && isset($__coreSpaSlugs[$origSlug]);

if ($page['id'] > 0 && $origType === 'code' && !$isEditingCoreSpa && !$canCodeEditor) {
    flash('Editing PHP code pages requires Super Admin access with ALLOW_ADMIN_PHP_EDITOR enabled.', 'error');
    redirect(BASE_URL . '/admin/pages');
}

// Pages with raw HTML (styles, scripts, forms…) are edited as source by those allowed to: TinyMCE would drop that
// markup as soon as it opens. Others can change everything but the content, which is kept as it is.
$storedEn   = (string)($page['content_en'] ?? '');
$storedFr   = (string)($page['content_fr'] ?? '');
$hasRawHtml = $page['id'] > 0 && $origType === 'content'
    && (!empty($page['allow_scripts']) || rawHtmlMarkup($storedEn . $storedFr) !== []);
$contentLocked = $hasRawHtml && !$canCodeEditor;
$lostMarkup    = [];

// save
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (($page['id'] === 0 && !adminCanCreate()) || ($page['id'] > 0 && !adminCanEdit())) {
        $errors[] = 'You do not have permission to save this page.';
    } elseif (!csrfValid(is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '')) {
        $errors[] = 'Invalid form token. Please try again.';
    } else {
        $rawType   = is_string($_POST['type'] ?? null) ? $_POST['type'] : '';
        $type      = $isEditingCoreSpa
            ? $origType
            : (in_array($rawType, ['code', 'content'], true) ? $rawType : 'content');
        $slug      = $isEditingCoreSpa ? $origSlug : strtolower(trim(acScalarStr($_POST['slug'] ?? '')));
        $titleEn   = trim(acScalarStr($_POST['title_en'] ?? ''));
        $titleFr   = trim(acScalarStr($_POST['title_fr'] ?? ''));
        $isVisible    = adminCanPublish() ? (isset($_POST['is_visible']) ? 1 : 0) : 0;
        $allowScripts = ($type === 'content' && $slug !== 'privacy' && $canCodeEditor && isset($_POST['allow_scripts'])) ? 1 : 0;
        $rawSort      = $_POST['sort_order'] ?? 0;
        $sortOrder = max(-32768, min(32767, is_scalar($rawSort) ? (int)$rawSort : 0));
        $code      = acScalarStr($_POST['code'] ?? '');
        $contentEn = acScalarStr($_POST['content_en'] ?? '');
        $contentFr = acScalarStr($_POST['content_fr'] ?? '');
        if ($contentLocked) {
            $contentEn    = $storedEn;
            $contentFr    = $storedFr;
            $allowScripts = $slug !== 'privacy' ? (int)($page['allow_scripts'] ?? 0) : 0;
        }

        // Strictly restrict creating, editing, or converting PHP code pages (ADM-001).
        if (!$isEditingCoreSpa && ($type === 'code' || $origType === 'code') && !$canCodeEditor) {
            $errors[] = 'Creating, editing, or converting PHP code pages requires Super Admin access with ALLOW_ADMIN_PHP_EDITOR enabled.';
            $type     = $origType === 'content' ? 'content' : 'content';
        }

        $slugError = spaValidateCustomPageSlug($slug, (int)$page['id'], $origSlug);
        if ($slugError !== null) {
            $errors[] = $slugError;
        }
        if ($titleEn === '') {
            $errors[] = 'English title is required.';
        }

        if (!$errors) {
            $check = $db->prepare(q("SELECT id FROM {pages} WHERE slug = :slug AND id != :id"));
            $check->execute([':slug' => $slug, ':id' => $page['id']]);
            if ($check->fetch()) {
                $errors[] = 'A page with this slug already exists.';
            }
        }

        // Pre-validate filesystem target BEFORE DB write and BEFORE writing PHP to disk.
        $absTarget    = null;
        $prevFileData = null;
        $hadTarget    = false;
        if (!$errors && $type === 'code' && !$isEditingCoreSpa) {
            if (!$realDir || !is_dir($realDir)) {
                $errors[] = 'Pages directory is unavailable.';
            } else {
                $absTarget = $realDir . DIRECTORY_SEPARATOR . $slug . '.php';
                if (basename($absTarget) !== $slug . '.php' || strpos($absTarget, $realDir . DIRECTORY_SEPARATOR) !== 0) {
                    $errors[] = 'Invalid slug — path traversal detected.';
                } elseif (file_exists($absTarget) && !($page['id'] > 0 && $slug === $origSlug)) {
                    $errors[] = 'File pages/' . $slug . '.php already exists on disk. Choose a different slug.';
                } elseif (file_exists($absTarget) && !is_writable($absTarget)) {
                    $errors[] = 'File pages/' . $slug . '.php is not writable.';
                } elseif (!file_exists($absTarget) && !is_writable($realDir)) {
                    $errors[] = 'Pages directory is not writable.';
                }
            }
        }

        if (!$errors) {
            // Sanitize rich HTML content before storing (ADM-006). With "Allow raw HTML" the content is stored as typed:
            // only a Super Admin who may also write PHP pages gets here, and their scripts are run anyway.
            if ($type === 'content' && !$contentLocked) {
                $allowScript = ($slug !== 'privacy' && $allowScripts === 1);
                if (!$allowScript) {
                    $cleanEn = sanitizeHtmlContent($contentEn, false);
                    $cleanFr = sanitizeHtmlContent($contentFr, false);
                    $lostMarkup = array_values(array_unique(array_merge(
                        rawHtmlLost($contentEn, $cleanEn),
                        rawHtmlLost($contentFr, $cleanFr)
                    )));
                    if ($lostMarkup !== [] && !isset($_POST['confirm_strip'])) {
                        $errors[] = 'Nothing was saved: this content uses ' . implode(', ', $lostMarkup)
                            . ', which would be removed. Turn on "Allow raw HTML" to keep it, or confirm the removal below.';
                    } else {
                        $contentEn = $cleanEn;
                        $contentFr = $cleanFr;
                    }
                }
            }
        }

        if (!$errors) {
            $newFilePath = ($type === 'code' && !$isEditingCoreSpa) ? ('pages/' . $slug . '.php') : '';
            $fileWritten = false;
            $savedId     = (int)$page['id'];

            try {
                $db->beginTransaction();
                if ($savedId > 0) {
                    $db->prepare(q(
                        "UPDATE {pages} SET slug = :slug, type = :type, title_en = :ten, title_fr = :tfr,
                         file_path = :fp, content_en = :cen, content_fr = :cfr,
                         is_visible = :vis, allow_scripts = :asc, sort_order = :so, updated_at = NOW()
                         WHERE id = :id"
                    ))->execute([
                        ':slug' => $slug, ':type' => $type, ':ten' => $titleEn, ':tfr' => $titleFr,
                        ':fp'   => $newFilePath, ':cen' => $contentEn, ':cfr' => $contentFr,
                        ':vis'  => $isVisible, ':asc' => $allowScripts, ':so' => $sortOrder, ':id' => $savedId,
                    ]);
                } else {
                    $db->prepare(q(
                        "INSERT INTO {pages} (slug, type, title_en, title_fr, file_path, content_en, content_fr, is_visible, allow_scripts, sort_order)
                         VALUES (:slug, :type, :ten, :tfr, :fp, :cen, :cfr, :vis, :asc, :so)"
                    ))->execute([
                        ':slug' => $slug, ':type' => $type, ':ten' => $titleEn, ':tfr' => $titleFr,
                        ':fp'   => $newFilePath, ':cen' => $contentEn, ':cfr' => $contentFr,
                        ':vis'  => $isVisible, ':asc' => $allowScripts, ':so' => $sortOrder,
                    ]);
                    $savedId = (int)$db->lastInsertId();
                }

                // Write PHP file ONLY after DB validation and INSERT/UPDATE succeed.
                if ($type === 'code' && !$isEditingCoreSpa && $absTarget !== null) {
                    $hadTarget = is_file($absTarget);
                    if ($hadTarget) {
                        $prevFileData = file_get_contents($absTarget);
                    }
                    if (file_put_contents($absTarget, $code, LOCK_EX) === false) {
                        throw new RuntimeException('Could not write to pages/' . $slug . '.php — check server write permissions.');
                    }
                    $fileWritten = true;
                }

                $db->commit();
                $page['id'] = $savedId;

                // Remove stale physical PHP file when a custom code page is converted to content or renamed.
                if ($origType === 'code' && ($type === 'content' || $slug !== $origSlug) && !isset($__corePages[$origSlug]) && $realDir) {
                    $oldAbs = realpath($pagesDir . $origSlug . '.php');
                    if ($oldAbs && strpos($oldAbs, $realDir . DIRECTORY_SEPARATOR) === 0 && is_file($oldAbs)) {
                        @unlink($oldAbs);
                    }
                }

                flash('Page saved.');
                redirect(BASE_URL . '/admin/page-edit?id=' . $page['id']);
            } catch (Throwable $e) {
                if ($db->inTransaction()) {
                    $db->rollBack();
                }
                if ($fileWritten && $absTarget !== null) {
                    if ($hadTarget && is_string($prevFileData)) {
                        @file_put_contents($absTarget, $prevFileData, LOCK_EX);
                    } elseif (!$hadTarget) {
                        @unlink($absTarget);
                    }
                }
                $errors[] = $e instanceof RuntimeException
                    ? $e->getMessage()
                    : 'Could not save page — database error.';
            }
        }

        // Re-populate on error
        $page['slug']       = $slug;
        $page['type']       = $type;
        $page['title_en']   = $titleEn;
        $page['title_fr']   = $titleFr;
        $page['is_visible']    = $isVisible;
        $page['allow_scripts'] = $canCodeEditor ? $allowScripts : (int)($page['allow_scripts'] ?? 0);
        $hasRawHtml = $hasRawHtml || $lostMarkup !== [];
        $page['sort_order']    = $sortOrder;
        $page['content_en'] = $contentEn;
        $page['content_fr'] = $contentFr;
        $fileContent        = $code;
    }
}
?>

<div class="admin-header-bar">
    <h1>
        <i class="fa-solid <?= $type === 'content' ? 'fa-file-lines' : 'fa-file-code' ?> me-2"></i>
        <?php if ($page['id']): ?>
            Edit: <code><?= h($page['slug']) ?></code>
            <span class="ac-badge <?= $type === 'content' ? 'ac-badge--blue' : 'ac-badge--violet' ?> ms-2">
                <?= $type === 'content' ? 'Content' : 'Code' ?>
            </span>
        <?php else: ?>
            New <?= $type === 'content' ? 'content' : 'code' ?> page
        <?php endif; ?>
    </h1>
    <div class="d-flex gap-2">
        <?php if ($page['id'] && ($type === 'content' || $fileExists || $isEditingCoreSpa)): ?>
        <a href="<?= BASE_URL ?>/pages/<?= h($page['slug']) ?>" target="_blank"
           class="btn btn-sm btn-outline-secondary">
            <i class="fa-solid fa-arrow-up-right-from-square me-1"></i> View
        </a>
        <?php endif; ?>
        <a href="<?= BASE_URL ?>/admin/pages" class="btn btn-sm btn-outline-secondary">
            <i class="fa-solid fa-arrow-left me-1"></i> Back
        </a>
    </div>
</div>

<?php if ($errors): ?>
<div class="alert alert-danger">
    <ul class="mb-0"><?php foreach ($errors as $e): ?><li><?= h($e) ?></li><?php endforeach; ?></ul>
</div>
<?php endif; ?>

<?php if ($isEditingCoreSpa): ?>
<div class="alert alert-info">
    <?= ac_icon('info', 'me-1') ?>
    This core route is served by the Angular SPA (<code>/pages/<?= h($page['slug']) ?></code>).
    Saving updates metadata only and does not write a PHP file to disk.
</div>
<?php elseif ($page['id'] && $type === 'code' && !$fileExists): ?>
<div class="alert alert-warning">
    <i class="fa-solid fa-triangle-exclamation me-1"></i>
    File <code>pages/<?= h($page['slug']) ?>.php</code> does not exist on disk yet.
    Saving will create it.
</div>
<?php endif; ?>

<form method="post" novalidate>
    <input type="hidden" name="csrf_token" value="<?= h(csrfToken()) ?>">
    <input type="hidden" name="type" value="<?= h($type) ?>">

    <!-- Metadata row -->
    <div class="row g-3 mb-3">
        <div class="col-md-3">
            <label class="form-label fw-semibold">Slug <span class="text-danger">*</span></label>
            <div class="input-group">
                <span class="input-group-text text-muted" style="font-size:.85rem"><?= ($type === 'content' || $isEditingCoreSpa) ? '/pages/' : 'pages/' ?></span>
                <input type="text" name="slug" class="form-control font-monospace"
                       value="<?= h($page['slug']) ?>" placeholder="my-page" required
                       pattern="[a-z0-9][a-z0-9\-]*"<?= $isEditingCoreSpa ? ' readonly' : '' ?>>
                <?php if ($type === 'code' && !$isEditingCoreSpa): ?>
                <span class="input-group-text text-muted" style="font-size:.85rem">.php</span>
                <?php endif; ?>
            </div>
            <div class="form-text"><?= $isEditingCoreSpa ? 'Core SPA route slug (locked).' : 'Lowercase letters, digits, hyphens.' ?></div>
        </div>
        <div class="col-md-3">
            <label class="form-label fw-semibold">Title EN <span class="text-danger">*</span></label>
            <input type="text" name="title_en" class="form-control"
                   value="<?= h($page['title_en']) ?>" required>
        </div>
        <div class="col-md-3">
            <label class="form-label fw-semibold">Title FR</label>
            <input type="text" name="title_fr" class="form-control"
                   value="<?= h($page['title_fr']) ?>">
        </div>
        <div class="col-md-1">
            <label class="form-label fw-semibold">Order</label>
            <input type="number" name="sort_order" class="form-control"
                   value="<?= (int)$page['sort_order'] ?>" min="0" step="10">
        </div>
        <div class="col-md-2 d-flex align-items-end pb-1">
            <?php $canPub = adminCanPublish(); ?>
            <div class="form-check form-switch ms-2">
                <input class="form-check-input" type="checkbox" name="is_visible" id="isVisible"
                       <?= ($canPub && $page['is_visible']) ? 'checked' : '' ?> <?= $canPub ? '' : 'disabled' ?>>
                <label class="form-check-label" for="isVisible">Visible</label>
                <?php if (!$canPub): ?>
                <?php if ($id > 0 && $page['is_visible']): ?>
                <div class="form-text text-warning" style="font-size:.75rem"><i class="fa-solid fa-triangle-exclamation me-1"></i>Currently visible — saving will send for review.</div>
                <?php else: ?>
                <div class="form-text text-warning" style="font-size:.75rem">Requires <em>Can publish</em></div>
                <?php endif; ?>
                <?php endif; ?>
            </div>
        </div>
    </div>

    <?php if ($type === 'content'): ?>

    <!-- Content editors (EN + FR) -->
    <div class="mb-2 d-flex flex-wrap align-items-center justify-content-between gap-2">
        <div class="d-flex align-items-center gap-2">
            <span class="fw-semibold" style="font-size:.9rem"><i class="fa-solid fa-globe me-1"></i>Content</span>
            <span class="text-muted small">— both languages are optional, the English version is used as fallback</span>
        </div>
        <?php if ($page['slug'] !== 'privacy'): ?>
        <?php $hasAllowScripts = !empty($page['allow_scripts']); ?>
        <div class="form-check form-switch mb-0">
            <input class="form-check-input" type="checkbox" name="allow_scripts" id="allowScripts"
                   <?= $hasAllowScripts ? 'checked' : '' ?> <?= $canCodeEditor ? '' : 'disabled' ?>>
            <label class="form-check-label small" for="allowScripts">Allow raw HTML (scripts, styles, forms)</label>
            <?php if (!$canCodeEditor): ?>
            <div class="form-text text-muted" style="font-size:.75rem">
                Requires Super Admin + <code>ALLOW_ADMIN_PHP_EDITOR</code>
            </div>
            <?php elseif (!$hasRawHtml): ?>
            <div class="form-text text-muted" style="font-size:.75rem">Save once with this on to edit the page as HTML source.</div>
            <?php endif; ?>
        </div>
        <?php endif; ?>
    </div>

    <?php if ($contentLocked): ?>
    <div class="alert alert-info">
        <?= ac_icon('info', 'me-1') ?>
        This page is written in raw HTML (scripts, styles or forms). Only a Super Admin with
        <code>ALLOW_ADMIN_PHP_EDITOR</code> can change its content; your other changes are saved.
    </div>
    <?php else: ?>
    <?php if ($lostMarkup !== []): ?>
    <div class="form-check mb-3">
        <input class="form-check-input" type="checkbox" name="confirm_strip" id="confirmStrip">
        <label class="form-check-label" for="confirmStrip">Save anyway and remove <?= h(implode(', ', $lostMarkup)) ?></label>
    </div>
    <?php endif; ?>
    <?php $contentFieldAttrs = $hasRawHtml ? 'class="form-control font-monospace small" rows="24" spellcheck="false" wrap="off"' : 'class="tinymce-editor"'; ?>

    <div class="card-altered p-3 mb-3">
        <label class="form-label fw-semibold mb-1">
            <span class="badge bg-primary me-1" style="font-size:.7rem">EN</span> English content
        </label>
        <textarea name="content_en" <?= $contentFieldAttrs ?>><?= h($page['content_en'] ?? '') ?></textarea>
    </div>

    <div class="card-altered p-3 mb-3">
        <label class="form-label fw-semibold mb-1">
            <span class="badge text-bg-primary me-1" style="font-size:.7rem">FR</span> French content
        </label>
        <textarea name="content_fr" <?= $contentFieldAttrs ?>><?= h($page['content_fr'] ?? '') ?></textarea>
    </div>
    <?php endif; ?>

    <?php elseif (!$isEditingCoreSpa && $canCodeEditor): ?>

    <!-- Code editor -->
    <div class="card-altered p-0 mb-3" style="border-radius:var(--ac-radius-md);overflow:hidden">
        <div class="d-flex align-items-center justify-content-between px-3 py-2"
             style="background:var(--ac-color-inverse);color:var(--ac-color-on-inverse)">
            <span style="font-size:.8rem">
                <i class="fa-solid fa-code me-1"></i>
                pages/<?= h($page['slug'] ?: '…') ?>.php
            </span>
            <span style="font-size:.75rem;opacity:.75">PHP · CodeMirror · Ctrl+/ to toggle comment</span>
        </div>
        <textarea id="page-code-editor" name="code"><?= h($fileContent) ?></textarea>
    </div>

    <?php endif; ?>

    <div class="d-flex gap-2">
        <button type="submit" class="btn btn-sm btn-primary-altered px-4">
            <i class="fa-solid fa-floppy-disk me-1"></i> Save
        </button>
        <a href="<?= BASE_URL ?>/admin/pages" class="btn btn-sm btn-outline-secondary">Cancel</a>
    </div>
</form>

<?php
if ($type === 'content') {
    if (!$hasRawHtml) $__tinymce_editor = true;
} elseif (!$isEditingCoreSpa && $canCodeEditor) {
    $__codemirror_editor = true;
}
require_once __DIR__ . '/includes/footer.php';
?>
