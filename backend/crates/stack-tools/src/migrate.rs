use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use md5::Md5;
use rand::RngCore;
use sha2::{Digest, Sha256};
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions};
use sqlx::{Executor, MySqlPool, Row};
use tracing::{info, warn};

use crate::error::{Result, StackToolsError};
use crate::prefix::{apply_prefix, prefixed_table, validate_table_prefix};
use crate::sql_split::split_sql_statements;

/// Embedded migration 026 creating `{prefix}sessions` so startup succeeds even if
/// `sql/migrations/026_sessions.sql` is not mounted alongside the binary.
pub const EMBEDDED_SESSIONS_MIGRATION_NAME: &str = "026_sessions.sql";
pub const EMBEDDED_SESSIONS_MIGRATION_SQL: &str = r#"
CREATE TABLE IF NOT EXISTS `{prefix}sessions` (
    `id`         CHAR(64)        NOT NULL PRIMARY KEY,
    `user_id`    INT             DEFAULT NULL,
    `data`       MEDIUMTEXT      NOT NULL,
    `expires_at` BIGINT UNSIGNED NOT NULL,
    `version`    BIGINT UNSIGNED NOT NULL DEFAULT 1,
    `created_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
    `updated_at` DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `idx_sessions_expires` (`expires_at`),
    KEY `idx_sessions_user`    (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SET @col_exists = (
    SELECT COUNT(*)
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = '{prefix}sessions'
      AND COLUMN_NAME = 'version'
);
SET @sql = IF(
    @col_exists = 0,
    'ALTER TABLE `{prefix}sessions` ADD COLUMN `version` BIGINT UNSIGNED NOT NULL DEFAULT 1 AFTER `expires_at`',
    'DO 1'
);
PREPARE _stmt FROM @sql;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
"#;

/// Where a migration file was discovered relative to `sql_dir`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MigrationSource {
    /// Legacy root-level `sql/migration_*.sql` (already reflected in `sql/schema.sql`).
    RootLegacy,
    /// Modern `sql/migrations/*.sql` (e.g. `026_sessions.sql`).
    MigrationsDir,
}

/// Discovered migration SQL file ready to run or baseline.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MigrationFile {
    pub name: String,
    pub path: PathBuf,
    pub source: MigrationSource,
}

/// Options controlling [`run_migrations`].
#[derive(Debug, Clone)]
pub struct MigrateOptions {
    pub db_name: String,
    pub prefix: String,
    pub sql_dir: PathBuf,
    /// When `true`, record all pending migrations in `{prefix}schema_migrations`
    /// WITHOUT executing them (matches `php sql/migrate.php --baseline`).
    pub baseline: bool,
    /// MySQL `GET_LOCK` wait timeout in seconds (default: 30).
    pub lock_timeout_secs: u32,
    /// When `true` (default), guarantees `{prefix}sessions` exists even if
    /// `sql/migrations/026_sessions.sql` is absent or was baselined externally.
    pub ensure_sessions_table: bool,
}

impl MigrateOptions {
    pub fn new(
        db_name: impl Into<String>,
        prefix: impl Into<String>,
        sql_dir: impl Into<PathBuf>,
    ) -> Self {
        Self {
            db_name: db_name.into(),
            prefix: prefix.into(),
            sql_dir: sql_dir.into(),
            baseline: false,
            lock_timeout_secs: 30,
            ensure_sessions_table: true,
        }
    }
}

/// Summary returned by [`run_migrations`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MigrateReport {
    pub applied: Vec<String>,
    pub baselined: Vec<String>,
    pub skipped: Vec<String>,
}

/// Options controlling [`run_bootstrap`].
#[derive(Debug, Clone)]
pub struct BootstrapOptions {
    pub db_name: String,
    pub prefix: String,
    /// Website root directory (contains `uploads/`, `data/`, `features/`, `sql/`).
    pub root_dir: PathBuf,
    /// SQL directory (contains `schema.sql`, `migration_*.sql`, `migrations/`).
    pub sql_dir: PathBuf,
    /// Optional explicit initial super-admin password (`AC_INIT_ADMIN_PASSWORD`).
    pub init_admin_password: Option<String>,
    /// If `true` and `init_admin_password` is unset/empty, generate a 20-char random password
    /// when 0 `is_admin = 1` users exist (matches `sql/bootstrap.php` ADM-007).
    pub generate_admin_password_if_missing: bool,
    /// MySQL `GET_LOCK` timeout in seconds for bootstrap (default: 60).
    pub lock_timeout_secs: u32,
    /// Copy missing `.dist` JSON templates into place (default: `true`).
    pub seed_dist_files: bool,
}

impl BootstrapOptions {
    pub fn new(
        db_name: impl Into<String>,
        prefix: impl Into<String>,
        root_dir: impl Into<PathBuf>,
    ) -> Self {
        let root_dir = root_dir.into();
        let sql_dir = root_dir.join("sql");
        Self {
            db_name: db_name.into(),
            prefix: prefix.into(),
            root_dir,
            sql_dir,
            init_admin_password: None,
            generate_admin_password_if_missing: true,
            lock_timeout_secs: 60,
            seed_dist_files: true,
        }
    }
}

/// Outcome of seeding the initial local super-admin account.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeedAdminOutcome {
    /// Set only when a random password was generated (caller should log it once).
    pub generated_password: Option<String>,
}

/// Summary returned by [`run_bootstrap`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct BootstrapReport {
    pub created_uploads_dir: bool,
    pub seeded_dist_files: Vec<PathBuf>,
    pub imported_schema: bool,
    pub seeded_admin: bool,
    pub generated_admin_password: Option<String>,
    pub migrations: MigrateReport,
}

/// Compute a deterministic sort key that preserves `migration_001..025` ordering AND places
/// `sql/migrations/026_*.sql` (and higher numbered migrations) strictly after `025`.
pub fn migration_sort_key(filename: &str) -> (u8, u64, &str) {
    let stripped = filename.strip_prefix("migration_").unwrap_or(filename);
    let digit_len = stripped
        .bytes()
        .take_while(u8::is_ascii_digit)
        .count();
    if digit_len > 0
        && let Ok(num) = stripped[..digit_len].parse::<u64>()
    {
        return (0, num, filename);
    }
    (1, 0, filename)
}

/// Discover migration files from both `sql_dir/migration_*.sql` and `sql_dir/migrations/*.sql`,
/// deduplicated by filename and sorted deterministically via [`migration_sort_key`].
pub fn discover_migrations(sql_dir: &Path) -> Result<Vec<MigrationFile>> {
    let mut entries = Vec::new();
    let mut seen = HashSet::new();

    if sql_dir.is_dir() {
        let rd = std::fs::read_dir(sql_dir).map_err(|source| StackToolsError::Io {
            path: sql_dir.to_path_buf(),
            source,
        })?;
        for item in rd {
            let entry = item.map_err(|source| StackToolsError::Io {
                path: sql_dir.to_path_buf(),
                source,
            })?;
            let path = entry.path();
            if path.is_file()
                && let Some(name) = path.file_name().and_then(|n| n.to_str())
                && name.starts_with("migration_")
                && name.ends_with(".sql")
                && seen.insert(name.to_string())
            {
                entries.push(MigrationFile {
                    name: name.to_string(),
                    path,
                    source: MigrationSource::RootLegacy,
                });
            }
        }
    }

    let sub = sql_dir.join("migrations");
    if sub.is_dir() {
        let rd = std::fs::read_dir(&sub).map_err(|source| StackToolsError::Io {
            path: sub.clone(),
            source,
        })?;
        for item in rd {
            let entry = item.map_err(|source| StackToolsError::Io {
                path: sub.clone(),
                source,
            })?;
            let path = entry.path();
            if path.is_file()
                && let Some(name) = path.file_name().and_then(|n| n.to_str())
                && name.ends_with(".sql")
                && seen.insert(name.to_string())
            {
                entries.push(MigrationFile {
                    name: name.to_string(),
                    path,
                    source: MigrationSource::MigrationsDir,
                });
            }
        }
    }

    entries.sort_by(|a, b| {
        let rank = |s: MigrationSource| match s {
            MigrationSource::RootLegacy => 0u8,
            MigrationSource::MigrationsDir => 1u8,
        };
        (rank(a.source), migration_sort_key(&a.name))
            .cmp(&(rank(b.source), migration_sort_key(&b.name)))
    });
    Ok(entries)
}

/// Compute the advisory lock name used by `sql/migrate.php` (`<= 64` chars):
/// `ac_migrate_` + first 32 hex chars of `SHA-256("{db_name}:{prefix}")`.
pub fn migration_lock_name(db_name: &str, prefix: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(format!("{db_name}:{prefix}").as_bytes());
    let digest = hex::encode(hasher.finalize());
    format!("ac_migrate_{}", &digest[..32])
}

/// Compute the advisory lock name used by `sql/bootstrap.php` (`<= 64` chars):
/// `ac_bootstrap_` + first 16 hex chars of `MD5("{db_name}|{prefix}")`.
pub fn bootstrap_lock_name(db_name: &str, prefix: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(format!("{db_name}|{prefix}").as_bytes());
    let digest = hex::encode(hasher.finalize());
    format!("ac_bootstrap_{}", &digest[..16])
}

/// Execute pending (or baseline) SQL migrations under a MySQL advisory lock (`GET_LOCK`),
/// matching `sql/migrate.php` and handling both `sql/migration_*.sql` and `sql/migrations/*.sql`.
///
/// Uses a single dedicated MySQL connection so `GET_LOCK`, user variables (`SET @...`),
/// dynamic SQL (`PREPARE _stmt` / `EXECUTE _stmt` / `DEALLOCATE PREPARE _stmt`), and
/// `RELEASE_LOCK` remain pinned to the same session.
pub async fn run_migrations(pool: &MySqlPool, opts: &MigrateOptions) -> Result<MigrateReport> {
    run_migrations_internal(pool, opts, None).await
}

async fn run_migrations_internal(
    pool: &MySqlPool,
    opts: &MigrateOptions,
    only_source: Option<MigrationSource>,
) -> Result<MigrateReport> {
    validate_table_prefix(&opts.prefix)?;
    let migrations_tbl = prefixed_table(&opts.prefix, "schema_migrations")?;

    let mut conn = pool.acquire().await.map_err(|source| StackToolsError::Database {
        context: "acquire MySQL connection for migrations".to_string(),
        source,
    })?;

    let lock_name = migration_lock_name(&opts.db_name, &opts.prefix);
    let acquired: Option<i64> = sqlx::query_scalar("SELECT GET_LOCK(?, ?)")
        .bind(&lock_name)
        .bind(opts.lock_timeout_secs)
        .fetch_one(&mut *conn)
        .await
        .map_err(|source| StackToolsError::Database {
            context: format!("acquire migration advisory lock {lock_name}"),
            source,
        })?;

    if acquired != Some(1) {
        return Err(StackToolsError::LockTimeout {
            lock_name,
            timeout_secs: opts.lock_timeout_secs,
        });
    }

    let outcome = async {
        let create_tracking = format!(
            "CREATE TABLE IF NOT EXISTS {migrations_tbl} (\
                filename VARCHAR(255) NOT NULL PRIMARY KEY,\
                applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP\
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
        );
        conn.execute(sqlx::raw_sql(&create_tracking))
            .await
            .map_err(|source| StackToolsError::Database {
                context: "create schema_migrations table".to_string(),
                source,
            })?;

        let select_done = format!("SELECT filename FROM {migrations_tbl}");
        let rows = sqlx::query(&select_done)
            .fetch_all(&mut *conn)
            .await
            .map_err(|source| StackToolsError::Database {
                context: "read applied migrations".to_string(),
                source,
            })?;

        let mut done: HashSet<String> = rows
            .into_iter()
            .filter_map(|row| row.try_get::<String, _>(0).ok())
            .collect();

        let discovered = discover_migrations(&opts.sql_dir)?;
        let mut items: Vec<(String, String, MigrationSource)> = Vec::with_capacity(discovered.len() + 1);
        let mut has_sessions_file = false;

        for mf in discovered {
            if mf.name == EMBEDDED_SESSIONS_MIGRATION_NAME || mf.name == "migration_026_sessions.sql" {
                has_sessions_file = true;
            }
            if let Some(filter) = only_source
                && mf.source != filter
            {
                continue;
            }
            let content = std::fs::read_to_string(&mf.path).map_err(|source| StackToolsError::Io {
                path: mf.path.clone(),
                source,
            })?;
            items.push((mf.name, content, mf.source));
        }

        if opts.ensure_sessions_table
            && !has_sessions_file
            && only_source.is_none_or(|f| f == MigrationSource::MigrationsDir)
        {
            items.push((
                EMBEDDED_SESSIONS_MIGRATION_NAME.to_string(),
                EMBEDDED_SESSIONS_MIGRATION_SQL.to_string(),
                MigrationSource::MigrationsDir,
            ));
        }

        let insert_sql = format!("INSERT IGNORE INTO {migrations_tbl} (filename) VALUES (?)");
        let mut report = MigrateReport::default();

        for (name, raw_sql, _source) in items {
            if done.contains(&name) {
                report.skipped.push(name);
                continue;
            }

            if opts.baseline {
                sqlx::query(&insert_sql)
                    .bind(&name)
                    .execute(&mut *conn)
                    .await
                    .map_err(|source| StackToolsError::Database {
                        context: format!("record baselined migration {name}"),
                        source,
                    })?;
                done.insert(name.clone());
                info!(migration = %name, "baselined SQL migration");
                report.baselined.push(name);
                continue;
            }

            let rendered = apply_prefix(&raw_sql, &opts.prefix)?;
            for stmt in split_sql_statements(&rendered) {
                conn.execute(sqlx::raw_sql(&stmt))
                    .await
                    .map_err(|source| StackToolsError::MigrationStatement {
                        migration: name.clone(),
                        source,
                    })?;
            }

            sqlx::query(&insert_sql)
                .bind(&name)
                .execute(&mut *conn)
                .await
                .map_err(|source| StackToolsError::Database {
                    context: format!("record applied migration {name}"),
                    source,
                })?;

            done.insert(name.clone());
            info!(migration = %name, "applied SQL migration");
            report.applied.push(name);
        }

        if opts.ensure_sessions_table && only_source != Some(MigrationSource::RootLegacy) {
            let rendered = apply_prefix(EMBEDDED_SESSIONS_MIGRATION_SQL, &opts.prefix)?;
            for stmt in split_sql_statements(&rendered) {
                conn.execute(sqlx::raw_sql(&stmt))
                    .await
                    .map_err(|source| StackToolsError::MigrationStatement {
                        migration: EMBEDDED_SESSIONS_MIGRATION_NAME.to_string(),
                        source,
                    })?;
            }
        }

        Ok(report)
    }
    .await;

    if let Err(err) = sqlx::query("SELECT RELEASE_LOCK(?)")
        .bind(&lock_name)
        .execute(&mut *conn)
        .await
    {
        warn!(error = %err, lock = %lock_name, "failed to release migration advisory lock");
    }

    outcome
}

/// Ensure `uploads/` exists and copy missing admin-editable JSON templates from `.dist` files
/// (`data/tinymce_shortcodes.json.dist` and `features/*/data/*.json.dist`), matching `sql/bootstrap.php`.
pub fn ensure_filesystem_bootstrap(
    root_dir: &Path,
    seed_dist_files: bool,
) -> Result<(bool, Vec<PathBuf>)> {
    let uploads_dir = root_dir.join("uploads");
    let created_uploads = if !uploads_dir.is_dir() {
        std::fs::create_dir_all(&uploads_dir).map_err(|source| StackToolsError::Io {
            path: uploads_dir.clone(),
            source,
        })?;
        true
    } else {
        false
    };

    let mut seeded = Vec::new();
    if !seed_dist_files {
        return Ok((created_uploads, seeded));
    }

    let mut dist_candidates = vec![root_dir.join("data").join("tinymce_shortcodes.json.dist")];

    let features_dir = root_dir.join("features");
    if features_dir.is_dir() {
        let rd = std::fs::read_dir(&features_dir).map_err(|source| StackToolsError::Io {
            path: features_dir.clone(),
            source,
        })?;
        let mut feature_dirs: Vec<PathBuf> = rd
            .filter_map(|entry| entry.ok().map(|e| e.path()))
            .filter(|p| p.is_dir())
            .collect();
        feature_dirs.sort();

        for feat_dir in feature_dirs {
            let data_dir = feat_dir.join("data");
            if !data_dir.is_dir() {
                continue;
            }
            if let Ok(data_rd) = std::fs::read_dir(&data_dir) {
                let mut dists: Vec<PathBuf> = data_rd
                    .filter_map(|e| e.ok().map(|entry| entry.path()))
                    .filter(|p| {
                        p.is_file()
                            && p.file_name()
                                .and_then(|n| n.to_str())
                                .is_some_and(|n| n.ends_with(".json.dist"))
                    })
                    .collect();
                dists.sort();
                dist_candidates.extend(dists);
            }
        }
    }

    for dist_file in dist_candidates {
        if !dist_file.is_file() {
            continue;
        }
        let Some(name) = dist_file.file_name().and_then(|n| n.to_str()) else {
            continue;
        };
        let Some(target_name) = name.strip_suffix(".dist") else {
            continue;
        };
        let target_path = dist_file.with_file_name(target_name);
        if target_path.exists() {
            continue;
        }
        if let Some(parent) = target_path.parent()
            && !parent.is_dir()
        {
            std::fs::create_dir_all(parent).map_err(|source| StackToolsError::Io {
                path: parent.to_path_buf(),
                source,
            })?;
        }
        std::fs::copy(&dist_file, &target_path).map_err(|source| StackToolsError::Io {
            path: target_path.clone(),
            source,
        })?;
        seeded.push(target_path);
    }

    Ok((created_uploads, seeded))
}

/// Optional step 3 of `sql/bootstrap.php`: connect to MySQL without selecting a database and run
/// `CREATE DATABASE IF NOT EXISTS `<db_name>` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`.
pub async fn ensure_database_exists(server_url_without_db: &str, db_name: &str) -> Result<()> {
    if db_name.is_empty()
        || db_name.len() > 64
        || db_name
            .bytes()
            .any(|b| b == b'`' || b == 0 || b < 0x20 || b == 0x7f)
    {
        return Err(StackToolsError::InvalidDatabaseName(db_name.to_string()));
    }

    let opts: MySqlConnectOptions = server_url_without_db
        .parse::<MySqlConnectOptions>()
        .map_err(|source| StackToolsError::Database {
            context: "parse MySQL server URL".to_string(),
            source,
        })?
        .charset("utf8mb4");

    let pool = MySqlPoolOptions::new()
        .max_connections(1)
        .acquire_timeout(Duration::from_secs(10))
        .connect_with(opts)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "connect to MySQL server to ensure database".to_string(),
            source,
        })?;

    let sql = format!(
        "CREATE DATABASE IF NOT EXISTS `{db_name}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
    );
    pool.execute(sqlx::raw_sql(&sql))
        .await
        .map_err(|source| StackToolsError::Database {
            context: format!("create database `{db_name}`"),
            source,
        })?;

    pool.close().await;
    Ok(())
}

/// Generate a 20-character URL-safe random password from 15 CSPRNG bytes
/// (matches `sql/bootstrap.php` ADM-007).
pub fn generate_random_admin_password() -> String {
    let mut bytes = [0u8; 15];
    rand::rngs::OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// Seed the initial break-glass local Super Admin `'admin'` when 0 `is_admin = 1` users exist
/// (matches `sql/bootstrap.php` step 4b and `docker/entrypoint.sh` ADM-007).
pub async fn seed_initial_admin(
    pool: &MySqlPool,
    prefix: &str,
    password: Option<&str>,
    generate_if_missing: bool,
) -> Result<Option<SeedAdminOutcome>> {
    let mut conn = pool.acquire().await.map_err(|source| StackToolsError::Database {
        context: "acquire MySQL connection for initial admin seed".to_string(),
        source,
    })?;
    seed_initial_admin_on_conn(&mut conn, prefix, password, generate_if_missing).await
}

async fn seed_initial_admin_on_conn(
    conn: &mut sqlx::MySqlConnection,
    prefix: &str,
    password: Option<&str>,
    generate_if_missing: bool,
) -> Result<Option<SeedAdminOutcome>> {
    let users_tbl = prefixed_table(prefix, "users")?;
    let groups_tbl = prefixed_table(prefix, "user_groups")?;

    let count_sql = format!("SELECT COUNT(*) FROM {users_tbl} WHERE is_admin = 1");
    let count: i64 = sqlx::query_scalar(&count_sql)
        .fetch_one(&mut *conn)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "count existing admin users".to_string(),
            source,
        })?;

    if count > 0 {
        return Ok(None);
    }

    let (raw_pw, generated_password) = match password.filter(|p| !p.is_empty()) {
        Some(pw) => (pw.to_string(), None),
        None if generate_if_missing => {
            let generated = generate_random_admin_password();
            (generated.clone(), Some(generated))
        }
        None => return Ok(None),
    };

    if raw_pw.len() > 72 {
        warn!("AC_INIT_ADMIN_PASSWORD exceeds bcrypt 72-byte limit and will be truncated");
    }

    let pw_for_hash = raw_pw.clone();
    let hash = tokio::task::spawn_blocking(move || bcrypt::hash(pw_for_hash, bcrypt::DEFAULT_COST))
        .await
        .map_err(|err| StackToolsError::PasswordHash(err.to_string()))?
        .map_err(|err| StackToolsError::PasswordHash(err.to_string()))?;

    let has_group_sql = format!("SELECT COUNT(*) FROM {groups_tbl} WHERE id = 1");
    let has_admin_group: i64 = sqlx::query_scalar(&has_group_sql)
        .fetch_one(&mut *conn)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "check admin user group".to_string(),
            source,
        })?;
    let group_id: Option<i32> = if has_admin_group > 0 { Some(1) } else { None };

    let insert_sql = format!(
        "INSERT INTO {users_tbl} \
         (`kc_sub`, `email`, `username`, `is_admin`, `group_id`, `admin_username`, `admin_password_hash`, \
          `local_password_hash`, `local_remember_token`, `local_remember_expiry`, `lang_pref`, \
          `kc_refresh_token`, `kc_token_expiry`, `created_at`, `updated_at`) \
         VALUES (NULL, NULL, NULL, 1, ?, 'admin', ?, NULL, NULL, NULL, 'en', NULL, 0, NOW(), NOW())"
    );
    sqlx::query(&insert_sql)
        .bind(group_id)
        .bind(&hash)
        .execute(&mut *conn)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "insert initial local super-admin".to_string(),
            source,
        })?;

    info!(
        generated = generated_password.is_some(),
        "seeded initial local super-admin account 'admin'"
    );

    Ok(Some(SeedAdminOutcome { generated_password }))
}

/// First-run and per-deploy idempotent bootstrap matching `sql/bootstrap.php`:
///
/// 1. Ensures `uploads/` exists and copies missing `.dist` JSON files.
/// 2. Acquires the MySQL bootstrap advisory lock (`ac_bootstrap_<md5>`).
/// 3. If `{prefix}users` is missing, imports `sql/schema.sql` with `{prefix}` substituted.
/// 4. If 0 `is_admin = 1` accounts exist, seeds initial local super-admin `'admin'`.
/// 5. Releases the bootstrap lock and runs tracked migrations (baselining legacy `migration_*.sql`
///    when `schema.sql` was freshly imported, and applying `sql/migrations/*.sql` such as `026_sessions.sql`).
pub async fn run_bootstrap(pool: &MySqlPool, opts: &BootstrapOptions) -> Result<BootstrapReport> {
    validate_table_prefix(&opts.prefix)?;
    let (created_uploads_dir, seeded_dist_files) =
        ensure_filesystem_bootstrap(&opts.root_dir, opts.seed_dist_files)?;

    let mut conn = pool.acquire().await.map_err(|source| StackToolsError::Database {
        context: "acquire MySQL connection for bootstrap".to_string(),
        source,
    })?;

    let lock_name = bootstrap_lock_name(&opts.db_name, &opts.prefix);
    let acquired: Option<i64> = sqlx::query_scalar("SELECT GET_LOCK(?, ?)")
        .bind(&lock_name)
        .bind(opts.lock_timeout_secs)
        .fetch_one(&mut *conn)
        .await
        .map_err(|source| StackToolsError::Database {
            context: format!("acquire bootstrap advisory lock {lock_name}"),
            source,
        })?;

    if acquired != Some(1) {
        return Err(StackToolsError::LockTimeout {
            lock_name,
            timeout_secs: opts.lock_timeout_secs,
        });
    }

    let bootstrap_step = async {
        let users_table_name = format!("{}users", opts.prefix);
        let table_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM information_schema.tables \
             WHERE table_schema = ? AND table_name = ?",
        )
        .bind(&opts.db_name)
        .bind(&users_table_name)
        .fetch_one(&mut *conn)
        .await
        .map_err(|source| StackToolsError::Database {
            context: "check whether users table exists".to_string(),
            source,
        })?;

        let imported_schema = if table_count == 0 {
            let schema_path = opts.sql_dir.join("schema.sql");
            let schema_raw =
                std::fs::read_to_string(&schema_path).map_err(|source| StackToolsError::Io {
                    path: schema_path,
                    source,
                })?;
            let rendered = apply_prefix(&schema_raw, &opts.prefix)?;
            for stmt in split_sql_statements(&rendered) {
                conn.execute(sqlx::raw_sql(&stmt))
                    .await
                    .map_err(|source| StackToolsError::MigrationStatement {
                        migration: "schema.sql".to_string(),
                        source,
                    })?;
            }
            info!("imported fresh schema.sql");
            true
        } else {
            false
        };

        let admin_outcome = seed_initial_admin_on_conn(
            &mut conn,
            &opts.prefix,
            opts.init_admin_password.as_deref(),
            opts.generate_admin_password_if_missing,
        )
        .await?;

        Ok((imported_schema, admin_outcome))
    }
    .await;

    if let Err(err) = sqlx::query("SELECT RELEASE_LOCK(?)")
        .bind(&lock_name)
        .execute(&mut *conn)
        .await
    {
        warn!(error = %err, lock = %lock_name, "failed to release bootstrap advisory lock");
    }
    drop(conn);

    let (imported_schema, admin_outcome) = bootstrap_step?;

    let migrations = if imported_schema {
        // Fresh schema.sql already contains legacy sql/migration_*.sql changes: baseline those,
        // then apply post-schema migrations in sql/migrations/*.sql (e.g. 026_sessions.sql).
        let mut baseline_opts =
            MigrateOptions::new(&opts.db_name, &opts.prefix, &opts.sql_dir);
        baseline_opts.baseline = true;
        baseline_opts.ensure_sessions_table = false;
        let mut combined =
            run_migrations_internal(pool, &baseline_opts, Some(MigrationSource::RootLegacy))
                .await?;

        let mut apply_opts = MigrateOptions::new(&opts.db_name, &opts.prefix, &opts.sql_dir);
        apply_opts.baseline = false;
        apply_opts.ensure_sessions_table = true;
        let modern =
            run_migrations_internal(pool, &apply_opts, Some(MigrationSource::MigrationsDir))
                .await?;

        combined.applied.extend(modern.applied);
        combined.baselined.extend(modern.baselined);
        combined.skipped.extend(modern.skipped);
        combined
    } else {
        let migrate_opts = MigrateOptions::new(&opts.db_name, &opts.prefix, &opts.sql_dir);
        run_migrations(pool, &migrate_opts).await?
    };

    Ok(BootstrapReport {
        created_uploads_dir,
        seeded_dist_files,
        imported_schema,
        seeded_admin: admin_outcome.is_some(),
        generated_admin_password: admin_outcome.and_then(|o| o.generated_password),
        migrations,
    })
}
