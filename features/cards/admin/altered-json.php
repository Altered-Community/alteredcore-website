<?php
// Admin editor for the active cards data JSON files (explicit allowlist only).
$dataDir        = dirname(__DIR__) . '/data/';
$allowedFiles   = ['altered.json', 'keyword_codes.json'];
$maxJsonBytes   = 2 * 1024 * 1024;
$canEdit        = adminCanEdit();

$availableFiles = array_values(array_filter(
    $allowedFiles,
    static fn(string $name): bool => is_file($dataDir . $name)
));

$rawFile      = is_string($_GET['file'] ?? null) ? $_GET['file'] : ($availableFiles[0] ?? '');
$selectedFile = trim($rawFile);
if (!in_array($selectedFile, $availableFiles, true)) {
    $selectedFile = $availableFiles[0] ?? '';
}

$jsonFile = $selectedFile !== '' ? $dataDir . $selectedFile : '';
$errors   = [];

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrfPost = is_string($_POST['csrf_token'] ?? null) ? $_POST['csrf_token'] : '';
    if (!csrfValid($csrfPost)) {
        $errors[] = 'Invalid form token.';
    } elseif (!$canEdit) {
        $errors[] = 'You do not have permission to edit these files.';
    } else {
        $postedFile = is_string($_POST['selected_file'] ?? null) ? trim($_POST['selected_file']) : '';
        if (!in_array($postedFile, $availableFiles, true)) {
            $errors[] = 'Invalid file selection.';
        } else {
            $selectedFile = $postedFile;
            $jsonFile     = $dataDir . $selectedFile;
            $raw          = is_string($_POST['json_content'] ?? null) ? $_POST['json_content'] : '';
            $decoded      = $raw !== '' && strlen($raw) <= $maxJsonBytes ? json_decode($raw, true) : null;
            if ($raw === '') {
                $errors[] = 'Invalid JSON: empty payload';
            } elseif (strlen($raw) > $maxJsonBytes) {
                $errors[] = 'JSON payload exceeds the maximum allowed size (2 MiB).';
            } elseif (json_last_error() !== JSON_ERROR_NONE) {
                $errors[] = 'Invalid JSON: ' . json_last_error_msg();
            } elseif (!is_array($decoded) || array_is_list($decoded)) {
                $errors[] = 'Invalid JSON schema: top-level value must be a JSON object.';
            } else {
                $lockPath = rtrim(sys_get_temp_dir(), '/\\') . '/ac-lock-' . md5($jsonFile) . '.lock';
                $lockFp   = @fopen($lockPath, 'c');
                if ($lockFp !== false) {
                    @flock($lockFp, LOCK_EX);
                }
                $written = false;
                try {
                    $tmp     = $jsonFile . '.' . bin2hex(random_bytes(4)) . '.tmp';
                    $written = @file_put_contents($tmp, $raw, LOCK_EX) !== false && @rename($tmp, $jsonFile);
                    if (!$written) {
                        @unlink($tmp);
                    }
                } finally {
                    if ($lockFp !== false) {
                        @flock($lockFp, LOCK_UN);
                        @fclose($lockFp);
                    }
                }
                if ($written) {
                    flash($selectedFile . ' saved successfully.');
                    $redirectUrl = BASE_URL . '/admin/feature?section=altered-json&file=' . urlencode($selectedFile);
                    redirect($redirectUrl);
                } else {
                    $errors[] = 'Could not write file. Check server permissions on ' . $selectedFile . '.';
                }
            }
        }
    }
}

$currentContent = '';
if ($jsonFile !== '' && file_exists($jsonFile)) {
    $loaded = file_get_contents($jsonFile);
    if ($loaded !== false) {
        $currentContent = $loaded;
        if (strncmp($currentContent, "\xEF\xBB\xBF", 3) === 0) {
            $currentContent = substr($currentContent, 3);
        }
    }
}

$fileSize  = ($jsonFile !== '' && file_exists($jsonFile)) ? number_format(filesize($jsonFile)) . ' bytes' : 'file not found';
$fileMtime = ($jsonFile !== '' && file_exists($jsonFile)) ? date('Y-m-d H:i:s', filemtime($jsonFile)) : '—';
$selfUrl   = BASE_URL . '/admin/feature?section=altered-json';
?>

<div class="admin-header-bar">
    <h1><?= ac_icon('code', 'me-2') ?>Altered JSON</h1>
    <span class="text-muted small"><?= h($fileSize) ?> — last modified <?= h($fileMtime) ?></span>
</div>

<?php if ($errors): ?>
<div class="alert alert-danger">
    <ul class="mb-0"><?php foreach ($errors as $e): ?><li><?= h($e) ?></li><?php endforeach; ?></ul>
</div>
<?php endif; ?>

<?php if (count($availableFiles) > 1): ?>
<div class="mb-3 d-flex align-items-center gap-2 flex-wrap">
    <span class="text-muted small fw-semibold">File:</span>
    <?php foreach ($availableFiles as $fn): ?>
    <a href="<?= h($selfUrl . '&file=' . urlencode($fn)) ?>"
       class="btn btn-sm <?= $fn === $selectedFile ? 'btn-primary-altered' : 'btn-outline-secondary' ?>">
        <?= h($fn) ?>
    </a>
    <?php endforeach; ?>
</div>
<?php endif; ?>

<?php if ($selectedFile === ''): ?>
<div class="alert alert-warning">No JSON files found in the data folder.</div>
<?php else: ?>

<form method="post" action="<?= h($selfUrl) ?>" novalidate>
    <input type="hidden" name="csrf_token"    value="<?= h(csrfToken()) ?>">
    <input type="hidden" name="selected_file" value="<?= h($selectedFile) ?>">

    <div class="card-altered p-3 mb-3">
        <div class="d-flex justify-content-between align-items-center mb-2">
            <label class="fw-bold mb-0" style="font-size:.9rem">data/<?= h($selectedFile) ?></label>
            <div class="d-flex gap-2">
                <button type="button" id="btn-format" class="btn btn-sm btn-outline-secondary"<?= !$canEdit ? ' disabled' : '' ?>>
                    <?= ac_icon('list-indent-increase', 'me-1') ?>Format JSON
                </button>
                <button type="button" id="btn-validate" class="btn btn-sm btn-outline-secondary">
                    <?= ac_icon('check', 'me-1') ?>Validate
                </button>
            </div>
        </div>
        <div id="json-status" class="mb-2" style="display:none;font-size:.82rem"></div>
        <textarea id="json-editor" name="json_content"
                  spellcheck="false"<?= !$canEdit ? ' readonly' : '' ?>><?= h($currentContent) ?></textarea>
    </div>

    <?php if ($canEdit): ?>
    <div class="d-flex gap-2">
        <button type="submit" class="btn btn-sm btn-primary-altered">
            <?= ac_icon('save', 'me-1') ?>Save
        </button>
        <a href="<?= h($selfUrl . '&file=' . urlencode($selectedFile)) ?>" class="btn btn-sm btn-outline-secondary">
            <?= ac_icon('rotate-ccw', 'me-1') ?>Reset
        </a>
    </div>
    <?php endif; ?>
</form>

<?php endif; ?>

<script>
document.addEventListener('DOMContentLoaded', function () {
    var ta     = document.getElementById('json-editor');
    var status = document.getElementById('json-status');
    if (!ta || typeof CodeMirror === 'undefined') return;

    var cm = CodeMirror.fromTextArea(ta, {
        mode:            { name: 'javascript', json: true },
        theme:           'dracula',
        lineNumbers:     true,
        matchBrackets:   true,
        styleActiveLine: true,
        indentUnit:      4,
        tabSize:         4,
        indentWithTabs:  false,
        lineWrapping:    false,
        readOnly:        <?= !$canEdit ? 'true' : 'false' ?>,
    });
    cm.setSize(null, '70vh');

    function getVal() { return cm.getValue(); }

    function setStatus(msg, ok) {
        status.style.display = '';
        status.style.color   = ok ? 'var(--ac-color-success)' : 'var(--ac-color-required)';
        status.textContent   = msg;
    }

    document.getElementById('btn-validate').addEventListener('click', function () {
        try { JSON.parse(getVal()); setStatus('Valid JSON ✓', true); }
        catch (e) { setStatus('Invalid JSON: ' + e.message, false); }
    });

    document.getElementById('btn-format').addEventListener('click', function () {
        try {
            var pretty = JSON.stringify(JSON.parse(getVal()), null, 4);
            cm.setValue(pretty);
            setStatus('Formatted ✓', true);
        } catch (e) { setStatus('Cannot format — invalid JSON: ' + e.message, false); }
    });

    ta.form.addEventListener('submit', function (e) {
        cm.save();
        try { JSON.parse(getVal()); }
        catch (err) {
            if (!confirm('The JSON appears invalid (' + err.message + '). Save anyway?')) {
                e.preventDefault();
            }
        }
    });
});
</script>
<?php $__codemirror_editor = true; ?>
