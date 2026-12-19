<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
// ─────────────────────────────────────────────────────────────────────────────
// First-run + per-deploy bootstrap for alteredcore-website.
//
// Run over SSH right after the files are uploaded (see .github/workflows/deploy.yml).
// Fully idempotent — safe to run on every deploy, does nothing on an already
// set-up server. Makes a brand-new server work WITHOUT any manual step beyond
// placing config.local.php (which holds the DB credentials and all secrets).
//
// Steps:
//   1. Ensure uploads/ exists (writable target for user uploads).
//   2. Seed data/tinymce_shortcodes.json from its .dist reference if missing
//      (the file is admin-editable afterwards and never overwritten by deploys).
//   3. CREATE DATABASE IF NOT EXISTS  (DB_USER must have the privilege).
//   4. Fresh DB (no {prefix} tables) → import schema.sql, then baseline migrations.
//      Existing DB                   → apply pending migrations.
//
// Usage:  php sql/bootstrap.php
// ─────────────────────────────────────────────────────────────────────────────

require_once dirname(__DIR__) . '/config.php'; // defines DB_HOST/NAME/USER/PASS/PREFIX
require_once __DIR__ . '/split.php';

$root   = dirname(__DIR__);
$sqlDir = __DIR__;

function boot_log(string $msg): void { fwrite(STDERR, "[bootstrap] $msg\n"); }

if (!preg_match('/^[a-zA-Z0-9_]*$/', (string)DB_PREFIX)) {
    boot_log('ERROR: invalid DB_PREFIX (only [a-zA-Z0-9_] allowed)');
    exit(1);
}

// ── 1. uploads/ ──────────────────────────────────────────────────────────────
$uploads = $root . '/uploads';
if (!is_dir($uploads)) {
    if (!mkdir($uploads, 0775, true) && !is_dir($uploads)) {
        boot_log('ERROR: failed to create uploads/');
        exit(1);
    }
    boot_log('created uploads/');
}

// ── 2. Seed admin-editable JSON files from .dist if missing ────────────────
$seedDistFiles = array_merge(
    [$root . '/data/tinymce_shortcodes.json.dist'],
    glob($root . '/features/*/data/*.json.dist') ?: []
);
foreach ($seedDistFiles as $distFile) {
    if (!is_file($distFile)) {
        continue;
    }
    $dataFile = substr($distFile, 0, -5); // strip ".dist"
    if (!file_exists($dataFile)) {
        $dataDir = dirname($dataFile);
        if (!is_dir($dataDir) && !mkdir($dataDir, 0775, true) && !is_dir($dataDir)) {
            boot_log('ERROR: failed to create directory for ' . ltrim(str_replace($root, '', $dataFile), '/\\'));
            exit(1);
        }
        if (!copy($distFile, $dataFile)) {
            boot_log('ERROR: failed to seed ' . ltrim(str_replace($root, '', $dataFile), '/\\'));
            exit(1);
        }
        boot_log('seeded ' . ltrim(str_replace($root, '', $dataFile), '/\\'));
    }
}

// ── 3. CREATE DATABASE IF NOT EXISTS (fallback to direct DB connect if DB_USER lacks CREATE) ──
$dbName = str_replace('`', '', DB_NAME);
try {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';charset=utf8mb4',
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
    $pdo->exec("CREATE DATABASE IF NOT EXISTS `$dbName` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
    $pdo->exec("USE `$dbName`");
    boot_log("ensured database `$dbName`");
} catch (PDOException $e) {
    $pdo = new PDO(
        'mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4',
        DB_USER,
        DB_PASS,
        [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
    );
    boot_log("connected directly to existing database `$dbName` (skipped CREATE DATABASE)");
}

// ── 4. Fresh install & initial admin seed (serialized via MariaDB advisory lock) ──
// Checking the exact users table avoids matching tables from other prefixed
// instances sharing the same database when DB_PREFIX === '' (ADM-024).
$bootLockName = 'ac_bootstrap_' . substr(md5($dbName . '|' . DB_PREFIX), 0, 16);
$bootLockAcquired = false;
$baseline = false;
try {
    $lockStmt = $pdo->prepare('SELECT GET_LOCK(?, 60)');
    $lockStmt->execute([$bootLockName]);
    $bootLockAcquired = (int) $lockStmt->fetchColumn() === 1;
    if (!$bootLockAcquired) {
        boot_log("ERROR: could not acquire bootstrap lock `{$bootLockName}` within 60s");
        exit(1);
    }

    $usersTableName = DB_PREFIX . 'users';
    $stmt = $pdo->prepare(
        "SELECT COUNT(*) FROM information_schema.tables "
        . "WHERE table_schema = ? AND table_name = ?"
    );
    $stmt->execute([$dbName, $usersTableName]);
    $hasUsersTable = (int) $stmt->fetchColumn() > 0;

    if (!$hasUsersTable) {
        boot_log('fresh database → importing schema.sql');
        $schemaRaw = file_get_contents($sqlDir . '/schema.sql');
        if ($schemaRaw === false) {
            boot_log('ERROR: failed to read sql/schema.sql');
            exit(1);
        }
        $sql = str_replace('{prefix}', DB_PREFIX, $schemaRaw);
        foreach (sqlSplitStatements($sql) as $stmt2) {
            $pdo->exec($stmt2);
        }
        boot_log('schema.sql imported');
        // schema.sql already reflects the current schema → record migrations as applied
        // (baseline) instead of replaying them.
        $baseline = true;
    }

    // ── 4b. Seed initial local Super Admin if 0 is_admin = 1 accounts exist (ADM-007) ─
    $usersTblQuoted  = '`' . DB_PREFIX . 'users`';
    $groupsTblQuoted = '`' . DB_PREFIX . 'user_groups`';
    $adminCount = (int) $pdo->query("SELECT COUNT(*) FROM {$usersTblQuoted} WHERE is_admin = 1")->fetchColumn();
    if ($adminCount === 0) {
        $envPw  = getenv('AC_INIT_ADMIN_PASSWORD');
        $initPw = (is_string($envPw) && $envPw !== '')
            ? $envPw
            : ((defined('AC_INIT_ADMIN_PASSWORD') && is_string(AC_INIT_ADMIN_PASSWORD) && AC_INIT_ADMIN_PASSWORD !== '')
                ? AC_INIT_ADMIN_PASSWORD
                : '');
        $generated = false;
        if ($initPw === '' && !stream_isatty(STDERR)) {
            // Unattended run (deploy job): its output lands in CI logs, where a password must not appear.
            boot_log("WARNING: no super-admin exists and none was created. Set AC_INIT_ADMIN_PASSWORD in config.local.php and run sql/bootstrap.php again.");
        } elseif ($initPw === '') {
            // 20 URL-safe random characters from 15 cryptographically secure random bytes.
            $initPw    = rtrim(strtr(base64_encode(random_bytes(15)), '+/', '-_'), '=');
            $generated = true;
        }
    }
    if ($adminCount === 0 && $initPw !== '') {
        $hash = password_hash($initPw, PASSWORD_DEFAULT);
        if (strlen($initPw) > 72 && (password_get_info($hash)['algoName'] ?? '') === 'bcrypt') {
            boot_log('WARNING: AC_INIT_ADMIN_PASSWORD exceeds bcrypt 72-byte limit and was truncated.');
        }
        $hasAdminGroup = (int) $pdo->query("SELECT COUNT(*) FROM {$groupsTblQuoted} WHERE id = 1")->fetchColumn() > 0;
        $ins = $pdo->prepare(
            "INSERT INTO {$usersTblQuoted} "
            . "(`kc_sub`, `email`, `username`, `is_admin`, `group_id`, `admin_username`, `admin_password_hash`, "
            . "`local_password_hash`, `local_remember_token`, `local_remember_expiry`, `lang_pref`, "
            . "`kc_refresh_token`, `kc_token_expiry`, `created_at`, `updated_at`) "
            . "VALUES (NULL, NULL, NULL, 1, ?, 'admin', ?, NULL, NULL, NULL, 'en', NULL, 0, NOW(), NOW())"
        );
        $ins->execute([$hasAdminGroup ? 1 : null, $hash]);
        if ($generated) {
            boot_log("seeded initial super-admin 'admin' with generated password: {$initPw}");
            boot_log('store this password securely and change it after first login (printed once).');
        } else {
            boot_log("seeded initial super-admin 'admin' from AC_INIT_ADMIN_PASSWORD");
        }
    }
} finally {
    if ($bootLockAcquired) {
        try {
            $relStmt = $pdo->prepare('SELECT RELEASE_LOCK(?)');
            $relStmt->execute([$bootLockName]);
        } catch (Throwable $e) {
            // Connection dropped; MariaDB releases advisory locks automatically.
        }
    }
}

// ── 5. Migrations (delegate to the tracked runner) ───────────────────────────
$cmd = escapeshellarg(PHP_BINARY) . ' ' . escapeshellarg($sqlDir . '/migrate.php')
     . ($baseline ? ' --baseline' : '');
boot_log('running migrations: ' . ($baseline ? 'baseline' : 'apply pending'));
passthru($cmd, $rc);
exit($rc);
