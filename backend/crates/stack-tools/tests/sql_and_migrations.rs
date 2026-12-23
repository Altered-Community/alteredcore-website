use std::path::PathBuf;

use stack_tools::{
    MigrationSource, StackToolsError, apply_prefix, bootstrap_lock_name, discover_migrations,
    ensure_filesystem_bootstrap, generate_random_admin_password, migration_lock_name,
    migration_sort_key, prefixed_table, rewrite_table_placeholders, split_sql_statements,
    validate_table_prefix,
};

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

#[test]
fn split_sql_handles_quotes_escapes_comments_and_prepare_blocks() {
    let script = r#"
-- Leading comment with ; semicolon and 'unclosed quote
SELECT 1--2;
/* Block comment ; ignored */
SELECT/*adjacent*/1;
INSERT INTO `dev_t` (`a``b`, `c`) VALUES ('semi;colon', 'it''s \'escaped\' -- not a comment');
INSERT INTO `dev_t` (x) VALUES ("double;quote \" /* not comment */ ""doubled""");
/*!40101 SET NAMES utf8mb4 */;
SET @s = IF(1=1, 'DO 1; -- inside string', 'DO 2');
PREPARE _stmt FROM @s;
EXECUTE _stmt;
DEALLOCATE PREPARE _stmt;
-- trailing comment without newline at EOF"#;

    let stmts = split_sql_statements(script);
    assert_eq!(stmts.len(), 9, "statements: {stmts:#?}");
    assert_eq!(stmts[0], "SELECT 1--2");
    assert_eq!(stmts[1], "SELECT 1");
    assert!(stmts[2].contains("`a``b`"));
    assert!(stmts[2].contains("'semi;colon'"));
    assert!(stmts[2].contains("'it''s \\'escaped\\' -- not a comment'"));
    assert!(stmts[3].contains("\"double;quote \\\" /* not comment */ \"\"doubled\"\"\""));
    assert_eq!(stmts[4], "/*!40101 SET NAMES utf8mb4 */");
    assert!(stmts[5].contains("'DO 1; -- inside string'"));
    assert_eq!(stmts[6], "PREPARE _stmt FROM @s");
    assert_eq!(stmts[7], "EXECUTE _stmt");
    assert_eq!(stmts[8], "DEALLOCATE PREPARE _stmt");
}

#[test]
fn split_sql_handles_backtick_backslash_and_utf8() {
    // Inside backticks, backslash is literal and does NOT escape the closing backtick.
    let script = "SELECT `col\\` FROM `t`; -- résumé ───\nINSERT INTO t VALUES ('émoji 😄; fin');";
    let stmts = split_sql_statements(script);
    assert_eq!(stmts.len(), 2);
    assert_eq!(stmts[0], "SELECT `col\\` FROM `t`");
    assert_eq!(stmts[1], "INSERT INTO t VALUES ('émoji 😄; fin')");
}

#[test]
fn split_sql_handles_unclosed_comments_and_trailing_statement() {
    let stmts = split_sql_statements("SELECT 1; /* unclosed block comment");
    assert_eq!(stmts, vec!["SELECT 1"]);

    let stmts_exec = split_sql_statements("/*!40101 SET NAMES utf8mb4 */");
    assert_eq!(stmts_exec, vec!["/*!40101 SET NAMES utf8mb4 */"]);

    let stmts_dash_eof = split_sql_statements("SELECT 1\n--");
    assert_eq!(stmts_dash_eof, vec!["SELECT 1"]);
}

#[test]
fn prefix_validation_and_rewriting() {
    assert!(validate_table_prefix("").is_ok());
    assert!(validate_table_prefix("dev_").is_ok());
    assert!(validate_table_prefix("Ac_Prod_2026_").is_ok());

    for bad in ["dev-1", "dev; DROP TABLE users;", "dev`", "dev ", "é_"] {
        assert!(
            matches!(validate_table_prefix(bad), Err(StackToolsError::InvalidPrefix(_))),
            "expected InvalidPrefix for {bad:?}"
        );
    }

    assert_eq!(
        apply_prefix("CREATE TABLE `{prefix}users` (id INT);", "dev_").unwrap(),
        "CREATE TABLE `dev_users` (id INT);"
    );
    assert_eq!(
        apply_prefix("CREATE TABLE `{prefix}users` (id INT);", "").unwrap(),
        "CREATE TABLE `users` (id INT);"
    );

    assert_eq!(
        rewrite_table_placeholders("SELECT * FROM {users} JOIN {user_groups} ON id = 1", "dev_")
            .unwrap(),
        "SELECT * FROM `dev_users` JOIN `dev_user_groups` ON id = 1"
    );
    assert_eq!(
        rewrite_table_placeholders("SELECT '{NOT_A_TABLE}' FROM {site_settings}", "").unwrap(),
        "SELECT '{NOT_A_TABLE}' FROM `site_settings`"
    );

    assert_eq!(prefixed_table("dev_", "nav_items").unwrap(), "`dev_nav_items`");
    assert!(matches!(
        prefixed_table("dev_", "NavItems"),
        Err(StackToolsError::InvalidTableName(_))
    ));
    assert!(matches!(
        prefixed_table("dev_", ""),
        Err(StackToolsError::InvalidTableName(_))
    ));
}

#[test]
fn migration_ordering_places_modern_numbered_migrations_after_legacy() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("migration_025_indexes.sql"), "DO 1;").unwrap();
    std::fs::write(dir.path().join("migration_005_nav.sql"), "DO 1;").unwrap();
    std::fs::write(dir.path().join("migration_005_drop.sql"), "DO 1;").unwrap();
    std::fs::write(dir.path().join("migration_001_init.sql"), "DO 1;").unwrap();
    std::fs::write(dir.path().join("schema.sql"), "DO 1;").unwrap();
    std::fs::write(dir.path().join("readme.txt"), "ignored").unwrap();

    let sub = dir.path().join("migrations");
    std::fs::create_dir(&sub).unwrap();
    std::fs::write(sub.join("027_future.sql"), "DO 1;").unwrap();
    std::fs::write(sub.join("026_sessions.sql"), "DO 1;").unwrap();
    std::fs::write(sub.join("zzz_unnumbered.sql"), "DO 1;").unwrap();

    let found = discover_migrations(dir.path()).unwrap();
    let names: Vec<&str> = found.iter().map(|m| m.name.as_str()).collect();
    assert_eq!(
        names,
        vec![
            "migration_001_init.sql",
            "migration_005_drop.sql",
            "migration_005_nav.sql",
            "migration_025_indexes.sql",
            "026_sessions.sql",
            "027_future.sql",
            "zzz_unnumbered.sql",
        ]
    );
    assert_eq!(found[0].source, MigrationSource::RootLegacy);
    assert_eq!(found[4].source, MigrationSource::MigrationsDir);
    assert!(migration_sort_key("migration_025_x.sql") < migration_sort_key("026_sessions.sql"));
}

#[test]
fn lock_names_match_php_formats_and_mysql_length_limit() {
    let mig_lock = migration_lock_name("alteredcore", "dev_");
    assert!(mig_lock.starts_with("ac_migrate_"));
    assert_eq!(mig_lock.len(), "ac_migrate_".len() + 32);
    assert!(mig_lock.len() <= 64);
    assert_ne!(mig_lock, migration_lock_name("alteredcore", ""));

    let boot_lock = bootstrap_lock_name("alteredcore", "dev_");
    assert!(boot_lock.starts_with("ac_bootstrap_"));
    assert_eq!(boot_lock.len(), "ac_bootstrap_".len() + 16);
    assert!(boot_lock.len() <= 64);
}

#[test]
fn filesystem_bootstrap_creates_uploads_and_seeds_dist_without_overwriting() {
    let root = tempfile::tempdir().unwrap();
    std::fs::create_dir_all(root.path().join("data")).unwrap();
    std::fs::write(
        root.path().join("data/tinymce_shortcodes.json.dist"),
        r#"{"default":true}"#,
    )
    .unwrap();

    let feat_data = root.path().join("features/cards/data");
    std::fs::create_dir_all(&feat_data).unwrap();
    std::fs::write(feat_data.join("format.json.dist"), r#"{"v":1}"#).unwrap();
    std::fs::write(feat_data.join("existing.json.dist"), r#"{"v":"dist"}"#).unwrap();
    std::fs::write(feat_data.join("existing.json"), r#"{"v":"custom"}"#).unwrap();

    let (created_uploads, seeded) = ensure_filesystem_bootstrap(root.path(), true).unwrap();
    assert!(created_uploads);
    assert!(root.path().join("uploads").is_dir());
    assert_eq!(seeded.len(), 2);
    assert_eq!(
        std::fs::read_to_string(root.path().join("data/tinymce_shortcodes.json")).unwrap(),
        r#"{"default":true}"#
    );
    assert_eq!(
        std::fs::read_to_string(feat_data.join("format.json")).unwrap(),
        r#"{"v":1}"#
    );
    // Existing customized JSON must never be overwritten.
    assert_eq!(
        std::fs::read_to_string(feat_data.join("existing.json")).unwrap(),
        r#"{"v":"custom"}"#
    );

    // Second run is a clean no-op.
    let (created_again, seeded_again) = ensure_filesystem_bootstrap(root.path(), true).unwrap();
    assert!(!created_again);
    assert!(seeded_again.is_empty());
}

#[test]
fn random_admin_password_is_20_url_safe_chars() {
    let p1 = generate_random_admin_password();
    let p2 = generate_random_admin_password();
    assert_eq!(p1.len(), 20);
    assert_eq!(p2.len(), 20);
    assert_ne!(p1, p2);
    assert!(
        p1.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    );
}

#[test]
fn real_repo_sql_schema_and_migrations_parse_cleanly() {
    let sql_dir = repo_root().join("sql");
    if !sql_dir.is_dir() {
        return;
    }

    let schema_raw = std::fs::read_to_string(sql_dir.join("schema.sql")).unwrap();
    let schema_sql = apply_prefix(&schema_raw, "dev_").unwrap();
    assert!(!schema_sql.contains("{prefix}"));
    let schema_stmts = split_sql_statements(&schema_sql);
    assert!(
        schema_stmts.len() >= 25,
        "expected >= 25 statements in schema.sql, got {}",
        schema_stmts.len()
    );
    assert!(
        schema_stmts
            .iter()
            .any(|s| s.contains("CREATE TABLE IF NOT EXISTS `dev_users`"))
    );
    assert!(
        schema_stmts
            .iter()
            .any(|s| s.contains("CREATE TABLE IF NOT EXISTS `dev_nav_items`"))
    );

    let migrations = discover_migrations(&sql_dir).unwrap();
    assert!(
        migrations.len() >= 25,
        "expected >= 25 repo migrations, found {}",
        migrations.len()
    );
    assert_eq!(
        migrations.last().map(|m| m.name.as_str()),
        Some("026_sessions.sql")
    );

    for mf in &migrations {
        let raw = std::fs::read_to_string(&mf.path).unwrap();
        let rendered = apply_prefix(&raw, "dev_").unwrap();
        assert!(
            !rendered.contains("{prefix}"),
            "leftover {{prefix}} in {}",
            mf.name
        );
        let stmts = split_sql_statements(&rendered);
        for s in &stmts {
            assert!(!s.trim().is_empty());
        }
    }
}
