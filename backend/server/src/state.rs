use std::collections::{HashMap, VecDeque};
use std::fmt;
use std::sync::{Arc, Mutex as StdMutex, Weak};
use std::time::Duration;

use content_html::ShortcodeRegistry;
use deck_image::{
    AssetPaths, CdnConfig, DeckImageCache, DeckImageRenderer, HttpImageLoader,
    HttpImageLoaderConfig,
};
use deckfmt::{DeckfmtDecoder, RemoteTablesConfig};
use events_sync::{AttClient, AttClientConfig, EventsSyncService, NominatimClient, NominatimConfig};
use integrations::github::{GitHubAppConfig, GitHubFeedbackClient};
use integrations::listmonk::{ListmonkClient, ListmonkConfig};
use integrations::rss::{RssFetcher, RssFetcherConfig};
use integrations::translate::{LibreTranslateClient, LibreTranslateConfig};
use safe_http::{SafeClientConfig, SafeHttpPolicy, SystemDnsResolver, build_safe_client};
use tracing::warn;

use crate::auth::cipher::AuthTokenCipher;
use crate::auth::session::SessionStore;
use crate::config::AppConfig;
use crate::db::Database;
use crate::db::settings::SettingsCache;
use crate::policy::features::FeatureRegistry;
use crate::search::SearchRuntime;
use crate::web::pwa::compute_sw_version;
use crate::web::spa::{AppManifest, ds_component_files, read_app_manifest};

/// Per-user in-process singleflight mutex map using `Weak` entries so idle users are pruned.
#[derive(Default)]
pub struct UserSingleflight {
    locks: StdMutex<HashMap<i64, Weak<tokio::sync::Mutex<()>>>>,
}

impl UserSingleflight {
    pub async fn lock(&self, user_id: i64) -> tokio::sync::OwnedMutexGuard<()> {
        let mutex = {
            let mut map = self.locks.lock().unwrap_or_else(|e| e.into_inner());
            map.retain(|_, w| w.strong_count() > 0);
            if let Some(existing) = map.get(&user_id).and_then(Weak::upgrade) {
                existing
            } else {
                let m = Arc::new(tokio::sync::Mutex::new(()));
                map.insert(user_id, Arc::downgrade(&m));
                m
            }
        };
        mutex.lock_owned().await
    }
}

/// Cached parsed `design-system/tokens/tokens.css` custom properties per theme.
#[derive(Debug, Default)]
pub struct CachedTokensCss {
    raw: String,
    light: HashMap<String, Option<String>>,
    dark: HashMap<String, Option<String>>,
}

/// Shared application state injected into every Axum handler via `State<Arc<HostState>>`.
pub struct HostState {
    pub config: AppConfig,
    pub db: Option<Database>,
    pub settings: SettingsCache,
    pub sessions: SessionStore,
    /// Loaded only when `config.roles.web` is enabled.
    pub features: Option<FeatureRegistry>,
    pub cipher: AuthTokenCipher,
    pub http: reqwest::Client,
    /// Reusable SSRF-safe client (public HTTP/HTTPS on ports 80/443, `Policy::none()`, `SafeDnsResolver`).
    pub safe_http: reqwest::Client,
    /// Reusable SSRF-safe client restricted to public HTTPS/443 without query or fragment.
    pub safe_http_https: reqwest::Client,
    pub search: SearchRuntime,
    pub deckfmt: Option<Arc<DeckfmtDecoder>>,
    pub deck_image: Option<Arc<DeckImageRenderer>>,
    pub deck_image_cache: Option<Arc<DeckImageCache>>,
    pub deck_image_loader: Option<Arc<HttpImageLoader>>,
    pub events: Option<Arc<EventsSyncService>>,
    pub listmonk: Option<Arc<ListmonkClient>>,
    pub github: Option<Arc<GitHubFeedbackClient>>,
    pub rss_fetcher: Option<Arc<RssFetcher>>,
    pub translate: Option<Arc<LibreTranslateClient>>,
    pub kc_restore_locks: UserSingleflight,
    // Process-scoped runtime state moved out of global statics:
    pub guest_deck_image_buckets: StdMutex<HashMap<String, VecDeque<i64>>>,
    pub dcv_vote_buckets: StdMutex<HashMap<String, VecDeque<i64>>>,
    pub dcv_hydrate_last_fail: StdMutex<i64>,
    pub rss_refresh_lock: Arc<tokio::sync::Mutex<()>>,
    pub shortcodes_lock: Arc<tokio::sync::Mutex<()>>,
    // Cached static/config artifacts (loaded lazily once per HostState):
    spa_manifest_cache: StdMutex<Option<Arc<AppManifest>>>,
    ds_component_files_cache: StdMutex<Option<Arc<Vec<String>>>>,
    tokens_css_cache: StdMutex<Option<CachedTokensCss>>,
    sw_version_cache: StdMutex<Option<String>>,
    shortcode_registry_cache: StdMutex<Option<Arc<ShortcodeRegistry>>>,
}

impl fmt::Debug for HostState {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("HostState")
            .field("config", &self.config)
            .field("has_db", &self.db.is_some())
            .field("has_features", &self.features.is_some())
            .field("search", &self.search)
            .field("has_deck_image", &self.deck_image.is_some())
            .field("has_events", &self.events.is_some())
            .field("has_listmonk", &self.listmonk.is_some())
            .field("has_github", &self.github.is_some())
            .field("has_translate", &self.translate.is_some())
            .finish()
    }
}

fn build_safe_clients(
    user_agent: &str,
    connect_timeout: Duration,
    timeout: Duration,
) -> anyhow::Result<(reqwest::Client, reqwest::Client)> {
    let resolver: Arc<dyn safe_http::DnsResolver> = Arc::new(SystemDnsResolver);
    let safe_http = build_safe_client(
        &SafeClientConfig {
            timeout,
            connect_timeout,
            user_agent: Some(user_agent.to_string()),
            extra_ca_cert_pem: None,
            policy: SafeHttpPolicy::strict(),
        },
        Arc::clone(&resolver),
    )?;
    let safe_http_https = build_safe_client(
        &SafeClientConfig {
            timeout,
            connect_timeout,
            user_agent: Some(user_agent.to_string()),
            extra_ca_cert_pem: None,
            policy: SafeHttpPolicy {
                allowed_schemes: vec!["https".to_string()],
                allowed_ports: vec![443],
                forbid_query_or_fragment: true,
                ..SafeHttpPolicy::strict()
            },
        },
        resolver,
    )?;
    Ok((safe_http, safe_http_https))
}

fn build_listmonk(config: &AppConfig) -> Option<Arc<ListmonkClient>> {
    let s = &config.services;
    let cfg = ListmonkConfig {
        base_url: s.listmonk_url.clone(),
        api_user: s.listmonk_api_user.clone(),
        api_token: s.listmonk_api_token.clone(),
        list_en: s.listmonk_list_en,
        list_fr: s.listmonk_list_fr,
        template_id: (s.listmonk_template_id > 0).then_some(s.listmonk_template_id),
        double_opt_in: s.listmonk_double_opt_in,
        connect_timeout: Duration::from_secs(3),
        timeout: Duration::from_secs(5),
    };
    if !cfg.is_enabled() {
        return None;
    }
    match ListmonkClient::new(cfg) {
        Ok(client) => Some(Arc::new(client)),
        Err(err) => {
            warn!(error = %err, "failed to initialize ListmonkClient");
            None
        }
    }
}

fn decode_github_private_key(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains("-----BEGIN") {
        return trimmed.to_string();
    }
    // Support whitespace-free base64-encoded PEM (`base64 -w0`) for bash-safe `.env` files.
    let compact: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    use base64::Engine as _;
    if let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(&compact)
        && let Ok(text) = String::from_utf8(decoded)
        && text.contains("-----BEGIN")
    {
        return text;
    }
    trimmed.to_string()
}

fn build_github(config: &AppConfig) -> Option<Arc<GitHubFeedbackClient>> {
    let s = &config.services;
    let app_id = s.github_app_id.trim().parse::<u64>().unwrap_or(0);
    let private_key_pem = decode_github_private_key(&s.github_app_private_key);
    let mut cfg = GitHubAppConfig::new(
        app_id,
        s.github_app_installation_id.clone(),
        private_key_pem,
        s.github_repo.clone(),
    );
    if let Some(base) = s
        .github_api_base_url
        .as_deref()
        .map(str::trim)
        .filter(|u| !u.is_empty())
    {
        cfg.api_base_url = base.trim_end_matches('/').to_string();
    }
    if !cfg.is_configured() {
        return None;
    }
    match GitHubFeedbackClient::new(cfg) {
        Ok(client) => Some(Arc::new(client)),
        Err(err) => {
            warn!(error = %err, "failed to initialize GitHubFeedbackClient");
            None
        }
    }
}

fn build_translate(config: &AppConfig) -> Option<Arc<LibreTranslateClient>> {
    let s = &config.services;
    let url = s.translate_url.trim();
    if url.is_empty() {
        return None;
    }
    let key = (!s.translate_api_key.trim().is_empty()).then(|| s.translate_api_key.clone());
    let cfg = LibreTranslateConfig::from_base_url(url, key);
    if !cfg.is_configured() {
        return None;
    }
    match LibreTranslateClient::new(cfg) {
        Ok(client) => Some(Arc::new(client)),
        Err(err) => {
            warn!(error = %err, "failed to initialize LibreTranslateClient");
            None
        }
    }
}

fn build_deckfmt(config: &AppConfig, offline: bool) -> Arc<DeckfmtDecoder> {
    if offline {
        return Arc::new(DeckfmtDecoder::offline());
    }
    let manifest_url = config
        .services
        .deckfmt_manifest_url
        .clone()
        .filter(|u| !u.trim().is_empty())
        .or_else(|| {
            config
                .services
                .formats_manifest_url
                .trim()
                .strip_suffix("/manifest.json")
                .map(|prefix| format!("{prefix}/deckfmt/manifest.json"))
        });
    let cache_path = Some(config.cache_dir.join("deckfmt-tables.json"));
    let cfg = RemoteTablesConfig {
        manifest_url,
        cache_path,
        ..RemoteTablesConfig::default()
    };
    Arc::new(DeckfmtDecoder::new(cfg).unwrap_or_else(|err| {
        warn!(error = %err, "failed to initialize remote DeckfmtDecoder; falling back to offline");
        DeckfmtDecoder::offline()
    }))
}

fn build_deck_image(config: &AppConfig) -> Option<Arc<DeckImageRenderer>> {
    let paths = AssetPaths::from_site_root(&config.site_root);
    let cdn = CdnConfig::new(
        config.services.cdn_url.clone(),
        (!config.services.community_cdn_url.trim().is_empty())
            .then(|| config.services.community_cdn_url.clone()),
    );
    match DeckImageRenderer::from_paths(&paths, cdn) {
        Ok(renderer) => Some(Arc::new(renderer)),
        Err(err) => {
            warn!(
                error = %err,
                site_root = %config.site_root.display(),
                "DeckImageRenderer assets unavailable; deck-image rendering disabled"
            );
            None
        }
    }
}

fn build_events(config: &AppConfig, use_disk_cache: bool) -> Arc<EventsSyncService> {
    let events_cache_dir = config.cache_dir.join("events");
    let att_cfg = AttClientConfig {
        api_key: (!config.services.att_api_key.trim().is_empty())
            .then(|| config.services.att_api_key.clone()),
        upcoming_cache_path: use_disk_cache
            .then(|| events_cache_dir.join("att-upcoming.json")),
        ..AttClientConfig::default()
    };
    let tz_seed = config
        .site_root
        .join("features")
        .join("events")
        .join("data")
        .join("phys-tz-cache.json");
    let nom_cfg = NominatimConfig {
        tz_seed_path: tz_seed.is_file().then_some(tz_seed),
        tz_runtime_path: use_disk_cache.then(|| events_cache_dir.join("phys-tz-cache.json")),
        venue_neg_cache_path: use_disk_cache.then(|| events_cache_dir.join("venue-neg.json")),
        city_pos_cache_path: use_disk_cache.then(|| events_cache_dir.join("city-pos.json")),
        city_neg_cache_path: use_disk_cache.then(|| events_cache_dir.join("city-neg.json")),
        ..NominatimConfig::default()
    };
    let att = AttClient::new(att_cfg).expect("build AttClient");
    let nom = NominatimClient::new(nom_cfg).expect("build NominatimClient");
    Arc::new(EventsSyncService::new(att, nom))
}

impl HostState {
    /// Construct production `HostState` from loaded `AppConfig` and optional MySQL `Database`.
    /// Web-only subsystems (`FeatureRegistry`, `DeckImageRenderer`, `EventsSyncService`, etc.)
    /// are initialized only when `config.roles.web` is `true`.
    pub fn new(
        config: AppConfig,
        db: Option<Database>,
        features: Option<FeatureRegistry>,
        search: SearchRuntime,
    ) -> anyhow::Result<Arc<Self>> {
        let http = reqwest::Client::builder()
            .user_agent("alteredcore.org/2.0")
            .connect_timeout(Duration::from_secs(5))
            .timeout(Duration::from_secs(20))
            .redirect(reqwest::redirect::Policy::none())
            .build()?;
        let (safe_http, safe_http_https) = build_safe_clients(
            "alteredcore.org/2.0",
            Duration::from_secs(5),
            Duration::from_secs(15),
        )?;

        let settings = SettingsCache::new(db.clone());
        let sessions = match db.clone() {
            Some(d) => SessionStore::mysql(d),
            None => SessionStore::in_memory(),
        };
        let cipher = AuthTokenCipher::new(config.encryption_key.clone());

        let (
            deckfmt,
            deck_image,
            deck_image_cache,
            deck_image_loader,
            events,
            listmonk,
            github,
            rss_fetcher,
            translate,
        ) = if config.roles.web {
            (
                Some(build_deckfmt(&config, false)),
                build_deck_image(&config),
                Some(Arc::new(DeckImageCache::new(
                    config.cache_dir.join("deck-images"),
                    Duration::from_secs(config.services.deck_image_cache_ttl_secs),
                ))),
                Some(Arc::new(HttpImageLoader::new(
                    HttpImageLoaderConfig::default(),
                )?)),
                Some(build_events(&config, true)),
                build_listmonk(&config),
                build_github(&config),
                Some(Arc::new(RssFetcher::new(RssFetcherConfig::default()))),
                build_translate(&config),
            )
        } else {
            (None, None, None, None, None, None, None, None, None)
        };

        Ok(Arc::new(Self {
            config,
            db,
            settings,
            sessions,
            features,
            cipher,
            http,
            safe_http,
            safe_http_https,
            search,
            deckfmt,
            deck_image,
            deck_image_cache,
            deck_image_loader,
            events,
            listmonk,
            github,
            rss_fetcher,
            translate,
            kc_restore_locks: UserSingleflight::default(),
            guest_deck_image_buckets: StdMutex::new(HashMap::new()),
            dcv_vote_buckets: StdMutex::new(HashMap::new()),
            dcv_hydrate_last_fail: StdMutex::new(0),
            rss_refresh_lock: Arc::new(tokio::sync::Mutex::new(())),
            shortcodes_lock: Arc::new(tokio::sync::Mutex::new(())),
            spa_manifest_cache: StdMutex::new(None),
            ds_component_files_cache: StdMutex::new(None),
            tokens_css_cache: StdMutex::new(None),
            sw_version_cache: StdMutex::new(None),
            shortcode_registry_cache: StdMutex::new(None),
        }))
    }

    /// Construct an isolated in-memory `HostState` for unit & Axum `oneshot` integration tests.
    pub fn for_tests(
        config: AppConfig,
        settings: SettingsCache,
        search: SearchRuntime,
    ) -> Arc<Self> {
        let http = reqwest::Client::builder()
            .user_agent("alteredcore-test/1.0")
            .connect_timeout(Duration::from_secs(2))
            .timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("build test reqwest client");
        let (safe_http, safe_http_https) = build_safe_clients(
            "alteredcore-test/1.0",
            Duration::from_secs(2),
            Duration::from_secs(5),
        )
        .expect("build test safe reqwest clients");
        let cipher = AuthTokenCipher::new(config.encryption_key.clone());

        let (
            features,
            deckfmt,
            deck_image,
            deck_image_cache,
            deck_image_loader,
            events,
            listmonk,
            github,
            rss_fetcher,
            translate,
        ) = if config.roles.web {
            let feat = FeatureRegistry::load(&config.features_manifest_path)
                .unwrap_or_else(|_| FeatureRegistry::embedded_default());
            (
                Some(feat),
                Some(build_deckfmt(&config, true)),
                build_deck_image(&config),
                Some(Arc::new(DeckImageCache::new(
                    config.cache_dir.join("deck-images"),
                    Duration::from_secs(config.services.deck_image_cache_ttl_secs),
                ))),
                Some(Arc::new(
                    HttpImageLoader::new(HttpImageLoaderConfig::default())
                        .expect("build test HttpImageLoader"),
                )),
                Some(build_events(&config, false)),
                build_listmonk(&config),
                build_github(&config),
                Some(Arc::new(RssFetcher::new(RssFetcherConfig::default()))),
                build_translate(&config),
            )
        } else {
            (None, None, None, None, None, None, None, None, None, None)
        };

        Arc::new(Self {
            config,
            db: None,
            settings,
            sessions: SessionStore::in_memory(),
            features,
            cipher,
            http,
            safe_http,
            safe_http_https,
            search,
            deckfmt,
            deck_image,
            deck_image_cache,
            deck_image_loader,
            events,
            listmonk,
            github,
            rss_fetcher,
            translate,
            kc_restore_locks: UserSingleflight::default(),
            guest_deck_image_buckets: StdMutex::new(HashMap::new()),
            dcv_vote_buckets: StdMutex::new(HashMap::new()),
            dcv_hydrate_last_fail: StdMutex::new(0),
            rss_refresh_lock: Arc::new(tokio::sync::Mutex::new(())),
            shortcodes_lock: Arc::new(tokio::sync::Mutex::new(())),
            spa_manifest_cache: StdMutex::new(None),
            ds_component_files_cache: StdMutex::new(None),
            tokens_css_cache: StdMutex::new(None),
            sw_version_cache: StdMutex::new(None),
            shortcode_registry_cache: StdMutex::new(None),
        })
    }

    /// Access the loaded [`FeatureRegistry`] (only available when `roles.web` is enabled).
    pub fn features(&self) -> &FeatureRegistry {
        self.features
            .as_ref()
            .expect("FeatureRegistry requires SERVER_ROLES with web enabled")
    }

    /// Access the [`DeckfmtDecoder`] (only available when `roles.web` is enabled).
    pub fn deckfmt(&self) -> &Arc<DeckfmtDecoder> {
        self.deckfmt
            .as_ref()
            .expect("DeckfmtDecoder requires SERVER_ROLES with web enabled")
    }

    /// Access the [`DeckImageCache`] (only available when `roles.web` is enabled).
    pub fn deck_image_cache(&self) -> &Arc<DeckImageCache> {
        self.deck_image_cache
            .as_ref()
            .expect("DeckImageCache requires SERVER_ROLES with web enabled")
    }

    /// Access the [`HttpImageLoader`] (only available when `roles.web` is enabled).
    pub fn deck_image_loader(&self) -> &Arc<HttpImageLoader> {
        self.deck_image_loader
            .as_ref()
            .expect("HttpImageLoader requires SERVER_ROLES with web enabled")
    }

    /// Access the [`EventsSyncService`] (only available when `roles.web` is enabled).
    pub fn events(&self) -> &Arc<EventsSyncService> {
        self.events
            .as_ref()
            .expect("EventsSyncService requires SERVER_ROLES with web enabled")
    }

    /// Access the [`RssFetcher`] (only available when `roles.web` is enabled).
    pub fn rss_fetcher(&self) -> &Arc<RssFetcher> {
        self.rss_fetcher
            .as_ref()
            .expect("RssFetcher requires SERVER_ROLES with web enabled")
    }

    /// Cached `frontend/dist/app-manifest.json` parsed once per `HostState`.
    pub fn cached_app_manifest(&self) -> Arc<AppManifest> {
        let mut guard = self
            .spa_manifest_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(ref cached) = *guard {
            return Arc::clone(cached);
        }
        let path = self
            .config
            .static_dir
            .join("frontend/dist/app-manifest.json");
        let parsed = Arc::new(read_app_manifest(&path, &self.config.base_url));
        *guard = Some(Arc::clone(&parsed));
        parsed
    }

    /// Cached sorted list of `design-system/css/components/*.css` stylesheets.
    pub fn cached_ds_component_files(&self) -> Arc<Vec<String>> {
        let mut guard = self
            .ds_component_files_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(ref cached) = *guard {
            return Arc::clone(cached);
        }
        let files = Arc::new(ds_component_files(&self.config.static_dir));
        *guard = Some(Arc::clone(&files));
        files
    }

    /// Cached lookup into `design-system/tokens/tokens.css` (reads file once, memoizes resolved tokens).
    pub fn cached_ds_token(&self, name: &str, theme: &str) -> Option<String> {
        let mut guard = self
            .tokens_css_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let entry = guard.get_or_insert_with(|| {
            let path = self.config.design_tokens_css_path();
            let raw = std::fs::read_to_string(path).unwrap_or_default();
            CachedTokensCss {
                raw,
                light: HashMap::new(),
                dark: HashMap::new(),
            }
        });
        let map = if theme == "dark" {
            &mut entry.dark
        } else {
            &mut entry.light
        };
        if let Some(val) = map.get(name) {
            return val.clone();
        }
        let resolved = content_html::ds_token(&entry.raw, name, theme);
        map.insert(name.to_string(), resolved.clone());
        resolved
    }

    /// Cached service worker cache-busting hash computed once per `HostState`.
    pub fn cached_sw_version(&self) -> String {
        let mut guard = self
            .sw_version_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(ref cached) = *guard {
            return cached.clone();
        }
        let ver = compute_sw_version(&self.config.static_dir);
        *guard = Some(ver.clone());
        ver
    }

    /// Cached [`ShortcodeRegistry`] invalidated explicitly by [`Self::invalidate_shortcode_registry`].
    pub fn cached_shortcode_registry(&self) -> Arc<ShortcodeRegistry> {
        let mut guard = self
            .shortcode_registry_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        if let Some(ref cached) = *guard {
            return Arc::clone(cached);
        }
        let registry = Arc::new(
            ShortcodeRegistry::from_json_file(self.config.shortcodes_json_path())
                .unwrap_or_else(|_| ShortcodeRegistry::with_builtins()),
        );
        *guard = Some(Arc::clone(&registry));
        registry
    }

    /// Drop the cached [`ShortcodeRegistry`] after saving `tinymce_shortcodes.json`.
    pub fn invalidate_shortcode_registry(&self) {
        let mut guard = self
            .shortcode_registry_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        *guard = None;
    }
}
