pub mod admin;
pub mod features;
pub mod services;
pub mod site;

use std::sync::Arc;

use axum::Router;
use axum::http::StatusCode;
use serde_json::Value;

use crate::error::AppError;
use crate::state::HostState;

pub const API_JSON_MAX_BODY: usize = 1_048_576; // 1 MiB

/// Bounded JSON body decoder rejecting oversized bodies with `413` and malformed JSON with `400`.
/// Empty or whitespace-only bodies decode cleanly to `{}`.
pub fn decode_json_body(raw: &[u8], max_bytes: usize) -> Result<Value, AppError> {
    if max_bytes > 0 && raw.len() > max_bytes {
        return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "body_too_large"));
    }
    if raw.iter().all(|b| b.is_ascii_whitespace()) {
        return Ok(Value::Object(Default::default()));
    }
    serde_json::from_slice::<Value>(raw).map_err(|_| AppError::bad_request("invalid_json"))
}

/// Assemble all web-role API routers (`/api/v1/site/*`, `/api/v1/services/*`,
/// `/api/v1/admin/*`, `/api/{domain}/{endpoint}`, `/papi/{domain}/{endpoint}`).
pub fn router() -> Router<Arc<HostState>> {
    Router::new()
        .merge(site::router())
        .merge(services::router())
        .merge(admin::router())
        .merge(features::router())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn decode_json_body_allows_empty_and_rejects_malformed_or_oversized() {
        assert_eq!(decode_json_body(b"", 64).unwrap(), json!({}));
        assert_eq!(decode_json_body(b"  \n\t ", 64).unwrap(), json!({}));
        assert_eq!(decode_json_body(br#"{"a":1}"#, 64).unwrap(), json!({"a": 1}));

        let bad = decode_json_body(b"{not-json", 64).unwrap_err();
        assert_eq!(bad.status, StatusCode::BAD_REQUEST);
        assert_eq!(bad.message(), "invalid_json");

        let big = decode_json_body(b"12345", 4).unwrap_err();
        assert_eq!(big.status, StatusCode::PAYLOAD_TOO_LARGE);
    }
}
