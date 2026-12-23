use std::fmt;

use axum::Json;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

#[derive(Debug)]
struct AppErrorInner {
    message: String,
    code: Option<String>,
    details: Option<Vec<String>>,
    custom_body: Option<Value>,
    headers: HeaderMap,
}

/// Standardized typed HTTP error response preserving exact JSON envelopes per route family:
/// - Site / legacy (`AppError::new`): `{ "error": "<msg>" }`
/// - Admin (`AppError::coded`): `{ "error": "<msg>", "code": "<code>" }`
/// - Admin validation (`AppError::validation`): `{ "error": "<summary>", "code": "validation_error", "details": [...] }`
/// - Custom (`AppError::with_body`): caller-supplied JSON object (e.g. CardRef / bespoke endpoints)
///
/// Payload fields are boxed so `Result<T, AppError>` stays small on the stack (16 bytes error).
#[derive(Debug)]
pub struct AppError {
    pub status: StatusCode,
    inner: Box<AppErrorInner>,
}

/// Backwards-compatible alias kept for handlers not yet migrated to `AppError`.
pub type ApiError = AppError;

impl AppError {
    pub fn new(status: StatusCode, error: impl Into<String>) -> Self {
        Self {
            status,
            inner: Box::new(AppErrorInner {
                message: error.into(),
                code: None,
                details: None,
                custom_body: None,
                headers: HeaderMap::new(),
            }),
        }
    }

    pub fn coded(status: StatusCode, error: impl Into<String>, code: impl Into<String>) -> Self {
        Self {
            status,
            inner: Box::new(AppErrorInner {
                message: error.into(),
                code: Some(code.into()),
                details: None,
                custom_body: None,
                headers: HeaderMap::new(),
            }),
        }
    }

    pub fn validation(details: Vec<String>) -> Self {
        let summary = details
            .first()
            .cloned()
            .unwrap_or_else(|| "Validation failed.".to_string());
        Self {
            status: StatusCode::BAD_REQUEST,
            inner: Box::new(AppErrorInner {
                message: summary,
                code: Some("validation_error".to_string()),
                details: Some(details),
                custom_body: None,
                headers: HeaderMap::new(),
            }),
        }
    }

    pub fn with_body(status: StatusCode, body: Value) -> Self {
        let message = body
            .get("error")
            .and_then(Value::as_str)
            .unwrap_or_else(|| status.canonical_reason().unwrap_or("error"))
            .to_string();
        let code = body.get("code").and_then(Value::as_str).map(str::to_string);
        Self {
            status,
            inner: Box::new(AppErrorInner {
                message,
                code,
                details: None,
                custom_body: Some(body),
                headers: HeaderMap::new(),
            }),
        }
    }

    pub fn message(&self) -> &str {
        &self.inner.message
    }

    pub fn code(&self) -> Option<&str> {
        self.inner.code.as_deref()
    }

    pub fn details(&self) -> Option<&[String]> {
        self.inner.details.as_deref()
    }

    pub fn headers(&self) -> &HeaderMap {
        &self.inner.headers
    }

    pub fn with_header(mut self, name: header::HeaderName, value: &str) -> Self {
        if let Ok(val) = HeaderValue::from_str(value) {
            self.inner.headers.insert(name, val);
        }
        self
    }

    pub fn unauthenticated(signal_header: bool) -> Self {
        let err = Self::new(StatusCode::UNAUTHORIZED, "unauthenticated");
        if signal_header {
            err.with_auth_expired()
        } else {
            err
        }
    }

    pub fn with_auth_expired(self) -> Self {
        self.with_header(
            header::HeaderName::from_static("x-ac-auth-state"),
            "unauthenticated",
        )
    }

    pub fn forbidden(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::FORBIDDEN, msg)
    }

    pub fn not_found(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::NOT_FOUND, msg)
    }

    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_REQUEST, msg)
    }

    pub fn conflict(msg: impl Into<String>, code: impl Into<String>) -> Self {
        Self::coded(StatusCode::CONFLICT, msg, code)
    }

    pub fn method_not_allowed(allow: &str) -> Self {
        Self::new(StatusCode::METHOD_NOT_ALLOWED, "method_not_allowed")
            .with_header(header::ALLOW, allow)
    }

    pub fn maintenance() -> Self {
        Self::new(StatusCode::SERVICE_UNAVAILABLE, "Site is under maintenance")
            .with_header(header::RETRY_AFTER, "3600")
    }

    pub fn service_unavailable(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::SERVICE_UNAVAILABLE, msg)
    }

    pub fn bad_gateway(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::BAD_GATEWAY, msg)
    }

    pub fn internal(msg: impl Into<String>) -> Self {
        Self::new(StatusCode::INTERNAL_SERVER_ERROR, msg)
    }

    pub fn admin_unauthenticated() -> Self {
        Self::coded(
            StatusCode::UNAUTHORIZED,
            "Authentication required.",
            "unauthenticated",
        )
    }

    pub fn admin_forbidden(msg: impl Into<String>, code: impl Into<String>) -> Self {
        Self::coded(StatusCode::FORBIDDEN, msg, code)
    }

    pub fn admin_not_found(msg: impl Into<String>) -> Self {
        Self::coded(StatusCode::NOT_FOUND, msg, "not_found")
    }

    pub fn admin_db_unavailable() -> Self {
        Self::coded(
            StatusCode::SERVICE_UNAVAILABLE,
            "Database unavailable.",
            "db_unavailable",
        )
    }

    /// Log the underlying SQLx error without ever leaking SQL text into the HTTP response.
    pub fn admin_db_error(err: sqlx::Error) -> Self {
        tracing::warn!(error = %err, "database query failed");
        Self::coded(StatusCode::INTERNAL_SERVER_ERROR, "Database error.", "db_error")
    }

    /// Materialize the JSON response body preserving route-family envelope shapes.
    pub fn body_json(&self) -> Value {
        if let Some(ref custom) = self.inner.custom_body {
            return custom.clone();
        }
        let mut obj = serde_json::Map::new();
        obj.insert("error".to_string(), json!(self.inner.message));
        if let Some(ref code) = self.inner.code {
            obj.insert("code".to_string(), json!(code));
        }
        if let Some(ref details) = self.inner.details {
            obj.insert("details".to_string(), json!(details));
        }
        Value::Object(obj)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        if let Some(ref code) = self.inner.code {
            write!(f, "{} ({code}): {}", self.status.as_u16(), self.inner.message)
        } else {
            write!(f, "{}: {}", self.status.as_u16(), self.inner.message)
        }
    }
}

impl std::error::Error for AppError {}

impl From<sqlx::Error> for AppError {
    fn from(err: sqlx::Error) -> Self {
        Self::admin_db_error(err)
    }
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let mut resp = (self.status, Json(self.body_json())).into_response();
        let headers = resp.headers_mut();
        headers.insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static("private, no-store"),
        );
        headers.insert(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        );
        for (k, v) in self.inner.headers {
            if let Some(name) = k {
                headers.insert(name, v);
            }
        }
        resp
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_route_family_envelopes() {
        let plain = AppError::bad_request("invalid_json");
        assert_eq!(plain.body_json(), json!({ "error": "invalid_json" }));

        let coded = AppError::coded(StatusCode::FORBIDDEN, "Forbidden.", "forbidden");
        assert_eq!(
            coded.body_json(),
            json!({ "error": "Forbidden.", "code": "forbidden" })
        );

        let val = AppError::validation(vec!["Bad field.".to_string()]);
        assert_eq!(val.status, StatusCode::BAD_REQUEST);
        assert_eq!(
            val.body_json(),
            json!({
                "error": "Bad field.",
                "code": "validation_error",
                "details": ["Bad field."],
            })
        );

        let custom = AppError::with_body(
            StatusCode::BAD_REQUEST,
            json!({ "ok": false, "error": "Invalid ref", "code": "FT03" }),
        );
        assert_eq!(
            custom.body_json(),
            json!({ "ok": false, "error": "Invalid ref", "code": "FT03" })
        );
    }

    #[test]
    fn sqlx_error_never_leaks_sql_details() {
        let err: AppError = sqlx::Error::Protocol("SELECT secret FROM users".into()).into();
        assert_eq!(err.status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(
            err.body_json(),
            json!({ "error": "Database error.", "code": "db_error" })
        );
        assert!(!err.to_string().contains("secret"));
    }
}
