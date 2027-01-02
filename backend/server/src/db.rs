pub mod settings;

use std::borrow::Cow;
use std::time::Duration;

use anyhow::{Context, Result};
use sqlx::pool::PoolConnection;
use sqlx::{Connection, MySql, MySqlConnection, MySqlPool};
use sqlx::mysql::{MySqlConnectOptions, MySqlPoolOptions};

use crate::config::DbConfig;

/// Detaches and closes a pooled MySQL connection if dropped without releasing/defusing,
/// guaranteeing a cancelled `GET_LOCK` future never returns a locked session to the pool.
struct DetachOnDrop {
    conn: Option<PoolConnection<MySql>>,
}

impl DetachOnDrop {
    fn new(conn: PoolConnection<MySql>) -> Self {
        Self { conn: Some(conn) }
    }

    fn conn_mut(&mut self) -> &mut MySqlConnection {
        self.conn.as_mut().expect("connection present")
    }

    fn take(mut self) -> PoolConnection<MySql> {
        self.conn.take().expect("connection present")
    }
}

impl Drop for DetachOnDrop {
    fn drop(&mut self) {
        if let Some(conn) = self.conn.take() {
            detach_and_close(conn);
        }
    }
}

fn detach_and_close(conn: PoolConnection<MySql>) {
    let raw = conn.detach();
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        handle.spawn(async move {
            let _ = raw.close().await;
        });
    }
}

/// RAII guard for a MySQL advisory lock (`GET_LOCK(name, timeout)`).
///
/// Always call [`Self::release`] on the normal completion path to run `RELEASE_LOCK` and
/// return the connection cleanly to the pool. If the guard is dropped before release
/// (e.g. because the enclosing request future was cancelled), the connection is detached
/// from the pool and closed asynchronously so the lock is never leaked onto a pooled session.
pub struct AdvisoryLockGuard {
    conn: Option<PoolConnection<MySql>>,
    lock_name: String,
}

impl AdvisoryLockGuard {
    /// Acquire `GET_LOCK(lock_name, timeout_secs)` on a dedicated connection.
    /// Returns `Ok(None)` when the lock was not acquired within the timeout.
    pub async fn acquire(
        pool: &MySqlPool,
        lock_name: impl Into<String>,
        timeout_secs: u64,
    ) -> Result<Option<Self>> {
        let lock_name = lock_name.into();
        let conn = pool.acquire().await.context("acquire DB connection for advisory lock")?;
        let mut guarded = DetachOnDrop::new(conn);
        let acquired: Option<i64> = sqlx::query_scalar("SELECT GET_LOCK(?, ?)")
            .bind(&lock_name)
            .bind(timeout_secs as i64)
            .fetch_one(guarded.conn_mut())
            .await
            .context("execute GET_LOCK")?;
        if acquired == Some(1) {
            Ok(Some(Self {
                conn: Some(guarded.take()),
                lock_name,
            }))
        } else {
            // Lock was definitely not acquired; return clean connection to pool.
            let clean = guarded.take();
            drop(clean);
            Ok(None)
        }
    }

    pub fn conn_mut(&mut self) -> &mut MySqlConnection {
        self.conn.as_mut().expect("advisory lock connection present")
    }

    /// Explicitly release the MySQL advisory lock and return the connection to the pool.
    /// If `RELEASE_LOCK` fails, the connection is detached and closed instead of returned locked.
    pub async fn release(mut self) {
        let Some(mut conn) = self.conn.take() else {
            return;
        };
        let res = sqlx::query_scalar::<_, Option<i64>>("SELECT RELEASE_LOCK(?)")
            .bind(&self.lock_name)
            .fetch_one(&mut *conn)
            .await;
        match res {
            Ok(Some(1)) => drop(conn),
            _ => detach_and_close(conn),
        }
    }
}

impl Drop for AdvisoryLockGuard {
    fn drop(&mut self) {
        if let Some(conn) = self.conn.take() {
            detach_and_close(conn);
        }
    }
}

/// MySQL 8.0 / MariaDB 10.11+ database handle with validated dynamic `{prefix}` support.
#[derive(Debug, Clone)]
pub struct Database {
    pool: MySqlPool,
    prefix: String,
}

impl Database {
    pub async fn connect(cfg: &DbConfig) -> Result<Self> {
        DbConfig::validate_prefix(&cfg.prefix)?;
        let url = cfg.connection_url();
        let opts: MySqlConnectOptions = url
            .parse::<MySqlConnectOptions>()
            .context("invalid MySQL connection URL")?
            .charset("utf8mb4");

        let pool = MySqlPoolOptions::new()
            .max_connections(cfg.max_connections)
            .acquire_timeout(Duration::from_secs(cfg.connect_timeout_secs))
            .connect_with(opts)
            .await
            .context("connect to MySQL database")?;

        Ok(Self {
            pool,
            prefix: cfg.prefix.clone(),
        })
    }

    pub fn from_pool(pool: MySqlPool, prefix: String) -> Result<Self> {
        DbConfig::validate_prefix(&prefix)?;
        Ok(Self { pool, prefix })
    }

    pub fn pool(&self) -> &MySqlPool {
        &self.pool
    }

    pub fn prefix(&self) -> &str {
        &self.prefix
    }

    /// Rewrite `{tablename}` placeholders to `` `<prefix>tablename` ``, matching PHP `q()`.
    pub fn q(&self, sql: Sql) -> String {
        rewrite_table_placeholders(&sql.0, &self.prefix)
    }

    /// Ping the database for readiness checks.
    pub async fn ping(&self) -> Result<()> {
        sqlx::query("SELECT 1")
            .execute(&self.pool)
            .await
            .context("database ping failed")?;
        Ok(())
    }
}

/// SQL text checked against the schema at compile time. Only `sql!` builds it, so [`Database::q`] cannot run
/// a query the compiler has not verified.
#[derive(Debug, Clone)]
pub struct Sql(Cow<'static, str>);

impl Sql {
    /// Called by `sql!`, not by hand.
    #[doc(hidden)]
    pub const fn checked(template: &'static str) -> Self {
        Self(Cow::Borrowed(template))
    }

    /// Called by `sql!`, not by hand: fills the varying parts in order, as the macro did to check them.
    #[doc(hidden)]
    pub fn assembled(template: &'static str, parts: &[(&str, Cow<'static, str>)]) -> Self {
        let sql = parts.iter().fold(template.to_string(), |sql, (name, value)| {
            sql.replace(&format!("{{{name}}}"), value)
        });
        Self(Cow::Owned(sql))
    }
}

/// `?,?,…`, the list `sql!` writes for `placeholders(n)`.
pub fn placeholders(n: usize) -> String {
    vec!["?"; n].join(",")
}

/// Pure SQL `{tablename}` placeholder rewriter delegating to `stack_tools::rewrite_table_placeholders`.
pub fn rewrite_table_placeholders(sql: &str, prefix: &str) -> String {
    stack_tools::rewrite_table_placeholders(sql, prefix).expect("validated DB_PREFIX")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrite_table_placeholders_with_and_without_prefix() {
        assert_eq!(
            rewrite_table_placeholders("SELECT * FROM {users} JOIN {user_groups} ON id = 1", "dev_"),
            "SELECT * FROM `dev_users` JOIN `dev_user_groups` ON id = 1"
        );
        assert_eq!(
            rewrite_table_placeholders("SELECT * FROM {site_settings}", ""),
            "SELECT * FROM `site_settings`"
        );
        // Does not touch uppercase or numeric braces (e.g. JSON or other placeholders).
        assert_eq!(
            rewrite_table_placeholders("SELECT '{prefix}' FROM {news}", "p_"),
            "SELECT '`p_prefix`' FROM `p_news`"
        );
        assert_eq!(
            rewrite_table_placeholders("SELECT '{NOT_A_TABLE}' FROM {news}", "p_"),
            "SELECT '{NOT_A_TABLE}' FROM `p_news`"
        );
    }
}
