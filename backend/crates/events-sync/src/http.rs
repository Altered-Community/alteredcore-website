use std::future::Future;
use std::pin::Pin;
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue};

use crate::error::EventsSyncError;

/// Default maximum upstream response size (16 MiB, matching PHP `AcHttpRequest::DEFAULT_MAX_RESPONSE_BYTES`).
pub const DEFAULT_MAX_RESPONSE_BYTES: usize = 16 * 1024 * 1024;

/// Default User-Agent when no custom `User-Agent` header is supplied.
pub const DEFAULT_USER_AGENT: &str = "alteredcore.org/1.0";

/// Boxed `Send` future alias used by the object-safe [`HttpTransport`] trait.
pub type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

/// HTTP methods used by ATT and Nominatim clients.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HttpMethod {
    Get,
    Post,
}

/// Outbound HTTP request description.
#[derive(Debug, Clone)]
pub struct HttpRequest {
    pub method: HttpMethod,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
    pub timeout: Duration,
}

/// HTTP response returned by an [`HttpTransport`].
#[derive(Debug, Clone)]
pub struct HttpResponse {
    pub status: u16,
    pub body: String,
    pub content_type: Option<String>,
}

impl HttpResponse {
    /// Parse the response body as JSON, returning `None` if empty or invalid JSON.
    #[must_use]
    pub fn json<T: serde::de::DeserializeOwned>(&self) -> Option<T> {
        if self.body.is_empty() {
            return None;
        }
        serde_json::from_str(&self.body).ok()
    }
}

/// Pluggable async HTTP transport for ATT and Nominatim clients.
///
/// Production code uses [`ReqwestTransport`] (`reqwest` with `rustls-tls`);
/// unit tests can inject a deterministic in-memory mock transport with zero live network calls.
pub trait HttpTransport: Send + Sync {
    fn send<'a>(&'a self, req: HttpRequest)
    -> BoxFuture<'a, Result<HttpResponse, EventsSyncError>>;
}

/// `reqwest`-backed HTTP transport using `rustls-tls` and bounded response reads.
#[derive(Debug, Clone)]
pub struct ReqwestTransport {
    client: reqwest::Client,
    max_response_bytes: usize,
}

impl ReqwestTransport {
    /// Build a new `ReqwestTransport` with the given connect timeout and 16 MiB response cap.
    pub fn new(connect_timeout: Duration) -> Result<Self, EventsSyncError> {
        Self::with_max_response_bytes(connect_timeout, DEFAULT_MAX_RESPONSE_BYTES)
    }

    /// Build a new `ReqwestTransport` with explicit connect timeout and response size cap.
    pub fn with_max_response_bytes(
        connect_timeout: Duration,
        max_response_bytes: usize,
    ) -> Result<Self, EventsSyncError> {
        let client = reqwest::Client::builder()
            .connect_timeout(connect_timeout)
            .redirect(reqwest::redirect::Policy::none())
            .user_agent(DEFAULT_USER_AGENT)
            .build()
            .map_err(|e| EventsSyncError::InvalidConfig(e.to_string()))?;

        Ok(Self {
            client,
            max_response_bytes,
        })
    }

    /// Wrap an already-configured [`reqwest::Client`].
    #[must_use]
    pub fn from_client(client: reqwest::Client, max_response_bytes: usize) -> Self {
        Self {
            client,
            max_response_bytes,
        }
    }
}

impl HttpTransport for ReqwestTransport {
    fn send<'a>(
        &'a self,
        req: HttpRequest,
    ) -> BoxFuture<'a, Result<HttpResponse, EventsSyncError>> {
        Box::pin(async move {
            let mut header_map = HeaderMap::new();
            for (name, value) in &req.headers {
                if name.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
                    || value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
                {
                    return Err(EventsSyncError::InvalidUrl(
                        "HTTP header contains forbidden CR/LF/NUL byte".to_string(),
                    ));
                }
                let hname = HeaderName::from_bytes(name.as_bytes()).map_err(|e| {
                    EventsSyncError::InvalidUrl(format!("invalid header name '{name}': {e}"))
                })?;
                let hval = HeaderValue::from_str(value).map_err(|e| {
                    EventsSyncError::InvalidUrl(format!("invalid header value for '{name}': {e}"))
                })?;
                header_map.insert(hname, hval);
            }

            let method = match req.method {
                HttpMethod::Get => reqwest::Method::GET,
                HttpMethod::Post => reqwest::Method::POST,
            };

            let mut builder = self
                .client
                .request(method, &req.url)
                .headers(header_map)
                .timeout(req.timeout);

            if let Some(body) = req.body {
                builder = builder.body(body);
            }

            let mut resp = builder
                .send()
                .await
                .map_err(|e| EventsSyncError::HttpTransport(e.to_string()))?;

            let status = resp.status().as_u16();
            let content_type = resp
                .headers()
                .get(reqwest::header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .map(ToOwned::to_owned);

            let mut buf = Vec::new();
            while let Some(chunk) = resp
                .chunk()
                .await
                .map_err(|e| EventsSyncError::HttpTransport(e.to_string()))?
            {
                if self.max_response_bytes > 0
                    && buf.len().saturating_add(chunk.len()) > self.max_response_bytes
                {
                    return Err(EventsSyncError::HttpTransport(
                        "response_too_large".to_string(),
                    ));
                }
                buf.extend_from_slice(&chunk);
            }

            let body = String::from_utf8_lossy(&buf).into_owned();
            Ok(HttpResponse {
                status,
                body,
                content_type,
            })
        })
    }
}
