use crate::error::DeckImageError;
use crate::model::{CardImageMeta, UniqueCardData};
use crate::ssrf::{policy_for, validate_fetch_url};
use async_trait::async_trait;
use futures_util::stream::{self, StreamExt};
use image::codecs::png::PngEncoder;
use image::{ColorType, ImageEncoder, Rgba, RgbaImage};
use safe_http::{DnsResolver, SafeClientConfig, SystemDnsResolver, build_safe_client, read_capped_bytes};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

/// Default per-request HTTP timeout (seconds, matching `deckImageDownload`).
pub const DEFAULT_HTTP_TIMEOUT_SECS: u64 = 6;
/// Default maximum concurrent external image downloads.
pub const DEFAULT_MAX_CONCURRENCY: usize = 16;
/// Default maximum response body size per image (10 MiB).
pub const DEFAULT_MAX_IMAGE_BYTES: usize = 10 * 1024 * 1024;

/// Pluggable external image fetcher (`Send + Sync`, async-friendly).
#[async_trait]
pub trait ImageLoader: Send + Sync {
    /// Fetch image bytes for `urls` in parallel, returning `url -> bytes` for successful
    /// `image/*` responses. Missing or failed URLs are simply omitted from the map.
    async fn fetch_images(&self, urls: &[String]) -> HashMap<String, Vec<u8>>;
}

/// Pluggable metadata provider for Unique card faces and community image hydration.
#[async_trait]
pub trait UniqueCardProvider: Send + Sync {
    /// Optionally prefetch all card references needed for a render in a single upstream batch
    /// before `fetch_card_meta` and `fetch_uniques` are called.
    async fn prefetch_cards(&self, refs: &[String], lang: &str) {
        let _ = (refs, lang);
    }

    /// Fetch full Unique card definitions keyed by card reference.
    async fn fetch_uniques(&self, refs: &[String], lang: &str) -> HashMap<String, UniqueCardData>;

    /// Optionally hydrate `hasCommunityImages` / `imageVersion` metadata for non-unique refs and hero.
    async fn fetch_card_meta(&self, refs: &[String], lang: &str) -> HashMap<String, CardImageMeta> {
        let _ = (refs, lang);
        HashMap::new()
    }
}

/// Configuration for [`HttpImageLoader`].
#[derive(Debug, Clone)]
pub struct HttpImageLoaderConfig {
    pub timeout: Duration,
    pub max_concurrency: usize,
    pub max_bytes: usize,
    /// When `true` (default), blocks non-public IPs and internal hostnames unless listed in `allowed_hosts`.
    pub enforce_ssrf: bool,
    /// Hostnames explicitly permitted even when `enforce_ssrf` is `true` (e.g. local dev CDN).
    pub allowed_hosts: Vec<String>,
    /// User-Agent header sent on outbound CDN requests.
    pub user_agent: String,
}

impl Default for HttpImageLoaderConfig {
    fn default() -> Self {
        Self {
            timeout: Duration::from_secs(DEFAULT_HTTP_TIMEOUT_SECS),
            max_concurrency: DEFAULT_MAX_CONCURRENCY,
            max_bytes: DEFAULT_MAX_IMAGE_BYTES,
            enforce_ssrf: true,
            allowed_hosts: Vec::new(),
            user_agent: format!("alteredcore-deck-image/{}", env!("CARGO_PKG_VERSION")),
        }
    }
}

/// Production `reqwest` (`rustls-tls`) image loader with disabled redirects (`PFA-003`),
/// fail-closed DNS resolution & pinning via `safe-http`, Content-Type `image/*` verification,
/// streaming byte capping, and bounded concurrency.
#[derive(Debug, Clone)]
pub struct HttpImageLoader {
    client: reqwest::Client,
    config: HttpImageLoaderConfig,
}

impl HttpImageLoader {
    /// Creates an [`HttpImageLoader`] using system DNS with fail-closed SSRF validation & pinning.
    pub fn new(config: HttpImageLoaderConfig) -> Result<Self, DeckImageError> {
        Self::with_resolver(config, Arc::new(SystemDnsResolver))
    }

    /// Creates an [`HttpImageLoader`] using an injected [`DnsResolver`] (for deterministic SSRF tests).
    pub fn with_resolver(
        config: HttpImageLoaderConfig,
        resolver: Arc<dyn DnsResolver>,
    ) -> Result<Self, DeckImageError> {
        let client_cfg = SafeClientConfig {
            timeout: config.timeout,
            connect_timeout: Duration::from_secs(5).min(config.timeout),
            user_agent: Some(config.user_agent.clone()),
            extra_ca_cert_pem: None,
            policy: policy_for(&config.allowed_hosts, config.enforce_ssrf),
        };
        let client = build_safe_client(&client_cfg, resolver)
            .map_err(|e| DeckImageError::HttpClient(e.to_string()))?;
        Ok(Self { client, config })
    }

    /// Creates an [`HttpImageLoader`] with default settings (6s timeout, redirects disabled, SSRF enabled).
    pub fn with_defaults() -> Result<Self, DeckImageError> {
        Self::new(HttpImageLoaderConfig::default())
    }

    /// Creates an [`HttpImageLoader`] wrapping a caller-supplied `reqwest::Client` (e.g. custom CA).
    pub fn from_client(client: reqwest::Client, config: HttpImageLoaderConfig) -> Self {
        Self { client, config }
    }

    async fn fetch_one(&self, raw_url: String) -> Option<(String, Vec<u8>)> {
        let parsed = validate_fetch_url(
            &raw_url,
            &self.config.allowed_hosts,
            self.config.enforce_ssrf,
        )?;
        let resp = self.client.get(parsed).send().await.ok()?;
        if resp.status() != reqwest::StatusCode::OK {
            return None;
        }
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        if !content_type.to_ascii_lowercase().starts_with("image/") {
            return None;
        }
        let bytes = read_capped_bytes(resp, self.config.max_bytes).await.ok()?;
        if bytes.is_empty() {
            return None;
        }
        Some((raw_url, bytes))
    }
}

#[async_trait]
impl ImageLoader for HttpImageLoader {
    async fn fetch_images(&self, urls: &[String]) -> HashMap<String, Vec<u8>> {
        let mut unique = Vec::new();
        let mut seen = HashSet::new();
        for url in urls {
            if !url.is_empty() && seen.insert(url.as_str()) {
                unique.push(url.clone());
            }
        }
        if unique.is_empty() {
            return HashMap::new();
        }
        let concurrency = self.config.max_concurrency.max(1);
        stream::iter(unique.into_iter().map(|u| self.fetch_one(u)))
            .buffer_unordered(concurrency)
            .filter_map(|res| async move { res })
            .collect()
            .await
    }
}

/// Deterministic in-memory [`ImageLoader`] for offline tests and pre-loaded fixtures.
#[derive(Debug, Clone, Default)]
pub struct MemoryImageLoader {
    images: HashMap<String, Vec<u8>>,
}

impl MemoryImageLoader {
    pub fn new() -> Self {
        Self::default()
    }

    /// Registers raw encoded image bytes (PNG/JPEG/WebP) for `url`.
    pub fn insert(&mut self, url: impl Into<String>, bytes: Vec<u8>) -> &mut Self {
        self.images.insert(url.into(), bytes);
        self
    }

    /// Builder-style variant of [`Self::insert`].
    pub fn with_image(mut self, url: impl Into<String>, bytes: Vec<u8>) -> Self {
        self.insert(url, bytes);
        self
    }

    /// Encodes a solid-color RGBA rectangle as PNG and registers it for `url`.
    pub fn with_solid_png(
        mut self,
        url: impl Into<String>,
        width: u32,
        height: u32,
        rgba: [u8; 4],
    ) -> Self {
        let bytes = encode_solid_png(width, height, rgba);
        self.insert(url, bytes);
        self
    }
}

#[async_trait]
impl ImageLoader for MemoryImageLoader {
    async fn fetch_images(&self, urls: &[String]) -> HashMap<String, Vec<u8>> {
        let mut out = HashMap::new();
        for url in urls {
            if let Some(bytes) = self.images.get(url) {
                out.insert(url.clone(), bytes.clone());
            }
        }
        out
    }
}

/// No-op [`ImageLoader`] that always returns empty results (forces placeholder rendering).
#[derive(Debug, Clone, Copy, Default)]
pub struct NoopImageLoader;

#[async_trait]
impl ImageLoader for NoopImageLoader {
    async fn fetch_images(&self, _urls: &[String]) -> HashMap<String, Vec<u8>> {
        HashMap::new()
    }
}

/// Deterministic in-memory [`UniqueCardProvider`] for offline testing.
#[derive(Debug, Clone, Default)]
pub struct MemoryUniqueProvider {
    pub uniques: HashMap<String, UniqueCardData>,
    pub card_meta: HashMap<String, CardImageMeta>,
}

impl MemoryUniqueProvider {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn with_unique(mut self, card: UniqueCardData) -> Self {
        self.uniques.insert(card.reference.clone(), card);
        self
    }

    pub fn with_card_meta(mut self, reference: impl Into<String>, meta: CardImageMeta) -> Self {
        self.card_meta
            .insert(reference.into().trim().to_ascii_uppercase(), meta);
        self
    }
}

#[async_trait]
impl UniqueCardProvider for MemoryUniqueProvider {
    async fn fetch_uniques(&self, refs: &[String], _lang: &str) -> HashMap<String, UniqueCardData> {
        let mut out = HashMap::new();
        for r in refs {
            if let Some(card) = self.uniques.get(r) {
                out.insert(r.clone(), card.clone());
            }
        }
        out
    }

    async fn fetch_card_meta(
        &self,
        refs: &[String],
        _lang: &str,
    ) -> HashMap<String, CardImageMeta> {
        let mut out = HashMap::new();
        for r in refs {
            let key = r.trim().to_ascii_uppercase();
            if let Some(&meta) = self.card_meta.get(&key) {
                out.insert(key, meta);
            }
        }
        out
    }
}

/// No-op [`UniqueCardProvider`] that resolves no unique faces.
#[derive(Debug, Clone, Copy, Default)]
pub struct NoopUniqueProvider;

#[async_trait]
impl UniqueCardProvider for NoopUniqueProvider {
    async fn fetch_uniques(&self, _refs: &[String], _lang: &str) -> HashMap<String, UniqueCardData> {
        HashMap::new()
    }
}

/// Encodes a synthetic solid-color PNG buffer (handy for tests and fixtures).
pub fn encode_solid_png(width: u32, height: u32, rgba: [u8; 4]) -> Vec<u8> {
    let img = RgbaImage::from_pixel(width.max(1), height.max(1), Rgba(rgba));
    let mut out = Vec::new();
    let encoder = PngEncoder::new(&mut out);
    encoder
        .write_image(img.as_raw(), img.width(), img.height(), ColorType::Rgba8.into())
        .expect("PNG encode of synthetic solid image");
    out
}
