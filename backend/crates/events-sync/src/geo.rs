use std::fs;
use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use chrono::{DateTime, Offset, Utc};
use chrono_tz::Tz;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tzf_rs::DefaultFinder;
use url::Url;

use crate::cache::{ExpiringCache, PhysTzCache, write_file_atomic};
use crate::error::EventsSyncError;
use crate::http::{HttpMethod, HttpRequest, HttpTransport, ReqwestTransport};

/// OpenStreetMap Nominatim Usage Policy compliant User-Agent (mirrors PHP `RE_NOMINATIM_USER_AGENT`, PFB-002).
pub const NOMINATIM_USER_AGENT: &str = "AlteredCore/1.0 (+https://altered.re)";

/// Default OpenStreetMap Nominatim base URL.
pub const NOMINATIM_BASE_URL: &str = "https://nominatim.openstreetmap.org";

static TZ_FINDER: LazyLock<DefaultFinder> = LazyLock::new(DefaultFinder::new);

/// Validate an IANA timezone name using `chrono-tz`.
#[must_use]
pub fn validate_iana_timezone(name: &str) -> Option<Tz> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return None;
    }
    Tz::from_str(trimmed).ok()
}

/// Resolve `(lat, lon)` coordinates to an IANA [`Tz`] completely offline using `tzf-rs`,
/// validated against `chrono-tz`.
///
/// Returns `None` for out-of-range coordinates or points outside any known timezone polygon.
#[must_use]
pub fn timezone_from_coords(lat: f64, lon: f64) -> Option<Tz> {
    if !lat.is_finite() || !lon.is_finite() || !(-90.0..=90.0).contains(&lat) || !(-180.0..=180.0).contains(&lon) {
        return None;
    }

    // IMPORTANT: tzf-rs takes (longitude, latitude).
    let primary = TZ_FINDER.get_tz_name(lon, lat);
    if !primary.is_empty()
        && let Ok(tz) = Tz::from_str(primary)
    {
        return Some(tz);
    }

    for candidate in TZ_FINDER.get_tz_names(lon, lat) {
        if let Ok(tz) = Tz::from_str(candidate) {
            return Some(tz);
        }
    }

    None
}

/// Resolve `(lat, lon)` coordinates to an IANA timezone name string via `tzf-rs`, falling back to `"UTC"`.
#[must_use]
pub fn timezone_name_from_coords(lat: f64, lon: f64) -> String {
    timezone_from_coords(lat, lon)
        .map_or_else(|| "UTC".to_string(), |tz| tz.name().to_string())
}

/// Compute the UTC offset in seconds for `tz` at the given UTC `instant`.
#[must_use]
pub fn utc_offset_seconds_at(tz: Tz, instant: DateTime<Utc>) -> i32 {
    instant.with_timezone(&tz).offset().fix().local_minus_utc()
}

/// Per-request outbound Nominatim call budget guard (mirrors PHP `reNominatimConsumeBudget`, WPF-017).
#[derive(Debug)]
pub struct NominatimBudget {
    max_per_request: usize,
    used: AtomicUsize,
}

impl NominatimBudget {
    /// Create a new budget guard allowing up to `max_per_request` outbound Nominatim requests.
    #[must_use]
    pub const fn new(max_per_request: usize) -> Self {
        Self {
            max_per_request,
            used: AtomicUsize::new(0),
        }
    }

    /// Attempt to consume 1 unit of budget; returns `false` once exhausted.
    #[must_use]
    pub fn try_consume(&self) -> bool {
        let mut current = self.used.load(Ordering::Relaxed);
        loop {
            if current >= self.max_per_request {
                return false;
            }
            match self.used.compare_exchange_weak(
                current,
                current + 1,
                Ordering::SeqCst,
                Ordering::Relaxed,
            ) {
                Ok(_) => return true,
                Err(actual) => current = actual,
            }
        }
    }

    /// Reset the consumed count to 0.
    pub fn reset(&self) {
        self.used.store(0, Ordering::SeqCst);
    }

    /// Return how many outbound calls have been consumed.
    #[must_use]
    pub fn used(&self) -> usize {
        self.used.load(Ordering::Relaxed)
    }

    /// Return how many outbound calls remain in this budget.
    #[must_use]
    pub fn remaining(&self) -> usize {
        self.max_per_request.saturating_sub(self.used())
    }
}

impl Default for NominatimBudget {
    fn default() -> Self {
        Self::new(5)
    }
}

/// Configuration for cross-request Nominatim quota enforcement (mirrors PHP `reNominatimConsumeGlobalQuota`).
#[derive(Debug, Clone)]
pub struct NominatimQuotaConfig {
    pub max_per_ip_per_min: usize,
    pub max_global_per_min: usize,
    pub min_interval_secs: i64,
    pub quota_path: Option<PathBuf>,
}

impl Default for NominatimQuotaConfig {
    fn default() -> Self {
        Self {
            max_per_ip_per_min: 10,
            max_global_per_min: 30,
            min_interval_secs: 1,
            quota_path: None,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct QuotaState {
    #[serde(default)]
    last: i64,
    #[serde(default)]
    global: Vec<i64>,
    #[serde(default)]
    ips: IndexMap<String, Vec<i64>>,
}

#[derive(Debug, Default)]
struct QuotaMem {
    data: QuotaState,
    last_disk_bytes: Option<Vec<u8>>,
    flushing: bool,
    pending_flush: Option<(u64, Vec<u8>)>,
    reset_epoch: u64,
}

/// Cross-request Nominatim rate-limit/quota tracker (per-IP/min cap, global/min cap, 1 req/s spacing).
///
/// Disk reads/writes (`load_quota_state` / `write_file_atomic` / `remove_file`) never execute
/// while holding the internal `std::sync::Mutex`.
#[derive(Debug)]
pub struct NominatimQuota {
    config: NominatimQuotaConfig,
    state: Mutex<QuotaMem>,
}

impl NominatimQuota {
    /// Create a new quota tracker (loading persisted state if `config.quota_path` exists).
    #[must_use]
    pub fn new(config: NominatimQuotaConfig) -> Self {
        let loaded = config.quota_path.as_deref().and_then(load_quota_state);
        let (initial, last_disk_bytes) = match loaded {
            Some((state, bytes)) => (state, Some(bytes)),
            None => (QuotaState::default(), None),
        };
        Self {
            config,
            state: Mutex::new(QuotaMem {
                data: initial,
                last_disk_bytes,
                flushing: false,
                pending_flush: None,
                reset_epoch: 0,
            }),
        }
    }

    /// Consume 1 quota slot for `ip` at unix timestamp `now_unix` (mirrors PHP `reNominatimConsumeGlobalQuota`).
    #[must_use]
    pub fn try_consume_at(&self, ip: Option<&str>, now_unix: i64) -> bool {
        self.try_consume_inner(ip, now_unix, true)
    }

    /// Consume 1 quota slot enforcing per-IP/min and global/min caps while delegating spacing
    /// to an async `tokio::time` pacer.
    #[must_use]
    pub fn try_consume_without_spacing(&self, ip: Option<&str>, now_unix: i64) -> bool {
        self.try_consume_inner(ip, now_unix, false)
    }

    fn try_consume_inner(&self, ip: Option<&str>, now_unix: i64, enforce_interval: bool) -> bool {
        // Read any cross-process disk updates BEFORE acquiring the mutex.
        let disk_loaded = self.config.quota_path.as_deref().and_then(load_quota_state);

        let initial_flush = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());

            // Adopt external disk state only when no local flush is in-flight/pending
            // so concurrent in-process threads never clobber fresher in-memory updates.
            if !guard.flushing
                && guard.pending_flush.is_none()
                && let Some((disk_state, disk_bytes)) = disk_loaded
                && guard.last_disk_bytes.as_deref() != Some(disk_bytes.as_slice())
            {
                guard.data = disk_state;
                guard.last_disk_bytes = Some(disk_bytes);
            }

            let cutoff = now_unix - 60;
            if enforce_interval
                && self.config.min_interval_secs > 0
                && guard.data.last > 0
                && (now_unix - guard.data.last) < self.config.min_interval_secs
            {
                return false;
            }

            guard.data.global.retain(|&ts| ts > cutoff && ts <= now_unix + 5);
            if self.config.max_global_per_min > 0
                && guard.data.global.len() >= self.config.max_global_per_min
            {
                return false;
            }

            let ip_key = hash_ip(ip);
            let mut pruned_ips = IndexMap::new();
            for (k, mut list) in std::mem::take(&mut guard.data.ips) {
                list.retain(|&ts| ts > cutoff && ts <= now_unix + 5);
                if !list.is_empty() {
                    pruned_ips.insert(k, list);
                }
            }
            guard.data.ips = pruned_ips;

            let ip_hits_len = guard.data.ips.get(&ip_key).map_or(0, Vec::len);
            if self.config.max_per_ip_per_min > 0 && ip_hits_len >= self.config.max_per_ip_per_min {
                return false;
            }

            guard.data.global.push(now_unix);
            guard.data.ips.entry(ip_key).or_default().push(now_unix);
            if guard.data.ips.len() > 256 {
                let drop_count = guard.data.ips.len() - 256;
                let kept: IndexMap<String, Vec<i64>> =
                    guard.data.ips.drain(..).skip(drop_count).collect();
                guard.data.ips = kept;
            }
            guard.data.last = now_unix;

            if self.config.quota_path.is_some()
                && let Ok(json) = serde_json::to_vec(&guard.data)
            {
                let epoch = guard.reset_epoch;
                if guard.flushing {
                    guard.pending_flush = Some((epoch, json));
                    None
                } else {
                    guard.flushing = true;
                    Some((epoch, json))
                }
            } else {
                None
            }
        };

        // Perform all disk persistence strictly outside the mutex via a single draining writer
        // so concurrent snapshots can never reorder or regress on disk.
        if let (Some(path), Some(mut next)) = (self.config.quota_path.as_deref(), initial_flush) {
            loop {
                let (epoch, payload) = next;
                let write_ok = write_file_atomic(path, &payload).is_ok();
                let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
                if write_ok && guard.reset_epoch == epoch {
                    guard.last_disk_bytes = Some(payload);
                }
                match guard.pending_flush.take() {
                    Some((next_epoch, next_payload)) if next_epoch >= guard.reset_epoch => {
                        next = (next_epoch, next_payload);
                    }
                    _ => {
                        guard.flushing = false;
                        break;
                    }
                }
            }
        }

        true
    }

    /// Consume 1 quota slot using the current wall-clock time.
    #[must_use]
    pub fn try_consume(&self, ip: Option<&str>) -> bool {
        self.try_consume_at(ip, Utc::now().timestamp())
    }

    /// Reset quota state in memory and remove any persisted quota file.
    pub fn reset(&self) {
        {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            guard.data = QuotaState::default();
            guard.last_disk_bytes = None;
            guard.pending_flush = None;
            guard.reset_epoch = guard.reset_epoch.wrapping_add(1);
        }
        if let Some(path) = self.config.quota_path.as_deref() {
            let _ = fs::remove_file(path);
        }
    }
}

/// How [`NominatimClient`] behaves when spacing interval has not yet elapsed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum RateLimitMode {
    /// Immediately reject calls within the minimum interval (matches PHP interactive requests).
    #[default]
    Reject,
    /// Pace outbound calls politely with `tokio::time::sleep` (for background sync jobs).
    Wait,
}

/// Result of geocoding a physical venue address via Nominatim.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GeocodedAddress {
    pub lat: f64,
    pub lon: f64,
    pub country_code: Option<String>,
    pub display_name: Option<String>,
}

/// Result of geocoding a city search query via Nominatim (mirrors PHP `reGeocodeCity`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CityCoordinates {
    pub lat: f64,
    pub lon: f64,
    pub display_name: String,
}

/// Configuration for [`NominatimClient`].
#[derive(Debug, Clone)]
pub struct NominatimConfig {
    pub base_url: String,
    pub user_agent: String,
    pub timeout: Duration,
    pub connect_timeout: Duration,
    pub rate_limit_mode: RateLimitMode,
    pub min_request_interval: Duration,
    pub quota: NominatimQuotaConfig,
    pub tz_seed_path: Option<PathBuf>,
    pub tz_runtime_path: Option<PathBuf>,
    pub tz_max_entries: usize,
    pub venue_neg_cache_path: Option<PathBuf>,
    pub city_pos_cache_path: Option<PathBuf>,
    pub city_neg_cache_path: Option<PathBuf>,
    pub venue_neg_ttl_secs: i64,
    pub city_pos_ttl_secs: i64,
    pub city_neg_ttl_secs: i64,
    pub city_cache_max_entries: usize,
}

impl Default for NominatimConfig {
    fn default() -> Self {
        Self {
            base_url: NOMINATIM_BASE_URL.to_string(),
            user_agent: NOMINATIM_USER_AGENT.to_string(),
            timeout: Duration::from_secs(10),
            connect_timeout: Duration::from_secs(5),
            rate_limit_mode: RateLimitMode::Reject,
            min_request_interval: Duration::from_secs(1),
            quota: NominatimQuotaConfig::default(),
            tz_seed_path: None,
            tz_runtime_path: None,
            tz_max_entries: 2000,
            venue_neg_cache_path: None,
            city_pos_cache_path: None,
            city_neg_cache_path: None,
            venue_neg_ttl_secs: 3600,
            city_pos_ttl_secs: 86_400,
            city_neg_ttl_secs: 600,
            city_cache_max_entries: 200,
        }
    }
}

/// Nominatim geocoding client with rate-limiting, positive/negative disk+memory caches,
/// and offline `tzf-rs` coordinate -> IANA timezone resolution.
pub struct NominatimClient {
    config: NominatimConfig,
    transport: Arc<dyn HttpTransport>,
    tz_cache: PhysTzCache,
    venue_neg_cache: ExpiringCache<()>,
    city_pos_cache: ExpiringCache<CityCoordinates>,
    city_neg_cache: ExpiringCache<()>,
    quota: NominatimQuota,
    pacer: tokio::sync::Mutex<Option<tokio::time::Instant>>,
}

impl NominatimClient {
    /// Construct a new [`NominatimClient`] using the default `reqwest` (`rustls-tls`) transport.
    pub fn new(config: NominatimConfig) -> Result<Self, EventsSyncError> {
        let transport = Arc::new(ReqwestTransport::new(config.connect_timeout)?);
        Ok(Self::with_transport(config, transport))
    }

    /// Construct a [`NominatimClient`] with an injected [`HttpTransport`] (for offline tests).
    #[must_use]
    pub fn with_transport(config: NominatimConfig, transport: Arc<dyn HttpTransport>) -> Self {
        let tz_cache = PhysTzCache::with_paths(
            config.tz_seed_path.clone(),
            config.tz_runtime_path.clone(),
            config.tz_max_entries,
        );
        let venue_neg_cache = match &config.venue_neg_cache_path {
            Some(p) => ExpiringCache::with_disk(p.clone(), 200),
            None => ExpiringCache::in_memory(200),
        };
        let city_pos_cache = match &config.city_pos_cache_path {
            Some(p) => ExpiringCache::with_disk(p.clone(), config.city_cache_max_entries),
            None => ExpiringCache::in_memory(config.city_cache_max_entries),
        };
        let city_neg_cache = match &config.city_neg_cache_path {
            Some(p) => ExpiringCache::with_disk(p.clone(), config.city_cache_max_entries),
            None => ExpiringCache::in_memory(config.city_cache_max_entries),
        };
        let quota = NominatimQuota::new(config.quota.clone());

        Self {
            config,
            transport,
            tz_cache,
            venue_neg_cache,
            city_pos_cache,
            city_neg_cache,
            quota,
            pacer: tokio::sync::Mutex::new(None),
        }
    }

    /// Access the underlying physical venue timezone cache (`phys-tz-cache.json`).
    #[must_use]
    pub fn tz_cache(&self) -> &PhysTzCache {
        &self.tz_cache
    }

    /// Access the cross-request quota tracker.
    #[must_use]
    pub fn quota(&self) -> &NominatimQuota {
        &self.quota
    }

    /// Begin batching timezone cache disk flushes (mirrors PHP `rePhysBeginTzCacheBatch`).
    pub fn begin_tz_batch(&self) {
        self.tz_cache.begin_batch();
    }

    /// Flush batched timezone cache writes atomically to disk (mirrors PHP `rePhysFlushTzCacheBatch`).
    pub fn flush_tz_batch(&self) -> std::io::Result<()> {
        self.tz_cache.flush_batch()
    }

    /// Low-level Nominatim address geocode (`GET /search?q=...&format=json&limit=1&addressdetails=1`).
    pub async fn geocode_address(
        &self,
        address: &str,
    ) -> Result<Option<GeocodedAddress>, EventsSyncError> {
        let mut url = Url::parse(&format!(
            "{}/search",
            self.config.base_url.trim_end_matches('/')
        ))
        .map_err(|e| EventsSyncError::InvalidUrl(e.to_string()))?;
        url.query_pairs_mut()
            .append_pair("q", address)
            .append_pair("format", "json")
            .append_pair("limit", "1")
            .append_pair("addressdetails", "1");

        let req = HttpRequest {
            method: HttpMethod::Get,
            url: url.into(),
            headers: vec![
                ("Accept".to_string(), "application/json".to_string()),
                ("User-Agent".to_string(), self.config.user_agent.clone()),
            ],
            body: None,
            timeout: self.config.timeout,
        };

        let resp = self.transport.send(req).await?;
        if resp.status != 200 {
            return Ok(None);
        }

        let Some(items) = resp.json::<Vec<serde_json::Value>>() else {
            return Ok(None);
        };
        let Some(first) = items.first().and_then(serde_json::Value::as_object) else {
            return Ok(None);
        };

        let Some(lat) = parse_coord(first.get("lat")) else {
            return Ok(None);
        };
        let Some(lon) = parse_coord(first.get("lon")) else {
            return Ok(None);
        };

        let country_code = first
            .get("address")
            .and_then(serde_json::Value::as_object)
            .and_then(|addr| addr.get("country_code"))
            .and_then(serde_json::Value::as_str)
            .map(|cc| cc.trim().to_ascii_uppercase())
            .filter(|cc| !cc.is_empty());

        let display_name = first
            .get("display_name")
            .and_then(serde_json::Value::as_str)
            .map(ToOwned::to_owned);

        Ok(Some(GeocodedAddress {
            lat,
            lon,
            country_code,
            display_name,
        }))
    }

    /// Resolve the IANA timezone for a physical tournament `location` string
    /// (mirrors PHP `rePhysLocationTimezone` using offline `tzf-rs` instead of PHP `DateTimeZone::PER_COUNTRY`).
    ///
    /// Lookup order:
    /// 1. Empty string -> `"UTC"`
    /// 2. Positive cache (`phys-tz-cache.json` seed/runtime + memory) -> validated IANA timezone
    /// 3. Negative venue cache (TTL 3600s) -> `"UTC"`
    /// 4. Outbound Nominatim lookup (subject to `budget` + `quota`, with up to 2 progressive
    ///    comma-segment suffix fallbacks: `"Venue, City, Country"` -> `"City, Country"` -> `"Country"`)
    /// 5. Offline `(lat, lon)` -> IANA timezone resolution via `tzf-rs` + `chrono-tz` validation
    /// 6. Cache hit persisted to `tz_cache`, or failure cached in `venue_neg_cache`.
    pub async fn resolve_location_timezone(
        &self,
        location: &str,
        budget: &NominatimBudget,
        client_ip: Option<&str>,
    ) -> String {
        if location.trim().is_empty() {
            return "UTC".to_string();
        }

        if let Some(cached) = self.tz_cache.get(location)
            && validate_iana_timezone(&cached).is_some()
        {
            return cached;
        }

        if self.venue_neg_cache.contains(location) {
            return "UTC".to_string();
        }

        let mut geo: Option<GeocodedAddress> = None;
        let mut attempted = false;

        if self.acquire_outbound_slot(budget, client_ip).await {
            attempted = true;
            geo = self.geocode_address(location).await.ok().flatten();
        }

        if geo.is_none() && attempted {
            // Progressive suffix fallback: strip leading comma-separated segments (max 2 retries).
            let segments: Vec<&str> = location
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect();
            let max_fallback = segments.len().min(3);
            for i in 1..max_fallback {
                if !self.acquire_outbound_slot(budget, client_ip).await {
                    break;
                }
                let shorter = segments[i..].join(", ");
                geo = self.geocode_address(&shorter).await.ok().flatten();
                if geo.is_some() {
                    break;
                }
            }
        }

        let Some(found) = geo else {
            if attempted {
                self.venue_neg_cache
                    .insert(location, None, self.config.venue_neg_ttl_secs);
            }
            return "UTC".to_string();
        };

        let tz_name = timezone_name_from_coords(found.lat, found.lon);
        let _ = self.tz_cache.insert(location, tz_name.clone());
        tz_name
    }

    /// Geocode a city search string to coordinates via Nominatim
    /// (mirrors PHP `reGeocodeCity`, including UTF-8 lowercase cache keys and separate positive/negative caches).
    pub async fn geocode_city(
        &self,
        city: &str,
        budget: &NominatimBudget,
        client_ip: Option<&str>,
    ) -> Option<CityCoordinates> {
        let trimmed = city.trim();
        let key = trimmed.to_lowercase();
        if key.chars().count() < 2 || !key.chars().any(char::is_alphabetic) {
            return None;
        }

        if let Some(hit) = self.city_pos_cache.get(&key) {
            return Some(hit);
        }
        if self.city_neg_cache.contains(&key) {
            return None;
        }

        if !self.acquire_outbound_slot(budget, client_ip).await {
            return None;
        }

        let mut url = Url::parse(&format!(
            "{}/search",
            self.config.base_url.trim_end_matches('/')
        ))
        .ok()?;
        url.query_pairs_mut()
            .append_pair("q", trimmed)
            .append_pair("format", "json")
            .append_pair("limit", "1");

        let req = HttpRequest {
            method: HttpMethod::Get,
            url: url.into(),
            headers: vec![
                ("Accept".to_string(), "application/json".to_string()),
                ("User-Agent".to_string(), self.config.user_agent.clone()),
            ],
            body: None,
            timeout: self.config.timeout,
        };

        let parsed_item = match self.transport.send(req).await {
            Ok(resp) if resp.status == 200 => resp
                .json::<Vec<serde_json::Value>>()
                .and_then(|mut arr| if arr.is_empty() { None } else { Some(arr.remove(0)) })
                .and_then(|v| v.as_object().cloned()),
            _ => None,
        };

        let Some(item) = parsed_item else {
            self.city_neg_cache
                .insert(key, None, self.config.city_neg_ttl_secs);
            return None;
        };

        let lat = parse_coord(item.get("lat")).unwrap_or(0.0);
        let lon = parse_coord(item.get("lon")).unwrap_or(0.0);
        let display_name = item
            .get("display_name")
            .and_then(serde_json::Value::as_str)
            .map_or_else(|| trimmed.to_string(), ToOwned::to_owned);

        let coords = CityCoordinates {
            lat,
            lon,
            display_name,
        };
        self.city_pos_cache.insert(
            key,
            Some(coords.clone()),
            self.config.city_pos_ttl_secs,
        );
        Some(coords)
    }

    async fn acquire_outbound_slot(
        &self,
        budget: &NominatimBudget,
        client_ip: Option<&str>,
    ) -> bool {
        if !budget.try_consume() {
            return false;
        }

        match self.config.rate_limit_mode {
            RateLimitMode::Reject => self.quota.try_consume(client_ip),
            RateLimitMode::Wait => {
                let mut last_guard = self.pacer.lock().await;
                if let Some(prev) = *last_guard {
                    let elapsed = prev.elapsed();
                    if elapsed < self.config.min_request_interval {
                        tokio::time::sleep(self.config.min_request_interval - elapsed).await;
                    }
                }
                let allowed = self
                    .quota
                    .try_consume_without_spacing(client_ip, Utc::now().timestamp());
                if allowed {
                    *last_guard = Some(tokio::time::Instant::now());
                }
                allowed
            }
        }
    }
}

fn parse_coord(val: Option<&serde_json::Value>) -> Option<f64> {
    match val {
        Some(serde_json::Value::Number(n)) => n.as_f64().filter(|f| f.is_finite()),
        Some(serde_json::Value::String(s)) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()),
        _ => None,
    }
}

fn hash_ip(ip: Option<&str>) -> String {
    let raw = ip
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("unknown");
    let digest = Sha256::digest(raw.as_bytes());
    let mut hex = String::with_capacity(16);
    for byte in &digest[..8] {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

fn load_quota_state(path: &Path) -> Option<(QuotaState, Vec<u8>)> {
    let raw = fs::read(path).ok()?;
    if raw.is_empty() {
        return None;
    }
    let state = serde_json::from_slice(&raw).ok()?;
    Some((state, raw))
}
