use crate::catalog::{DECK_IMAGE_VERSION, deck_preview_lang, deck_preview_valid_id, md5_hex};
use crate::error::DeckImageError;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

/// Default on-disk cache TTL in seconds (5 minutes, matching `deckImageCacheTtl`).
pub const DEFAULT_CACHE_TTL_SECS: u64 = 300;

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

/// Deterministic key identifying a cached deck preview JPEG.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct DeckImageCacheKey {
    pub deck_id: String,
    pub lang: String,
    pub version: String,
    pub site_url: String,
}

impl DeckImageCacheKey {
    pub fn new(
        deck_id: impl Into<String>,
        lang: impl Into<String>,
        version: impl Into<String>,
        site_url: impl Into<String>,
    ) -> Self {
        Self {
            deck_id: deck_id.into(),
            lang: deck_preview_lang(&lang.into()).to_owned(),
            version: version.into(),
            site_url: site_url.into(),
        }
    }

    /// Cache filename prefix for all versions of `(deck_id, lang, site_url)`
    /// (matches `deckImageCachePrefix`: `{id_lower}-{lang}-{md5(site_url)[0..8]}-`).
    pub fn prefix(&self) -> String {
        cache_prefix(&self.deck_id, &self.lang, &self.site_url)
    }

    /// Full cache filename (matches `deckImageCachePath`: `{prefix}{version}-{DECK_IMAGE_VERSION}.jpg`).
    pub fn filename(&self) -> String {
        cache_filename(&self.deck_id, &self.lang, &self.version, &self.site_url)
    }
}

/// Start of cache filenames for a deck, language, and origin (all versions).
pub fn cache_prefix(id: &str, lang: &str, site_url: &str) -> String {
    let lang = deck_preview_lang(lang);
    let origin_hash = &md5_hex(site_url)[..8];
    format!("{}-{lang}-{origin_hash}-", id.to_ascii_lowercase())
}

/// Deterministic JPEG filename for a deck version and origin.
pub fn cache_filename(id: &str, lang: &str, version: &str, site_url: &str) -> String {
    format!(
        "{}{version}-{DECK_IMAGE_VERSION}.jpg",
        cache_prefix(id, lang, site_url)
    )
}

fn is_valid_version(version: &str) -> bool {
    version.len() == 10 && version.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Thread-safe on-disk JPEG cache with atomic temp-file + rename writes, bounded TTL,
/// per-deck invalidation across all languages/origins, bounded stale file cleanup, and
/// in-process singleflight render coalescing.
#[derive(Debug)]
pub struct DeckImageCache {
    dir: PathBuf,
    ttl: Duration,
    in_flight: Mutex<HashMap<String, Arc<tokio::sync::Mutex<()>>>>,
}

impl DeckImageCache {
    /// Creates a cache rooted at `dir` with the given TTL (default 300s; zero disables cache reuse).
    pub fn new(dir: impl Into<PathBuf>, ttl: Duration) -> Self {
        Self {
            dir: dir.into(),
            ttl,
            in_flight: Mutex::new(HashMap::new()),
        }
    }

    /// Creates a cache with the default 300s TTL.
    pub fn with_default_ttl(dir: impl Into<PathBuf>) -> Self {
        Self::new(dir, Duration::from_secs(DEFAULT_CACHE_TTL_SECS))
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    pub fn ttl(&self) -> Duration {
        self.ttl
    }

    /// Ensures the cache directory exists on disk.
    pub fn ensure_dir(&self) -> Result<(), DeckImageError> {
        ensure_dir_sync(&self.dir)
    }

    /// Async counterpart to [`Self::ensure_dir`] executed off async worker threads.
    pub async fn ensure_dir_async(&self) -> Result<(), DeckImageError> {
        let dir = self.dir.clone();
        tokio::task::spawn_blocking(move || ensure_dir_sync(&dir))
            .await
            .map_err(|e| DeckImageError::RenderTaskJoin(e.to_string()))?
    }

    /// Resolves and validates the target file path for `key` (rejects invalid deck IDs or versions).
    pub fn path_for(&self, key: &DeckImageCacheKey) -> Result<PathBuf, DeckImageError> {
        if !deck_preview_valid_id(&key.deck_id) {
            return Err(DeckImageError::InvalidCacheKey(format!(
                "invalid deck id: {}",
                key.deck_id
            )));
        }
        if !is_valid_version(&key.version) {
            return Err(DeckImageError::InvalidCacheKey(format!(
                "invalid version hash: {}",
                key.version
            )));
        }
        Ok(self.dir.join(key.filename()))
    }

    /// True when `path` exists and its mtime is strictly younger than `self.ttl` relative to `now`
    /// (matches `deckImageCacheIsFresh`).
    pub fn is_fresh_at(&self, path: &Path, now: SystemTime) -> bool {
        if self.ttl.is_zero() || !path.is_file() {
            return false;
        }
        let Ok(meta) = std::fs::metadata(path) else {
            return false;
        };
        let Ok(mtime) = meta.modified() else {
            return false;
        };
        match now.duration_since(mtime) {
            Ok(age) => age < self.ttl,
            // File mtime slightly in the future (clock skew): treat as fresh.
            Err(_) => true,
        }
    }

    /// Convenience wrapper around `is_fresh_at` using `SystemTime::now()`.
    pub fn is_fresh(&self, path: &Path) -> bool {
        self.is_fresh_at(path, SystemTime::now())
    }

    /// Reads cached JPEG bytes if present and fresh.
    pub fn read_fresh(&self, key: &DeckImageCacheKey) -> Option<Vec<u8>> {
        self.read_fresh_at(key, SystemTime::now())
    }

    /// Reads cached JPEG bytes if present and fresh relative to `now`.
    pub fn read_fresh_at(&self, key: &DeckImageCacheKey, now: SystemTime) -> Option<Vec<u8>> {
        let path = self.path_for(key).ok()?;
        if !self.is_fresh_at(&path, now) {
            return None;
        }
        std::fs::read(path).ok()
    }

    /// Async counterpart to [`Self::read_fresh`] executed off async worker threads.
    pub async fn read_fresh_async(&self, key: &DeckImageCacheKey) -> Option<Vec<u8>> {
        let dir = self.dir.clone();
        let ttl = self.ttl;
        let key = key.clone();
        tokio::task::spawn_blocking(move || read_fresh_at_sync(&dir, ttl, &key, SystemTime::now()))
            .await
            .ok()
            .flatten()
    }

    /// Revalidation fast-path: if the exact cached version already exists on disk (even if expired),
    /// refreshes its mtime to `now` and returns its bytes.
    pub fn revalidate_and_read(&self, key: &DeckImageCacheKey) -> Option<Vec<u8>> {
        revalidate_and_read_sync(&self.dir, self.ttl, key)
    }

    /// Async counterpart to [`Self::revalidate_and_read`] executed off async worker threads.
    pub async fn revalidate_and_read_async(&self, key: &DeckImageCacheKey) -> Option<Vec<u8>> {
        let dir = self.dir.clone();
        let ttl = self.ttl;
        let key = key.clone();
        tokio::task::spawn_blocking(move || revalidate_and_read_sync(&dir, ttl, &key))
            .await
            .ok()
            .flatten()
    }

    /// Atomically writes `jpeg_bytes` via a unique `.tmp` file + rename, then deletes older
    /// cached versions of the same `(deck_id, lang, site_url)`.
    pub fn write_atomic(
        &self,
        key: &DeckImageCacheKey,
        jpeg_bytes: &[u8],
    ) -> Result<PathBuf, DeckImageError> {
        write_atomic_sync(&self.dir, key, jpeg_bytes)
    }

    /// Async counterpart to [`Self::write_atomic`] executed off async worker threads.
    pub async fn write_atomic_async(
        &self,
        key: &DeckImageCacheKey,
        jpeg_bytes: Vec<u8>,
    ) -> Result<PathBuf, DeckImageError> {
        let dir = self.dir.clone();
        let key = key.clone();
        tokio::task::spawn_blocking(move || write_atomic_sync(&dir, &key, &jpeg_bytes))
            .await
            .map_err(|e| DeckImageError::RenderTaskJoin(e.to_string()))?
    }

    /// Deletes every cached JPEG for `deck_id` across all languages and origins
    /// (matches `deckImagePurgeDeckCache` / PFA-005).
    pub fn purge_deck(&self, deck_id: &str) -> usize {
        purge_deck_sync(&self.dir, deck_id)
    }

    /// Async counterpart to [`Self::purge_deck`] executed off async worker threads.
    pub async fn purge_deck_async(&self, deck_id: &str) -> usize {
        let dir = self.dir.clone();
        let deck_id = deck_id.to_owned();
        tokio::task::spawn_blocking(move || purge_deck_sync(&dir, &deck_id))
            .await
            .unwrap_or(0)
    }

    /// Bounded cleanup of expired `.jpg`, orphaned `.tmp`, stale `.lock`, and `rl-guest-*.json`
    /// files (matches `deckImagePurgeStaleFiles` / WPF-018 / PFA-008).
    pub fn purge_stale_at(&self, now: SystemTime, max_delete: usize) -> usize {
        purge_stale_at_sync(&self.dir, self.ttl, now, max_delete)
    }

    /// Convenience wrapper around `purge_stale_at` using `SystemTime::now()`.
    pub fn purge_stale(&self, max_delete: usize) -> usize {
        self.purge_stale_at(SystemTime::now(), max_delete)
    }

    /// Async counterpart to [`Self::purge_stale`] executed off async worker threads.
    pub async fn purge_stale_async(&self, max_delete: usize) -> usize {
        let dir = self.dir.clone();
        let ttl = self.ttl;
        tokio::task::spawn_blocking(move || {
            purge_stale_at_sync(&dir, ttl, SystemTime::now(), max_delete)
        })
        .await
        .unwrap_or(0)
    }

    /// Obtains an async per-key mutex so concurrent renders of the same deck version coalesce.
    pub fn key_lock(&self, key: &DeckImageCacheKey) -> Arc<tokio::sync::Mutex<()>> {
        let lock_key = key.filename();
        let mut guard = self
            .in_flight
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        // Opportunistically prune idle lock entries if the map grows large.
        if guard.len() > 256 {
            guard.retain(|_, v| Arc::strong_count(v) > 1);
        }
        Arc::clone(
            guard
                .entry(lock_key)
                .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(()))),
        )
    }
}

fn ensure_dir_sync(dir: &Path) -> Result<(), DeckImageError> {
    std::fs::create_dir_all(dir)?;
    Ok(())
}

fn path_for_sync(dir: &Path, key: &DeckImageCacheKey) -> Result<PathBuf, DeckImageError> {
    if !deck_preview_valid_id(&key.deck_id) {
        return Err(DeckImageError::InvalidCacheKey(format!(
            "invalid deck id: {}",
            key.deck_id
        )));
    }
    if !is_valid_version(&key.version) {
        return Err(DeckImageError::InvalidCacheKey(format!(
            "invalid version hash: {}",
            key.version
        )));
    }
    Ok(dir.join(key.filename()))
}

fn is_fresh_at_sync(path: &Path, ttl: Duration, now: SystemTime) -> bool {
    if ttl.is_zero() || !path.is_file() {
        return false;
    }
    let Ok(meta) = std::fs::metadata(path) else {
        return false;
    };
    let Ok(mtime) = meta.modified() else {
        return false;
    };
    match now.duration_since(mtime) {
        Ok(age) => age < ttl,
        Err(_) => true,
    }
}

fn read_fresh_at_sync(
    dir: &Path,
    ttl: Duration,
    key: &DeckImageCacheKey,
    now: SystemTime,
) -> Option<Vec<u8>> {
    let path = path_for_sync(dir, key).ok()?;
    if !is_fresh_at_sync(&path, ttl, now) {
        return None;
    }
    std::fs::read(path).ok()
}

fn revalidate_and_read_sync(
    dir: &Path,
    ttl: Duration,
    key: &DeckImageCacheKey,
) -> Option<Vec<u8>> {
    if ttl.is_zero() {
        return None;
    }
    let path = path_for_sync(dir, key).ok()?;
    if !path.is_file() {
        return None;
    }
    if let Ok(file) = std::fs::OpenOptions::new().write(true).open(&path) {
        let _ = file.set_modified(SystemTime::now());
    }
    std::fs::read(path).ok()
}

fn write_atomic_sync(
    dir: &Path,
    key: &DeckImageCacheKey,
    jpeg_bytes: &[u8],
) -> Result<PathBuf, DeckImageError> {
    ensure_dir_sync(dir)?;
    let target = path_for_sync(dir, key)?;
    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!(
        "{}.{}.{seq:08x}.tmp",
        key.filename(),
        std::process::id()
    );
    let tmp_path = dir.join(tmp_name);

    let write_result = (|| -> Result<(), std::io::Error> {
        let mut file = std::fs::File::create(&tmp_path)?;
        file.write_all(jpeg_bytes)?;
        file.flush()?;
        Ok(())
    })();

    if let Err(err) = write_result {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(DeckImageError::CacheIo(err));
    }

    if let Err(err) = std::fs::rename(&tmp_path, &target) {
        let _ = std::fs::remove_file(&tmp_path);
        return Err(DeckImageError::CacheIo(err));
    }

    let prefix = key.prefix();
    let target_name = key.filename();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            if name_str != target_name
                && name_str.starts_with(&prefix)
                && name_str.ends_with(".jpg")
            {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }

    Ok(target)
}

fn purge_deck_sync(dir: &Path, deck_id: &str) -> usize {
    if !deck_preview_valid_id(deck_id) || !dir.is_dir() {
        return 0;
    }
    let prefix = format!("{}-", deck_id.to_ascii_lowercase());
    let mut deleted = 0;
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name_str) = name.to_str() else {
                continue;
            };
            if name_str.starts_with(&prefix)
                && name_str.ends_with(".jpg")
                && std::fs::remove_file(entry.path()).is_ok()
            {
                deleted += 1;
            }
        }
    }
    deleted
}

fn purge_stale_at_sync(dir: &Path, ttl: Duration, now: SystemTime, max_delete: usize) -> usize {
    if ttl.is_zero() || max_delete == 0 || !dir.is_dir() {
        return 0;
    }
    let ttl_secs = ttl.as_secs();
    let jpg_max = Duration::from_secs(ttl_secs);
    let tmp_max = Duration::from_secs(ttl_secs.min(600));
    let lock_max = Duration::from_secs(ttl_secs.max(3600));
    let rl_max = Duration::from_secs(3600);

    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };

    let mut deleted = 0;
    for entry in entries.flatten() {
        if deleted >= max_delete {
            break;
        }
        let name = entry.file_name();
        let Some(name_str) = name.to_str() else {
            continue;
        };
        let max_age = if name_str.ends_with(".jpg") {
            jpg_max
        } else if name_str.ends_with(".tmp") {
            tmp_max
        } else if name_str.ends_with(".lock") {
            lock_max
        } else if name_str.starts_with("rl-guest-") && name_str.ends_with(".json") {
            rl_max
        } else {
            continue;
        };

        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(mtime) = meta.modified() else {
            continue;
        };
        if now
            .duration_since(mtime)
            .is_ok_and(|age| age >= max_age)
            && std::fs::remove_file(entry.path()).is_ok()
        {
            deleted += 1;
        }
    }

    deleted
}
