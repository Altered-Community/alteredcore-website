//! Installs the current schema without table prefix in the empty `DATABASE_URL` database, for `sql!`
//! (`backend/sqlx-prepare.sh`).

use std::path::PathBuf;

use stack_tools::{BootstrapOptions, run_bootstrap};

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let url = std::env::var("DATABASE_URL")?;
    let db_name = url::Url::parse(&url)?.path().trim_start_matches('/').to_string();
    let site_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let work = tempfile::tempdir()?;
    let mut options = BootstrapOptions::new(db_name, "", work.path());
    options.sql_dir = site_root.join("sql");
    options.seed_dist_files = false;
    options.generate_admin_password_if_missing = false;
    let pool = sqlx::MySqlPool::connect(&url).await?;
    run_bootstrap(&pool, &options).await?;
    Ok(())
}
