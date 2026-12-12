<?php
if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}
// ─────────────────────────────────────────────────────────────────────────────
// Tracked SQL migration runner for alteredcore-website.
//
// Applies every sql/migration_*.sql file not yet recorded in the
// `{prefix}schema_migrations` table, in filename (sorted) order, substituting the
// literal {prefix} token with DB_PREFIX. Each applied file is then recorded so it
// never runs twice.
//
// Usage:
//   php sql/migrate.php              Apply pending migrations.
//   php sql/migrate.php --baseline   Record ALL current migrations as applied
//                                    WITHOUT running them. Use right after a fresh
//                                    schema.sql import — schema.sql already reflects
//                                    the current schema, so the migrations (which
//                                    upgrade OLDER DBs) must not be replayed.
//
// docker-compose / prod (existing DB):  docker compose exec web php sql/migrate.php
//
// NOTE: write migrations idempotently so they are safe against hand-patched DBs.
// `CREATE TABLE IF NOT EXISTS` works everywhere. For ADD COLUMN, MySQL does not support
// `IF NOT EXISTS` (MariaDB-only) — use the INFORMATION_SCHEMA + PREPARE/EXECUTE pattern:
//   SET @e=(SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE ...);
//   SET @s=IF(@e=0,'ALTER TABLE ... ADD COLUMN ...','DO 1');  -- DO 1 not SELECT 1 (no result set)
//   PREPARE _stmt FROM @s; EXECUTE _stmt; DEALLOCATE PREPARE _stmt;
// is a safe no-op. Statements are split on ';' after stripping `--` line comments,
// so keep migrations to plain DDL/DML (no stored-program bodies with inner ';').
// ─────────────────────────────────────────────────────────────────────────────

require_once dirname(__DIR__) . '/includes/db.php';
require_once __DIR__ . '/split.php';

if (!preg_match('/^[a-zA-Z0-9_]*$/', (string)DB_PREFIX)) {
    fwrite(STDERR, "[migrate] ERROR: invalid DB_PREFIX (only [a-zA-Z0-9_] allowed)\n");
    exit(1);
}

$baseline = in_array('--baseline', $argv ?? [], true);
$pdo      = getDB();
$sqlDir   = __DIR__;

// Serialize concurrent deployments via MariaDB/MySQL advisory lock (<= 64 chars).
$lockName = 'ac_migrate_' . substr(hash('sha256', DB_NAME . ':' . DB_PREFIX), 0, 32);
$lockStmt = $pdo->prepare('SELECT GET_LOCK(:name, 30)');
$lockStmt->execute([':name' => $lockName]);
if ((int)$lockStmt->fetchColumn() !== 1) {
    fwrite(STDERR, "[migrate] ERROR: could not acquire migration lock within 30s.\n");
    exit(1);
}

try {
    // Tracking table — prefixed like every other table via q()'s {name} placeholder.
    $pdo->exec(q(
        "CREATE TABLE IF NOT EXISTS {schema_migrations} ("
        . " filename VARCHAR(255) NOT NULL PRIMARY KEY,"
        . " applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP"
        . ") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
    ));

    $done = array_flip(
        $pdo->query(q("SELECT filename FROM {schema_migrations}"))->fetchAll(PDO::FETCH_COLUMN)
    );

    $files = glob($sqlDir . '/migration_*.sql') ?: [];
    sort($files, SORT_STRING);

    $record = $pdo->prepare(q("INSERT INTO {schema_migrations} (filename) VALUES (:f)"));
    $count  = 0;

    foreach ($files as $file) {
        $name = basename($file);
        if (isset($done[$name])) {
            continue;
        }

        if (!$baseline) {
            // Substitute the {prefix} token (the SQL files use `{prefix}tablename`)
            // and split safely on `;` outside quoted strings.
            $rawSql = file_get_contents($file);
            if ($rawSql === false) {
                throw new RuntimeException("Failed to read migration file: {$name}");
            }
            $sql = str_replace('{prefix}', DB_PREFIX, $rawSql);
            foreach (sqlSplitStatements($sql) as $stmt) {
                $pdo->exec($stmt);
            }
            fwrite(STDERR, "[migrate] applied   $name\n");
        } else {
            fwrite(STDERR, "[migrate] baselined $name\n");
        }

        $record->execute([':f' => $name]);
        $count++;
    }

    fwrite(STDERR, $baseline
        ? "[migrate] baseline complete ($count recorded).\n"
        : "[migrate] done ($count applied).\n");
} finally {
    try {
        $unlockStmt = $pdo->prepare('SELECT RELEASE_LOCK(:name)');
        $unlockStmt->execute([':name' => $lockName]);
    } catch (Throwable $e) {
        fwrite(STDERR, "[migrate] WARNING: failed to release lock: " . $e->getMessage() . "\n");
    }
}
