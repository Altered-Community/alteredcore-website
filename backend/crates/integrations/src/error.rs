//! Typed error definitions for all external integration clients.

use thiserror::Error;

/// Top-level umbrella error for callers aggregating multiple integrations.
#[derive(Debug, Error)]
pub enum IntegrationsError {
    #[error(transparent)]
    Listmonk(#[from] ListmonkError),
    #[error(transparent)]
    GitHub(#[from] GitHubError),
    #[error(transparent)]
    Rss(#[from] RssError),
    #[error(transparent)]
    Translate(#[from] TranslateError),
}

/// Errors returned by [`crate::listmonk::ListmonkClient`].
#[derive(Debug, Error)]
pub enum ListmonkError {
    #[error("Listmonk is not configured.")]
    NotConfigured,

    #[error("LISTMONK_TEMPLATE_ID is not configured.")]
    TemplateNotConfigured,

    #[error("The campaign \"{name}\" is {status}: left untouched.")]
    CampaignAlreadySent { name: String, status: String },

    #[error("Listmonk HTTP client initialization failed: {0}")]
    ClientInit(#[source] reqwest::Error),

    #[error("Listmonk transport error on {method} {path}: {source}")]
    Transport {
        method: &'static str,
        path: String,
        #[source]
        source: reqwest::Error,
    },

    #[error("Listmonk API error on {method} {path} (HTTP {status}): {body_snippet}")]
    ApiStatus {
        method: &'static str,
        path: String,
        status: u16,
        body_snippet: String,
    },

    #[error("Invalid JSON response from Listmonk: {0}")]
    InvalidJson(#[source] serde_json::Error),
}

/// Errors returned by [`crate::github::GitHubFeedbackClient`] and JWT signing.
#[derive(Debug, Error)]
pub enum GitHubError {
    #[error("GitHub App credentials or repository are not configured.")]
    NotConfigured,

    #[error("Invalid GitHub App private key PEM: {0}")]
    InvalidPrivateKey(String),

    #[error("GitHub App JWT signing failed: {0}")]
    Signing(String),

    #[error("GitHub HTTP client initialization failed: {0}")]
    ClientInit(#[source] reqwest::Error),

    #[error("GitHub transport error on {url}: {source}")]
    Transport {
        url: String,
        #[source]
        source: reqwest::Error,
    },

    #[error("GitHub API error (HTTP {status}): {body_snippet}")]
    ApiStatus { status: u16, body_snippet: String },

    #[error("Unexpected GitHub API response: {0}")]
    UnexpectedResponse(String),
}

/// Errors returned by [`crate::rss::RssFetcher`] and feed XML parsing.
#[derive(Debug, Error)]
pub enum RssError {
    #[error("URL rejected by SSRF policy: {0}")]
    UnsafeUrl(String),

    #[error("RSS HTTP client initialization failed: {0}")]
    ClientInit(#[source] reqwest::Error),

    #[error("RSS transport error: {0}")]
    Transport(#[source] reqwest::Error),

    #[error("RSS upstream returned HTTP {0}")]
    HttpStatus(u16),

    #[error("RSS response exceeded maximum allowed size of {max_bytes} bytes")]
    ResponseTooLarge { max_bytes: usize },

    #[error("RSS response body was empty")]
    EmptyResponse,

    #[error("XML payload contains disallowed DOCTYPE or ENTITY declaration")]
    DisallowedXmlDeclaration,

    #[error("Failed to parse RSS/Atom XML: {0}")]
    XmlParse(String),
}

/// Errors returned by [`crate::translate::LibreTranslateClient`].
#[derive(Debug, Error)]
pub enum TranslateError {
    #[error("Translation service not configured")]
    NotConfigured,

    #[error("Invalid language pair ({source_lang} -> {target_lang})")]
    InvalidLanguagePair {
        source_lang: String,
        target_lang: String,
    },

    #[error("Content too large ({size} bytes exceeds limit of {max} bytes)")]
    ContentTooLarge { size: usize, max: usize },

    #[error("LibreTranslate HTTP client initialization failed: {0}")]
    ClientInit(#[source] reqwest::Error),

    #[error("Translation service unavailable (transport error): {0}")]
    Transport(#[source] reqwest::Error),

    #[error("{message}")]
    Upstream { status: u16, message: String },

    #[error("Unexpected response from translation service")]
    UnexpectedResponse,
}
