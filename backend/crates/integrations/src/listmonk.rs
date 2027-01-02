//! Listmonk newsletter API client (subscriber management & bilingual draft campaigns).
//!
//! Direct async Rust port of `includes/listmonk.php` + callers in
//! `api/v1/site/newsletter.php`, `api/v1/site/account.php`, and
//! `admin/news-newsletter.php`.

use std::collections::{BTreeMap, HashMap};
use std::fmt;
use std::sync::LazyLock;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use content_html::{BilingualNewsletter, NewsletterLang, RenderedNewsletter};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use regex::Regex;
use reqwest::redirect::Policy;
use reqwest::{Client, Method};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tracing::warn;

use crate::error::ListmonkError;

/// RFC 3986 unreserved characters (matching PHP `rawurlencode`).
const RAWURLENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

static LEGACY_CAMPAIGN_TAG_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^\[news #(\d+) (en|fr)\]").expect("valid regex"));
static SENT_NUMBER_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s).*Newsletter #(\d+)").expect("valid regex"));

/// Default HTTP connect timeout matching `includes/listmonk.php` (3s).
pub const DEFAULT_LISTMONK_CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
/// Default HTTP request timeout matching `includes/listmonk.php` (5s).
pub const DEFAULT_LISTMONK_TIMEOUT: Duration = Duration::from_secs(5);

/// Configuration for [`ListmonkClient`].
#[derive(Clone)]
pub struct ListmonkConfig {
    pub base_url: String,
    pub api_user: String,
    pub api_token: String,
    pub list_en: u64,
    pub list_fr: u64,
    pub template_id: Option<u64>,
    pub double_opt_in: bool,
    pub connect_timeout: Duration,
    pub timeout: Duration,
}

impl fmt::Debug for ListmonkConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ListmonkConfig")
            .field("base_url", &self.base_url)
            .field("api_user", &self.api_user)
            .field("api_token", &"[REDACTED]")
            .field("list_en", &self.list_en)
            .field("list_fr", &self.list_fr)
            .field("template_id", &self.template_id)
            .field("double_opt_in", &self.double_opt_in)
            .field("connect_timeout", &self.connect_timeout)
            .field("timeout", &self.timeout)
            .finish()
    }
}

impl ListmonkConfig {
    /// Whether the basic Listmonk credentials and URL are configured.
    #[must_use]
    pub fn is_enabled(&self) -> bool {
        !self.base_url.trim().is_empty()
            && !self.api_user.trim().is_empty()
            && !self.api_token.trim().is_empty()
    }

    /// Whether news draft campaigns can be saved (requires `template_id > 0`).
    #[must_use]
    pub fn can_save_campaigns(&self) -> bool {
        self.is_enabled() && self.template_id.is_some_and(|id| id > 0)
    }

    /// Numeric `[list_en, list_fr]` array matching `listmonkListIds()`.
    #[must_use]
    pub fn list_ids(&self) -> [u64; 2] {
        [self.list_en, self.list_fr]
    }

    /// Target list ID for a UI language (`"fr"` -> FR list, anything else -> EN list).
    #[must_use]
    pub fn list_id_for_lang(&self, lang: &str) -> u64 {
        if lang.eq_ignore_ascii_case("fr") {
            self.list_fr
        } else {
            self.list_en
        }
    }

    /// Public URL to Listmonk's campaigns admin page.
    #[must_use]
    pub fn admin_campaigns_url(&self) -> String {
        format!("{}/admin/campaigns", self.base_url.trim().trim_end_matches('/'))
    }
}

/// Subscriber status returned by Listmonk (`enabled` or `blocklisted`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SubscriberStatus {
    Enabled,
    Blocklisted,
    #[serde(untagged)]
    Other(String),
}

impl SubscriberStatus {
    #[must_use]
    pub fn is_blocklisted(&self) -> bool {
        matches!(self, Self::Blocklisted)
    }
}

/// One list membership entry inside a Listmonk subscriber record.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SubscriberListEntry {
    pub id: u64,
    #[serde(default)]
    pub subscription_status: String,
}

/// Result of looking up a subscriber by e-mail address.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListmonkSubscriber {
    pub id: u64,
    pub status: SubscriberStatus,
    /// `true` iff `confirmed` on either `list_en` or `list_fr`.
    pub subscribed: bool,
    /// `true` iff `unconfirmed` on one of the two lists and not already confirmed.
    pub pending: bool,
    #[serde(default)]
    pub lists: Vec<SubscriberListEntry>,
}

/// Outcome of [`ListmonkClient::subscribe`], matching PHP `listmonkSubscribe()`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SubscribeOutcome {
    Subscribed,
    Pending,
    Already,
    Blocklisted,
}

impl SubscribeOutcome {
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Subscribed => "subscribed",
            Self::Pending => "pending",
            Self::Already => "already",
            Self::Blocklisted => "blocklisted",
        }
    }
}

/// Parameters for [`ListmonkClient::subscribe`].
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SubscribeRequest {
    pub email: String,
    pub name: String,
    pub lang: String,
    #[serde(default)]
    pub attribs: BTreeMap<String, Value>,
    /// Override `config.double_opt_in` when `Some`.
    #[serde(default)]
    pub double_opt_in: Option<bool>,
}

/// Action for bulk list membership updates (`PUT /api/subscribers/lists`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ListAction {
    Add,
    Remove,
    Unsubscribe,
}

/// Payload for updating a subscriber's profile, lists, or attributes (`PUT /api/subscribers/{id}`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateSubscriberRequest {
    pub email: String,
    pub name: String,
    pub status: String,
    pub lists: Vec<u64>,
    #[serde(default)]
    pub attribs: BTreeMap<String, Value>,
    #[serde(default)]
    pub preconfirm_subscriptions: bool,
}

/// Parameters for saving/updating a bilingual news draft campaign in Listmonk.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveNewsCampaignRequest {
    pub news_id: u64,
    pub lang: String,
    pub title: String,
    pub list_id: u64,
    pub body: String,
}

/// Result of [`ListmonkClient::save_news_campaign`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedCampaign {
    pub id: u64,
    pub number: u64,
    pub updated: bool,
}

/// Async Listmonk HTTP API client using `reqwest` (`rustls-tls`, redirects disabled).
#[derive(Clone)]
pub struct ListmonkClient {
    config: ListmonkConfig,
    client: Client,
    auth_header: String,
}

impl fmt::Debug for ListmonkClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("ListmonkClient")
            .field("config", &self.config)
            .field("client", &self.client)
            .field("auth_header", &"[REDACTED]")
            .finish()
    }
}

impl ListmonkClient {
    /// Construct a new [`ListmonkClient`] with default `rustls-tls` HTTP settings.
    pub fn new(config: ListmonkConfig) -> Result<Self, ListmonkError> {
        let client = Client::builder()
            .connect_timeout(config.connect_timeout)
            .timeout(config.timeout)
            .redirect(Policy::none())
            .build()
            .map_err(ListmonkError::ClientInit)?;
        Ok(Self::with_client(config, client))
    }

    /// Construct a [`ListmonkClient`] using a pre-configured `reqwest::Client`.
    #[must_use]
    pub fn with_client(config: ListmonkConfig, client: Client) -> Self {
        let credentials = format!("{}:{}", config.api_user, config.api_token);
        let auth_header = format!("Basic {}", BASE64_STANDARD.encode(credentials));
        Self {
            config,
            client,
            auth_header,
        }
    }

    #[must_use]
    pub fn config(&self) -> &ListmonkConfig {
        &self.config
    }

    #[must_use]
    pub fn is_enabled(&self) -> bool {
        self.config.is_enabled()
    }

    #[must_use]
    pub fn can_save_campaigns(&self) -> bool {
        self.config.can_save_campaigns()
    }

    /// Look up one subscriber by e-mail address (`listmonkFindSubscriber`).
    ///
    /// Invalid e-mail addresses return `Ok(None)` without contacting Listmonk,
    /// matching PHP behavior.
    pub async fn find_subscriber(
        &self,
        email: &str,
    ) -> Result<Option<ListmonkSubscriber>, ListmonkError> {
        if !self.config.is_enabled() {
            return Err(ListmonkError::NotConfigured);
        }
        let normalized = email.trim().to_ascii_lowercase();
        if !is_valid_email(&normalized) {
            return Ok(None);
        }

        // `query` is an SQL expression: quote the validated e-mail as an SQL string literal.
        let literal = format!("'{}'", normalized.replace('\'', "''"));
        let sql_expr = format!("subscribers.email = {literal}");
        let encoded_query = utf8_percent_encode(&sql_expr, RAWURLENCODE_SET).to_string();
        let path = format!("/api/subscribers?per_page=1&query={encoded_query}");

        let body = self.request_json(Method::GET, &path, None).await?;
        let Some(sub_val) = body
            .get("data")
            .and_then(|d| d.get("results"))
            .and_then(Value::as_array)
            .and_then(|arr| arr.first())
        else {
            return Ok(None);
        };

        let id = sub_val.get("id").and_then(Value::as_u64).unwrap_or(0);
        let status_str = sub_val
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("enabled");
        let status = match status_str {
            "enabled" => SubscriberStatus::Enabled,
            "blocklisted" => SubscriberStatus::Blocklisted,
            other => SubscriberStatus::Other(other.to_string()),
        };

        let mut lists = Vec::new();
        let mut subscribed = false;
        let mut pending = false;
        let managed_lists = self.config.list_ids();

        if let Some(raw_lists) = sub_val.get("lists").and_then(Value::as_array) {
            for item in raw_lists {
                let list_id = item.get("id").and_then(Value::as_u64).unwrap_or(0);
                let sub_status = item
                    .get("subscription_status")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                if managed_lists.contains(&list_id) {
                    if sub_status == "confirmed" {
                        subscribed = true;
                    } else if sub_status == "unconfirmed" {
                        pending = true;
                    }
                }
                lists.push(SubscriberListEntry {
                    id: list_id,
                    subscription_status: sub_status,
                });
            }
        }

        Ok(Some(ListmonkSubscriber {
            id,
            status,
            subscribed,
            pending: pending && !subscribed,
            lists,
        }))
    }

    /// Subscribe an e-mail address to the language list (`listmonkSubscribe`).
    pub async fn subscribe(
        &self,
        req: &SubscribeRequest,
    ) -> Result<SubscribeOutcome, ListmonkError> {
        let use_double_opt_in = req.double_opt_in.unwrap_or(self.config.double_opt_in);
        let list_id = self.config.list_id_for_lang(&req.lang);
        let existing = self.find_subscriber(&req.email).await?;

        if let Some(ref sub) = existing {
            if sub.status.is_blocklisted() {
                return Ok(SubscribeOutcome::Blocklisted);
            }
            if sub.subscribed {
                return Ok(SubscribeOutcome::Already);
            }
            self.update_subscriber_lists(
                &[sub.id],
                ListAction::Add,
                &[list_id],
                Some(if use_double_opt_in {
                    "unconfirmed"
                } else {
                    "confirmed"
                }),
            )
            .await?;
        } else {
            let payload = json!({
                "email": req.email.trim().to_ascii_lowercase(),
                "name": req.name,
                "status": "enabled",
                "lists": [list_id],
                "attribs": req.attribs,
                "preconfirm_subscriptions": !use_double_opt_in,
            });
            self.request_json(Method::POST, "/api/subscribers", Some(&payload))
                .await?;
        }

        Ok(if use_double_opt_in {
            SubscribeOutcome::Pending
        } else {
            SubscribeOutcome::Subscribed
        })
    }

    /// Unsubscribe `email` from both configured language lists (`listmonkUnsubscribe`).
    ///
    /// Returns `Ok(true)` when unsubscribed or when no subscriber existed.
    pub async fn unsubscribe(&self, email: &str) -> Result<bool, ListmonkError> {
        let Some(sub) = self.find_subscriber(email).await? else {
            return Ok(true);
        };
        self.update_subscriber_lists(
            &[sub.id],
            ListAction::Unsubscribe,
            &self.config.list_ids(),
            None,
        )
        .await?;
        Ok(true)
    }

    /// Update list memberships for one or more subscriber IDs (`PUT /api/subscribers/lists`).
    pub async fn update_subscriber_lists(
        &self,
        subscriber_ids: &[u64],
        action: ListAction,
        target_list_ids: &[u64],
        status: Option<&str>,
    ) -> Result<(), ListmonkError> {
        let mut payload = serde_json::Map::new();
        payload.insert("ids".to_string(), json!(subscriber_ids));
        payload.insert("action".to_string(), json!(action));
        payload.insert("target_list_ids".to_string(), json!(target_list_ids));
        if let Some(st) = status {
            payload.insert("status".to_string(), json!(st));
        }
        self.request_json(
            Method::PUT,
            "/api/subscribers/lists",
            Some(&Value::Object(payload)),
        )
        .await?;
        Ok(())
    }

    /// Update a subscriber's attributes, name, status, and lists (`PUT /api/subscribers/{id}`).
    pub async fn update_subscriber(
        &self,
        subscriber_id: u64,
        req: &UpdateSubscriberRequest,
    ) -> Result<(), ListmonkError> {
        let path = format!("/api/subscribers/{subscriber_id}");
        let payload = serde_json::to_value(req).map_err(ListmonkError::InvalidJson)?;
        self.request_json(Method::PUT, &path, Some(&payload))
            .await?;
        Ok(())
    }

    /// Create or update a draft campaign for a news article (`listmonkSaveNewsCampaign`).
    ///
    /// Never sends campaigns; leaves running/paused/finished campaigns untouched.
    pub async fn save_news_campaign(
        &self,
        req: &SaveNewsCampaignRequest,
    ) -> Result<SavedCampaign, ListmonkError> {
        if !self.config.is_enabled() {
            return Err(ListmonkError::NotConfigured);
        }
        let template_id = self
            .config
            .template_id
            .filter(|&id| id > 0)
            .ok_or(ListmonkError::TemplateNotConfigured)?;

        let res = self
            .request_json(Method::GET, "/api/campaigns?no_body=true&per_page=all", None)
            .await?;

        let tag = format!("news-{}", req.news_id);
        let mut existing: Option<(u64, String, String)> = None;
        let mut sent_news: HashMap<String, u64> = HashMap::new();

        if let Some(results) = res
            .get("data")
            .and_then(|d| d.get("results"))
            .and_then(Value::as_array)
        {
            for campaign in results {
                let id = campaign.get("id").and_then(Value::as_u64).unwrap_or(0);
                let name = campaign
                    .get("name")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();
                let status = campaign
                    .get("status")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string();

                let mut tags: Vec<String> = campaign
                    .get("tags")
                    .and_then(Value::as_array)
                    .map(|arr| {
                        arr.iter()
                            .filter_map(Value::as_str)
                            .map(ToOwned::to_owned)
                            .collect()
                    })
                    .unwrap_or_default();

                // Legacy drafts saved before tags were used: "[news #<id> <lang>] title".
                if tags.is_empty()
                    && let Some(caps) = LEGACY_CAMPAIGN_TAG_RE.captures(&name)
                {
                    tags.push(format!("news-{}", &caps[1]));
                    tags.push(caps[2].to_string());
                }

                if tags.iter().any(|t| t == &tag) && tags.iter().any(|t| t == &req.lang) {
                    existing = Some((id, name.clone(), status.clone()));
                }

                if matches!(status.as_str(), "running" | "paused" | "finished") {
                    for t in &tags {
                        if t.starts_with("news-") {
                            let num = SENT_NUMBER_RE
                                .captures(&name)
                                .and_then(|c| c.get(1))
                                .and_then(|m| m.as_str().parse::<u64>().ok())
                                .unwrap_or(0);
                            sent_news.insert(t.clone(), num);
                        }
                    }
                }
            }
        }

        if let Some((_, ref name, ref status)) = existing
            && !matches!(status.as_str(), "draft" | "scheduled")
        {
            return Err(ListmonkError::CampaignAlreadySent {
                name: name.clone(),
                status: status.clone(),
            });
        }

        let number = match sent_news.get(&tag).copied().filter(|&n| n > 0) {
            Some(existing_num) => existing_num,
            None => {
                let other_sent = sent_news.keys().filter(|k| k.as_str() != tag).count() as u64;
                other_sent + 1
            }
        };

        let safe_subject = escape_listmonk_subject(&req.title);
        let payload = json!({
            "name": format!("{} – Newsletter #{number}", req.title),
            "subject": safe_subject,
            "lists": [req.list_id],
            "type": "regular",
            "content_type": "html",
            "body": req.body,
            "messenger": "email",
            "template_id": template_id,
            "tags": [tag, req.lang],
        });

        let (saved, existing_id, updated) = if let Some((eid, _, _)) = existing {
            let path = format!("/api/campaigns/{eid}");
            let resp = self
                .request_json(Method::PUT, &path, Some(&payload))
                .await?;
            (resp, eid, true)
        } else {
            let resp = self
                .request_json(Method::POST, "/api/campaigns", Some(&payload))
                .await?;
            (resp, 0, false)
        };

        let saved_id = saved
            .get("data")
            .and_then(|d| d.get("id"))
            .and_then(Value::as_u64)
            .unwrap_or(existing_id);

        Ok(SavedCampaign {
            id: saved_id,
            number,
            updated,
        })
    }

    /// Convenience wrapper saving a [`content_html::RenderedNewsletter`] directly as a draft campaign.
    pub async fn save_rendered_newsletter(
        &self,
        news_id: u64,
        rendered: &RenderedNewsletter,
    ) -> Result<SavedCampaign, ListmonkError> {
        let lang = rendered.lang.as_str();
        let list_id = self.config.list_id_for_lang(lang);
        self.save_news_campaign(&SaveNewsCampaignRequest {
            news_id,
            lang: lang.to_string(),
            title: rendered.subject.clone(),
            list_id,
            body: rendered.html.clone(),
        })
        .await
    }

    /// Save selected languages from a [`content_html::BilingualNewsletter`] as Listmonk draft campaigns.
    pub async fn save_bilingual_newsletter(
        &self,
        news_id: u64,
        bilingual: &BilingualNewsletter,
        langs: &[NewsletterLang],
    ) -> Vec<(NewsletterLang, Result<SavedCampaign, ListmonkError>)> {
        let mut out = Vec::with_capacity(langs.len());
        for &lang in langs {
            let rendered = match lang {
                NewsletterLang::Fr => &bilingual.fr,
                NewsletterLang::En => &bilingual.en,
            };
            let res = self.save_rendered_newsletter(news_id, rendered).await;
            out.push((lang, res));
        }
        out
    }

    async fn request_json(
        &self,
        method: Method,
        path: &str,
        payload: Option<&Value>,
    ) -> Result<Value, ListmonkError> {
        if !self.config.is_enabled() {
            return Err(ListmonkError::NotConfigured);
        }
        let base = self.config.base_url.trim().trim_end_matches('/');
        let url = format!("{base}{path}");
        let log_path = path.split('?').next().unwrap_or(path);
        let method_name: &'static str = match method {
            Method::GET => "GET",
            Method::POST => "POST",
            Method::PUT => "PUT",
            Method::DELETE => "DELETE",
            _ => "HTTP",
        };

        let mut req = self
            .client
            .request(method, &url)
            .header(reqwest::header::ACCEPT, "application/json")
            .header(reqwest::header::CONTENT_TYPE, "application/json")
            .header(reqwest::header::AUTHORIZATION, &self.auth_header);

        if let Some(body) = payload {
            req = req.json(body);
        }

        let resp = req.send().await.map_err(|source| {
            warn!(method = method_name, path = log_path, error = %source, "listmonk request failed");
            ListmonkError::Transport {
                method: method_name,
                path: log_path.to_string(),
                source,
            }
        })?;

        let status = resp.status().as_u16();
        let text = resp.text().await.map_err(|source| ListmonkError::Transport {
            method: method_name,
            path: log_path.to_string(),
            source,
        })?;

        if !(200..300).contains(&status) {
            let snippet: String = text.chars().take(300).collect();
            warn!(
                method = method_name,
                path = log_path,
                status,
                body = %snippet,
                "listmonk API returned non-2xx"
            );
            return Err(ListmonkError::ApiStatus {
                method: method_name,
                path: log_path.to_string(),
                status,
                body_snippet: snippet,
            });
        }

        if text.trim().is_empty() {
            return Ok(json!({}));
        }
        serde_json::from_str(&text).map_err(ListmonkError::InvalidJson)
    }
}

/// Escape Go-template `{{` in a Listmonk campaign subject (RAA-006 parity).
#[must_use]
pub fn escape_listmonk_subject(title: &str) -> String {
    title.replace("{{", "{{ \"{{\" }}")
}

/// Normalize anonymous subscription outcomes in double opt-in mode to prevent email enumeration (WPC-009).
#[must_use]
pub fn normalize_public_subscribe_outcome(
    outcome: SubscribeOutcome,
    double_opt_in: bool,
    is_own_account: bool,
) -> SubscribeOutcome {
    if double_opt_in && !is_own_account {
        SubscribeOutcome::Pending
    } else {
        outcome
    }
}

/// Strict email validator matching PHP `listmonkFindSubscriber` / `FILTER_VALIDATE_EMAIL` constraints.
#[must_use]
pub fn is_valid_email(raw: &str) -> bool {
    let email = raw.trim();
    if email.is_empty()
        || email.len() > 254
        || email.contains('\\')
        || email.contains('\0')
        || email
            .bytes()
            .any(|b| b <= 0x20 || b == 0x7f || !b.is_ascii())
    {
        return false;
    }

    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    if local.is_empty()
        || local.len() > 64
        || domain.is_empty()
        || domain.len() > 253
        || domain.contains('@')
        || !domain.contains('.')
        || local.starts_with('.')
        || local.ends_with('.')
        || local.contains("..")
    {
        return false;
    }

    let local_ok = local.bytes().all(|b| {
        b.is_ascii_alphanumeric()
            || matches!(
                b,
                b'!' | b'#'
                    | b'$'
                    | b'%'
                    | b'&'
                    | b'\''
                    | b'*'
                    | b'+'
                    | b'-'
                    | b'/'
                    | b'='
                    | b'?'
                    | b'^'
                    | b'_'
                    | b'`'
                    | b'{'
                    | b'|'
                    | b'}'
                    | b'~'
                    | b'.'
            )
    });
    if !local_ok {
        return false;
    }

    let labels: Vec<&str> = domain.split('.').collect();
    if labels.len() < 2 {
        return false;
    }
    for label in &labels {
        if label.is_empty()
            || label.len() > 63
            || label.starts_with('-')
            || label.ends_with('-')
            || !label
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return false;
        }
    }
    // TLD must not be all-numeric.
    !labels
        .last()
        .is_some_and(|tld| tld.bytes().all(|b| b.is_ascii_digit()))
}

#[cfg(test)]
mod debug_tests {
    use super::*;

    #[test]
    fn debug_redacts_api_token_and_auth_header() {
        let token = "SUPER_SECRET_LISTMONK_TOKEN";
        let cfg = ListmonkConfig {
            base_url: "https://mail.example.com".to_string(),
            api_user: "api-bot".to_string(),
            api_token: token.to_string(),
            list_en: 1,
            list_fr: 2,
            template_id: Some(3),
            double_opt_in: false,
            connect_timeout: DEFAULT_LISTMONK_CONNECT_TIMEOUT,
            timeout: DEFAULT_LISTMONK_TIMEOUT,
        };
        let cfg_dbg = format!("{cfg:?}");
        assert!(cfg_dbg.contains("[REDACTED]"));
        assert!(!cfg_dbg.contains(token));

        let expected_auth = BASE64_STANDARD.encode(format!("api-bot:{token}"));
        let client = ListmonkClient::new(cfg).expect("build client");
        let client_dbg = format!("{client:?}");
        assert!(client_dbg.contains("[REDACTED]"));
        assert!(!client_dbg.contains(token));
        assert!(!client_dbg.contains(&expected_auth));
    }
}
