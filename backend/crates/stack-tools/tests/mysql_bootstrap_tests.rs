use std::path::PathBuf;
use std::time::Duration;

use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions};
use sqlx::{MySqlPool, Row};
use stack_tools::{
    BootstrapOptions, MigrateOptions, run_bootstrap, run_migrations, validate_table_prefix,
};
use tempfile::TempDir;

fn repo_root() -> PathBuf {
    // crates/stack-tools -> crates -> backend -> alteredcore-website
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("crates dir")
        .parent()
        .expect("backend dir")
        .parent()
        .expect("alteredcore-website dir")
        .to_path_buf()
}

fn env_truthy(key: &str) -> bool {
    std::env::var(key)
        .map(|v| {
            matches!(
                v.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        })
        .unwrap_or(false)
}

fn test_database_url(test_name: &str) -> Option<String> {
    match std::env::var("TEST_DATABASE_URL") {
        Ok(val) if !val.trim().is_empty() => Some(val.trim().to_string()),
        _ if env_truthy("CI") || env_truthy("REQUIRE_MYSQL_TESTS") => {
            panic!(
                "{test_name} requires TEST_DATABASE_URL in CI (or when REQUIRE_MYSQL_TESTS=1); refusing to skip silently"
            );
        }
        _ => {
            eprintln!("SKIPPING {test_name}: TEST_DATABASE_URL is not set");
            None
        }
    }
}

fn extract_db_name(url: &str) -> String {
    let parsed = url::Url::parse(url).expect("valid TEST_DATABASE_URL");
    let db = parsed.path().trim_start_matches('/').trim();
    assert!(
        !db.is_empty(),
        "TEST_DATABASE_URL must specify a database name in the path"
    );
    db.to_string()
}

async fn connect_pool(url: &str) -> MySqlPool {
    let opts: MySqlConnectOptions = url
        .parse::<MySqlConnectOptions>()
        .expect("parse TEST_DATABASE_URL")
        .charset("utf8mb4");
    MySqlPoolOptions::new()
        .max_connections(5)
        .acquire_timeout(Duration::from_secs(15))
        .connect_with(opts)
        .await
        .expect("connect to live MySQL 8.0")
}

async fn drop_prefixed_tables(pool: &MySqlPool, db_name: &str, prefix: &str) {
    validate_table_prefix(prefix).expect("valid test prefix");
    let rows = sqlx::query(
        "SELECT CAST(table_name AS CHAR) FROM information_schema.tables \
         WHERE table_schema = ? AND LEFT(table_name, CHAR_LENGTH(?)) = ?",
    )
    .bind(db_name)
    .bind(prefix)
    .bind(prefix)
    .fetch_all(pool)
    .await
    .expect("list prefixed tables");

    if rows.is_empty() {
        return;
    }

    let mut conn = pool.acquire().await.expect("acquire cleanup conn");
    sqlx::query("SET FOREIGN_KEY_CHECKS = 0")
        .execute(&mut *conn)
        .await
        .expect("disable FK checks");
    for row in rows {
        let name: String = row.try_get(0).expect("table_name string");
        // Double-check prefix safety before interpolating identifier.
        assert!(name.starts_with(prefix) && !name.contains('`'));
        let drop_sql = format!("DROP TABLE IF EXISTS `{name}`");
        sqlx::query(&drop_sql)
            .execute(&mut *conn)
            .await
            .unwrap_or_else(|e| panic!("drop `{name}` failed: {e}"));
    }
    sqlx::query("SET FOREIGN_KEY_CHECKS = 1")
        .execute(&mut *conn)
        .await
        .expect("re-enable FK checks");
}

async fn table_exists(pool: &MySqlPool, db_name: &str, table_name: &str) -> bool {
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM information_schema.tables \
         WHERE table_schema = ? AND table_name = ?",
    )
    .bind(db_name)
    .bind(table_name)
    .fetch_one(pool)
    .await
    .expect("query information_schema.tables");
    count > 0
}

fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) {
    std::fs::create_dir_all(dst).expect("create dir");
    for entry in std::fs::read_dir(src).expect("read dir") {
        let entry = entry.expect("dir entry");
        let path = entry.path();
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_recursive(&path, &target);
        } else {
            std::fs::copy(&path, &target).expect("copy sql file");
        }
    }
}

#[tokio::test]
async fn bootstrap_and_migrations_are_idempotent_on_real_mysql() {
    let Some(url) = test_database_url("bootstrap_and_migrations_are_idempotent_on_real_mysql")
    else {
        return;
    };
    let db_name = extract_db_name(&url);
    let prefix = "t_bs1_";
    let pool = connect_pool(&url).await;
    drop_prefixed_tables(&pool, &db_name, prefix).await;

    let tmp_root = TempDir::new().expect("tempdir");
    let sql_dir = repo_root().join("sql");
    let mut opts = BootstrapOptions::new(&db_name, prefix, tmp_root.path());
    opts.sql_dir = sql_dir.clone();
    opts.init_admin_password = Some("InitAdminPass123!".into());
    opts.generate_admin_password_if_missing = false;

    // 1. First bootstrap imports schema, seeds initial admin, baselines legacy migrations, applies 026_sessions.sql
    let r1 = run_bootstrap(&pool, &opts)
        .await
        .expect("first run_bootstrap succeeds");
    assert!(r1.created_uploads_dir);
    assert!(r1.imported_schema);
    assert!(r1.seeded_admin);
    assert!(r1.generated_admin_password.is_none());
    assert!(
        r1.migrations.baselined.len() >= 24,
        "expected legacy migration_*.sql files to be baselined, got {:?}",
        r1.migrations.baselined
    );
    assert!(
        r1.migrations
            .applied
            .iter()
            .any(|m| m == "026_sessions.sql"),
        "expected 026_sessions.sql to be applied, got {:?}",
        r1.migrations.applied
    );

    // 2. Verify core tables exist with expected prefix
    for tbl in ["sessions", "schema_migrations", "users", "user_groups"] {
        let full = format!("{prefix}{tbl}");
        assert!(
            table_exists(&pool, &db_name, &full).await,
            "table `{full}` must exist after bootstrap"
        );
    }

    // 3. Verify group 1 and initial admin user exist with valid bcrypt hash
    let group_count: i64 =
        sqlx::query_scalar(&format!("SELECT COUNT(*) FROM `{prefix}user_groups` WHERE id = 1"))
            .fetch_one(&pool)
            .await
            .expect("count group 1");
    assert_eq!(group_count, 1, "group 1 must exist after schema import");

    let admin_row = sqlx::query(&format!(
        "SELECT admin_username, is_admin, group_id, admin_password_hash \
         FROM `{prefix}users` WHERE admin_username = 'admin' LIMIT 1"
    ))
    .fetch_one(&pool)
    .await
    .expect("initial admin row must exist");
    let is_admin: i8 = admin_row.try_get("is_admin").expect("is_admin");
    let group_id: Option<i32> = admin_row.try_get("group_id").expect("group_id");
    let hash: String = admin_row
        .try_get("admin_password_hash")
        .expect("admin_password_hash");
    assert_eq!(is_admin, 1);
    assert_eq!(group_id, Some(1));
    assert!(
        bcrypt::verify("InitAdminPass123!", &hash).expect("verify bcrypt hash"),
        "stored admin bcrypt hash must match AC_INIT_ADMIN_PASSWORD"
    );

    // 4. Verify schema_migrations contains 026_sessions.sql
    let mig_count: i64 = sqlx::query_scalar(&format!(
        "SELECT COUNT(*) FROM `{prefix}schema_migrations` WHERE filename = '026_sessions.sql'"
    ))
    .fetch_one(&pool)
    .await
    .expect("check schema_migrations");
    assert_eq!(mig_count, 1);

    // 5. Second run_bootstrap is a clean no-op
    let r2 = run_bootstrap(&pool, &opts)
        .await
        .expect("second run_bootstrap succeeds");
    assert!(!r2.created_uploads_dir);
    assert!(!r2.imported_schema);
    assert!(!r2.seeded_admin);
    assert!(r2.generated_admin_password.is_none());
    assert!(r2.migrations.applied.is_empty());
    assert!(r2.migrations.baselined.is_empty());
    assert!(
        r2.migrations
            .skipped
            .iter()
            .any(|m| m == "026_sessions.sql")
    );

    // 6. Direct run_migrations is also a clean no-op
    let mig_opts = MigrateOptions::new(&db_name, prefix, &sql_dir);
    let m2 = run_migrations(&pool, &mig_opts)
        .await
        .expect("second run_migrations succeeds");
    assert!(m2.applied.is_empty());
    assert!(m2.baselined.is_empty());
    assert!(m2.skipped.iter().any(|m| m == "026_sessions.sql"));

    drop_prefixed_tables(&pool, &db_name, prefix).await;
    pool.close().await;
}

#[tokio::test]
async fn bootstrap_generates_random_admin_password_when_unset() {
    let Some(url) = test_database_url("bootstrap_generates_random_admin_password_when_unset")
    else {
        return;
    };
    let db_name = extract_db_name(&url);
    let prefix = "t_bs2_";
    let pool = connect_pool(&url).await;
    drop_prefixed_tables(&pool, &db_name, prefix).await;

    let tmp_root = TempDir::new().expect("tempdir");
    let mut opts = BootstrapOptions::new(&db_name, prefix, tmp_root.path());
    opts.sql_dir = repo_root().join("sql");
    opts.init_admin_password = None;
    opts.generate_admin_password_if_missing = true;

    let r1 = run_bootstrap(&pool, &opts)
        .await
        .expect("bootstrap with generated password");
    assert!(r1.imported_schema);
    assert!(r1.seeded_admin);
    let gen_pw = r1
        .generated_admin_password
        .expect("generated password must be returned once");
    assert_eq!(gen_pw.len(), 20);

    let hash: String = sqlx::query_scalar(&format!(
        "SELECT admin_password_hash FROM `{prefix}users` WHERE admin_username = 'admin' LIMIT 1"
    ))
    .fetch_one(&pool)
    .await
    .expect("read generated admin hash");
    assert!(bcrypt::verify(&gen_pw, &hash).expect("verify generated password"));

    // Rerun must not create a second admin or regenerate a password
    let r2 = run_bootstrap(&pool, &opts).await.expect("second bootstrap");
    assert!(!r2.seeded_admin);
    assert!(r2.generated_admin_password.is_none());
    let admin_count: i64 =
        sqlx::query_scalar(&format!("SELECT COUNT(*) FROM `{prefix}users` WHERE is_admin = 1"))
            .fetch_one(&pool)
            .await
            .expect("count admins");
    assert_eq!(admin_count, 1);

    drop_prefixed_tables(&pool, &db_name, prefix).await;
    pool.close().await;
}

#[tokio::test]
async fn run_migrations_applies_new_sql_file_and_skips_on_rerun() {
    let Some(url) = test_database_url("run_migrations_applies_new_sql_file_and_skips_on_rerun")
    else {
        return;
    };
    let db_name = extract_db_name(&url);
    let prefix = "t_bs3_";
    let pool = connect_pool(&url).await;
    drop_prefixed_tables(&pool, &db_name, prefix).await;

    let tmp_root = TempDir::new().expect("tempdir");
    let copied_sql = tmp_root.path().join("sql");
    copy_dir_recursive(&repo_root().join("sql"), &copied_sql);

    let mut opts = BootstrapOptions::new(&db_name, prefix, tmp_root.path());
    opts.sql_dir = copied_sql.clone();
    opts.init_admin_password = Some("TestProbeAdmin123!".into());
    run_bootstrap(&pool, &opts).await.expect("initial bootstrap");

    // Add a new migration 027_test_probe.sql
    let probe_sql = r#"
CREATE TABLE IF NOT EXISTS `{prefix}test_probe` (
    `id` INT PRIMARY KEY,
    `label` VARCHAR(64) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
INSERT INTO `{prefix}test_probe` (`id`, `label`) VALUES (1, 'probe-ok');
"#;
    std::fs::write(
        copied_sql.join("migrations").join("027_test_probe.sql"),
        probe_sql,
    )
    .expect("write probe migration");

    let mig_opts = MigrateOptions::new(&db_name, prefix, &copied_sql);
    let m1 = run_migrations(&pool, &mig_opts)
        .await
        .expect("apply 027_test_probe.sql");
    assert_eq!(m1.applied, vec!["027_test_probe.sql"]);
    assert!(m1.skipped.iter().any(|m| m == "026_sessions.sql"));

    let label: String =
        sqlx::query_scalar(&format!("SELECT label FROM `{prefix}test_probe` WHERE id = 1"))
            .fetch_one(&pool)
            .await
            .expect("read probe row");
    assert_eq!(label, "probe-ok");

    // Re-run skips 027_test_probe.sql without re-executing INSERT (which would duplicate PK 1!)
    let m2 = run_migrations(&pool, &mig_opts)
        .await
        .expect("rerun skips 027_test_probe.sql");
    assert!(m2.applied.is_empty());
    assert!(m2.skipped.iter().any(|m| m == "027_test_probe.sql"));

    drop_prefixed_tables(&pool, &db_name, prefix).await;
    pool.close().await;
}
