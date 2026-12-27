use std::collections::HashMap;
use std::fmt;
use std::path::PathBuf;

use anyhow::{Result, bail};

#[derive(Clone)]
pub struct DbConfig {
    pub database_url: Option<String>,
    pub host: String,
    pub port: u16,
    pub name: String,
    pub user: String,
    pub pass: String,
    pub prefix: String,
    pub max_connections: u32,
    pub connect_timeout_secs: u64,
    pub migrate_strict: bool,
    pub init_admin_password: Option<String>,
}

impl fmt::Debug for DbConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DbConfig")
            .field("database_url", &self.database_url.as_ref().map(|_| "[REDACTED]"))
            .field("host", &self.host)
            .field("port", &self.port)
            .field("name", &self.name)
            .field("user", &self.user)
            .field("pass", &"[REDACTED]")
            .field("prefix", &self.prefix)
            .field("max_connections", &self.max_connections)
            .field("connect_timeout_secs", &self.connect_timeout_secs)
            .field("migrate_strict", &self.migrate_strict)
            .field(
                "init_admin_password",
                &self.init_admin_password.as_ref().map(|_| "[REDACTED]"),
            )
            .finish()
    }
}

impl DbConfig {
    /// Validate table prefix strictly matches `^[a-zA-Z0-9_]*$`.
    pub fn validate_prefix(prefix: &str) -> Result<()> {
        if !prefix
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
        {
            bail!("invalid DB_PREFIX {prefix:?}: only [a-zA-Z0-9_] allowed");
        }
        Ok(())
    }

    /// Build a MySQL connection URI suitable for `sqlx::mysql::MySqlConnectOptions`.
    pub fn connection_url(&self) -> String {
        if let Some(ref url) = self.database_url
            && !url.trim().is_empty()
        {
            return url.trim().to_string();
        }
        let user = percent_encoding::utf8_percent_encode(
            &self.user,
            percent_encoding::NON_ALPHANUMERIC,
        );
        let pass = percent_encoding::utf8_percent_encode(
            &self.pass,
            percent_encoding::NON_ALPHANUMERIC,
        );
        let name = percent_encoding::utf8_percent_encode(
            &self.name,
            percent_encoding::NON_ALPHANUMERIC,
        );
        format!("mysql://{user}:{pass}@{}:{}/{name}", self.host, self.port)
    }
}

#[derive(Clone, Default)]
pub struct KeycloakConfig {
    pub url: String,
    pub realm: String,
    pub client_id: String,
    pub client_secret: String,
    pub scopes: String,
    pub silent_sso_ttl_secs: u64,
    pub store_user_data: bool,
}

impl fmt::Debug for KeycloakConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("KeycloakConfig")
            .field("url", &self.url)
            .field("realm", &self.realm)
            .field("client_id", &self.client_id)
            .field("client_secret", &"[REDACTED]")
            .field("scopes", &self.scopes)
            .field("silent_sso_ttl_secs", &self.silent_sso_ttl_secs)
            .field("store_user_data", &self.store_user_data)
            .finish()
    }
}

impl KeycloakConfig {
    pub fn is_enabled(&self) -> bool {
        !self.url.trim().is_empty()
    }

    /// Extract `scheme://host[:port]` origin from `KC_URL` for `#ac-bootstrap`.
    pub fn origin(&self) -> Option<String> {
        if !self.is_enabled() {
            return None;
        }
        let parsed = url::Url::parse(&self.url).ok()?;
        let host = parsed.host_str()?;
        let scheme = parsed.scheme().to_ascii_lowercase();
        if scheme != "http" && scheme != "https" {
            return None;
        }
        match parsed.port() {
            Some(p) => Some(format!("{scheme}://{host}:{p}")),
            None => Some(format!("{scheme}://{host}")),
        }
    }

    pub fn token_endpoint(&self) -> String {
        format!(
            "{}/realms/{}/protocol/openid-connect/token",
            self.url.trim_end_matches('/'),
            content_html::raw_url_encode(&self.realm)
        )
    }

    pub fn userinfo_endpoint(&self) -> String {
        format!(
            "{}/realms/{}/protocol/openid-connect/userinfo",
            self.url.trim_end_matches('/'),
            content_html::raw_url_encode(&self.realm)
        )
    }

    pub fn auth_endpoint(&self, register: bool) -> String {
        let leaf = if register { "registrations" } else { "auth" };
        format!(
            "{}/realms/{}/protocol/openid-connect/{leaf}",
            self.url.trim_end_matches('/'),
            content_html::raw_url_encode(&self.realm)
        )
    }

    pub fn logout_endpoint(&self) -> String {
        format!(
            "{}/realms/{}/protocol/openid-connect/logout",
            self.url.trim_end_matches('/'),
            content_html::raw_url_encode(&self.realm)
        )
    }
}

#[derive(Clone)]
pub struct ServiceUrls {
    pub cards_api_url: String,
    pub cards_api_public_url: Option<String>,
    pub uniques_api_url: String,
    pub uniques_api_public_url: Option<String>,
    pub decks_api_url: String,
    pub decks_api_maintenance_key: String,
    pub cardapi_url: String,
    pub cardapi_public_url: Option<String>,
    pub cardapi_admin_key: String,
    pub cardapi_cardsdata_repo_url: String,
    pub cdn_url: String,
    pub cdn_public_url: Option<String>,
    pub community_cdn_url: String,
    pub community_cdn_public_url: Option<String>,
    pub ownership_api_url: String,
    pub ownership_web_url: String,
    pub collection_api_url: String,
    pub tournaments_api_url: String,
    pub tournaments_api_key: String,
    pub formats_manifest_url: String,
    pub formats_manifest_public_url: Option<String>,
    pub translate_url: String,
    pub translate_api_key: String,
    pub listmonk_url: String,
    pub listmonk_api_user: String,
    pub listmonk_api_token: String,
    pub listmonk_list_en: u64,
    pub listmonk_list_fr: u64,
    pub listmonk_template_id: u64,
    pub newsletter_site_url: String,
    pub listmonk_double_opt_in: bool,
    pub github_app_id: String,
    pub github_app_installation_id: String,
    pub github_app_private_key: String,
    pub github_repo: String,
    pub github_api_base_url: Option<String>,
    pub card_scan_pages: Vec<String>,
    pub card_scan_api_url: String,
    pub deckfmt_manifest_url: Option<String>,
    pub att_api_key: String,
    pub deck_image_cache_ttl_secs: u64,
}

impl fmt::Debug for ServiceUrls {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ServiceUrls")
            .field("cards_api_url", &self.cards_api_url)
            .field("cards_api_public_url", &self.cards_api_public_url)
            .field("uniques_api_url", &self.uniques_api_url)
            .field("uniques_api_public_url", &self.uniques_api_public_url)
            .field("decks_api_url", &self.decks_api_url)
            .field("decks_api_maintenance_key", &"[REDACTED]")
            .field("cardapi_url", &self.cardapi_url)
            .field("cardapi_public_url", &self.cardapi_public_url)
            .field("cardapi_admin_key", &"[REDACTED]")
            .field("cardapi_cardsdata_repo_url", &self.cardapi_cardsdata_repo_url)
            .field("cdn_url", &self.cdn_url)
            .field("cdn_public_url", &self.cdn_public_url)
            .field("community_cdn_url", &self.community_cdn_url)
            .field("community_cdn_public_url", &self.community_cdn_public_url)
            .field("ownership_api_url", &self.ownership_api_url)
            .field("ownership_web_url", &self.ownership_web_url)
            .field("collection_api_url", &self.collection_api_url)
            .field("tournaments_api_url", &self.tournaments_api_url)
            .field("tournaments_api_key", &"[REDACTED]")
            .field("formats_manifest_url", &self.formats_manifest_url)
            .field("formats_manifest_public_url", &self.formats_manifest_public_url)
            .field("translate_url", &self.translate_url)
            .field("translate_api_key", &"[REDACTED]")
            .field("listmonk_url", &self.listmonk_url)
            .field("listmonk_api_user", &self.listmonk_api_user)
            .field("listmonk_api_token", &"[REDACTED]")
            .field("listmonk_list_en", &self.listmonk_list_en)
            .field("listmonk_list_fr", &self.listmonk_list_fr)
            .field("listmonk_template_id", &self.listmonk_template_id)
            .field("newsletter_site_url", &self.newsletter_site_url)
            .field("listmonk_double_opt_in", &self.listmonk_double_opt_in)
            .field("github_app_id", &self.github_app_id)
            .field("github_app_installation_id", &self.github_app_installation_id)
            .field("github_app_private_key", &"[REDACTED]")
            .field("github_repo", &self.github_repo)
            .field("github_api_base_url", &self.github_api_base_url)
            .field("card_scan_pages", &self.card_scan_pages)
            .field("card_scan_api_url", &self.card_scan_api_url)
            .field("deckfmt_manifest_url", &self.deckfmt_manifest_url)
            .field("att_api_key", &"[REDACTED]")
            .field("deck_image_cache_ttl_secs", &self.deck_image_cache_ttl_secs)
            .finish()
    }
}

impl ServiceUrls {
    pub fn public_cards(&self) -> String {
        pick_public(&self.cards_api_public_url, &self.cards_api_url)
    }

    pub fn public_card_api(&self) -> String {
        let picked = pick_public(&self.cardapi_public_url, &self.cardapi_url);
        if picked.is_empty() {
            "https://cardapi.altered.re".to_string()
        } else {
            picked
        }
    }

    pub fn public_cdn(&self) -> String {
        pick_public(&self.cdn_public_url, &self.cdn_url)
    }

    pub fn public_community_cdn(&self) -> String {
        let picked = pick_public(&self.community_cdn_public_url, &self.community_cdn_url);
        if picked.is_empty() {
            self.public_cdn()
        } else {
            picked
        }
    }

    pub fn public_uniques(&self) -> String {
        pick_public(&self.uniques_api_public_url, &self.uniques_api_url)
    }

    /// Publicly safe URL for the formats manifest shown in the admin UI.
    ///
    /// Prefers an explicit `FORMATS_MANIFEST_PUBLIC_URL` override; otherwise returns
    /// `FORMATS_MANIFEST_URL` only when it targets a public host/port (never exposing raw
    /// internal Docker/private container addresses such as `http://altered-s3:8333/...`).
    pub fn public_formats_manifest_url(&self) -> Option<String> {
        if let Some(ref public_url) = self.formats_manifest_public_url {
            let trimmed = public_url.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
        let raw = self.formats_manifest_url.trim();
        if !raw.is_empty() && is_public_display_url(raw) {
            Some(raw.to_string())
        } else {
            None
        }
    }

    /// Proxied upstream services (`/api/v1/services/{service}/*`).
    /// Never exposed directly to browsers.
    pub fn proxy_targets(&self) -> HashMap<&'static str, String> {
        let mut out = HashMap::new();
        for (name, url) in [
            ("decks", &self.decks_api_url),
            ("collection", &self.collection_api_url),
            ("ownership", &self.ownership_api_url),
        ] {
            let trimmed = url.trim().trim_end_matches('/');
            if !trimmed.is_empty() {
                out.insert(name, trimmed.to_string());
            }
        }
        out
    }

    pub fn proxy_target(&self, service: &str) -> Option<String> {
        let raw = match service {
            "decks" => &self.decks_api_url,
            "collection" => &self.collection_api_url,
            "ownership" => &self.ownership_api_url,
            _ => return None,
        };
        let trimmed = raw.trim().trim_end_matches('/');
        (!trimmed.is_empty()).then(|| trimmed.to_string())
    }
}

fn is_public_display_url(raw: &str) -> bool {
    safe_http::validate_url_syntax(raw, &safe_http::SafeHttpPolicy::strict()).is_ok()
}

fn pick_public(public_url: &Option<String>, internal_url: &str) -> String {
    if let Some(p) = public_url {
        let t = p.trim().trim_end_matches('/');
        if !t.is_empty() {
            return t.to_string();
        }
    }
    internal_url.trim().trim_end_matches('/').to_string()
}

#[derive(Clone)]
pub struct AppConfig {
    pub bind_addr: String,
    pub port: u16,
    pub db: DbConfig,
    pub keycloak: KeycloakConfig,
    pub encryption_key: String,
    pub local_allow_register: bool,
    pub session_lifetime_days: u64,
    pub auth_cookie_scope_base_path: bool,
    pub base_url: String,
    pub site_url: Option<String>,
    pub site_name: String,
    pub default_lang: String,
    pub force_https: bool,
    pub trusted_proxies: Vec<String>,
    pub trusted_hosts: Vec<String>,
    pub show_newsletter: bool,
    pub collection_mode: bool,
    pub static_dir: PathBuf,
    pub site_root: PathBuf,
    pub uploads_dir: PathBuf,
    pub sql_dir: PathBuf,
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
    pub features_manifest_path: PathBuf,
    pub services: ServiceUrls,
}

impl fmt::Debug for AppConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("AppConfig")
            .field("bind_addr", &self.bind_addr)
            .field("port", &self.port)
            .field("db", &self.db)
            .field("keycloak", &self.keycloak)
            .field("encryption_key", &"[REDACTED]")
            .field("local_allow_register", &self.local_allow_register)
            .field("session_lifetime_days", &self.session_lifetime_days)
            .field("auth_cookie_scope_base_path", &self.auth_cookie_scope_base_path)
            .field("base_url", &self.base_url)
            .field("site_url", &self.site_url)
            .field("site_name", &self.site_name)
            .field("default_lang", &self.default_lang)
            .field("force_https", &self.force_https)
            .field("trusted_proxies", &self.trusted_proxies)
            .field("trusted_hosts", &self.trusted_hosts)
            .field("show_newsletter", &self.show_newsletter)
            .field("collection_mode", &self.collection_mode)
            .field("static_dir", &self.static_dir)
            .field("site_root", &self.site_root)
            .field("uploads_dir", &self.uploads_dir)
            .field("sql_dir", &self.sql_dir)
            .field("data_dir", &self.data_dir)
            .field("cache_dir", &self.cache_dir)
            .field("features_manifest_path", &self.features_manifest_path)
            .field("services", &self.services)
            .finish()
    }
}

impl AppConfig {
    /// Load configuration from process environment variables (calling `.env` if present).
    pub fn from_env() -> Result<Self> {
        let _ = dotenvy::dotenv();
        let vars: HashMap<String, String> = std::env::vars().collect();
        Self::from_map(&vars)
    }

    /// Deterministic constructor from an explicit env map (used in unit & integration tests).
    pub fn from_map(vars: &HashMap<String, String>) -> Result<Self> {
        let get = |keys: &[&str]| -> Option<String> {
            for k in keys {
                if let Some(v) = vars.get(*k) {
                    let t = v.trim();
                    if !t.is_empty() {
                        return Some(t.to_string());
                    }
                }
            }
            None
        };
        let get_or = |keys: &[&str], default: &str| -> String {
            get(keys).unwrap_or_else(|| default.to_string())
        };
        let get_bool = |keys: &[&str], default: bool| -> bool {
            match get(keys) {
                Some(v) => matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "on"),
                None => default,
            }
        };
        let get_u64 = |keys: &[&str], default: u64| -> u64 {
            get(keys)
                .and_then(|v| v.parse::<u64>().ok())
                .unwrap_or(default)
        };
        let get_csv = |keys: &[&str]| -> Vec<String> {
            get(keys)
                .map(|raw| {
                    raw.split(',')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default()
        };

        let port = get(&["PORT", "AC_PORT"])
            .and_then(|v| v.parse::<u16>().ok())
            .unwrap_or(8080);
        let bind_addr = get_or(&["BIND_ADDR", "AC_BIND_ADDR"], "0.0.0.0");

        let db_prefix = get(&["DB_PREFIX", "AC_DB_PREFIX"]).unwrap_or_default();
        DbConfig::validate_prefix(&db_prefix)?;

        let db = DbConfig {
            database_url: get(&["DATABASE_URL", "AC_DATABASE_URL"]),
            host: get_or(&["DB_HOST", "AC_DB_HOST"], "localhost"),
            port: get(&["DB_PORT", "AC_DB_PORT"])
                .and_then(|v| v.parse::<u16>().ok())
                .unwrap_or(3306),
            name: get_or(&["DB_NAME", "AC_DB_NAME"], "alteredcore"),
            user: get_or(&["DB_USER", "AC_DB_USER"], "alteredcore"),
            pass: vars
                .get("DB_PASS")
                .or_else(|| vars.get("AC_DB_PASS"))
                .cloned()
                .unwrap_or_default(),
            prefix: db_prefix,
            max_connections: get(&["DB_MAX_CONNECTIONS"])
                .and_then(|v| v.parse::<u32>().ok())
                .filter(|&n| n > 0)
                .unwrap_or(16),
            connect_timeout_secs: get_u64(&["DB_CONNECT_TIMEOUT_SECS"], 5).max(1),
            migrate_strict: get_bool(&["AC_MIGRATE_STRICT"], true),
            init_admin_password: get(&["AC_INIT_ADMIN_PASSWORD"]),
        };

        let keycloak = KeycloakConfig {
            url: get_or(&["KC_URL", "AC_KC_URL"], "")
                .trim_end_matches('/')
                .to_string(),
            realm: get_or(&["KC_REALM", "AC_KC_REALM"], ""),
            client_id: get_or(&["KC_CLIENT_ID", "AC_KC_CLIENT_ID"], ""),
            client_secret: get_or(&["KC_CLIENT_SECRET", "AC_KC_CLIENT_SECRET"], ""),
            scopes: get_or(&["KC_SCOPES", "AC_KC_SCOPES"], ""),
            silent_sso_ttl_secs: get_u64(&["KC_SILENT_SSO_TTL", "AC_KC_SILENT_SSO_TTL"], 3600),
            store_user_data: get_bool(&["STORE_KC_USER_DATA", "AC_STORE_KC_USER_DATA"], false),
        };

        let encryption_key = get_or(&["ENCRYPTION_KEY", "AC_ENCRYPTION_KEY"], "");
        if keycloak.is_enabled() && encryption_key.is_empty() {
            bail!("ENCRYPTION_KEY is required when KC_URL is configured");
        }

        let raw_base = get_or(&["BASE_URL", "AC_BASE_URL"], "");
        let base_url = normalize_base_url(&raw_base);

        let default_lang_raw = get_or(&["DEFAULT_LANG", "AC_DEFAULT_LANG"], "en").to_ascii_lowercase();
        let default_lang = if matches!(default_lang_raw.as_str(), "en" | "fr" | "es" | "it" | "de")
        {
            default_lang_raw
        } else {
            "en".to_string()
        };

        let static_dir = get(&["AC_STATIC_DIR", "STATIC_DIR", "AC_SITE_ROOT"])
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        let site_root = get(&["AC_SITE_ROOT"])
            .map(PathBuf::from)
            .unwrap_or_else(|| static_dir.clone());
        let uploads_dir = get(&["AC_UPLOADS_DIR", "UPLOADS_DIR"])
            .map(PathBuf::from)
            .unwrap_or_else(|| static_dir.join("uploads"));
        let sql_dir = get(&["AC_SQL_DIR", "SQL_DIR"])
            .map(PathBuf::from)
            .unwrap_or_else(|| static_dir.join("sql"));
        let data_dir = get(&["AC_DATA_DIR", "DATA_DIR"])
            .map(PathBuf::from)
            .unwrap_or_else(|| static_dir.join("data"));
        let cache_dir = get(&["AC_CACHE_DIR", "CACHE_DIR"])
            .map(PathBuf::from)
            .unwrap_or_else(|| std::env::temp_dir().join("alteredcore-cache"));
        let features_manifest_path = get(&["AC_FEATURES_MANIFEST"])
            .map(PathBuf::from)
            .unwrap_or_else(|| static_dir.join("includes").join("features-manifest.json"));

        let uniques_api_url = crate::search::validate_base_url(&get_or(
            &["UNIQUES_API_URL", "AC_UNIQUES_API_URL"],
            "https://search.altered.re",
        ))
        .map_err(|msg| anyhow::anyhow!("{msg}"))?;

        let services = ServiceUrls {
            cards_api_url: get_or(&["CARDS_API_URL", "AC_CARDS_API_URL"], "https://cards.alteredcore.org"),
            cards_api_public_url: get(&["CARDS_API_PUBLIC_URL", "AC_CARDS_API_PUBLIC_URL"]),
            uniques_api_url,
            uniques_api_public_url: get(&[
                "UNIQUES_API_PUBLIC_URL",
                "AC_UNIQUES_PUBLIC_URL",
                "AC_UNIQUES_API_PUBLIC_URL",
            ]),
            decks_api_url: get_or(&["DECKS_API_URL", "AC_DECKS_API_URL"], ""),
            decks_api_maintenance_key: get_or(
                &["DECKS_API_MAINTENANCE_KEY", "AC_DECKS_API_MAINTENANCE_KEY"],
                "",
            ),
            cardapi_url: get_or(&["CARDAPI_URL", "AC_CARDAPI_URL"], ""),
            cardapi_public_url: get(&["CARDAPI_PUBLIC_URL", "AC_CARDAPI_PUBLIC_URL"]),
            cardapi_admin_key: get_or(&["CARDAPI_ADMIN_KEY", "AC_CARDAPI_ADMIN_KEY"], ""),
            cardapi_cardsdata_repo_url: get_or(
                &["CARDAPI_CARDSDATA_REPO_URL", "AC_CARDAPI_CARDSDATA_REPO_URL"],
                "https://github.com/Altered-Re-Union/CardsData",
            ),
            cdn_url: get_or(&["CDN_URL", "AC_CDN_URL"], "https://cdn.alteredcore.org"),
            cdn_public_url: get(&["CDN_PUBLIC_URL", "AC_CDN_PUBLIC_URL"]),
            community_cdn_url: get_or(&["COMMUNITY_CDN_URL", "AC_COMMUNITY_CDN_URL"], ""),
            community_cdn_public_url: get(&[
                "COMMUNITY_CDN_PUBLIC_URL",
                "AC_COMMUNITY_CDN_PUBLIC_URL",
            ]),
            ownership_api_url: get_or(&["OWNERSHIP_API_URL", "AC_OWNERSHIP_API_URL"], ""),
            ownership_web_url: get_or(&["OWNERSHIP_WEB_URL", "AC_OWNERSHIP_WEB_URL"], ""),
            collection_api_url: get_or(&["COLLECTION_API_URL", "AC_COLLECTION_API_URL"], ""),
            tournaments_api_url: get_or(&["TOURNAMENTS_API_URL", "AC_TOURNAMENTS_API_URL"], ""),
            tournaments_api_key: get_or(&["TOURNAMENTS_API_KEY", "AC_TOURNAMENTS_API_KEY"], ""),
            formats_manifest_url: get_or(
                &["FORMATS_MANIFEST_URL", "AC_FORMATS_MANIFEST_URL"],
                "https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/manifest.json",
            ),
            formats_manifest_public_url: get(&[
                "FORMATS_MANIFEST_PUBLIC_URL",
                "AC_FORMATS_MANIFEST_PUBLIC_URL",
            ]),
            translate_url: get_or(&["TRANSLATE_URL", "AC_TRANSLATE_URL"], ""),
            translate_api_key: get_or(&["TRANSLATE_API_KEY", "AC_TRANSLATE_API_KEY"], ""),
            listmonk_url: get_or(&["LISTMONK_URL", "AC_LISTMONK_URL"], ""),
            listmonk_api_user: get_or(&["LISTMONK_API_USER", "AC_LISTMONK_API_USER"], ""),
            listmonk_api_token: get_or(&["LISTMONK_API_TOKEN", "AC_LISTMONK_API_TOKEN"], ""),
            listmonk_list_en: get_u64(&["LISTMONK_LIST_EN", "AC_LISTMONK_LIST_EN"], 0),
            listmonk_list_fr: get_u64(&["LISTMONK_LIST_FR", "AC_LISTMONK_LIST_FR"], 0),
            listmonk_template_id: get_u64(&["LISTMONK_TEMPLATE_ID", "AC_LISTMONK_TEMPLATE_ID"], 0),
            newsletter_site_url: get_or(&["NEWSLETTER_SITE_URL", "AC_NEWSLETTER_SITE_URL"], ""),
            listmonk_double_opt_in: get_bool(
                &["LISTMONK_DOUBLE_OPT_IN", "AC_LISTMONK_DOUBLE_OPT_IN"],
                false,
            ),
            github_app_id: get_or(&["GITHUB_APP_ID", "AC_GITHUB_APP_ID"], ""),
            github_app_installation_id: get_or(
                &["GITHUB_APP_INSTALLATION_ID", "AC_GITHUB_APP_INSTALLATION_ID"],
                "",
            ),
            github_app_private_key: get_or(
                &["GITHUB_APP_PRIVATE_KEY", "AC_GITHUB_APP_PRIVATE_KEY"],
                "",
            ),
            github_repo: get_or(
                &["GITHUB_REPO", "AC_GITHUB_REPO"],
                "Altered-Community/community-feedback",
            ),
            github_api_base_url: get(&["GITHUB_API_BASE_URL", "AC_GITHUB_API_BASE_URL"]),
            card_scan_pages: get_csv(&["CARD_SCAN_PAGES", "AC_CARD_SCAN_PAGES"]),
            card_scan_api_url: get_or(
                &["CARD_SCAN_API_URL", "AC_CARD_SCAN_API_URL"],
                "https://qr.altered.re/api.php",
            ),
            deckfmt_manifest_url: get(&["DECKFMT_MANIFEST_URL", "AC_DECKFMT_MANIFEST_URL"]),
            att_api_key: get_or(&["ATT_API_KEY", "AC_ATT_API_KEY"], ""),
            deck_image_cache_ttl_secs: get_u64(
                &["DECK_IMAGE_CACHE_TTL", "AC_DECK_IMAGE_CACHE_TTL"],
                300,
            ),
        };

        Ok(Self {
            bind_addr,
            port,
            db,
            keycloak,
            encryption_key,
            local_allow_register: get_bool(
                &["LOCAL_ALLOW_REGISTER", "AC_LOCAL_ALLOW_REGISTER"],
                false,
            ),
            session_lifetime_days: get_u64(
                &["SESSION_LIFETIME_DAYS", "AC_SESSION_LIFETIME_DAYS"],
                30,
            )
            .max(1),
            auth_cookie_scope_base_path: get_bool(
                &[
                    "AUTH_COOKIE_SCOPE_BASE_PATH",
                    "AC_AUTH_COOKIE_SCOPE_BASE_PATH",
                ],
                false,
            ),
            base_url,
            site_url: get(&["SITE_URL", "AC_SITE_URL"]),
            site_name: get_or(&["SITE_NAME", "AC_SITE_NAME"], "AlteredCore"),
            default_lang,
            force_https: get_bool(&["FORCE_HTTPS", "AC_FORCE_HTTPS"], false),
            trusted_proxies: get_csv(&["TRUSTED_PROXIES", "AC_TRUSTED_PROXIES"]),
            trusted_hosts: get_csv(&["TRUSTED_HOSTS", "AC_TRUSTED_HOSTS"]),
            show_newsletter: get_bool(&["SHOW_NEWSLETTER", "AC_SHOW_NEWSLETTER"], false),
            collection_mode: get_bool(&["COLLECTION_MODE", "AC_COLLECTION_MODE"], true),
            static_dir,
            site_root,
            uploads_dir,
            sql_dir,
            data_dir,
            cache_dir,
            features_manifest_path,
            services,
        })
    }

    /// Session cookie name matching PHP: `'AC_' . substr(md5(DB_PREFIX . $basePath), 0, 8)`.
    pub fn session_cookie_name(&self) -> String {
        use md5::{Digest, Md5};
        let base_path = self.session_cookie_path();
        let mut hasher = Md5::new();
        hasher.update(self.db.prefix.as_bytes());
        hasher.update(base_path.as_bytes());
        let digest = hex::encode(hasher.finalize());
        format!("AC_{}", &digest[..8])
    }

    /// Cookie path for the main session cookie: `'/'` at root, `'/sub/'` when `BASE_URL='/sub'`.
    pub fn session_cookie_path(&self) -> String {
        if self.base_url.is_empty() {
            "/".to_string()
        } else {
            format!("{}/", self.base_url.trim_end_matches('/'))
        }
    }

    /// Cookie path for `kc_remember` and `local_remember` (matches `AuthSessionManager::rememberCookiePath()`).
    pub fn remember_cookie_path(&self) -> String {
        if !self.auth_cookie_scope_base_path {
            return "/".to_string();
        }
        self.session_cookie_path()
    }

    /// All cookie paths to expire when clearing `kc_remember` or `local_remember`.
    pub fn remember_cookie_expire_paths(&self) -> Vec<String> {
        let scoped = self.remember_cookie_path();
        if scoped == "/" {
            vec!["/".to_string()]
        } else {
            vec![scoped, "/".to_string()]
        }
    }

    pub fn altered_json_path(&self) -> PathBuf {
        self.site_root
            .join("features")
            .join("cards")
            .join("data")
            .join("altered.json")
    }

    pub fn shortcodes_json_path(&self) -> PathBuf {
        self.data_dir.join("tinymce_shortcodes.json")
    }

    pub fn bga_tournaments_path(&self) -> PathBuf {
        self.site_root
            .join("features")
            .join("events")
            .join("data")
            .join("bga-tournaments.json")
    }

    pub fn design_tokens_css_path(&self) -> PathBuf {
        self.site_root
            .join("design-system")
            .join("tokens")
            .join("tokens.css")
    }
}

fn normalize_base_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() || trimmed == "/" {
        String::new()
    } else if trimmed.starts_with('/') {
        trimmed.to_string()
    } else {
        format!("/{trimmed}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn db_prefix_validation_matches_php() {
        assert!(DbConfig::validate_prefix("").is_ok());
        assert!(DbConfig::validate_prefix("dev_").is_ok());
        assert!(DbConfig::validate_prefix("Site_2026_").is_ok());
        assert!(DbConfig::validate_prefix("dev-1").is_err());
        assert!(DbConfig::validate_prefix("dev`; DROP TABLE users;--").is_err());
    }

    #[test]
    fn session_cookie_name_matches_php_md5_vectors() {
        let mut map = HashMap::from([("DB_PREFIX".into(), "dev_".into())]);
        let root_cfg = AppConfig::from_map(&map).unwrap();
        // Verified directly against PHP: 'AC_' . substr(md5('dev_' . '/'), 0, 8)
        assert_eq!(root_cfg.session_cookie_name(), "AC_3a027e40");
        assert_eq!(root_cfg.session_cookie_path(), "/");

        map.insert("BASE_URL".into(), "/sub".into());
        let sub_cfg = AppConfig::from_map(&map).unwrap();
        // Verified directly against PHP: 'AC_' . substr(md5('dev_' . '/sub/'), 0, 8)
        assert_eq!(sub_cfg.session_cookie_name(), "AC_2e6835df");
        assert_eq!(sub_cfg.session_cookie_path(), "/sub/");
    }

    #[test]
    fn keycloak_requires_encryption_key() {
        let map = HashMap::from([("KC_URL".into(), "https://auth.altered.local.gd".into())]);
        assert!(AppConfig::from_map(&map).is_err());

        let with_key = HashMap::from([
            ("KC_URL".into(), "https://auth.altered.local.gd".into()),
            ("ENCRYPTION_KEY".into(), "test-key".into()),
        ]);
        assert!(AppConfig::from_map(&with_key).is_ok());
    }

    #[test]
    fn public_service_urls_and_fallbacks() {
        let map = HashMap::from([
            ("CARDAPI_URL".into(), "http://altered-cardapi:8080/".into()),
            (
                "AC_CARDAPI_PUBLIC_URL".into(),
                "https://cardapi.altered.local.gd/".into(),
            ),
            ("CDN_URL".into(), "https://cdn.alteredcore.org/".into()),
            ("UNIQUES_API_URL".into(), "http://altered-uniques-api:8080/".into()),
        ]);
        let mut cfg = AppConfig::from_map(&map).unwrap();
        assert_eq!(cfg.services.public_uniques(), "http://altered-uniques-api:8080");
        cfg.services.uniques_api_public_url = Some("https://search.altered.local.gd/".into());
        assert_eq!(cfg.services.public_uniques(), "https://search.altered.local.gd");
        assert_eq!(
            cfg.services.public_card_api(),
            "https://cardapi.altered.local.gd"
        );
        assert_eq!(cfg.services.public_community_cdn(), "https://cdn.alteredcore.org");

        let empty_cfg = AppConfig::from_map(&HashMap::new()).unwrap();
        assert_eq!(
            empty_cfg.services.public_card_api(),
            "https://cardapi.altered.re"
        );
        assert_eq!(empty_cfg.services.public_uniques(), "https://search.altered.re");
        assert_eq!(
            empty_cfg.services.public_formats_manifest_url().as_deref(),
            Some("https://altered-reunion-formats-prod.s3.fr-par.scw.cloud/manifest.json")
        );

        let internal_manifest = AppConfig::from_map(&HashMap::from([(
            "FORMATS_MANIFEST_URL".into(),
            "http://altered-s3:8333/altered-reunion-formats/manifest.json".into(),
        )]))
        .unwrap();
        assert_eq!(internal_manifest.services.public_formats_manifest_url(), None);

        let loopback_manifest = AppConfig::from_map(&HashMap::from([(
            "FORMATS_MANIFEST_URL".into(),
            "http://127.0.0.1:8333/manifest.json".into(),
        )]))
        .unwrap();
        assert_eq!(loopback_manifest.services.public_formats_manifest_url(), None);

        let overridden_manifest = AppConfig::from_map(&HashMap::from([
            (
                "FORMATS_MANIFEST_URL".into(),
                "http://altered-s3:8333/altered-reunion-formats/manifest.json".into(),
            ),
            (
                "FORMATS_MANIFEST_PUBLIC_URL".into(),
                "https://formats.altered.local.gd/manifest.json".into(),
            ),
        ]))
        .unwrap();
        assert_eq!(
            overridden_manifest
                .services
                .public_formats_manifest_url()
                .as_deref(),
            Some("https://formats.altered.local.gd/manifest.json")
        );
    }

    #[test]
    fn debug_redacts_all_secret_fields() {
        let sentinels = [
            "SECRET_DB_URL",
            "SECRET_DB_PASS",
            "SECRET_INIT_ADMIN_PW",
            "SECRET_KC_CLIENT",
            "SECRET_ENC_KEY",
            "SECRET_DECKS_MAINT",
            "SECRET_CARDAPI_KEY",
            "SECRET_TOURN_KEY",
            "SECRET_TRANSLATE_KEY",
            "SECRET_LISTMONK_TOKEN",
            "SECRET_GITHUB_PEM",
            "SECRET_ATT_KEY",
        ];
        let map = HashMap::from([
            ("DATABASE_URL".into(), "mysql://u:SECRET_DB_URL@h/db".into()),
            ("DB_PASS".into(), "SECRET_DB_PASS".into()),
            ("AC_INIT_ADMIN_PASSWORD".into(), "SECRET_INIT_ADMIN_PW".into()),
            ("KC_CLIENT_SECRET".into(), "SECRET_KC_CLIENT".into()),
            ("ENCRYPTION_KEY".into(), "SECRET_ENC_KEY".into()),
            ("DECKS_API_MAINTENANCE_KEY".into(), "SECRET_DECKS_MAINT".into()),
            ("CARDAPI_ADMIN_KEY".into(), "SECRET_CARDAPI_KEY".into()),
            ("TOURNAMENTS_API_KEY".into(), "SECRET_TOURN_KEY".into()),
            ("TRANSLATE_API_KEY".into(), "SECRET_TRANSLATE_KEY".into()),
            ("LISTMONK_API_TOKEN".into(), "SECRET_LISTMONK_TOKEN".into()),
            ("GITHUB_APP_PRIVATE_KEY".into(), "SECRET_GITHUB_PEM".into()),
            ("ATT_API_KEY".into(), "SECRET_ATT_KEY".into()),
        ]);
        let cfg = AppConfig::from_map(&map).unwrap();
        let dbg_all = format!("{cfg:?}");
        assert!(dbg_all.contains("[REDACTED]"));
        for s in sentinels {
            assert!(!dbg_all.contains(s), "AppConfig Debug leaked {s}");
        }
        assert!(!format!("{:?}", cfg.db).contains("SECRET_DB_PASS"));
        assert!(!format!("{:?}", cfg.keycloak).contains("SECRET_KC_CLIENT"));
        assert!(!format!("{:?}", cfg.services).contains("SECRET_CARDAPI_KEY"));
    }

    #[test]
    fn migrate_strict_defaults_to_true_and_can_be_disabled() {
        let default_cfg = AppConfig::from_map(&HashMap::new()).unwrap();
        assert!(default_cfg.db.migrate_strict);

        let override_cfg = AppConfig::from_map(&HashMap::from([(
            "AC_MIGRATE_STRICT".into(),
            "0".into(),
        )]))
        .unwrap();
        assert!(!override_cfg.db.migrate_strict);
    }
}
