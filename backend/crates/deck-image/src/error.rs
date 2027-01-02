use std::path::PathBuf;
use thiserror::Error;

/// Errors returned by the `deck-image` crate.
#[derive(Debug, Error)]
pub enum DeckImageError {
    #[error("failed to read asset file {path}: {source}")]
    AssetIo {
        path: PathBuf,
        #[source]
        source: std::io::Error,
    },

    #[error("failed to load font {name}: {reason}")]
    FontLoad { name: String, reason: String },

    #[error("failed to parse catalog JSON: {0}")]
    CatalogParse(#[from] serde_json::Error),

    #[error("failed to allocate {width}x{height} canvas")]
    CanvasAlloc { width: u32, height: u32 },

    #[error("failed to encode JPEG output: {0}")]
    JpegEncode(String),

    #[error("HTTP client initialization error: {0}")]
    HttpClient(String),

    #[error("cache I/O error: {0}")]
    CacheIo(#[from] std::io::Error),

    #[error("invalid cache parameters: {0}")]
    InvalidCacheKey(String),

    #[error("blocking render task panicked or was cancelled: {0}")]
    RenderTaskJoin(String),
}
