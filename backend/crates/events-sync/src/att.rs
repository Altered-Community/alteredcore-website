use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use chrono::Utc;
use chrono_tz::Tz;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use url::Url;

use crate::cache::ExpiringCache;
use crate::date::{
    format_date, format_tournament_format, has_time_component, phys_start_instant_iso, rawurlencode,
};
use crate::error::EventsSyncError;
use crate::http::{HttpMethod, HttpRequest, HttpTransport, ReqwestTransport};

/// Default Altered Tournament Tools (ATT) API v1 base URL (mirrors PHP `RE_API_BASE_URL`).
pub const ATT_API_BASE_URL: &str = "https://altered-tournament-tools.com/api/v1";

/// Default public tournament page URL prefix (mirrors PHP `RE_TOURNAMENT_BASE_URL`).
pub const ATT_TOURNAMENT_BASE_URL: &str = "https://altered-tournament-tools.com/tournaments/";

/// Configuration for [`AttClient`].
#[derive(Debug, Clone)]
pub struct AttClientConfig {
    pub base_url: String,
    pub tournament_base_url: String,
    pub api_key: Option<String>,
    pub timeout: Duration,
    pub connect_timeout: Duration,
    pub upcoming_cache_ttl: Duration,
    pub upcoming_cache_path: Option<PathBuf>,
    pub upcoming_cache_max_entries: usize,
}

impl Default for AttClientConfig {
    fn default() -> Self {
        Self {
            base_url: ATT_API_BASE_URL.to_string(),
            tournament_base_url: ATT_TOURNAMENT_BASE_URL.to_string(),
            api_key: None,
            timeout: Duration::from_secs(15),
            connect_timeout: Duration::from_secs(5),
            upcoming_cache_ttl: Duration::from_secs(300),
            upcoming_cache_path: None,
            upcoming_cache_max_entries: 20,
        }
    }
}

/// Raw ATT tournament object deserialized from `/tournaments/upcoming` or `/tournaments/search`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AttRawTournament {
    #[serde(default, deserialize_with = "de_opt_scalar_string")]
    pub id: String,
    #[serde(default, deserialize_with = "de_opt_scalar_string")]
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(
        default,
        rename = "startDate",
        skip_serializing_if = "Option::is_none"
    )]
    pub start_date: Option<String>,
    #[serde(default, rename = "endDate", skip_serializing_if = "Option::is_none")]
    pub end_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub venue: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub city: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub country: Option<String>,
    #[serde(
        default,
        rename = "countryCode",
        alias = "country_code",
        skip_serializing_if = "Option::is_none"
    )]
    pub country_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
    #[serde(
        default,
        rename = "playerCount",
        deserialize_with = "de_opt_i64",
        skip_serializing_if = "Option::is_none"
    )]
    pub player_count: Option<i64>,
    #[serde(
        default,
        rename = "maxPlayers",
        deserialize_with = "de_opt_i64",
        skip_serializing_if = "Option::is_none"
    )]
    pub max_players: Option<i64>,
    #[serde(
        default,
        deserialize_with = "de_opt_f64",
        skip_serializing_if = "Option::is_none"
    )]
    pub distance: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(
        default,
        rename = "isOnline",
        alias = "online",
        alias = "is_online",
        skip_serializing_if = "Option::is_none"
    )]
    pub is_online: Option<bool>,
    #[serde(
        default,
        rename = "eventType",
        alias = "event_type",
        alias = "type",
        skip_serializing_if = "Option::is_none"
    )]
    pub event_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier: Option<String>,
    #[serde(
        default,
        alias = "lat",
        deserialize_with = "de_opt_f64",
        skip_serializing_if = "Option::is_none"
    )]
    pub latitude: Option<f64>,
    #[serde(
        default,
        alias = "lon",
        alias = "lng",
        deserialize_with = "de_opt_f64",
        skip_serializing_if = "Option::is_none"
    )]
    pub longitude: Option<f64>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl AttRawTournament {
    /// Effective raw date string (`date` preferred, falling back to `startDate`).
    #[must_use]
    pub fn raw_date(&self) -> &str {
        self.date
            .as_deref()
            .or(self.start_date.as_deref())
            .unwrap_or("")
    }

    /// Effective location string (`location` preferred, falling back to `venue`, then composed `city, country`).
    #[must_use]
    pub fn effective_location(&self) -> String {
        if let Some(loc) = self.location.as_deref() {
            return loc.to_string();
        }
        if let Some(venue) = self.venue.as_deref() {
            return venue.to_string();
        }
        let mut parts = Vec::new();
        if let Some(city) = self.city.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            parts.push(city);
        }
        if let Some(country) = self
            .country
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            parts.push(country);
        }
        parts.join(", ")
    }
}

/// Paginated ATT API response envelope (`tournaments/upcoming` and `tournaments/search`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AttTournamentsResponse {
    #[serde(default)]
    pub tournaments: Vec<AttRawTournament>,
    #[serde(default)]
    pub total: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
    #[serde(default)]
    pub offset: Option<usize>,
}

/// POST `/tournaments/search` request payload (exact JSON field names matching ATT API).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AttSearchParams {
    pub limit: usize,
    pub offset: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub latitude: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub longitude: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub radius: Option<i32>,
    #[serde(rename = "dateFrom", skip_serializing_if = "Option::is_none")]
    pub date_from: Option<String>,
    #[serde(rename = "dateTo", skip_serializing_if = "Option::is_none")]
    pub date_to: Option<String>,
}

impl Default for AttSearchParams {
    fn default() -> Self {
        Self {
            limit: 50,
            offset: 0,
            location: None,
            latitude: None,
            longitude: None,
            radius: None,
            date_from: None,
            date_to: None,
        }
    }
}

/// Lenient search result matching PHP `reSearchTournaments` (WPF-014: distinguishes empty 200 vs error).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AttSearchOutcome {
    pub tournaments: Vec<AttRawTournament>,
    pub total: usize,
    pub limit: usize,
    pub offset: usize,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub error: bool,
}

/// Normalized structured venue/location metadata extracted from an ATT tournament.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NormalizedVenue {
    pub raw: String,
    pub venue: Option<String>,
    pub city: Option<String>,
    pub country: Option<String>,
    pub country_code: Option<String>,
}

impl NormalizedVenue {
    /// Progressive fallback queries for Nominatim geocoding (max 3 attempts:
    /// full address, minus leading venue segment, minus two leading segments).
    #[must_use]
    pub fn geocode_candidates(&self) -> Vec<String> {
        let trimmed = self.raw.trim();
        if trimmed.is_empty() {
            return Vec::new();
        }
        let segments: Vec<&str> = trimmed
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        if segments.is_empty() {
            return Vec::new();
        }
        let mut out = vec![trimmed.to_string()];
        let max_fallback = segments.len().min(3);
        for i in 1..max_fallback {
            let shorter = segments[i..].join(", ");
            if !shorter.is_empty() && !out.contains(&shorter) {
                out.push(shorter);
            }
        }
        out
    }
}

/// Physical vs online classification + tier/event-type metadata for an ATT tournament.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AttEventClassification {
    pub is_online: bool,
    pub event_type: Option<String>,
    pub tier: Option<String>,
}

/// Public physical event projection matching `api/state.php` and Angular `PhysicalEvent`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PhysicalEventView {
    pub id: String,
    pub name: String,
    pub date: String,
    #[serde(rename = "formattedDate")]
    pub formatted_date: String,
    pub start_instant_iso: Option<String>,
    pub start_has_time: bool,
    pub location: String,
    pub format: String,
    pub players: String,
    pub distance: Option<f64>,
    pub description: String,
    pub url: String,
    pub source: String,
}

/// Normalize country/city/venue components from an [`AttRawTournament`].
#[must_use]
pub fn normalize_venue(raw: &AttRawTournament) -> NormalizedVenue {
    let raw_location = raw.effective_location();
    let segments: Vec<&str> = raw_location
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();

    let explicit_venue = raw
        .venue
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let explicit_city = raw
        .city
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let explicit_country = raw
        .country
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let country_code = raw
        .country_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_uppercase);

    let (inferred_venue, inferred_city, inferred_country) = match segments.as_slice() {
        [] => (None, None, None),
        [only] => (None, Some((*only).to_string()), None),
        [first, last] => (None, Some((*first).to_string()), Some((*last).to_string())),
        [first, .., second_last, last] => (
            Some((*first).to_string()),
            Some((*second_last).to_string()),
            Some((*last).to_string()),
        ),
    };

    NormalizedVenue {
        raw: raw_location,
        venue: explicit_venue.or(inferred_venue),
        city: explicit_city.or(inferred_city),
        country: explicit_country.or(inferred_country),
        country_code,
    }
}

/// Classify whether an ATT tournament is online vs physical, plus normalized `event_type` and `tier`.
#[must_use]
pub fn classify_att_event(raw: &AttRawTournament) -> AttEventClassification {
    let is_online = if let Some(explicit) = raw.is_online {
        explicit
    } else {
        let loc_lower = raw.effective_location().to_lowercase();
        let type_lower = raw
            .event_type
            .as_deref()
            .unwrap_or("")
            .to_lowercase();
        const ONLINE_MARKERS: &[&str] = &["online", "boardgamearena", "bga", "discord", "webcam"];
        ONLINE_MARKERS
            .iter()
            .any(|m| loc_lower.contains(m) || type_lower.contains(m))
    };

    let event_type = raw
        .event_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let tier = raw
        .tier
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    AttEventClassification {
        is_online,
        event_type,
        tier,
    }
}

/// Normalize one raw ATT tournament into the public [`PhysicalEventView`] (mirrors `api/state.php`).
#[must_use]
pub fn normalize_physical_event(
    raw: &AttRawTournament,
    lang: &str,
    venue_tz: Tz,
    tournament_base_url: &str,
) -> PhysicalEventView {
    let date_raw = raw.raw_date().to_string();
    let location = raw.effective_location();
    let players = match raw.player_count {
        Some(pc) => match raw.max_players {
            Some(mp) if mp != 0 => format!("{pc} / {mp}"),
            _ => pc.to_string(),
        },
        None => String::new(),
    };
    let distance = raw.distance.filter(|d| d.is_finite()).map(|d| {
        let rounded = (d * 10.0).round() / 10.0;
        if rounded == 0.0 { 0.0 } else { rounded }
    });

    PhysicalEventView {
        id: raw.id.clone(),
        name: raw.name.clone(),
        formatted_date: if date_raw.is_empty() {
            String::new()
        } else {
            format_date(&date_raw, lang)
        },
        start_instant_iso: if date_raw.is_empty() {
            None
        } else {
            phys_start_instant_iso(Some(&date_raw), venue_tz)
        },
        start_has_time: has_time_component(&date_raw),
        date: date_raw,
        location,
        format: format_tournament_format(raw.format.as_deref().unwrap_or(""), lang),
        players,
        distance,
        description: raw.description.clone().unwrap_or_default(),
        url: format!("{}{}", tournament_base_url, rawurlencode(&raw.id)),
        source: "physical".to_string(),
    }
}

/// Altered Tournament Tools (ATT) HTTP client with TTL caching and pluggable transport.
pub struct AttClient {
    config: AttClientConfig,
    transport: Arc<dyn HttpTransport>,
    upcoming_cache: ExpiringCache<AttTournamentsResponse>,
}

impl AttClient {
    /// Construct an [`AttClient`] backed by `reqwest` (`rustls-tls`).
    pub fn new(config: AttClientConfig) -> Result<Self, EventsSyncError> {
        let transport = Arc::new(ReqwestTransport::new(config.connect_timeout)?);
        Ok(Self::with_transport(config, transport))
    }

    /// Construct an [`AttClient`] with a custom [`HttpTransport`] (for mock tests).
    #[must_use]
    pub fn with_transport(config: AttClientConfig, transport: Arc<dyn HttpTransport>) -> Self {
        let upcoming_cache = match &config.upcoming_cache_path {
            Some(path) => ExpiringCache::with_disk(path.clone(), config.upcoming_cache_max_entries),
            None => ExpiringCache::in_memory(config.upcoming_cache_max_entries),
        };
        Self {
            config,
            transport,
            upcoming_cache,
        }
    }

    /// Whether a non-empty API key is configured.
    #[must_use]
    pub fn has_api_key(&self) -> bool {
        self.config
            .api_key
            .as_deref()
            .is_some_and(|k| !k.trim().is_empty())
    }

    /// Return the configured API key (never mutated by per-request overrides, WPF-008).
    #[must_use]
    pub fn api_key(&self) -> Option<&str> {
        self.config
            .api_key
            .as_deref()
            .map(str::trim)
            .filter(|k| !k.is_empty())
    }

    /// Return the configured public tournament base URL.
    #[must_use]
    pub fn tournament_base_url(&self) -> &str {
        &self.config.tournament_base_url
    }

    /// Send a raw GET request to an ATT API endpoint with optional `api_key_override` (WPF-008).
    pub async fn request_get<T: serde::de::DeserializeOwned>(
        &self,
        endpoint: &str,
        query: &[(&str, String)],
        api_key_override: Option<&str>,
    ) -> Result<T, EventsSyncError> {
        let mut url = Url::parse(&format!(
            "{}/{}",
            self.config.base_url.trim_end_matches('/'),
            endpoint.trim_start_matches('/')
        ))
        .map_err(|e| EventsSyncError::InvalidUrl(e.to_string()))?;

        if !query.is_empty() {
            let mut pairs = url.query_pairs_mut();
            for (k, v) in query {
                pairs.append_pair(k, v);
            }
        }

        let mut headers = vec![("Accept".to_string(), "application/json".to_string())];
        if let Some(key) = self.effective_api_key(api_key_override) {
            headers.push(("X-API-Key".to_string(), key.to_string()));
        }

        let resp = self
            .transport
            .send(HttpRequest {
                method: HttpMethod::Get,
                url: url.into(),
                headers,
                body: None,
                timeout: self.config.timeout,
            })
            .await?;

        if resp.status != 200 {
            return Err(EventsSyncError::UpstreamStatus {
                status: resp.status,
                body: resp.body,
            });
        }

        Ok(serde_json::from_str(&resp.body)?)
    }

    /// Send a JSON POST request to an ATT API endpoint with optional `api_key_override` (WPF-008).
    pub async fn request_post<B: Serialize, T: serde::de::DeserializeOwned>(
        &self,
        endpoint: &str,
        body: &B,
        api_key_override: Option<&str>,
    ) -> Result<T, EventsSyncError> {
        let url = format!(
            "{}/{}",
            self.config.base_url.trim_end_matches('/'),
            endpoint.trim_start_matches('/')
        );
        let serialized = serde_json::to_string(body)?;

        let mut headers = vec![
            ("Accept".to_string(), "application/json".to_string()),
            ("Content-Type".to_string(), "application/json".to_string()),
        ];
        if let Some(key) = self.effective_api_key(api_key_override) {
            headers.push(("X-API-Key".to_string(), key.to_string()));
        }

        let resp = self
            .transport
            .send(HttpRequest {
                method: HttpMethod::Post,
                url,
                headers,
                body: Some(serialized),
                timeout: self.config.timeout,
            })
            .await?;

        if resp.status != 200 {
            return Err(EventsSyncError::UpstreamStatus {
                status: resp.status,
                body: resp.body,
            });
        }

        Ok(serde_json::from_str(&resp.body)?)
    }

    /// Verify ATT API connectivity without mutating the configured API key (`admin/settings.php` test action).
    pub async fn test_connection(
        &self,
        api_key_override: Option<&str>,
    ) -> Result<bool, EventsSyncError> {
        if self.effective_api_key(api_key_override).is_none() {
            return Err(EventsSyncError::NoApiKey);
        }
        match self
            .request_get::<Value>(
                "tournaments/upcoming",
                &[("limit", "1".to_string())],
                api_key_override,
            )
            .await
        {
            Ok(_) => Ok(true),
            Err(EventsSyncError::UpstreamStatus { .. } | EventsSyncError::HttpTransport(_)) => {
                Ok(false)
            }
            Err(other) => Err(other),
        }
    }

    /// Fetch upcoming tournaments using the configured cache TTL and default API key.
    pub async fn get_upcoming_tournaments(
        &self,
        limit: usize,
        offset: usize,
    ) -> Result<AttTournamentsResponse, EventsSyncError> {
        self.get_upcoming_tournaments_with_key(limit, offset, None)
            .await
    }

    /// Fetch upcoming tournaments using the configured cache TTL and an optional per-call API key override.
    ///
    /// Passing `Some(key)` overrides the configured key for this call only without mutating `self`;
    /// passing `Some("")` omits `X-API-Key` for this call; passing `None` uses the configured key.
    pub async fn get_upcoming_tournaments_with_key(
        &self,
        limit: usize,
        offset: usize,
        api_key_override: Option<&str>,
    ) -> Result<AttTournamentsResponse, EventsSyncError> {
        self.get_upcoming_tournaments_at_with_key(
            limit,
            offset,
            self.config.upcoming_cache_ttl,
            Utc::now().timestamp(),
            api_key_override,
        )
        .await
    }

    /// Fetch upcoming tournaments with an explicit cache TTL and unix timestamp (deterministic tests).
    pub async fn get_upcoming_tournaments_at(
        &self,
        limit: usize,
        offset: usize,
        cache_ttl: Duration,
        now_unix: i64,
    ) -> Result<AttTournamentsResponse, EventsSyncError> {
        self.get_upcoming_tournaments_at_with_key(limit, offset, cache_ttl, now_unix, None)
            .await
    }

    /// Fetch upcoming tournaments with an explicit cache TTL, unix timestamp, and optional per-call API key override.
    pub async fn get_upcoming_tournaments_at_with_key(
        &self,
        limit: usize,
        offset: usize,
        cache_ttl: Duration,
        now_unix: i64,
        api_key_override: Option<&str>,
    ) -> Result<AttTournamentsResponse, EventsSyncError> {
        let effective_key = self.effective_api_key(api_key_override);
        let key = upcoming_cache_key(limit, offset, effective_key);
        let ttl_secs = cache_ttl.as_secs() as i64;
        if ttl_secs > 0
            && let Some(cached) = self.upcoming_cache.get_at(&key, now_unix)
        {
            return Ok(cached);
        }

        let res: AttTournamentsResponse = self
            .request_get(
                "tournaments/upcoming",
                &[("limit", limit.to_string()), ("offset", offset.to_string())],
                api_key_override,
            )
            .await?;

        if ttl_secs > 0 {
            self.upcoming_cache
                .insert_at(key, Some(res.clone()), ttl_secs, now_unix);
        }

        Ok(res)
    }

    /// Search ATT tournaments via `POST /tournaments/search`.
    pub async fn search_tournaments(
        &self,
        params: &AttSearchParams,
    ) -> Result<AttTournamentsResponse, EventsSyncError> {
        self.search_tournaments_with_key(params, None).await
    }

    /// Search ATT tournaments via `POST /tournaments/search` with an optional per-call API key override.
    pub async fn search_tournaments_with_key(
        &self,
        params: &AttSearchParams,
        api_key_override: Option<&str>,
    ) -> Result<AttTournamentsResponse, EventsSyncError> {
        self.request_post("tournaments/search", params, api_key_override)
            .await
    }

    /// Lenient search helper matching PHP `reSearchTournaments` (WPF-014: sets `error = true` on
    /// upstream failure while leaving `error = false` on HTTP 200 empty results).
    pub async fn search_tournaments_lenient(&self, params: &AttSearchParams) -> AttSearchOutcome {
        self.search_tournaments_lenient_with_key(params, None).await
    }

    /// Lenient search helper with an optional per-call API key override.
    pub async fn search_tournaments_lenient_with_key(
        &self,
        params: &AttSearchParams,
        api_key_override: Option<&str>,
    ) -> AttSearchOutcome {
        match self.search_tournaments_with_key(params, api_key_override).await {
            Ok(res) => {
                let total = res.total.unwrap_or(res.tournaments.len());
                AttSearchOutcome {
                    tournaments: res.tournaments,
                    total,
                    limit: res.limit.unwrap_or(params.limit),
                    offset: res.offset.unwrap_or(params.offset),
                    error: false,
                }
            }
            Err(_) => AttSearchOutcome {
                tournaments: Vec::new(),
                total: 0,
                limit: params.limit,
                offset: params.offset,
                error: true,
            },
        }
    }

    /// Clear the upcoming tournaments cache.
    pub fn clear_cache(&self) {
        self.upcoming_cache.clear();
    }

    /// Resolve the effective API key for a call given an optional per-call override.
    #[must_use]
    pub fn effective_api_key<'a>(&'a self, override_key: Option<&'a str>) -> Option<&'a str> {
        match override_key {
            Some(k) => {
                let t = k.trim();
                if t.is_empty() { None } else { Some(t) }
            }
            None => self.api_key(),
        }
    }
}

fn upcoming_cache_key(limit: usize, offset: usize, effective_key: Option<&str>) -> String {
    match effective_key {
        Some(key) => {
            let digest = Sha256::digest(key.as_bytes());
            let mut short = String::with_capacity(8);
            for byte in &digest[..4] {
                use std::fmt::Write as _;
                let _ = write!(&mut short, "{byte:02x}");
            }
            format!("{limit}:{offset}:{short}")
        }
        None => format!("{limit}:{offset}"),
    }
}

fn de_opt_scalar_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<Value>::deserialize(deserializer)?;
    Ok(match val {
        Some(Value::String(s)) => s,
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    })
}

fn de_opt_i64<'de, D>(deserializer: D) -> Result<Option<i64>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<Value>::deserialize(deserializer)?;
    Ok(match val {
        Some(Value::Number(n)) => n.as_i64().or_else(|| n.as_f64().map(|f| f as i64)),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok(),
        _ => None,
    })
}

fn de_opt_f64<'de, D>(deserializer: D) -> Result<Option<f64>, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Option::<Value>::deserialize(deserializer)?;
    Ok(match val {
        Some(Value::Number(n)) => n.as_f64().filter(|f| f.is_finite()),
        Some(Value::String(s)) => s.trim().parse::<f64>().ok().filter(|f| f.is_finite()),
        _ => None,
    })
}
