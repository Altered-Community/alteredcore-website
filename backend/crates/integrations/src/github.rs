//! GitHub App RS256 JWT minting, installation token exchange, and community feedback issue creation.
//!
//! Direct async Rust port of `api/v1/site/feedback.php`.

use std::collections::HashMap;
use std::fmt;
use std::sync::LazyLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use base64::engine::general_purpose::{STANDARD, STANDARD_NO_PAD, URL_SAFE_NO_PAD};
use regex::Regex;
use reqwest::Client;
use reqwest::redirect::Policy;
use rsa::RsaPrivateKey;
use rsa::pkcs1::DecodeRsaPrivateKey;
use rsa::pkcs1v15::SigningKey;
use rsa::pkcs8::DecodePrivateKey;
use rsa::signature::{SignatureEncoding, Signer};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::Sha256;

use crate::error::GitHubError;

/// Default GitHub REST API base URL.
pub const DEFAULT_GITHUB_API_BASE_URL: &str = "https://api.github.com";
/// Default User-Agent sent to GitHub APIs (matches `api/v1/site/feedback.php`).
pub const DEFAULT_GITHUB_USER_AGENT: &str = "alteredcore-website";
/// GitHub API version header (`X-GitHub-Api-Version`).
pub const GITHUB_API_VERSION: &str = "2022-11-28";

pub const DEFAULT_GITHUB_CONNECT_TIMEOUT: Duration = Duration::from_secs(5);
pub const DEFAULT_GITHUB_TIMEOUT: Duration = Duration::from_secs(10);

static NEWLINES_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\r\n]+").expect("valid regex"));

/// Configuration for [`GitHubFeedbackClient`].
#[derive(Clone)]
pub struct GitHubAppConfig {
    pub app_id: u64,
    pub installation_id: String,
    pub private_key_pem: String,
    /// Target `owner/repo` slug (e.g. `"Altered-Community/community-feedback"`).
    pub repo: String,
    pub api_base_url: String,
    pub user_agent: String,
    pub connect_timeout: Duration,
    pub timeout: Duration,
}

impl fmt::Debug for GitHubAppConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("GitHubAppConfig")
            .field("app_id", &self.app_id)
            .field("installation_id", &self.installation_id)
            .field("private_key_pem", &"[REDACTED]")
            .field("repo", &self.repo)
            .field("api_base_url", &self.api_base_url)
            .field("user_agent", &self.user_agent)
            .field("connect_timeout", &self.connect_timeout)
            .field("timeout", &self.timeout)
            .finish()
    }
}

impl GitHubAppConfig {
    /// Construct config with standard GitHub API base URL, user agent, and timeouts.
    #[must_use]
    pub fn new(
        app_id: u64,
        installation_id: impl Into<String>,
        private_key_pem: impl Into<String>,
        repo: impl Into<String>,
    ) -> Self {
        Self {
            app_id,
            installation_id: installation_id.into(),
            private_key_pem: private_key_pem.into(),
            repo: repo.into(),
            api_base_url: DEFAULT_GITHUB_API_BASE_URL.to_string(),
            user_agent: DEFAULT_GITHUB_USER_AGENT.to_string(),
            connect_timeout: DEFAULT_GITHUB_CONNECT_TIMEOUT,
            timeout: DEFAULT_GITHUB_TIMEOUT,
        }
    }

    #[must_use]
    pub fn is_configured(&self) -> bool {
        self.app_id > 0
            && !self.installation_id.trim().is_empty()
            && !self.private_key_pem.trim().is_empty()
            && !self.repo.trim().is_empty()
    }
}

/// Built-in feedback request types matching `api/v1/site/feedback.php`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FeedbackType {
    Bug,
    Feature,
    Question,
}

impl FeedbackType {
    #[must_use]
    pub const fn key(self) -> &'static str {
        match self {
            Self::Bug => "bug",
            Self::Feature => "feature",
            Self::Question => "question",
        }
    }

    #[must_use]
    pub fn meta(self) -> FeedbackTypeMeta {
        match self {
            Self::Bug => FeedbackTypeMeta {
                gh_label: "bug".to_string(),
                title_prefix: "[Bug]".to_string(),
            },
            Self::Feature => FeedbackTypeMeta {
                gh_label: "enhancement".to_string(),
                title_prefix: "[Feature]".to_string(),
            },
            Self::Question => FeedbackTypeMeta {
                gh_label: "question".to_string(),
                title_prefix: "[Question]".to_string(),
            },
        }
    }
}

/// Label and title prefix metadata for a feedback type.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FeedbackTypeMeta {
    pub gh_label: String,
    pub title_prefix: String,
}

/// Label and display name metadata for a feedback service category.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FeedbackServiceMeta {
    pub gh_label: String,
    pub body_name: String,
}

/// Default feedback type map matching `$typeMap` in `api/v1/site/feedback.php`.
#[must_use]
pub fn default_feedback_types() -> HashMap<String, FeedbackTypeMeta> {
    let mut map = HashMap::new();
    for kind in [
        FeedbackType::Bug,
        FeedbackType::Feature,
        FeedbackType::Question,
    ] {
        map.insert(kind.key().to_string(), kind.meta());
    }
    map
}

/// Structured user feedback submission before formatting into a GitHub issue.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FeedbackSubmission {
    pub feedback_type: String,
    pub service: String,
    pub title: String,
    pub description: String,
    #[serde(default)]
    pub link: String,
    pub username: String,
    pub site_name: String,
}

/// Request body for `POST /repos/{owner}/{repo}/issues`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreateIssueRequest {
    pub title: String,
    pub body: String,
    pub labels: Vec<String>,
}

/// Short-lived installation access token returned by GitHub.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstallationToken {
    pub token: String,
    #[serde(default)]
    pub expires_at: Option<String>,
}

/// Created GitHub issue metadata returned from `POST /repos/{owner}/{repo}/issues`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CreatedIssue {
    pub html_url: String,
    #[serde(default)]
    pub number: Option<u64>,
    #[serde(default)]
    pub id: Option<u64>,
}

/// Collapse newlines and escape Markdown/HTML meta-characters for GitHub issue bodies.
///
/// Exact port of `spaFeedbackEscapeMarkdown()` in `api/v1/site/feedback.php`.
#[must_use]
pub fn escape_markdown_inline(value: &str) -> String {
    let single_line = NEWLINES_RE.replace_all(value.trim(), " ");
    let mut out = String::with_capacity(single_line.len());
    for ch in single_line.chars() {
        if matches!(
            ch,
            '\\' | '*' | '_' | '`' | '[' | ']' | '<' | '>' | '&' | '|' | '#' | '!'
        ) {
            out.push('\\');
        }
        out.push(ch);
    }
    out
}

/// Validate feedback form fields using the exact length bounds from `api/v1/site/feedback.php`.
///
/// Returns localized error messages (`ui_lang == "fr"` -> French, otherwise English).
#[must_use]
pub fn validate_feedback_input(
    submission: &FeedbackSubmission,
    allowed_types: &HashMap<String, FeedbackTypeMeta>,
    allowed_services: &HashMap<String, FeedbackServiceMeta>,
    ui_lang: &str,
) -> Vec<String> {
    let is_fr = ui_lang.eq_ignore_ascii_case("fr");
    let mut errors = Vec::new();

    let clean_title = NEWLINES_RE
        .replace_all(submission.title.trim(), " ")
        .trim()
        .to_string();
    let desc = submission.description.trim();
    let link = submission.link.trim();

    if !allowed_types.contains_key(submission.feedback_type.trim()) {
        errors.push(if is_fr {
            "Veuillez sélectionner un type de demande.".to_string()
        } else {
            "Please select a request type.".to_string()
        });
    }
    if !allowed_services.contains_key(submission.service.trim()) {
        errors.push(if is_fr {
            "Veuillez sélectionner un service.".to_string()
        } else {
            "Please select a service.".to_string()
        });
    }

    let title_chars = clean_title.chars().count();
    if !(5..=100).contains(&title_chars) {
        errors.push(if is_fr {
            "Le titre doit contenir entre 5 et 100 caractères.".to_string()
        } else {
            "Title must be between 5 and 100 characters.".to_string()
        });
    }

    let desc_chars = desc.chars().count();
    if !(20..=5000).contains(&desc_chars) {
        errors.push(if is_fr {
            "La description doit contenir entre 20 et 5000 caractères.".to_string()
        } else {
            "Description must be between 20 and 5000 characters.".to_string()
        });
    }

    if !link.is_empty() && link.chars().count() > 500 {
        errors.push(if is_fr {
            "Le lien ou la référence associé(e) ne doit pas dépasser 500 caractères.".to_string()
        } else {
            "Related link or reference must not exceed 500 characters.".to_string()
        });
    }

    errors
}

/// Format a validated [`FeedbackSubmission`] into a GitHub [`CreateIssueRequest`].
#[must_use]
pub fn format_feedback_issue(
    submission: &FeedbackSubmission,
    type_meta: &FeedbackTypeMeta,
    service_meta: &FeedbackServiceMeta,
) -> CreateIssueRequest {
    let clean_title = NEWLINES_RE
        .replace_all(submission.title.trim(), " ")
        .trim()
        .to_string();
    let desc = submission.description.trim();
    let link = submission.link.trim();

    let mut parts = vec![
        "### Service".to_string(),
        service_meta.body_name.clone(),
        String::new(),
        "### Description".to_string(),
        desc.to_string(),
    ];

    if !link.is_empty() {
        parts.push(String::new());
        parts.push("### Related link".to_string());
        parts.push(escape_markdown_inline(link));
    }

    parts.push(String::new());
    parts.push("---".to_string());
    parts.push(format!(
        "*Submitted via {} by {}*",
        submission.site_name,
        escape_markdown_inline(&submission.username)
    ));

    CreateIssueRequest {
        title: format!("{} {}", type_meta.title_prefix, clean_title),
        body: parts.join("\n"),
        labels: vec![type_meta.gh_label.clone(), service_meta.gh_label.clone()],
    }
}

/// Parse a GitHub App RSA private key PEM supporting both PKCS#8 (`BEGIN PRIVATE KEY`)
/// and PKCS#1 (`BEGIN RSA PRIVATE KEY`), including single-line `\n`-escaped env strings
/// and base64-encoded PEM strings (single-line `.env`-safe format used by AlteredOps).
pub fn parse_rsa_private_key_pem(pem: &str) -> Result<RsaPrivateKey, GitHubError> {
    let trimmed = pem.trim();
    if trimmed.is_empty() {
        return Err(GitHubError::InvalidPrivateKey("empty PEM".to_string()));
    }

    let normalized = if trimmed.contains("-----BEGIN") {
        normalize_escaped_newlines(trimmed)
    } else {
        let compact: String = trimmed
            .chars()
            .filter(|c| !c.is_ascii_whitespace())
            .collect();
        let decoded_bytes = STANDARD
            .decode(compact.as_bytes())
            .or_else(|_| STANDARD_NO_PAD.decode(compact.as_bytes()))
            .map_err(|e| {
                GitHubError::InvalidPrivateKey(format!("invalid PEM or base64: {e}"))
            })?;
        let decoded = String::from_utf8(decoded_bytes).map_err(|e| {
            GitHubError::InvalidPrivateKey(format!("decoded base64 is not UTF-8 PEM: {e}"))
        })?;
        let dec_trimmed = decoded.trim();
        if !dec_trimmed.contains("-----BEGIN") {
            return Err(GitHubError::InvalidPrivateKey(
                "decoded base64 does not contain a PEM header".to_string(),
            ));
        }
        normalize_escaped_newlines(dec_trimmed)
    };

    RsaPrivateKey::from_pkcs8_pem(&normalized)
        .or_else(|_| RsaPrivateKey::from_pkcs1_pem(&normalized))
        .map_err(|e| GitHubError::InvalidPrivateKey(e.to_string()))
}

fn normalize_escaped_newlines(s: &str) -> String {
    if !s.contains('\n') && s.contains("\\n") {
        s.replace("\\n", "\n")
    } else {
        s.to_string()
    }
}

/// Mint an RS256 GitHub App JWT (`iat = now - 60`, `exp = now + 300`, `iss = app_id`).
pub fn mint_app_jwt(
    app_id: u64,
    private_key_pem: &str,
    now_unix: i64,
) -> Result<String, GitHubError> {
    if app_id == 0 {
        return Err(GitHubError::NotConfigured);
    }

    let key = parse_rsa_private_key_pem(private_key_pem)?;
    let signing_key = SigningKey::<Sha256>::new(key);

    let header_json = serde_json::to_vec(&json!({
        "alg": "RS256",
        "typ": "JWT",
    }))
    .map_err(|e| GitHubError::Signing(e.to_string()))?;

    let payload_json = serde_json::to_vec(&json!({
        "iat": now_unix - 60,
        "exp": now_unix + 300,
        "iss": app_id,
    }))
    .map_err(|e| GitHubError::Signing(e.to_string()))?;

    let header_b64 = URL_SAFE_NO_PAD.encode(header_json);
    let payload_b64 = URL_SAFE_NO_PAD.encode(payload_json);
    let signing_input = format!("{header_b64}.{payload_b64}");

    let signature = signing_key.sign(signing_input.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(signature.to_bytes());

    Ok(format!("{signing_input}.{sig_b64}"))
}

/// Async GitHub App client for minting installation tokens and creating feedback issues.
#[derive(Clone)]
pub struct GitHubFeedbackClient {
    config: GitHubAppConfig,
    client: Client,
}

impl fmt::Debug for GitHubFeedbackClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("GitHubFeedbackClient")
            .field("config", &self.config)
            .field("client", &self.client)
            .finish()
    }
}

impl GitHubFeedbackClient {
    /// Construct a new [`GitHubFeedbackClient`] with default `rustls-tls` HTTP settings.
    pub fn new(config: GitHubAppConfig) -> Result<Self, GitHubError> {
        let client = Client::builder()
            .connect_timeout(config.connect_timeout)
            .timeout(config.timeout)
            .redirect(Policy::none())
            .build()
            .map_err(GitHubError::ClientInit)?;
        Ok(Self::with_client(config, client))
    }

    /// Construct a [`GitHubFeedbackClient`] with a custom `reqwest::Client`.
    #[must_use]
    pub fn with_client(config: GitHubAppConfig, client: Client) -> Self {
        Self { config, client }
    }

    #[must_use]
    pub fn config(&self) -> &GitHubAppConfig {
        &self.config
    }

    /// Mint a fresh RS256 GitHub App JWT using the current wall-clock time.
    pub fn mint_jwt(&self) -> Result<String, GitHubError> {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        mint_app_jwt(self.config.app_id, &self.config.private_key_pem, now)
    }

    /// Exchange an App JWT for a short-lived installation access token (`POST /app/installations/{id}/access_tokens`).
    pub async fn create_installation_token(&self) -> Result<InstallationToken, GitHubError> {
        if !self.config.is_configured() {
            return Err(GitHubError::NotConfigured);
        }
        let jwt = self.mint_jwt()?;
        let base = self.config.api_base_url.trim().trim_end_matches('/');
        let url = format!(
            "{base}/app/installations/{}/access_tokens",
            self.config.installation_id.trim()
        );

        let data = self.github_post_201(&url, "{}", &jwt).await?;
        let token = data
            .get("token")
            .and_then(Value::as_str)
            .filter(|t| !t.is_empty())
            .ok_or_else(|| {
                GitHubError::UnexpectedResponse("missing token in access_tokens response".into())
            })?
            .to_string();
        let expires_at = data
            .get("expires_at")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);

        Ok(InstallationToken { token, expires_at })
    }

    /// Create an issue in `config.repo` (`POST /repos/{owner}/{repo}/issues`).
    pub async fn create_issue(
        &self,
        issue: &CreateIssueRequest,
    ) -> Result<CreatedIssue, GitHubError> {
        if !self.config.is_configured() {
            return Err(GitHubError::NotConfigured);
        }
        let installation = self.create_installation_token().await?;
        let base = self.config.api_base_url.trim().trim_end_matches('/');
        let url = format!("{base}/repos/{}/issues", self.config.repo.trim());
        let payload =
            serde_json::to_string(issue).map_err(|e| GitHubError::Signing(e.to_string()))?;

        let data = self
            .github_post_201(&url, &payload, &installation.token)
            .await?;
        let html_url = data
            .get("html_url")
            .and_then(Value::as_str)
            .filter(|u| !u.is_empty())
            .ok_or_else(|| {
                GitHubError::UnexpectedResponse("missing html_url in issue response".into())
            })?
            .to_string();
        let number = data.get("number").and_then(Value::as_u64);
        let id = data.get("id").and_then(Value::as_u64);

        Ok(CreatedIssue {
            html_url,
            number,
            id,
        })
    }

    /// Format a [`FeedbackSubmission`] and submit it as a GitHub issue.
    pub async fn submit_feedback(
        &self,
        submission: &FeedbackSubmission,
        type_meta: &FeedbackTypeMeta,
        service_meta: &FeedbackServiceMeta,
    ) -> Result<CreatedIssue, GitHubError> {
        let issue = format_feedback_issue(submission, type_meta, service_meta);
        self.create_issue(&issue).await
    }

    async fn github_post_201(
        &self,
        url: &str,
        payload: &str,
        bearer: &str,
    ) -> Result<Value, GitHubError> {
        let resp = self
            .client
            .post(url)
            .header(reqwest::header::ACCEPT, "application/vnd.github+json")
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header(reqwest::header::USER_AGENT, &self.config.user_agent)
            .header("X-GitHub-Api-Version", GITHUB_API_VERSION)
            .bearer_auth(bearer)
            .body(payload.to_string())
            .send()
            .await
            .map_err(|source| GitHubError::Transport {
                url: url.to_string(),
                source,
            })?;

        let status = resp.status().as_u16();
        let text = resp.text().await.map_err(|source| GitHubError::Transport {
            url: url.to_string(),
            source,
        })?;

        if status != 201 {
            let snippet: String = text.chars().take(300).collect();
            return Err(GitHubError::ApiStatus {
                status,
                body_snippet: snippet,
            });
        }

        serde_json::from_str(&text)
            .map_err(|e| GitHubError::UnexpectedResponse(format!("invalid JSON: {e}")))
    }
}

#[cfg(test)]
mod debug_tests {
    use super::*;

    #[test]
    fn debug_redacts_private_key_pem() {
        let secret = "SUPER_SECRET_RSA_PRIVATE_KEY_MATERIAL";
        let cfg = GitHubAppConfig::new(123, "456", secret, "org/repo");
        let cfg_dbg = format!("{cfg:?}");
        assert!(cfg_dbg.contains("[REDACTED]"));
        assert!(!cfg_dbg.contains(secret));

        let client = GitHubFeedbackClient::new(cfg).expect("build client");
        let client_dbg = format!("{client:?}");
        assert!(client_dbg.contains("[REDACTED]"));
        assert!(!client_dbg.contains(secret));
    }
}
