//! LibreTranslate async HTML/text translation client.
//!
//! Direct Rust port of `admin/translate.php`.

use std::time::Duration;

use reqwest::Client;
use reqwest::redirect::Policy;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::error::TranslateError;

/// Maximum allowed input payload size in bytes (`200_000`, matching `admin/translate.php`).
pub const MAX_TRANSLATE_BYTES: usize = 200_000;
/// Default request timeout (`30s`, matching `admin/translate.php`).
pub const DEFAULT_TRANSLATE_TIMEOUT: Duration = Duration::from_secs(30);
/// Default connect timeout (`5s`).
pub const DEFAULT_TRANSLATE_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);

/// Content format forwarded to LibreTranslate (`"text"` or `"html"`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum TranslateFormat {
    Text,
    #[default]
    Html,
}

impl TranslateFormat {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Text => "text",
            Self::Html => "html",
        }
    }
}

/// Configuration for [`LibreTranslateClient`].
#[derive(Debug, Clone)]
pub struct LibreTranslateConfig {
    /// Full LibreTranslate endpoint URL (e.g. `"https://libretranslate.com/translate"`).
    pub endpoint_url: String,
    /// Optional API key sent as `api_key` in the JSON body.
    pub api_key: Option<String>,
    /// When `true` (matching `admin/translate.php`), `is_configured()` requires a non-empty API key.
    pub require_api_key: bool,
    /// Allowed language codes (`["en", "fr"]` by default; empty list allows any non-empty code).
    pub allowed_languages: Vec<String>,
    pub connect_timeout: Duration,
    pub timeout: Duration,
}

impl LibreTranslateConfig {
    /// Build configuration pointing directly at a `/translate` endpoint URL.
    #[must_use]
    pub fn new(endpoint_url: impl Into<String>, api_key: Option<String>) -> Self {
        Self {
            endpoint_url: endpoint_url.into(),
            api_key: api_key.and_then(|k| {
                let t = k.trim().to_string();
                (!t.is_empty()).then_some(t)
            }),
            require_api_key: false,
            allowed_languages: vec!["en".to_string(), "fr".to_string()],
            connect_timeout: DEFAULT_TRANSLATE_CONNECT_TIMEOUT,
            timeout: DEFAULT_TRANSLATE_TIMEOUT,
        }
    }

    /// Build configuration from a base URL, automatically appending `/translate` when absent.
    #[must_use]
    pub fn from_base_url(base_url: &str, api_key: Option<String>) -> Self {
        let trimmed = base_url.trim().trim_end_matches('/');
        let endpoint = if trimmed.ends_with("/translate") || trimmed.is_empty() {
            trimmed.to_string()
        } else {
            format!("{trimmed}/translate")
        };
        Self::new(endpoint, api_key)
    }

    /// Whether the client has the required endpoint (and API key if `require_api_key` is set).
    #[must_use]
    pub fn is_configured(&self) -> bool {
        if self.endpoint_url.trim().is_empty() {
            return false;
        }
        if self.require_api_key {
            return self
                .api_key
                .as_deref()
                .is_some_and(|k| !k.trim().is_empty());
        }
        true
    }
}

/// Request payload for [`LibreTranslateClient::translate`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TranslateRequest {
    pub content: String,
    pub source: String,
    pub target: String,
    #[serde(default)]
    pub format: TranslateFormat,
}

/// Async LibreTranslate HTTP client (`rustls-tls`, redirects disabled).
#[derive(Debug, Clone)]
pub struct LibreTranslateClient {
    config: LibreTranslateConfig,
    client: Client,
}

impl LibreTranslateClient {
    /// Create a new [`LibreTranslateClient`] with default `rustls-tls` HTTP settings.
    pub fn new(config: LibreTranslateConfig) -> Result<Self, TranslateError> {
        let client = Client::builder()
            .connect_timeout(config.connect_timeout)
            .timeout(config.timeout)
            .redirect(Policy::none())
            .build()
            .map_err(TranslateError::ClientInit)?;
        Ok(Self::with_client(config, client))
    }

    /// Create a [`LibreTranslateClient`] with a caller-supplied `reqwest::Client`.
    #[must_use]
    pub fn with_client(config: LibreTranslateConfig, client: Client) -> Self {
        Self { config, client }
    }

    #[must_use]
    pub fn config(&self) -> &LibreTranslateConfig {
        &self.config
    }

    #[must_use]
    pub fn is_configured(&self) -> bool {
        self.config.is_configured()
    }

    /// Translate HTML or plain text via LibreTranslate `POST /translate`.
    pub async fn translate(&self, req: &TranslateRequest) -> Result<String, TranslateError> {
        if !self.config.is_configured() {
            return Err(TranslateError::NotConfigured);
        }

        if req.content.len() > MAX_TRANSLATE_BYTES {
            return Err(TranslateError::ContentTooLarge {
                size: req.content.len(),
                max: MAX_TRANSLATE_BYTES,
            });
        }

        let source = req.source.trim();
        let target = req.target.trim();
        let pair_valid = !source.is_empty()
            && !target.is_empty()
            && source != target
            && (self.config.allowed_languages.is_empty()
                || (self.config.allowed_languages.iter().any(|l| l == source)
                    && self.config.allowed_languages.iter().any(|l| l == target)));

        if !pair_valid {
            return Err(TranslateError::InvalidLanguagePair {
                source_lang: source.to_string(),
                target_lang: target.to_string(),
            });
        }

        // Empty/whitespace input short-circuits cleanly without an outbound HTTP request.
        if req.content.trim().is_empty() {
            return Ok(String::new());
        }

        let mut payload = Map::new();
        payload.insert("q".to_string(), Value::String(req.content.clone()));
        payload.insert("source".to_string(), Value::String(source.to_string()));
        payload.insert("target".to_string(), Value::String(target.to_string()));
        payload.insert(
            "format".to_string(),
            Value::String(req.format.as_str().to_string()),
        );
        if let Some(ref key) = self.config.api_key
            && !key.trim().is_empty()
        {
            payload.insert("api_key".to_string(), Value::String(key.clone()));
        }

        let resp = self
            .client
            .post(self.config.endpoint_url.trim())
            .header(reqwest::header::ACCEPT, "application/json")
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .json(&Value::Object(payload))
            .send()
            .await
            .map_err(TranslateError::Transport)?;

        let status = resp.status().as_u16();
        let body = resp.text().await.map_err(TranslateError::Transport)?;

        if status != 200 {
            let message = serde_json::from_str::<Value>(&body)
                .ok()
                .and_then(|v| v.get("error").and_then(Value::as_str).map(ToOwned::to_owned))
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| format!("Translation service unavailable (HTTP {status})"));
            return Err(TranslateError::Upstream { status, message });
        }

        let parsed: Value =
            serde_json::from_str(&body).map_err(|_| TranslateError::UnexpectedResponse)?;
        let translated = parsed
            .get("translatedText")
            .and_then(Value::as_str)
            .ok_or(TranslateError::UnexpectedResponse)?;

        Ok(translated.to_string())
    }
}
