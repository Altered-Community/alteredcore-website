//! Remote manifest & mapping-table loader with `tokio::sync::RwLock` in-memory
//! caching and optional atomic disk cache persistence.
//!
//! Direct async Rust port of `RemoteTables.php`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use reqwest::Client;
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tokio::sync::{Mutex, RwLock};
use tracing::warn;

use crate::config::{DeckfmtTables, VersionTable, cannot_replace, is_valid_table_json, validate_table};
use crate::decode_with_tables;
use crate::error::DeckfmtError;
use crate::models::CardRefQty;

/// Default CardApi manifest URL published in the formats S3 bucket.
pub const DEFAULT_MANIFEST_URL: &str =
    "https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/deckfmt/manifest.json";

/// Default refresh interval between manifest checks (10 minutes).
pub const DEFAULT_REFRESH_INTERVAL: Duration = Duration::from_secs(600);

const HTTP_CONNECT_TIMEOUT: Duration = Duration::from_secs(2);
const HTTP_REQUEST_TIMEOUT: Duration = Duration::from_secs(4);

/// Configuration for [`DeckfmtDecoder`].
#[derive(Debug, Clone)]
pub struct RemoteTablesConfig {
    /// Manifest URL (`None` or empty string disables remote fetching and uses embedded tables only).
    pub manifest_url: Option<String>,
    /// Optional disk cache file path (compatible with PHP's `deckfmt-tables.json` schema).
    pub cache_path: Option<PathBuf>,
    /// Minimum time between manifest refresh attempts (default: 600s).
    pub refresh_interval: Duration,
    /// Optional custom `reqwest::Client` (uses rustls-tls with redirects disabled by default).
    pub http_client: Option<Client>,
}

impl Default for RemoteTablesConfig {
    fn default() -> Self {
        Self {
            manifest_url: Some(DEFAULT_MANIFEST_URL.to_string()),
            cache_path: None,
            refresh_interval: DEFAULT_REFRESH_INTERVAL,
            http_client: None,
        }
    }
}

impl RemoteTablesConfig {
    /// Offline configuration using only the compiled-in embedded tables.
    #[must_use]
    pub fn offline() -> Self {
        Self {
            manifest_url: None,
            cache_path: None,
            refresh_interval: DEFAULT_REFRESH_INTERVAL,
            http_client: None,
        }
    }
}

/// Manifest document served at `deckfmt/manifest.json`.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Manifest {
    #[serde(default)]
    pub latest: Option<u32>,
    #[serde(default)]
    pub versions: Vec<ManifestVersionEntry>,
}

/// One table entry inside [`Manifest::versions`].
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ManifestVersionEntry {
    pub version: u32,
    pub revision: u32,
    pub path: String,
    #[serde(default)]
    pub sha256: String,
}

/// On-disk JSON cache schema matching PHP `RemoteTables::readCache` / `writeCache`.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct TableCacheFile {
    #[serde(rename = "fetchedAt")]
    pub fetched_at: i64,
    pub tables: BTreeMap<u32, VersionTable>,
}

/// Diagnostic summary returned by [`DeckfmtDecoder::refresh_now`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RefreshOutcome {
    pub loaded: Vec<String>,
    pub refused: Vec<String>,
    pub error: Option<String>,
}

#[derive(Debug)]
struct TablesState {
    embedded: DeckfmtTables,
    effective: DeckfmtTables,
    cached_remote: BTreeMap<u32, VersionTable>,
    last_refresh_monotonic: Option<Instant>,
    last_refresh_unix: Option<i64>,
}

/// Thread-safe, async-aware Deckfmt decoder with embedded fallback tables,
/// runtime remote manifest refresh, `RwLock` in-memory cache, and optional disk cache.
#[derive(Debug, Clone)]
pub struct DeckfmtDecoder {
    manifest_url: Option<String>,
    cache_path: Option<PathBuf>,
    refresh_interval: Duration,
    client: Client,
    state: Arc<RwLock<TablesState>>,
    refresh_lock: Arc<Mutex<()>>,
}

impl DeckfmtDecoder {
    /// Create a decoder from `config`, synchronously loading any valid disk cache file if configured.
    pub fn new(config: RemoteTablesConfig) -> Result<Self, reqwest::Error> {
        let client = match config.http_client {
            Some(c) => c,
            None => Client::builder()
                .connect_timeout(HTTP_CONNECT_TIMEOUT)
                .timeout(HTTP_REQUEST_TIMEOUT)
                .redirect(Policy::none())
                .build()?,
        };

        let manifest_url = config
            .manifest_url
            .map(|u| u.trim().to_string())
            .filter(|u| !u.is_empty());

        let embedded = DeckfmtTables::embedded();
        let mut cached_remote = BTreeMap::new();
        let mut last_refresh_monotonic = None;
        let mut last_refresh_unix = None;

        if let Some(ref path) = config.cache_path
            && let Some(disk_cache) = read_cache_sync(path)
        {
            let now = now_unix_secs();
            let age_secs = now.saturating_sub(disk_cache.fetched_at);
            if age_secs >= 0 && (age_secs as u64) < config.refresh_interval.as_secs() {
                last_refresh_monotonic = Instant::now().checked_sub(Duration::from_secs(age_secs as u64));
            }
            last_refresh_unix = Some(disk_cache.fetched_at);
            cached_remote = filter_valid_remote_tables(disk_cache.tables);
        }

        let effective = embedded.apply(cached_remote.values().cloned());

        Ok(Self {
            manifest_url,
            cache_path: config.cache_path,
            refresh_interval: config.refresh_interval,
            client,
            state: Arc::new(RwLock::new(TablesState {
                embedded,
                effective,
                cached_remote,
                last_refresh_monotonic,
                last_refresh_unix,
            })),
            refresh_lock: Arc::new(Mutex::new(())),
        })
    }

    /// Create an offline decoder backed exclusively by the embedded v1/v2 tables.
    #[must_use]
    pub fn offline() -> Self {
        Self::new(RemoteTablesConfig::offline()).expect("default rustls HTTP client builds")
    }

    /// Decode a base64url Deckfmt blob, refreshing remote tables first if the TTL has elapsed.
    pub async fn decode(&self, encoded: &str) -> Result<Vec<CardRefQty>, DeckfmtError> {
        self.ensure_fresh().await;
        self.decode_cached(encoded).await
    }

    /// Decode a base64url Deckfmt blob using the currently cached tables without network I/O.
    pub async fn decode_cached(&self, encoded: &str) -> Result<Vec<CardRefQty>, DeckfmtError> {
        let guard = self.state.read().await;
        decode_with_tables(encoded, &guard.effective)
    }

    /// Return a cloned snapshot of the currently active [`DeckfmtTables`].
    pub async fn tables(&self) -> DeckfmtTables {
        self.state.read().await.effective.clone()
    }

    /// Refresh remote tables if a manifest URL is configured and the cache is stale.
    pub async fn ensure_fresh(&self) {
        if self.manifest_url.is_none() {
            return;
        }
        if self.is_fresh().await {
            return;
        }
        let _ = self.refresh_if_stale().await;
    }

    /// Force an immediate manifest refresh attempt (ignoring the refresh TTL).
    pub async fn refresh_now(&self) -> RefreshOutcome {
        let Some(url) = self.manifest_url.as_deref() else {
            return RefreshOutcome::default();
        };
        let _refresh_guard = self.refresh_lock.lock().await;
        self.run_refresh_locked(url).await
    }

    async fn is_fresh(&self) -> bool {
        let guard = self.state.read().await;
        match guard.last_refresh_monotonic {
            Some(at) => at.elapsed() < self.refresh_interval,
            None => false,
        }
    }

    async fn refresh_if_stale(&self) -> Option<RefreshOutcome> {
        let url = self.manifest_url.as_deref()?;
        let _refresh_guard = self.refresh_lock.lock().await;
        if self.is_fresh().await {
            return None;
        }
        Some(self.run_refresh_locked(url).await)
    }

    async fn run_refresh_locked(&self, manifest_url: &str) -> RefreshOutcome {
        // Snapshot embedded + cached remote tables outside any write lock so
        // concurrent decoders are never blocked by upstream network latency.
        let (embedded, mut cached_remote) = {
            let guard = self.state.read().await;
            (guard.embedded.clone(), guard.cached_remote.clone())
        };

        let outcome = self
            .fetch_and_apply_manifest(manifest_url, &embedded, &mut cached_remote)
            .await;

        let now_instant = Instant::now();
        let now_unix = now_unix_secs();

        let disk_payload = {
            let mut guard = self.state.write().await;
            // Re-merge against any updates in memory.
            let next_effective = guard.embedded.apply(cached_remote.values().cloned());
            guard.cached_remote = cached_remote.clone();
            guard.effective = next_effective;
            guard.last_refresh_monotonic = Some(now_instant);
            guard.last_refresh_unix = Some(now_unix);
            TableCacheFile {
                fetched_at: now_unix,
                tables: cached_remote,
            }
        };

        if let Some(ref path) = self.cache_path
            && let Err(err) = write_cache_atomic(path, &disk_payload).await
        {
            warn!(
                path = %path.display(),
                error = %err,
                "Deckfmt tables cache not written"
            );
        }

        outcome
    }

    async fn fetch_and_apply_manifest(
        &self,
        manifest_url: &str,
        embedded: &DeckfmtTables,
        cached_remote: &mut BTreeMap<u32, VersionTable>,
    ) -> RefreshOutcome {
        let mut outcome = RefreshOutcome::default();

        let Some(base_url) = manifest_base_url(manifest_url) else {
            let msg = format!("Deckfmt manifest URL is invalid: {manifest_url}");
            warn!("{msg}");
            outcome.error = Some(msg);
            return outcome;
        };

        let Some(raw_manifest) = self.fetch_bytes(manifest_url).await else {
            let msg = format!("Deckfmt manifest not read from {manifest_url}");
            warn!("{msg}: the tables in use stay");
            outcome.error = Some(msg);
            return outcome;
        };

        let manifest_val: serde_json::Value = match serde_json::from_slice(&raw_manifest) {
            Ok(v) => v,
            Err(err) => {
                let msg = format!("Deckfmt manifest JSON parse failed: {err}");
                warn!("{msg}");
                outcome.error = Some(msg);
                return outcome;
            }
        };

        let Some(versions_arr) = manifest_val.get("versions").and_then(|v| v.as_array()) else {
            let msg = format!("Deckfmt manifest missing versions array from {manifest_url}");
            warn!("{msg}: the tables in use stay");
            outcome.error = Some(msg);
            return outcome;
        };

        let mut current = embedded.apply(cached_remote.values().cloned());

        for entry_val in versions_arr {
            let Ok(entry) = serde_json::from_value::<ManifestVersionEntry>(entry_val.clone())
            else {
                continue;
            };
            if entry.version < 1 || entry.revision < 1 || !is_valid_table_path(&entry.path) {
                continue;
            }

            if let Some(known) = current.version_table(entry.version)
                && known.revision >= entry.revision
            {
                continue;
            }

            let table_url = format!("{base_url}{}", entry.path);
            let Some(raw_table) = self.fetch_bytes(&table_url).await else {
                continue;
            };

            if !sha256_matches(&raw_table, &entry.sha256) {
                let reason = format!("{}: sha256 does not match the manifest", entry.path);
                warn!("Deckfmt table refused: {reason}");
                outcome.refused.push(reason);
                continue;
            }

            let parsed_val: serde_json::Value = match serde_json::from_slice(&raw_table) {
                Ok(v) => v,
                Err(_) => {
                    let reason = format!("{}: not the table the manifest lists", entry.path);
                    warn!("Deckfmt table refused: {reason}");
                    outcome.refused.push(reason);
                    continue;
                }
            };

            if !is_valid_table_json(&parsed_val) {
                let reason = format!("{}: not the table the manifest lists", entry.path);
                warn!("Deckfmt table refused: {reason}");
                outcome.refused.push(reason);
                continue;
            }

            let Ok(table) = serde_json::from_value::<VersionTable>(parsed_val) else {
                let reason = format!("{}: not the table the manifest lists", entry.path);
                warn!("Deckfmt table refused: {reason}");
                outcome.refused.push(reason);
                continue;
            };

            if table.version != entry.version
                || table.revision != entry.revision
                || validate_table(&table).is_err()
            {
                let reason = format!("{}: not the table the manifest lists", entry.path);
                warn!("Deckfmt table refused: {reason}");
                outcome.refused.push(reason);
                continue;
            }

            if let Some(known) = current.version_table(entry.version)
                && let Some(why) = cannot_replace(known, &table)
            {
                let reason = format!("{}: {why}", entry.path);
                warn!("Deckfmt table refused: {reason}");
                outcome.refused.push(reason);
                continue;
            }

            cached_remote.insert(entry.version, table.clone());
            current = current.apply([table]);
            outcome.loaded.push(entry.path);
        }

        outcome
    }

    async fn fetch_bytes(&self, url: &str) -> Option<Vec<u8>> {
        if !is_http_or_https_url(url) {
            return None;
        }
        let resp = self
            .client
            .get(url)
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .ok()?;
        if resp.status() != reqwest::StatusCode::OK {
            return None;
        }
        resp.bytes().await.ok().map(|b| b.to_vec())
    }
}

/// Validates a manifest table relative path (`^v\d{1,4}\.r\d{1,4}\.json$`).
#[must_use]
pub fn is_valid_table_path(path: &str) -> bool {
    let Some(rest) = path.strip_prefix('v') else {
        return false;
    };
    let Some((ver_part, after_ver)) = rest.split_once(".r") else {
        return false;
    };
    let Some(rev_part) = after_ver.strip_suffix(".json") else {
        return false;
    };
    is_1_to_4_digits(ver_part) && is_1_to_4_digits(rev_part)
}

fn is_1_to_4_digits(s: &str) -> bool {
    (1..=4).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_digit())
}

fn is_http_or_https_url(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.starts_with("https://") || lower.starts_with("http://")
}

fn manifest_base_url(manifest_url: &str) -> Option<&str> {
    if !is_http_or_https_url(manifest_url) {
        return None;
    }
    let slash = manifest_url.rfind('/')?;
    // Ensure slash is not part of `https://`
    let scheme_end = manifest_url.find("://")? + 3;
    if slash < scheme_end {
        return None;
    }
    Some(&manifest_url[..=slash])
}

/// Constant-time SHA-256 hex digest comparison (matching PHP `hash_equals`).
fn sha256_matches(raw: &[u8], expected_hex: &str) -> bool {
    let expected_lower = expected_hex.to_ascii_lowercase();
    let Ok(expected_bytes) = hex::decode(expected_lower) else {
        return false;
    };
    if expected_bytes.len() != 32 {
        return false;
    }
    let actual = Sha256::digest(raw);
    actual.as_slice().ct_eq(expected_bytes.as_slice()).into()
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn filter_valid_remote_tables(
    tables: BTreeMap<u32, VersionTable>,
) -> BTreeMap<u32, VersionTable> {
    tables
        .into_iter()
        .filter(|(ver, tbl)| tbl.version == *ver && validate_table(tbl).is_ok())
        .collect()
}

fn read_cache_sync(path: &Path) -> Option<TableCacheFile> {
    let raw = std::fs::read(path).ok()?;
    let val: serde_json::Value = serde_json::from_slice(&raw).ok()?;
    let fetched_at = val.get("fetchedAt")?.as_i64()?;
    let tables_obj = val.get("tables")?.as_object()?;
    let mut tables = BTreeMap::new();
    for (k, v) in tables_obj {
        let Ok(ver) = k.parse::<u32>() else {
            continue;
        };
        if !is_valid_table_json(v) {
            continue;
        }
        if let Ok(tbl) = serde_json::from_value::<VersionTable>(v.clone())
            && tbl.version == ver
        {
            tables.insert(ver, tbl);
        }
    }
    Some(TableCacheFile { fetched_at, tables })
}

async fn write_cache_atomic(path: &Path, cache: &TableCacheFile) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        tokio::fs::create_dir_all(parent).await?;
    }
    let payload = serde_json::to_vec(cache)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))?;

    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("deckfmt-tables.json");
    let tmp_path = path.with_file_name(format!(
        "{file_name}.{}.{nonce:x}.tmp",
        std::process::id()
    ));

    tokio::fs::write(&tmp_path, &payload).await?;
    if let Err(err) = tokio::fs::rename(&tmp_path, path).await {
        // On Windows, rename fails if target already exists in older/certain FS states,
        // though std/tokio rename uses MOVEFILE_REPLACE_EXISTING. Clean up temp on error.
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return Err(err);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::SetInfo;
    use std::collections::HashMap;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn spawn_mock_http_server(
        routes: HashMap<String, (u16, Vec<u8>)>,
    ) -> (String, Arc<AtomicUsize>, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let hits = Arc::new(AtomicUsize::new(0));
        let hits_clone = Arc::clone(&hits);

        let handle = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                hits_clone.fetch_add(1, Ordering::SeqCst);
                let routes = routes.clone();
                tokio::spawn(async move {
                    let mut buf = [0u8; 2048];
                    let n = socket.read(&mut buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&buf[..n]);
                    let path = req
                        .lines()
                        .next()
                        .and_then(|line| line.split_whitespace().nth(1))
                        .unwrap_or("/");
                    let (status, body) = routes
                        .get(path)
                        .cloned()
                        .unwrap_or_else(|| (404, b"not found".to_vec()));
                    let status_text = match status {
                        200 => "OK",
                        500 => "Internal Server Error",
                        _ => "Not Found",
                    };
                    let header = format!(
                        "HTTP/1.1 {status} {status_text}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = socket.write_all(header.as_bytes()).await;
                    let _ = socket.write_all(&body).await;
                });
            }
        });

        (format!("http://{addr}"), hits, handle)
    }

    fn sha256_hex(bytes: &[u8]) -> String {
        hex::encode(Sha256::digest(bytes))
    }

    #[test]
    fn table_path_validation_blocks_traversal() {
        assert!(is_valid_table_path("v2.r2.json"));
        assert!(is_valid_table_path("v1234.r9999.json"));
        assert!(!is_valid_table_path("../v2.r2.json"));
        assert!(!is_valid_table_path("v2.r2.json/evil"));
        assert!(!is_valid_table_path("v12345.r1.json"));
        assert!(!is_valid_table_path("v.r1.json"));
        assert!(!is_valid_table_path("v2.r.json"));
    }

    #[tokio::test]
    async fn loads_newer_revision_and_new_version_and_persists_disk_cache() {
        let embedded = DeckfmtTables::embedded();
        let v2_r1 = embedded.version_table(2).unwrap().clone();

        let mut v2_r2 = v2_r1.clone();
        v2_r2.revision = 2;
        v2_r2.sets.push(SetInfo {
            id: 22,
            code: "ZZTEST".to_string(),
            number_in_faction_bits: 8,
            legacy_rarity_bits: false,
            prefix: None,
        });

        let mut v3_r1 = v2_r2.clone();
        v3_r1.version = 3;
        v3_r1.revision = 1;

        let v2_r1_bytes = serde_json::to_vec(&v2_r1).unwrap();
        let v2_r2_bytes = serde_json::to_vec(&v2_r2).unwrap();
        let v3_r1_bytes = serde_json::to_vec(&v3_r1).unwrap();

        let manifest = Manifest {
            latest: Some(3),
            versions: vec![
                ManifestVersionEntry {
                    version: 2,
                    revision: 1,
                    path: "v2.r1.json".to_string(),
                    sha256: sha256_hex(&v2_r1_bytes),
                },
                ManifestVersionEntry {
                    version: 2,
                    revision: 2,
                    path: "v2.r2.json".to_string(),
                    sha256: sha256_hex(&v2_r2_bytes),
                },
                ManifestVersionEntry {
                    version: 3,
                    revision: 1,
                    path: "v3.r1.json".to_string(),
                    sha256: sha256_hex(&v3_r1_bytes),
                },
            ],
        };

        let mut routes = HashMap::new();
        routes.insert(
            "/deckfmt/manifest.json".to_string(),
            (200, serde_json::to_vec(&manifest).unwrap()),
        );
        routes.insert("/deckfmt/v2.r1.json".to_string(), (200, v2_r1_bytes));
        routes.insert("/deckfmt/v2.r2.json".to_string(), (200, v2_r2_bytes));
        routes.insert("/deckfmt/v3.r1.json".to_string(), (200, v3_r1_bytes));

        let (base, hits, server) = spawn_mock_http_server(routes).await;
        let tmp = tempfile::tempdir().unwrap();
        let cache_path = tmp.path().join("deckfmt-tables.json");

        let decoder = DeckfmtDecoder::new(RemoteTablesConfig {
            manifest_url: Some(format!("{base}/deckfmt/manifest.json")),
            cache_path: Some(cache_path.clone()),
            refresh_interval: Duration::from_secs(600),
            http_client: None,
        })
        .unwrap();

        let outcome = decoder.refresh_now().await;
        assert_eq!(outcome.error, None);
        assert_eq!(outcome.refused, Vec::<String>::new());
        assert_eq!(
            outcome.loaded,
            vec!["v2.r2.json".to_string(), "v3.r1.json".to_string()]
        );
        // Only manifest + v2.r2 + v3.r1 were fetched (v2.r1 skipped since rev 1 already embedded!)
        assert_eq!(hits.load(Ordering::SeqCst), 3);

        let tables = decoder.tables().await;
        assert_eq!(tables.latest_version(), Some(3));
        assert_eq!(
            tables.for_version(2).unwrap().set_by_code("ZZTEST").unwrap().id,
            22
        );

        // Subsequent decode within TTL makes zero additional HTTP calls.
        let cards = decoder.decode("IBAg3gh24LwQ").await.unwrap();
        assert_eq!(cards.len(), 3);
        assert_eq!(hits.load(Ordering::SeqCst), 3);

        // A brand-new decoder pointing at the same disk cache loads ZZTEST immediately with zero HTTP calls!
        let decoder2 = DeckfmtDecoder::new(RemoteTablesConfig {
            manifest_url: Some(format!("{base}/deckfmt/manifest.json")),
            cache_path: Some(cache_path),
            refresh_interval: Duration::from_secs(600),
            http_client: None,
        })
        .unwrap();
        let tables2 = decoder2.tables().await;
        assert_eq!(tables2.latest_version(), Some(3));
        assert_eq!(
            tables2
                .for_version(2)
                .unwrap()
                .set_by_code("ZZTEST")
                .unwrap()
                .id,
            22
        );
        let _ = decoder2.decode("IBAg3gh24LwQ").await.unwrap();
        assert_eq!(hits.load(Ordering::SeqCst), 3);

        server.abort();
    }

    #[tokio::test]
    async fn refuses_bad_sha256_and_incompatible_revisions() {
        let embedded = DeckfmtTables::embedded();
        let v2 = embedded.version_table(2).unwrap().clone();

        let mut bad_compat = v2.clone();
        bad_compat.revision = 2;
        bad_compat.sets[16].number_in_faction_bits = 5; // MUSUBI changed!
        let bad_compat_bytes = serde_json::to_vec(&bad_compat).unwrap();

        let mut bad_sha = v2.clone();
        bad_sha.version = 3;
        bad_sha.revision = 1;
        let bad_sha_bytes = serde_json::to_vec(&bad_sha).unwrap();

        let manifest = Manifest {
            latest: Some(3),
            versions: vec![
                ManifestVersionEntry {
                    version: 2,
                    revision: 2,
                    path: "v2.r2.json".to_string(),
                    sha256: sha256_hex(&bad_compat_bytes),
                },
                ManifestVersionEntry {
                    version: 3,
                    revision: 1,
                    path: "v3.r1.json".to_string(),
                    sha256: "0".repeat(64),
                },
            ],
        };

        let mut routes = HashMap::new();
        routes.insert(
            "/deckfmt/manifest.json".to_string(),
            (200, serde_json::to_vec(&manifest).unwrap()),
        );
        routes.insert("/deckfmt/v2.r2.json".to_string(), (200, bad_compat_bytes));
        routes.insert("/deckfmt/v3.r1.json".to_string(), (200, bad_sha_bytes));

        let (base, _hits, server) = spawn_mock_http_server(routes).await;
        let decoder = DeckfmtDecoder::new(RemoteTablesConfig {
            manifest_url: Some(format!("{base}/deckfmt/manifest.json")),
            cache_path: None,
            refresh_interval: Duration::from_secs(600),
            http_client: None,
        })
        .unwrap();

        let outcome = decoder.refresh_now().await;
        assert!(outcome.loaded.is_empty());
        assert_eq!(
            outcome.refused,
            vec![
                "v2.r2.json: set 17 (MUSUBI) changed or removed".to_string(),
                "v3.r1.json: sha256 does not match the manifest".to_string(),
            ]
        );
        let tables = decoder.tables().await;
        assert_eq!(tables.latest_version(), Some(2));
        assert_eq!(tables.version_table(2).unwrap().revision, 1);

        server.abort();
    }

    #[tokio::test]
    async fn keeps_embedded_tables_when_manifest_returns_500() {
        let mut routes = HashMap::new();
        routes.insert("/deckfmt/manifest.json".to_string(), (500, b"boom".to_vec()));
        let (base, _hits, server) = spawn_mock_http_server(routes).await;

        let decoder = DeckfmtDecoder::new(RemoteTablesConfig {
            manifest_url: Some(format!("{base}/deckfmt/manifest.json")),
            cache_path: None,
            refresh_interval: Duration::from_secs(600),
            http_client: None,
        })
        .unwrap();

        let outcome = decoder.refresh_now().await;
        assert!(outcome.error.is_some());
        let cards = decoder.decode("IBEQWpRA").await.unwrap();
        assert_eq!(
            cards,
            vec![CardRefQty {
                reference: "ALT_MUSUBI_B_BR_74_R1".to_string(),
                quantity: 1,
            }]
        );

        server.abort();
    }
}
