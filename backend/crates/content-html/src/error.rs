use thiserror::Error;

/// Errors produced by `content-html` operations.
#[derive(Debug, Error)]
pub enum ContentHtmlError {
    /// Failed reading a configuration, shortcode catalog, or asset file from disk.
    #[error("I/O error: {0}")]
    Io(#[from] std::io::Error),

    /// Failed parsing JSON (e.g., `tinymce_shortcodes.json` or `fa-map.json`).
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),

    /// A shortcode definition failed validation.
    #[error("invalid shortcode definition: {0}")]
    InvalidShortcodeDefinition(String),

    /// A custom inline-style stripping rule regex failed to compile.
    #[error("invalid inline style strip rule for '{property}' ('{pattern}'): {message}")]
    InvalidStyleRule {
        property: String,
        pattern: String,
        message: String,
    },

    /// A date string could not be parsed for newsletter formatting.
    #[error("invalid date string: '{0}'")]
    InvalidDate(String),

    /// A required configuration URL (such as `site_url`) is empty or invalid.
    #[error("invalid URL: {0}")]
    InvalidUrl(String),
}
