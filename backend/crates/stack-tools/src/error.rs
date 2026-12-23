use std::path::PathBuf;

use thiserror::Error;

/// Unified error type returned by `stack-tools` operations.
#[derive(Debug, Error)]
pub enum StackToolsError {
    #[error("invalid DB_PREFIX {0:?}: only [a-zA-Z0-9_] characters are allowed")]
    InvalidPrefix(String),

    #[error("invalid table identifier {0:?}: only [a-z0-9_] characters are allowed")]
    InvalidTableName(String),

    #[error("invalid database identifier {0:?}")]
    InvalidDatabaseName(String),

    #[error("could not acquire MySQL advisory lock {lock_name:?} within {timeout_secs}s")]
    LockTimeout {
        lock_name: String,
        timeout_secs: u32,
    },

    #[error("SQL migration {migration:?} failed: {source}")]
    MigrationStatement {
        migration: String,
        #[source]
        source: sqlx::Error,
    },

    #[error("database error during {context}: {source}")]
    Database {
        context: String,
        #[source]
        source: sqlx::Error,
    },

    #[error("I/O error at {path}: {source}")]
    Io {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },

    #[error("JSON parse error ({context}): {source}")]
    Json {
        context: String,
        #[source]
        source: serde_json::Error,
    },

    #[error("HTTP request to {url} failed: {source}")]
    Http {
        url: String,
        #[source]
        source: reqwest::Error,
    },

    #[error("HTTP client configuration failed: {0}")]
    HttpClient(#[source] reqwest::Error),

    #[error("failed to obtain Keycloak token for {username:?} (HTTP {status}): {body}")]
    KeycloakTokenFailed {
        username: String,
        status: u16,
        body: String,
    },

    #[error("SSRF guard blocked URL {url:?}: {reason}")]
    SsrfBlocked { url: String, reason: String },

    #[error("mirror source {source_url} did not return a valid {endpoint} payload")]
    MirrorInvalidPayload {
        source_url: String,
        endpoint: String,
    },

    #[error("password hashing failed: {0}")]
    PasswordHash(String),

    #[error("invalid configuration: {0}")]
    InvalidConfig(String),
}

pub type Result<T> = std::result::Result<T, StackToolsError>;
