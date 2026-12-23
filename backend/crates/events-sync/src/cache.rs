use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};

use chrono::Utc;
use indexmap::IndexMap;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Atomically write `contents` to `path` via a sibling `.tmp` file + rename.
///
/// Mirrors PHP `reWriteFileAtomic`: creates parent directories as needed, writes
/// to `{path}.{8hex}.tmp`, flushes and closes the handle, renames into place,
/// and ensures no stray `.tmp` file remains on failure (WPF-016).
pub fn write_file_atomic(path: &Path, contents: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent()
        && !parent.as_os_str().is_empty()
    {
        fs::create_dir_all(parent)?;
    }

    let suffix = &Uuid::new_v4().simple().to_string()[..8];
    let mut tmp_os = path.as_os_str().to_os_string();
    tmp_os.push(format!(".{suffix}.tmp"));
    let tmp_path = PathBuf::from(tmp_os);

    let write_res = (|| -> io::Result<()> {
        let mut file = File::create(&tmp_path)?;
        file.write_all(contents)?;
        file.flush()?;
        let _ = file.sync_all();
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    Ok(())
}

/// Single entry in an expiring JSON cache file, compatible with PHP `reReadExpiringTempCache`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ExpiringEntry<T> {
    pub exp: i64,
    #[serde(default = "default_option_none", skip_serializing_if = "Option::is_none")]
    pub val: Option<T>,
}

fn default_option_none<T>() -> Option<T> {
    None
}

/// Bounded, expiring key-value cache with optional atomic disk persistence.
///
/// Matches the eviction semantics of PHP `reWriteExpiringTempCache` / `reUpdateExpiringTempCache`:
/// when the entry count exceeds `max_entries`, entries with the highest `exp` survive, and newly
/// inserted entries win ties when `exp` timestamps match.
#[derive(Debug)]
pub struct ExpiringCache<T> {
    disk_path: Option<PathBuf>,
    max_entries: usize,
    inner: Mutex<IndexMap<String, ExpiringEntry<T>>>,
}

impl<T> ExpiringCache<T>
where
    T: Clone + Serialize + DeserializeOwned,
{
    /// Create a new in-memory expiring cache without disk persistence.
    #[must_use]
    pub fn in_memory(max_entries: usize) -> Self {
        Self {
            disk_path: None,
            max_entries: max_entries.max(1),
            inner: Mutex::new(IndexMap::new()),
        }
    }

    /// Create an expiring cache backed by a JSON file on disk.
    ///
    /// Existing unexpired entries are loaded lazily/on construction.
    #[must_use]
    pub fn with_disk(path: PathBuf, max_entries: usize) -> Self {
        let loaded = read_expiring_disk_cache(&path, Utc::now().timestamp());
        Self {
            disk_path: Some(path),
            max_entries: max_entries.max(1),
            inner: Mutex::new(loaded),
        }
    }

    /// Return the configured disk path, if any.
    #[must_use]
    pub fn disk_path(&self) -> Option<&Path> {
        self.disk_path.as_deref()
    }

    /// Check whether `key` is currently cached and unexpired at `now_unix`.
    #[must_use]
    pub fn contains_at(&self, key: &str, now_unix: i64) -> bool {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(path) = &self.disk_path
            && guard.is_empty()
            && path.is_file()
        {
            *guard = read_expiring_disk_cache(path, now_unix);
        }
        guard.get(key).is_some_and(|e| e.exp > now_unix)
    }

    /// Get the cached value for `key` if present and unexpired at `now_unix`.
    #[must_use]
    pub fn get_at(&self, key: &str, now_unix: i64) -> Option<T> {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(path) = &self.disk_path
            && guard.is_empty()
            && path.is_file()
        {
            *guard = read_expiring_disk_cache(path, now_unix);
        }
        guard
            .get(key)
            .filter(|e| e.exp > now_unix)
            .and_then(|e| e.val.clone())
    }

    /// Get the cached value using the current wall-clock time.
    #[must_use]
    pub fn get(&self, key: &str) -> Option<T> {
        self.get_at(key, Utc::now().timestamp())
    }

    /// Check whether `key` is present and unexpired using the current wall-clock time.
    #[must_use]
    pub fn contains(&self, key: &str) -> bool {
        self.contains_at(key, Utc::now().timestamp())
    }

    /// Insert or update `key` with TTL `ttl_secs` relative to `now_unix`.
    pub fn insert_at(&self, key: impl Into<String>, val: Option<T>, ttl_secs: i64, now_unix: i64) {
        let key = key.into();
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());

        // Merge from disk first if disk-backed so concurrent updates aren't clobbered.
        if let Some(path) = &self.disk_path {
            let disk = read_expiring_disk_cache(path, now_unix);
            for (k, v) in disk {
                guard.entry(k).or_insert(v);
            }
        }

        // Prune expired entries.
        guard.retain(|_, v| v.exp > now_unix);

        // Move updated key to the end so newer insertions win tie-breaks on equal `exp`.
        guard.shift_remove(&key);
        guard.insert(
            key,
            ExpiringEntry {
                exp: now_unix.saturating_add(ttl_secs),
                val,
            },
        );

        prune_to_max_entries(&mut guard, self.max_entries);

        if let Some(path) = &self.disk_path
            && let Ok(json) = serde_json::to_vec(&*guard)
        {
            let _ = write_file_atomic(path, &json);
        }
    }

    /// Insert or update `key` with TTL `ttl_secs` relative to current wall-clock time.
    pub fn insert(&self, key: impl Into<String>, val: Option<T>, ttl_secs: i64) {
        self.insert_at(key, val, ttl_secs, Utc::now().timestamp());
    }

    /// Number of valid (unexpired) entries at `now_unix`.
    #[must_use]
    pub fn len_at(&self, now_unix: i64) -> usize {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.values().filter(|e| e.exp > now_unix).count()
    }

    /// Clear all entries in memory (and remove the disk cache file if configured).
    pub fn clear(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.clear();
        if let Some(path) = &self.disk_path {
            let _ = fs::remove_file(path);
        }
    }
}

/// Read an expiring cache file from disk, pruning expired entries at `now_unix`.
#[must_use]
pub fn read_expiring_disk_cache<T: DeserializeOwned>(
    path: &Path,
    now_unix: i64,
) -> IndexMap<String, ExpiringEntry<T>> {
    let Ok(raw) = fs::read_to_string(path) else {
        return IndexMap::new();
    };
    if raw.is_empty() {
        return IndexMap::new();
    }
    let Ok(mut map) = serde_json::from_str::<IndexMap<String, ExpiringEntry<T>>>(&raw) else {
        return IndexMap::new();
    };
    map.retain(|_, entry| entry.exp > now_unix);
    map
}

/// Write a bounded expiring cache map atomically to disk.
pub fn write_expiring_disk_cache<T: Clone + Serialize>(
    path: &Path,
    mut entries: IndexMap<String, ExpiringEntry<T>>,
    max_entries: usize,
) -> io::Result<()> {
    prune_to_max_entries(&mut entries, max_entries.max(1));
    let json = serde_json::to_vec(&entries)
        .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
    write_file_atomic(path, &json)
}

fn prune_to_max_entries<T>(entries: &mut IndexMap<String, ExpiringEntry<T>>, max_entries: usize) {
    if entries.len() <= max_entries {
        return;
    }
    // Reverse before stable sort descending by `exp` so newly inserted entries win ties.
    entries.reverse();
    entries.sort_by(|_, a, _, b| b.exp.cmp(&a.exp));
    entries.truncate(max_entries);
}

/// Persistent + in-memory cache mapping physical tournament location strings to IANA timezones.
///
/// Compatible with `features/events/data/phys-tz-cache.json` (`{ "<location>": "<IANA tz>" }`).
/// Supports a read-only seed file (shipped in git) plus a separate runtime cache file (temp/data
/// dir) and optional batching to flush multiple resolutions with a single atomic disk write.
#[derive(Debug)]
pub struct PhysTzCache {
    seed_path: Option<PathBuf>,
    runtime_path: Option<PathBuf>,
    max_entries: usize,
    entries: RwLock<IndexMap<String, String>>,
    batch: Mutex<BatchState>,
}

#[derive(Debug, Default)]
struct BatchState {
    depth: usize,
    pending: IndexMap<String, String>,
}

impl PhysTzCache {
    /// Create an empty in-memory timezone cache (no disk files).
    #[must_use]
    pub fn in_memory(max_entries: usize) -> Self {
        Self {
            seed_path: None,
            runtime_path: None,
            max_entries: max_entries.max(1),
            entries: RwLock::new(IndexMap::new()),
            batch: Mutex::new(BatchState::default()),
        }
    }

    /// Create a timezone cache seeded from `seed_path` and persisted to `runtime_path`.
    ///
    /// Mirrors PHP `rePhysLoadTzCache` / `rePhysSaveTzCache`: loads from `runtime_path`
    /// if present, otherwise falls back to `seed_path` so the git-tracked seed file is never mutated.
    #[must_use]
    pub fn with_paths(
        seed_path: Option<PathBuf>,
        runtime_path: Option<PathBuf>,
        max_entries: usize,
    ) -> Self {
        let initial = load_tz_map(runtime_path.as_deref(), seed_path.as_deref());
        Self {
            seed_path,
            runtime_path,
            max_entries: max_entries.max(1),
            entries: RwLock::new(initial),
            batch: Mutex::new(BatchState::default()),
        }
    }

    /// Seed the cache from a JSON string (`phys-tz-cache.json` format).
    pub fn load_from_json_str(&self, json: &str) -> Result<usize, serde_json::Error> {
        let parsed: IndexMap<String, String> = serde_json::from_str(json)?;
        let count = parsed.len();
        let mut guard = self.entries.write().unwrap_or_else(|e| e.into_inner());
        for (k, v) in parsed {
            guard.insert(k, v);
        }
        Ok(count)
    }

    /// Look up a cached IANA timezone for `location`.
    #[must_use]
    pub fn get(&self, location: &str) -> Option<String> {
        let guard = self.entries.read().unwrap_or_else(|e| e.into_inner());
        guard.get(location).cloned()
    }

    /// Return a snapshot of all cached location -> timezone mappings.
    #[must_use]
    pub fn snapshot(&self) -> IndexMap<String, String> {
        self.entries.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// Begin a write batch (nested calls are ref-counted); writes are buffered until `flush_batch`.
    pub fn begin_batch(&self) {
        let mut batch = self.batch.lock().unwrap_or_else(|e| e.into_inner());
        batch.depth = batch.depth.saturating_add(1);
    }

    /// End a write batch; when the outermost batch finishes, pending entries are flushed once to disk.
    pub fn flush_batch(&self) -> io::Result<()> {
        let to_flush = {
            let mut batch = self.batch.lock().unwrap_or_else(|e| e.into_inner());
            batch.depth = batch.depth.saturating_sub(1);
            if batch.depth == 0 && !batch.pending.is_empty() {
                std::mem::take(&mut batch.pending)
            } else {
                IndexMap::new()
            }
        };

        if !to_flush.is_empty() {
            self.persist_entries(&to_flush)?;
        }
        Ok(())
    }

    /// Insert or update a `location -> tz` mapping in memory and (unless batched) on disk.
    pub fn insert(&self, location: impl Into<String>, tz: impl Into<String>) -> io::Result<()> {
        let location = location.into();
        let tz = tz.into();
        {
            let mut guard = self.entries.write().unwrap_or_else(|e| e.into_inner());
            guard.shift_remove(&location);
            guard.insert(location.clone(), tz.clone());
            trim_oldest(&mut guard, self.max_entries);
        }

        let is_batched = {
            let mut batch = self.batch.lock().unwrap_or_else(|e| e.into_inner());
            if batch.depth > 0 {
                batch.pending.shift_remove(&location);
                batch.pending.insert(location.clone(), tz.clone());
                true
            } else {
                false
            }
        };

        if !is_batched {
            let mut single = IndexMap::new();
            single.insert(location, tz);
            self.persist_entries(&single)?;
        }
        Ok(())
    }

    fn persist_entries(&self, updates: &IndexMap<String, String>) -> io::Result<()> {
        let Some(runtime_path) = &self.runtime_path else {
            return Ok(());
        };

        let mut merged = load_tz_map(Some(runtime_path.as_path()), self.seed_path.as_deref());
        for (k, v) in updates {
            merged.shift_remove(k);
            merged.insert(k.clone(), v.clone());
        }
        trim_oldest(&mut merged, self.max_entries);

        let json = serde_json::to_string_pretty(&merged)
            .map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))?;
        write_file_atomic(runtime_path, json.as_bytes())
    }
}

fn load_tz_map(runtime_path: Option<&Path>, seed_path: Option<&Path>) -> IndexMap<String, String> {
    let candidate = runtime_path
        .filter(|p| p.is_file())
        .or_else(|| seed_path.filter(|p| p.is_file()));
    let Some(path) = candidate else {
        return IndexMap::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return IndexMap::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn trim_oldest(map: &mut IndexMap<String, String>, max_entries: usize) {
    if map.len() > max_entries {
        let drop_count = map.len() - max_entries;
        let kept: IndexMap<String, String> = map.drain(..).skip(drop_count).collect();
        *map = kept;
    }
}
