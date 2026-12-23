//! Client of [SearchApi](https://github.com/Altered-Re-Union/SearchApi), the card search service
//! (`UNIQUES_API_URL`). Browsers call it directly; the server only needs it to describe cards it
//! already knows the reference of.

use std::collections::BTreeMap;
use std::time::Duration;

use futures_util::stream::{self, StreamExt, TryStreamExt};
use serde::Deserialize;

/// Largest page of `POST /api/v2/search`. A reference matches one card at most, so a request with
/// that many references is answered in one page.
const MAX_REFS_PER_REQUEST: usize = 200;
const MAX_CONCURRENT_REQUESTS: usize = 6;
const TIMEOUT: Duration = Duration::from_secs(15);
const DEFAULT_RETRY_BACKOFFS: &[Duration] = &[
    Duration::from_millis(100),
    Duration::from_millis(250),
];

/// Validate `UNIQUES_API_URL` at startup: must be an `http://` or `https://` URL with a host.
pub fn validate_base_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("UNIQUES_API_URL must not be empty".to_string());
    }
    let parsed = url::Url::parse(trimmed)
        .map_err(|e| format!("invalid UNIQUES_API_URL '{trimmed}': {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(format!(
            "UNIQUES_API_URL must use http or https scheme, got '{}'",
            parsed.scheme()
        ));
    }
    if parsed.host_str().is_none() {
        return Err(format!("UNIQUES_API_URL '{trimmed}' is missing a host"));
    }
    Ok(trimmed.to_string())
}

/// The fields of SearchApi's `CardV2` that the website reads.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchCard {
    pub reference: String,
    pub name: Localized,
    #[serde(default)]
    pub artist: String,
    pub set: SearchCardSet,
    #[serde(default)]
    pub card_sub_types: Vec<SearchCardLabel>,
    pub main_cost: Option<u8>,
    pub recall_cost: Option<u8>,
    pub forest_power: Option<u8>,
    pub mountain_power: Option<u8>,
    pub ocean_power: Option<u8>,
    pub faction: SearchCardFaction,
    #[serde(default)]
    pub main_effect: Localized,
    #[serde(default)]
    pub echo_effect: Localized,
    pub collector_number: Option<String>,
    pub card_type: Option<SearchCardLabel>,
    pub rarity: Option<SearchCardRarity>,
    pub is_banned: Option<bool>,
    pub is_errated: Option<bool>,
    pub is_suspended: Option<bool>,
    pub legal_formats: Option<Vec<String>>,
    #[serde(default)]
    pub has_community_images: bool,
    #[serde(default)]
    pub image_version: u32,
}

/// Text by locale (`en_US`, `fr_FR`…).
pub type Localized = BTreeMap<String, String>;

#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardSet {
    pub reference: String,
    pub name: String,
    pub code: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardFaction {
    pub code: String,
    pub name: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardRarity {
    pub reference: String,
    pub name: String,
}

/// A card type or subtype.
#[derive(Debug, Clone, Deserialize)]
pub struct SearchCardLabel {
    pub reference: String,
    #[serde(default)]
    pub name: Localized,
}

#[derive(Deserialize)]
struct SearchPage {
    cards: Vec<SearchCard>,
}

#[derive(Debug, Clone)]
pub struct SearchClient {
    http: reqwest::Client,
    search_url: String,
    retry_backoffs: Vec<Duration>,
}

impl SearchClient {
    pub fn new(http: reqwest::Client, base_url: &str) -> Self {
        Self::with_retry_backoffs(http, base_url, DEFAULT_RETRY_BACKOFFS)
    }

    pub fn with_retry_backoffs(
        http: reqwest::Client,
        base_url: &str,
        retry_backoffs: &[Duration],
    ) -> Self {
        Self {
            http,
            search_url: format!("{}/api/v2/search", base_url.trim().trim_end_matches('/')),
            retry_backoffs: retry_backoffs.to_vec(),
        }
    }

    /// The cards among `refs` that match `filters`, which are parameters of `/api/v2/search`.
    /// Unknown references are left out.
    pub async fn cards_by_refs(
        &self,
        refs: &[String],
        filters: &[(String, String)],
    ) -> reqwest::Result<Vec<SearchCard>> {
        if refs.is_empty() {
            return Ok(Vec::new());
        }
        let chunks: Vec<Vec<String>> = refs
            .chunks(MAX_REFS_PER_REQUEST)
            .map(|c| c.to_vec())
            .collect();
        let filters_owned = filters.to_vec();
        let pages: Vec<SearchPage> = stream::iter(chunks)
            .map(|chunk| {
                let filters_ref = filters_owned.clone();
                async move { self.send_chunk_with_retries(&chunk, &filters_ref).await }
            })
            .buffered(MAX_CONCURRENT_REQUESTS)
            .try_collect()
            .await?;
        Ok(pages.into_iter().flat_map(|page| page.cards).collect())
    }

    async fn send_chunk_with_retries(
        &self,
        refs: &[String],
        filters: &[(String, String)],
    ) -> reqwest::Result<SearchPage> {
        let mut attempt = 0usize;
        loop {
            match self.send_chunk_once(refs, filters).await {
                Ok(page) => return Ok(page),
                Err(err) if Self::is_retryable(&err) && attempt < self.retry_backoffs.len() => {
                    let delay = self.retry_backoffs[attempt];
                    attempt += 1;
                    tracing::warn!(
                        attempt,
                        delay_ms = delay.as_millis() as u64,
                        error = %err,
                        "transient SearchApi error; retrying"
                    );
                    tokio::time::sleep(delay).await;
                }
                Err(err) => return Err(err),
            }
        }
    }

    fn is_retryable(err: &reqwest::Error) -> bool {
        if let Some(status) = err.status() {
            return status.is_server_error();
        }
        err.is_connect() || err.is_timeout() || err.is_request()
    }

    async fn send_chunk_once(
        &self,
        refs: &[String],
        filters: &[(String, String)],
    ) -> reqwest::Result<SearchPage> {
        self.request(refs, filters)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await
    }

    fn request(&self, refs: &[String], filters: &[(String, String)]) -> reqwest::RequestBuilder {
        let limit = MAX_REFS_PER_REQUEST.to_string();
        let form: Vec<(&str, &str)> = std::iter::once(("limit", limit.as_str()))
            .chain(refs.iter().map(|r| ("ref[]", r.as_str())))
            .chain(filters.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .collect();
        self.http.post(&self.search_url).timeout(TIMEOUT).form(&form)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    use axum::Router;
    use axum::http::StatusCode;
    use axum::response::IntoResponse;
    use axum::routing::post;
    use serde_json::json;

    use super::*;

    #[test]
    fn validate_base_url_checks_scheme_and_host() {
        assert_eq!(
            validate_base_url(" https://search.altered.re/ ").unwrap(),
            "https://search.altered.re"
        );
        assert_eq!(
            validate_base_url("http://altered-uniques-api:8080/").unwrap(),
            "http://altered-uniques-api:8080"
        );
        assert!(validate_base_url("").is_err());
        assert!(validate_base_url("ftp://search.altered.re").is_err());
        assert!(validate_base_url("/relative/path").is_err());
        assert!(validate_base_url("not-a-url").is_err());
    }

    #[tokio::test]
    async fn retries_transient_5xx_and_does_not_retry_4xx() {
        let calls = Arc::new(AtomicUsize::new(0));
        let fail_status = Arc::new(std::sync::Mutex::new(StatusCode::BAD_GATEWAY));

        let router = Router::new()
            .route(
                "/api/v2/search",
                post({
                    let calls = Arc::clone(&calls);
                    let fail_status = Arc::clone(&fail_status);
                    move || {
                        let calls = Arc::clone(&calls);
                        let fail_status = Arc::clone(&fail_status);
                        async move {
                            let n = calls.fetch_add(1, Ordering::SeqCst);
                            let st = *fail_status.lock().unwrap();
                            if n == 0 {
                                return (st, "upstream error").into_response();
                            }
                            axum::Json(json!({
                                "cards": [{
                                    "reference": "ALT_CORE_B_AX_04_U_1",
                                    "name": { "en_US": "Unique" },
                                    "set": { "reference": "CORE", "name": "Core" },
                                    "faction": { "code": "AX", "name": "Axiom" }
                                }]
                            }))
                            .into_response()
                        }
                    }
                }),
            );
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let client = SearchClient::with_retry_backoffs(
            reqwest::Client::new(),
            &url,
            &[Duration::from_millis(5), Duration::from_millis(10)],
        );
        let cards = client
            .cards_by_refs(&["ALT_CORE_B_AX_04_U_1".into()], &[])
            .await
            .expect("should succeed on retry");
        assert_eq!(cards.len(), 1);
        assert_eq!(calls.load(Ordering::SeqCst), 2);

        // 400 Bad Request must NOT retry.
        calls.store(0, Ordering::SeqCst);
        *fail_status.lock().unwrap() = StatusCode::BAD_REQUEST;
        let err = client
            .cards_by_refs(&["ALT_CORE_B_AX_04_U_1".into()], &[])
            .await
            .unwrap_err();
        assert_eq!(err.status(), Some(StatusCode::BAD_REQUEST));
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }
}
