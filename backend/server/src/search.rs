use std::collections::HashMap;
use std::fmt;
use std::sync::Arc;

use anyhow::{Context, Result, bail};
use axum::Router;
use uniques_http_api::{
    AppState, IndexSourceKind, QuerySnapshot, SearchRuntime as UpstreamSearchRuntime, ServerState,
    Settings,
};

use crate::state::HostState;

/// Embedded `SearchApi` (`uniques-http-api`) runtime handle delegating settings loading,
/// background warmup, non-unique overlay, and hot-reload tasks to `uniques_http_api`.
#[derive(Clone)]
pub struct SearchRuntime {
    enabled: bool,
    inner: Option<UpstreamSearchRuntime>,
    test_server: Option<Arc<ServerState>>,
}

impl fmt::Debug for SearchRuntime {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SearchRuntime")
            .field("enabled", &self.enabled)
            .field("ready", &self.is_ready())
            .finish()
    }
}

/// Pure env normalization plan computed before calling `uniques_http_api::Settings::from_env()`.
#[derive(Debug, Default, PartialEq, Eq)]
struct EnvNormalization {
    set: Vec<(&'static str, String)>,
    remove: Vec<&'static str>,
}

fn non_empty<'a>(vars: &'a HashMap<String, String>, key: &str) -> Option<&'a str> {
    vars.get(key).map(String::as_str).map(str::trim).filter(|v| !v.is_empty())
}

fn is_truthy(val: &str) -> bool {
    matches!(
        val.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "on"
    )
}

fn compute_search_env_normalization(vars: &HashMap<String, String>) -> EnvNormalization {
    let mut plan = EnvNormalization::default();

    // 1. Legacy index path fallback
    if non_empty(vars, "INDEX__PATH").is_none()
        && let Some(legacy_path) = non_empty(vars, "INDEX_PATH")
    {
        plan.set.push(("INDEX__PATH", legacy_path.to_string()));
    }

    // 2. Reload invariant: uniques_http_api::Settings::validate rejects INDEX__RELOAD__INTERVAL_SECS
    //    when INDEX__RELOAD__ENABLED is false/unset.
    let reload_enabled = non_empty(vars, "INDEX__RELOAD__ENABLED").is_some_and(is_truthy);
    if !reload_enabled {
        if vars.contains_key("INDEX__RELOAD__INTERVAL_SECS") {
            plan.remove.push("INDEX__RELOAD__INTERVAL_SECS");
        }
    } else if non_empty(vars, "INDEX__RELOAD__INTERVAL_SECS").is_none()
        && let Some(legacy_secs) = non_empty(vars, "INDEX_RELOAD_INTERVAL_SECS")
    {
        plan.set
            .push(("INDEX__RELOAD__INTERVAL_SECS", legacy_secs.to_string()));
    }

    // 3. Formats source fallbacks (`FORMATS_MANIFEST_URL`, `AC_FORMATS_MANIFEST_URL`, `FORMATS_PATH`)
    let has_fmt_type = non_empty(vars, "FORMATS__SOURCE__TYPE").is_some();
    let fmt_manifest = non_empty(vars, "FORMATS__SOURCE__MANIFEST_URL");
    let fmt_path = non_empty(vars, "FORMATS__SOURCE__PATH");
    if !has_fmt_type {
        if fmt_manifest.is_some() {
            plan.set.push(("FORMATS__SOURCE__TYPE", "http".to_string()));
        } else if fmt_path.is_some() {
            plan.set.push(("FORMATS__SOURCE__TYPE", "disk".to_string()));
        } else if let Some(url) = non_empty(vars, "FORMATS_MANIFEST_URL")
            .or_else(|| non_empty(vars, "AC_FORMATS_MANIFEST_URL"))
        {
            plan.set.push(("FORMATS__SOURCE__TYPE", "http".to_string()));
            plan.set
                .push(("FORMATS__SOURCE__MANIFEST_URL", url.to_string()));
        } else if let Some(path) = non_empty(vars, "FORMATS_PATH") {
            plan.set.push(("FORMATS__SOURCE__TYPE", "disk".to_string()));
            plan.set.push(("FORMATS__SOURCE__PATH", path.to_string()));
        }
    } else if fmt_manifest.is_none()
        && non_empty(vars, "FORMATS__SOURCE__TYPE").is_some_and(|t| t.eq_ignore_ascii_case("http"))
        && let Some(url) = non_empty(vars, "FORMATS_MANIFEST_URL")
            .or_else(|| non_empty(vars, "AC_FORMATS_MANIFEST_URL"))
    {
        plan.set
            .push(("FORMATS__SOURCE__MANIFEST_URL", url.to_string()));
    } else if fmt_path.is_none()
        && non_empty(vars, "FORMATS__SOURCE__TYPE").is_some_and(|t| t.eq_ignore_ascii_case("disk"))
        && let Some(path) = non_empty(vars, "FORMATS_PATH")
    {
        plan.set.push(("FORMATS__SOURCE__PATH", path.to_string()));
    }

    // 4. CORS: uniques_http_api uses empty list for permissive `*` and rejects literal `"*"`.
    if let Some(raw_cors) = vars.get("HTTP__CORS_ALLOWED_ORIGINS") {
        let entries: Vec<&str> = raw_cors
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        if entries.is_empty() || entries.contains(&"*") {
            plan.remove.push("HTTP__CORS_ALLOWED_ORIGINS");
        }
    }

    // 5. Clear blank optional enum/numeric/path overrides that would fail config-rs deserialization.
    for key in [
        "INDEX__SOURCE",
        "INDEX__NONUNIQUE__RELOAD_INTERVAL_SECS",
        "FORMATS__RELOAD_INTERVAL_SECS",
        "COLLECTIONS__MAX_MEMORY_BYTES",
        "COLLECTIONS__TIME_TO_LIVE_SECS",
        "COLLECTIONS__TIME_TO_IDLE_SECS",
        "COLLECTIONS__MAX_POST_PAYLOAD_BYTES",
        "CARDS__MAX_POST_PAYLOAD_BYTES",
    ] {
        if vars.contains_key(key) && non_empty(vars, key).is_none() {
            plan.remove.push(key);
        }
    }

    plan
}

/// Normalize host/legacy SearchApi env vars into the strict contract expected by
/// `uniques_http_api::Settings::from_env()`.
///
/// # Safety
/// Must be called while the process is strictly single-threaded (in synchronous `main()` before
/// constructing the Tokio runtime or spawning any threads).
pub unsafe fn normalize_search_env() {
    let vars: HashMap<String, String> = std::env::vars().collect();
    let plan = compute_search_env_normalization(&vars);
    for key in plan.remove {
        // SAFETY: caller guarantees single-threaded execution before spawning runtime threads.
        unsafe { std::env::remove_var(key) };
    }
    for (key, value) in plan.set {
        // SAFETY: caller guarantees single-threaded execution before spawning runtime threads.
        unsafe { std::env::set_var(key, value) };
    }
}

impl SearchRuntime {
    /// Disabled runtime for `SERVER_ROLES=web` nodes that do not serve SearchApi.
    pub fn disabled() -> Self {
        Self {
            enabled: false,
            inner: None,
            test_server: None,
        }
    }

    /// Load validated settings via `uniques_http_api::Settings::from_env()` and immediately start
    /// the embedded `uniques_http_api::SearchRuntime` on the current Tokio runtime.
    pub fn start_from_env() -> Result<Self> {
        let settings =
            Settings::from_env().context("load embedded SearchApi settings from env")?;
        Self::start(settings)
    }

    /// Validate and start an embedded `uniques_http_api::SearchRuntime` from explicit `Settings`.
    pub fn start(settings: Settings) -> Result<Self> {
        if settings.index.source == IndexSourceKind::ObjectStore {
            bail!(
                "INDEX__SOURCE=object_store requires the 'gcs' feature on uniques-http-api; \
                 use 'http' (with INDEX__HTTP__URL + INDEX__HTTP__CACHE_DIR), 'disk', or 'archive'"
            );
        }
        let inner = UpstreamSearchRuntime::start(settings)
            .context("start embedded SearchApi runtime")?;
        Ok(Self {
            enabled: true,
            inner: Some(inner),
            test_server: None,
        })
    }

    /// Construct a warming embedded `SearchRuntime` for tests without requiring an index on disk.
    pub fn warming_for_tests(reload_api_key: Option<&str>) -> Self {
        let mut server = ServerState::for_test(AppState::new_warming());
        if let Some(key) = reload_api_key {
            let mut settings = (*server.settings).clone();
            settings.index.reload.api_key = Some(key.to_string());
            server.settings = Arc::new(settings);
        }
        Self {
            enabled: true,
            inner: None,
            test_server: Some(Arc::new(server)),
        }
    }

    /// Construct a ready embedded `SearchRuntime` backed by an existing [`QuerySnapshot`].
    pub fn from_snapshot_for_tests(
        snapshot: QuerySnapshot,
        reload_api_key: Option<&str>,
    ) -> Self {
        let mut server = ServerState::for_test(AppState::new(snapshot));
        if let Some(key) = reload_api_key {
            let mut settings = (*server.settings).clone();
            settings.index.reload.api_key = Some(key.to_string());
            server.settings = Arc::new(settings);
        }
        Self {
            enabled: true,
            inner: None,
            test_server: Some(Arc::new(server)),
        }
    }

    fn server(&self) -> Option<Arc<ServerState>> {
        self.inner
            .as_ref()
            .map(UpstreamSearchRuntime::server)
            .or_else(|| self.test_server.clone())
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled
    }

    /// Returns `true` when SearchApi is disabled on this node OR its initial snapshot is loaded.
    pub fn is_ready(&self) -> bool {
        !self.enabled || self.server().is_some_and(|s| s.app.is_ready())
    }

    /// Access the currently active in-process [`QuerySnapshot`] for direct zero-HTTP card lookups.
    pub fn snapshot(&self) -> Option<Arc<QuerySnapshot>> {
        self.server().and_then(|s| s.app.snapshot())
    }

    /// Access the underlying `uniques_http_api::AppState` when enabled.
    pub fn app_state(&self) -> Option<Arc<AppState>> {
        self.server().map(|s| Arc::clone(&s.app))
    }

    /// Install an initial [`QuerySnapshot`] into a warming runtime.
    pub fn install_initial_snapshot(&self, snapshot: QuerySnapshot) -> bool {
        self.server()
            .is_some_and(|s| s.app.install_initial_snapshot(snapshot))
    }

    /// Stop background warmup and abort all hot-reload tasks on graceful shutdown.
    pub fn shutdown(&self) {
        if let Some(ref inner) = self.inner {
            inner.shutdown();
        }
    }
}

/// Mount embedded `uniques-http-api` `/api/v2/*` (with `CorsLayer` driven by
/// `HTTP__CORS_ALLOWED_ORIGINS`) and `POST /internal/reload` (without CORS)
/// when `SERVER_ROLES` enables `search`.
pub fn router(state: &HostState) -> Router {
    let Some(server) = state.search.server() else {
        return Router::new();
    };
    let server_state = (*server).clone();
    let cors = uniques_http_api::http::cors_layer(&server_state.settings.http);
    Router::new()
        .merge(uniques_http_api::http::api_router(server_state.clone()).layer(cors))
        .merge(uniques_http_api::http::internal_reload_router(server_state))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn env_normalization_handles_reload_cors_and_formats_fallbacks() {
        let vars = HashMap::from([
            ("INDEX_PATH".to_string(), "/legacy/index".to_string()),
            ("INDEX__RELOAD__ENABLED".to_string(), "false".to_string()),
            ("INDEX__RELOAD__INTERVAL_SECS".to_string(), "60".to_string()),
            (
                "FORMATS_MANIFEST_URL".to_string(),
                "https://cdn.example/formats/manifest.json".to_string(),
            ),
            (
                "HTTP__CORS_ALLOWED_ORIGINS".to_string(),
                "https://a.example, *".to_string(),
            ),
            ("COLLECTIONS__MAX_MEMORY_BYTES".to_string(), "  ".to_string()),
            ("INDEX__SOURCE".to_string(), "".to_string()),
        ]);

        let plan = compute_search_env_normalization(&vars);
        assert!(
            plan.remove.contains(&"INDEX__RELOAD__INTERVAL_SECS"),
            "must drop reload interval when reload disabled"
        );
        assert!(
            plan.remove.contains(&"HTTP__CORS_ALLOWED_ORIGINS"),
            "must clear wildcard CORS so uniques-http-api uses permissive empty vec"
        );
        assert!(plan.remove.contains(&"COLLECTIONS__MAX_MEMORY_BYTES"));
        assert!(plan.remove.contains(&"INDEX__SOURCE"));
        assert!(
            plan.set
                .contains(&("INDEX__PATH", "/legacy/index".to_string()))
        );
        assert!(
            plan.set
                .contains(&("FORMATS__SOURCE__TYPE", "http".to_string()))
        );
        assert!(plan.set.contains(&(
            "FORMATS__SOURCE__MANIFEST_URL",
            "https://cdn.example/formats/manifest.json".to_string()
        )));
    }

    #[test]
    fn env_normalization_preserves_explicit_origins_and_enabled_reload() {
        let vars = HashMap::from([
            ("INDEX__RELOAD__ENABLED".to_string(), "true".to_string()),
            ("INDEX_RELOAD_INTERVAL_SECS".to_string(), "30".to_string()),
            (
                "HTTP__CORS_ALLOWED_ORIGINS".to_string(),
                "https://altered.re".to_string(),
            ),
        ]);
        let plan = compute_search_env_normalization(&vars);
        assert!(!plan.remove.contains(&"HTTP__CORS_ALLOWED_ORIGINS"));
        assert!(!plan.remove.contains(&"INDEX__RELOAD__INTERVAL_SECS"));
        assert!(
            plan.set
                .contains(&("INDEX__RELOAD__INTERVAL_SECS", "30".to_string()))
        );
    }

    #[test]
    fn start_rejects_object_store_without_gcs_feature() {
        let mut settings = Settings::default();
        settings.index.source = IndexSourceKind::ObjectStore;
        settings.index.object_store.url = "gs://bucket/index".to_string();
        let err = SearchRuntime::start(settings).unwrap_err();
        assert!(err.to_string().contains("gcs"));
    }
}
