use std::path::{Path, PathBuf};
use std::time::Duration;

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE};
use serde::Deserialize;
use serde_json::Value;
use tracing::{info, warn};

use crate::error::{Result, StackToolsError};

pub const DEFAULT_SEED_DECKS_USERNAME: &str = "bob";
pub const DEFAULT_SEED_DECKS_PASSWORD: &str = "TestPassword1234";
pub const DEFAULT_SEED_DECKS_SCOPE: &str = "openid";
pub const DEFAULT_SEED_DECKS_TIMEOUT_SECS: u64 = 20;

const RAWURLENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

/// Configuration for [`run_seed_decks`], matching `docker/stack/seed-decks.php`.
#[derive(Debug, Clone)]
pub struct SeedDecksConfig {
    pub kc_url: String,
    pub kc_realm: String,
    pub kc_client_id: String,
    pub kc_client_secret: String,
    pub decks_api_url: String,
    pub username: String,
    pub password: String,
    pub scope: String,
    pub community_decks_path: PathBuf,
    pub timeout_secs: u64,
    /// Optional extra CA certificate PEM for local TLS stacks (e.g. Aspire Traefik CA).
    pub extra_ca_cert_pem: Option<Vec<u8>>,
}

impl SeedDecksConfig {
    pub fn new(
        kc_url: impl Into<String>,
        kc_realm: impl Into<String>,
        kc_client_id: impl Into<String>,
        kc_client_secret: impl Into<String>,
        decks_api_url: impl Into<String>,
        community_decks_path: impl Into<PathBuf>,
    ) -> Self {
        Self {
            kc_url: kc_url.into(),
            kc_realm: kc_realm.into(),
            kc_client_id: kc_client_id.into(),
            kc_client_secret: kc_client_secret.into(),
            decks_api_url: decks_api_url.into(),
            username: DEFAULT_SEED_DECKS_USERNAME.to_string(),
            password: DEFAULT_SEED_DECKS_PASSWORD.to_string(),
            scope: DEFAULT_SEED_DECKS_SCOPE.to_string(),
            community_decks_path: community_decks_path.into(),
            timeout_secs: DEFAULT_SEED_DECKS_TIMEOUT_SECS,
            extra_ca_cert_pem: None,
        }
    }

    pub fn token_endpoint(&self) -> String {
        format!(
            "{}/realms/{}/protocol/openid-connect/token",
            self.kc_url.trim_end_matches('/'),
            utf8_percent_encode(&self.kc_realm, RAWURLENCODE_SET)
        )
    }

    pub fn decks_endpoint(&self) -> String {
        format!("{}/api/decks", self.decks_api_url.trim_end_matches('/'))
    }
}

/// Non-fatal failure posting an individual deck during [`run_seed_decks`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeedDeckFailure {
    pub name: String,
    pub status: u16,
    pub body: String,
}

/// Summary returned by [`run_seed_decks`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SeedDecksReport {
    pub skipped: bool,
    pub existing_count: usize,
    pub created: usize,
    pub failed: Vec<SeedDeckFailure>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: Option<String>,
}

/// Load the JSON array of community decks from disk (`docker/stack/community-decks.json`).
pub fn load_community_decks(path: &Path) -> Result<Vec<Value>> {
    let raw = std::fs::read_to_string(path).map_err(|source| StackToolsError::Io {
        path: path.to_path_buf(),
        source,
    })?;
    let parsed: Value = serde_json::from_str(&raw).map_err(|source| StackToolsError::Json {
        context: format!("parse community decks {}", path.display()),
        source,
    })?;
    match parsed {
        Value::Array(items) => Ok(items),
        _ => Err(StackToolsError::InvalidConfig(format!(
            "{} must contain a JSON array of decks",
            path.display()
        ))),
    }
}

/// Idempotently seed public community decks on `DECKS_API_URL` as `bob` via Keycloak password grant,
/// reading deck fixtures from [`SeedDecksConfig::community_decks_path`].
pub async fn run_seed_decks(cfg: &SeedDecksConfig) -> Result<SeedDecksReport> {
    let decks = load_community_decks(&cfg.community_decks_path)?;
    run_seed_decks_with_decks(cfg, &decks).await
}

/// Same as [`run_seed_decks`], accepting an in-memory slice of deck JSON objects.
pub async fn run_seed_decks_with_decks(
    cfg: &SeedDecksConfig,
    decks: &[Value],
) -> Result<SeedDecksReport> {
    if cfg.kc_url.trim().is_empty() {
        return Err(StackToolsError::InvalidConfig(
            "kc_url must not be empty".to_string(),
        ));
    }
    if cfg.decks_api_url.trim().is_empty() {
        return Err(StackToolsError::InvalidConfig(
            "decks_api_url must not be empty".to_string(),
        ));
    }

    let mut builder = reqwest::Client::builder()
        .timeout(Duration::from_secs(cfg.timeout_secs))
        .redirect(reqwest::redirect::Policy::none());

    if let Some(ref pem) = cfg.extra_ca_cert_pem {
        let cert = reqwest::Certificate::from_pem(pem).map_err(StackToolsError::HttpClient)?;
        builder = builder.add_root_certificate(cert);
    }

    let client = builder.build().map_err(StackToolsError::HttpClient)?;

    // 1. Acquire password-grant access token from Keycloak (retrying with `openid` on invalid_scope).
    let token_url = cfg.token_endpoint();
    let requested_scope = if cfg.scope.trim().is_empty() {
        DEFAULT_SEED_DECKS_SCOPE
    } else {
        cfg.scope.trim()
    };
    let (mut token_status, mut token_body) =
        request_password_token(&client, &token_url, cfg, requested_scope).await?;
    if token_status == 400
        && requested_scope != DEFAULT_SEED_DECKS_SCOPE
        && token_body.contains("invalid_scope")
    {
        warn!(
            scope = requested_scope,
            "Keycloak rejected seed-decks scope (invalid_scope); retrying with 'openid'"
        );
        (token_status, token_body) =
            request_password_token(&client, &token_url, cfg, DEFAULT_SEED_DECKS_SCOPE).await?;
    }

    let access_token = if token_status == 200 {
        serde_json::from_str::<TokenResponse>(&token_body)
            .ok()
            .and_then(|t| t.access_token)
            .filter(|t| !t.is_empty())
    } else {
        None
    };

    let Some(token) = access_token else {
        return Err(StackToolsError::KeycloakTokenFailed {
            username: cfg.username.clone(),
            status: token_status,
            body: token_body,
        });
    };

    let bearer = format!("Bearer {token}");
    let decks_url = cfg.decks_endpoint();

    // 2. Check if user already has decks (idempotent skip).
    let list_url = format!("{decks_url}?itemsPerPage=1");
    let list_resp = client
        .get(&list_url)
        .header(AUTHORIZATION, &bearer)
        .header(ACCEPT, "application/json")
        .send()
        .await
        .map_err(|source| StackToolsError::Http {
            url: list_url.clone(),
            source,
        })?;

    let list_status = list_resp.status().as_u16();
    let list_body = list_resp
        .text()
        .await
        .map_err(|source| StackToolsError::Http {
            url: list_url.clone(),
            source,
        })?;

    if list_status == 200
        && let Ok(parsed) = serde_json::from_str::<Value>(&list_body)
    {
        let existing_count = count_existing_decks(&parsed);
        if existing_count > 0 {
            info!(
                username = %cfg.username,
                existing_count,
                "user already has decks; skipping community deck seed"
            );
            return Ok(SeedDecksReport {
                skipped: true,
                existing_count,
                created: 0,
                failed: Vec::new(),
            });
        }
    }

    // 3. Create each deck with `isPublic: true`.
    let mut created = 0usize;
    let mut failed = Vec::new();

    for deck in decks {
        let mut payload = deck.clone();
        if let Value::Object(ref mut map) = payload {
            map.insert("isPublic".to_string(), Value::Bool(true));
        }
        let deck_name = payload
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("<unnamed>")
            .to_string();

        let resp = client
            .post(&decks_url)
            .header(AUTHORIZATION, &bearer)
            .header(ACCEPT, "application/json")
            .header(CONTENT_TYPE, "application/json")
            .json(&payload)
            .send()
            .await
            .map_err(|source| StackToolsError::Http {
                url: decks_url.clone(),
                source,
            })?;

        let status = resp.status().as_u16();
        if status == 201 {
            created += 1;
        } else {
            let body = resp.text().await.unwrap_or_default();
            warn!(deck = %deck_name, status, "failed to create seeded community deck");
            failed.push(SeedDeckFailure {
                name: deck_name,
                status,
                body,
            });
        }
    }

    info!(
        created,
        failed = failed.len(),
        "community decks seed completed"
    );

    Ok(SeedDecksReport {
        skipped: false,
        existing_count: 0,
        created,
        failed,
    })
}

async fn request_password_token(
    client: &reqwest::Client,
    token_url: &str,
    cfg: &SeedDecksConfig,
    scope: &str,
) -> Result<(u16, String)> {
    let form_params = [
        ("grant_type", "password"),
        ("client_id", cfg.kc_client_id.as_str()),
        ("client_secret", cfg.kc_client_secret.as_str()),
        ("username", cfg.username.as_str()),
        ("password", cfg.password.as_str()),
        ("scope", scope),
    ];
    let resp = client
        .post(token_url)
        .form(&form_params)
        .send()
        .await
        .map_err(|source| StackToolsError::Http {
            url: token_url.to_string(),
            source,
        })?;
    let status = resp.status().as_u16();
    let body = resp.text().await.map_err(|source| StackToolsError::Http {
        url: token_url.to_string(),
        source,
    })?;
    Ok((status, body))
}

fn count_existing_decks(payload: &Value) -> usize {
    if let Some(member) = payload.get("member").and_then(Value::as_array) {
        return member.len();
    }
    if let Some(member) = payload.get("hydra:member").and_then(Value::as_array) {
        return member.len();
    }
    if let Some(arr) = payload.as_array() {
        return arr.len();
    }
    0
}
