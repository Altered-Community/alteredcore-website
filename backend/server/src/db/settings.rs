use std::collections::HashMap;
use std::time::{Duration, Instant};

use anyhow::{Context, Result};
use sql_macros::sql;
use sqlx::Row;
use tokio::sync::{Mutex, RwLock};
use tracing::warn;

use crate::db::Database;

const DEFAULT_CACHE_TTL: Duration = Duration::from_secs(30);

#[derive(Debug)]
struct CachedMap {
    values: HashMap<String, String>,
    loaded_at: Instant,
}

/// Thread-safe KV cache over `{prefix}site_settings`.
/// Supports both MySQL-backed refresh/write-through and pure in-memory snapshots for tests.
#[derive(Debug)]
pub struct SettingsCache {
    db: Option<Database>,
    ttl: Duration,
    inner: RwLock<Option<CachedMap>>,
    reload_lock: Mutex<()>,
}

impl SettingsCache {
    pub fn new(db: Option<Database>) -> Self {
        Self {
            db,
            ttl: DEFAULT_CACHE_TTL,
            inner: RwLock::new(None),
            reload_lock: Mutex::new(()),
        }
    }

    pub fn from_in_memory(values: HashMap<String, String>) -> Self {
        Self {
            db: None,
            ttl: Duration::from_secs(3600 * 24),
            inner: RwLock::new(Some(CachedMap {
                values,
                loaded_at: Instant::now(),
            })),
            reload_lock: Mutex::new(()),
        }
    }

    fn apply_set_to_cache(
        guard: &mut Option<CachedMap>,
        has_db: bool,
        key: &str,
        value: Option<&str>,
    ) {
        if let Some(entry) = guard.as_mut() {
            entry
                .values
                .insert(key.to_string(), value.unwrap_or("").to_string());
        } else if !has_db {
            let mut values = HashMap::new();
            values.insert(key.to_string(), value.unwrap_or("").to_string());
            *guard = Some(CachedMap {
                values,
                loaded_at: Instant::now(),
            });
        }
        // When `guard` is `None` and `has_db` is `true`, leave it `None` so the next `all()`
        // loads the complete table instead of caching a single-key partial map.
    }

    /// Return a cloned snapshot of all `site_settings`, refreshing from MySQL if stale.
    /// Coalesces concurrent cold/expired reloads via `reload_lock`.
    pub async fn all(&self) -> HashMap<String, String> {
        {
            let guard = self.inner.read().await;
            if let Some(ref cached) = *guard
                && (self.db.is_none() || cached.loaded_at.elapsed() < self.ttl)
            {
                return cached.values.clone();
            }
        }

        let Some(ref db) = self.db else {
            return HashMap::new();
        };

        let _reload = self.reload_lock.lock().await;
        {
            let guard = self.inner.read().await;
            if let Some(ref cached) = *guard
                && cached.loaded_at.elapsed() < self.ttl
            {
                return cached.values.clone();
            }
        }

        match self.load_from_db(db).await {
            Ok(map) => {
                let mut guard = self.inner.write().await;
                *guard = Some(CachedMap {
                    values: map.clone(),
                    loaded_at: Instant::now(),
                });
                map
            }
            Err(err) => {
                warn!(error = %err, "failed to load site_settings from MySQL");
                let guard = self.inner.read().await;
                guard
                    .as_ref()
                    .map(|c| c.values.clone())
                    .unwrap_or_default()
            }
        }
    }

    /// Read one setting with a fallback default (matching PHP `getSetting($key, $default)`).
    pub async fn get(&self, key: &str, default: &str) -> String {
        let map = self.all().await;
        map.get(key)
            .cloned()
            .unwrap_or_else(|| default.to_string())
    }

    /// Upsert a setting in MySQL (when connected) and update the in-memory cache immediately.
    pub async fn set(&self, key: &str, value: Option<&str>) -> Result<()> {
        self.set_many(&[(key, value)]).await
    }

    /// Atomically upsert multiple settings in a single MySQL transaction (when connected)
    /// and apply all updates to the in-memory cache only after commit.
    pub async fn set_many(&self, pairs: &[(&str, Option<&str>)]) -> Result<()> {
        if pairs.is_empty() {
            return Ok(());
        }
        if let Some(ref db) = self.db {
            let sql = db.q(sql!(
                "INSERT INTO {site_settings} (`key`, `value`) VALUES (?, ?) \
                 ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)"
            ));
            let mut tx = db
                .pool()
                .begin()
                .await
                .context("begin site_settings transaction")?;
            for &(key, value) in pairs {
                sqlx::query(&sql)
                    .bind(key)
                    .bind(value)
                    .execute(&mut *tx)
                    .await
                    .with_context(|| format!("save site_setting {key}"))?;
            }
            tx.commit()
                .await
                .context("commit site_settings transaction")?;
        }
        // Strict lock order (`reload_lock` -> `inner`) prevents an in-flight stale `all()`
        // reload from overwriting this write-through update.
        let _reload = self.reload_lock.lock().await;
        let mut guard = self.inner.write().await;
        let has_db = self.db.is_some();
        for &(key, value) in pairs {
            Self::apply_set_to_cache(&mut guard, has_db, key, value);
        }
        Ok(())
    }

    /// Force the next read to reload from MySQL.
    pub async fn invalidate(&self) {
        if self.db.is_some() {
            let _reload = self.reload_lock.lock().await;
            let mut guard = self.inner.write().await;
            *guard = None;
        }
    }

    async fn load_from_db(&self, db: &Database) -> Result<HashMap<String, String>> {
        let rows = sqlx::query(&db.q(sql!("SELECT `key`, `value` FROM {site_settings}")))
            .fetch_all(db.pool())
            .await?;
        let mut map = HashMap::with_capacity(rows.len());
        for row in rows {
            let k: String = row.try_get(0)?;
            let v: Option<String> = row.try_get(1)?;
            map.insert(k, v.unwrap_or_default());
        }
        Ok(map)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn in_memory_settings_get_and_set() {
        let cache = SettingsCache::from_in_memory(HashMap::from([(
            "site_name".to_string(),
            "Altered Re:Union".to_string(),
        )]));
        assert_eq!(cache.get("site_name", "Fallback").await, "Altered Re:Union");
        assert_eq!(cache.get("missing", "Fallback").await, "Fallback");
        cache.set("maintenance_enabled", Some("1")).await.unwrap();
        assert_eq!(cache.get("maintenance_enabled", "0").await, "1");
    }

    #[test]
    fn cold_cache_set_does_not_seed_partial_map_when_db_backed() {
        let mut cold_db: Option<CachedMap> = None;
        SettingsCache::apply_set_to_cache(&mut cold_db, true, "single_key", Some("val"));
        assert!(
            cold_db.is_none(),
            "DB-backed cold cache must stay None so next all() loads full table"
        );

        let mut warm_db = Some(CachedMap {
            values: HashMap::from([("existing".into(), "1".into())]),
            loaded_at: Instant::now(),
        });
        SettingsCache::apply_set_to_cache(&mut warm_db, true, "updated", Some("2"));
        let map = &warm_db.as_ref().unwrap().values;
        assert_eq!(map.get("existing").map(String::as_str), Some("1"));
        assert_eq!(map.get("updated").map(String::as_str), Some("2"));

        let mut cold_mem: Option<CachedMap> = None;
        SettingsCache::apply_set_to_cache(&mut cold_mem, false, "mem_key", Some("3"));
        assert_eq!(
            cold_mem.as_ref().unwrap().values.get("mem_key").map(String::as_str),
            Some("3")
        );
    }
}
