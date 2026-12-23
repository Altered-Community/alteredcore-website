//! Database bootstrap, tracked SQL migrations, local stack seeding, and SSRF-safe production
//! mirroring for AlteredCore.
//!
//! Replaces the legacy PHP CLI scripts (`sql/{bootstrap,migrate,split}.php` and
//! `docker/stack/{seed,seed-decks,mirror-prod}.php`) so the unified Rust binary can expose
//! `migrate`, `seed`, `seed-decks`, and `mirror-prod` subcommands with zero PHP runtime.

pub mod error;
pub mod migrate;
pub mod mirror;
pub mod prefix;
pub mod seed;
pub mod seed_decks;
pub mod sql_split;

pub use error::{Result, StackToolsError};
pub use migrate::{
    BootstrapOptions, BootstrapReport, EMBEDDED_SESSIONS_MIGRATION_NAME,
    EMBEDDED_SESSIONS_MIGRATION_SQL, MigrateOptions, MigrateReport, MigrationFile, MigrationSource,
    SeedAdminOutcome, bootstrap_lock_name, discover_migrations, ensure_database_exists,
    ensure_filesystem_bootstrap, generate_random_admin_password, migration_lock_name,
    migration_sort_key, run_bootstrap, run_migrations, seed_initial_admin,
};
pub use mirror::{
    DEFAULT_MAX_ASSET_BYTES, DEFAULT_MIRROR_SOURCE, DEFAULT_MIRROR_TIMEOUT_SECS,
    MIRROR_SETTING_KEY, MIRROR_USER_AGENT, MIRROR_VERSION, MirrorConfig, MirrorReport,
    download_plugin_assets, download_upload_assets, fetch_mirror_data, run_mirror_prod,
    run_mirror_prod_with_resolver, write_mirror_data,
};
pub use prefix::{
    apply_prefix, get_setting, prefixed_table, rewrite_table_placeholders, save_setting,
    validate_table_prefix,
};
pub use seed::{
    NavMenuChild, NavMenuTop, SEED_LOGO_PATH, SEED_SETTING_KEY, SEED_SITE_NAME, SEED_VERSION,
    SeedOptions, SeedReport, default_seed_menu, is_external_url, run_seed,
};
pub use seed_decks::{
    DEFAULT_SEED_DECKS_PASSWORD, DEFAULT_SEED_DECKS_SCOPE, DEFAULT_SEED_DECKS_TIMEOUT_SECS,
    DEFAULT_SEED_DECKS_USERNAME, SeedDeckFailure, SeedDecksConfig, SeedDecksReport,
    load_community_decks, run_seed_decks, run_seed_decks_with_decks,
};
pub use sql_split::split_sql_statements;
