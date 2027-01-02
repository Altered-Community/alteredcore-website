use thiserror::Error;

/// Top-level error type for `events-sync` operations.
#[derive(Debug, Error)]
pub enum EventsSyncError {
    /// ATT API key is not configured.
    #[error("ATT API key is not configured")]
    NoApiKey,

    /// HTTP transport / network failure (connection error, timeout, TLS error, response cap exceeded).
    #[error("HTTP transport error: {0}")]
    HttpTransport(String),

    /// Upstream HTTP service returned a non-200 status code.
    #[error("upstream HTTP status {status}")]
    UpstreamStatus { status: u16, body: String },

    /// JSON serialization or deserialization failed.
    #[error("JSON error: {0}")]
    InvalidJson(#[from] serde_json::Error),

    /// Invalid URL or header input.
    #[error("invalid URL or header: {0}")]
    InvalidUrl(String),

    /// Filesystem I/O failure.
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    /// Invalid client or service configuration.
    #[error("invalid configuration: {0}")]
    InvalidConfig(String),
}

/// Validation and persistence errors for BGA JSON file uploads.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum BgaUploadError {
    #[error("BGA JSON upload exceeds maximum size ({actual_bytes} > {max_bytes} bytes)")]
    TooLarge { max_bytes: usize, actual_bytes: usize },

    #[error("invalid BGA JSON payload")]
    InvalidJson,

    #[error("BGA JSON payload contains no tournaments")]
    NoTournaments,

    #[error("failed to create BGA JSON directory: {0}")]
    MkdirFailed(String),

    #[error("failed to write BGA JSON file: {0}")]
    WriteFailed(String),
}

impl BgaUploadError {
    /// Error code matching PHP `reSaveBgaTournamentsJsonFile` / `admin/settings.php`.
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::TooLarge { .. } => "too_large",
            Self::InvalidJson => "invalid_json",
            Self::NoTournaments => "no_tournaments",
            Self::MkdirFailed(_) => "mkdir_failed",
            Self::WriteFailed(_) => "write_failed",
        }
    }
}

/// Validation and persistence errors for adding a single BGA tournament via admin form.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum BgaAddError {
    #[error("invalid BGA tournament ID (digits only)")]
    InvalidId,

    #[error("tournament name is required")]
    MissingName,

    #[error("invalid start date (expected YYYY-MM-DD)")]
    InvalidDate,

    #[error("invalid start time (expected HH:MM)")]
    InvalidTime,

    #[error("URL is required")]
    MissingUrl,

    #[error("URL must start with http:// or https://")]
    InvalidUrl,

    #[error("tournament format is required")]
    MissingFormat,

    #[error("invalid tournament format")]
    InvalidFormat,

    #[error("deck format is required")]
    MissingDeck,

    #[error("invalid deck format")]
    InvalidDeck,

    #[error("game mode is required")]
    MissingGameMode,

    #[error("pace is required")]
    MissingPace,

    #[error("invalid pace (expected Turn-Based or Real-Time)")]
    InvalidPace,

    #[error("invalid allow_undo (expected true/false/1/0)")]
    InvalidAllowUndo,

    #[error("a tournament with this ID already exists")]
    DuplicateId,

    #[error("failed to create BGA JSON directory: {0}")]
    MkdirFailed(String),

    #[error("failed to write BGA JSON file: {0}")]
    WriteFailed(String),
}

impl BgaAddError {
    /// Error code matching PHP `reBuildBgaScrapeRowFromInput` / `reAddBgaTournamentFromAdmin`.
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::InvalidId => "invalid_id",
            Self::MissingName => "missing_name",
            Self::InvalidDate => "invalid_date",
            Self::InvalidTime => "invalid_time",
            Self::MissingUrl => "missing_url",
            Self::InvalidUrl => "invalid_url",
            Self::MissingFormat => "missing_format",
            Self::InvalidFormat => "invalid_format",
            Self::MissingDeck => "missing_deck",
            Self::InvalidDeck => "invalid_deck",
            Self::MissingGameMode => "missing_game_mode",
            Self::MissingPace => "missing_pace",
            Self::InvalidPace => "invalid_pace",
            Self::InvalidAllowUndo => "invalid_allow_undo",
            Self::DuplicateId => "duplicate_id",
            Self::MkdirFailed(_) => "mkdir_failed",
            Self::WriteFailed(_) => "write_failed",
        }
    }
}

/// Validation and CRUD errors for Frontier seasons.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum FrontierSeasonError {
    #[error("invalid Frontier season (check name, start_date <= end_date, and #RRGGBB color)")]
    Invalid,

    #[error("missing Frontier season ID")]
    MissingId,

    #[error("Frontier season not found")]
    NotFound,

    #[error("failed to serialize or save Frontier seasons")]
    SaveFailed,
}

impl FrontierSeasonError {
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Invalid => "invalid",
            Self::MissingId => "missing_id",
            Self::NotFound => "not_found",
            Self::SaveFailed => "save_failed",
        }
    }
}

/// Validation and CRUD errors for event brands.
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum EventBrandError {
    #[error("invalid event brand (name and at least one match rule required)")]
    Invalid,

    #[error("event brand not found")]
    NotFound,

    #[error("logo file is required when creating a new event brand")]
    EmptyFile,

    #[error("failed to serialize or save event brands")]
    SaveFailed,
}

impl EventBrandError {
    #[must_use]
    pub const fn code(&self) -> &'static str {
        match self {
            Self::Invalid => "invalid",
            Self::NotFound => "not_found",
            Self::EmptyFile => "empty_file",
            Self::SaveFailed => "save_failed",
        }
    }
}

/// Errors for `/api/events/events` (`api/data.php` contract).
#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum EventsDataError {
    /// Maps to HTTP 503 `{ "error": "API key not configured", "code": "NO_API_KEY" }`.
    #[error("API key not configured")]
    NoApiKey,

    /// Maps to HTTP 502 `{ "error": "Upstream API error" }`.
    #[error("Upstream API error")]
    UpstreamError,
}

impl EventsDataError {
    #[must_use]
    pub const fn status_code(&self) -> u16 {
        match self {
            Self::NoApiKey => 503,
            Self::UpstreamError => 502,
        }
    }

    #[must_use]
    pub fn to_json_body(&self) -> serde_json::Value {
        match self {
            Self::NoApiKey => serde_json::json!({
                "error": "API key not configured",
                "code": "NO_API_KEY",
            }),
            Self::UpstreamError => serde_json::json!({
                "error": "Upstream API error",
            }),
        }
    }
}
