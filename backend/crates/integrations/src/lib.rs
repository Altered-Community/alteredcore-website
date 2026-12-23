//! External integration clients for AlteredCore:
//! - [`listmonk`]: Listmonk newsletter subscriber & bilingual draft campaign client
//! - [`github`]: GitHub App RS256 JWT minting, installation token exchange & feedback issue creator
//! - [`rss`]: SSRF-safe inbound RSS 2.0 / Atom aggregator and outbound RSS 2.0 + Media RSS builder
//! - [`translate`]: LibreTranslate async HTML/text translation client
//! - [`safe_url`]: Shared SSRF IP/hostname validation and fail-closed DNS pinning

pub mod error;
pub mod github;
pub mod listmonk;
pub mod rss;
pub mod safe_url;
pub mod translate;

pub use error::{GitHubError, IntegrationsError, ListmonkError, RssError, TranslateError};
pub use github::{
    DEFAULT_GITHUB_API_BASE_URL, DEFAULT_GITHUB_USER_AGENT, FeedbackServiceMeta,
    FeedbackSubmission, FeedbackType, FeedbackTypeMeta, GitHubAppConfig, GitHubFeedbackClient,
    InstallationToken, CreateIssueRequest, CreatedIssue, default_feedback_types,
    escape_markdown_inline, format_feedback_issue, mint_app_jwt, validate_feedback_input,
};
pub use listmonk::{
    ListAction, ListmonkClient, ListmonkConfig, ListmonkSubscriber, SaveNewsCampaignRequest,
    SavedCampaign, SubscribeOutcome, SubscribeRequest, SubscriberListEntry, SubscriberStatus,
    UpdateSubscriberRequest, escape_listmonk_subject, is_valid_email,
    normalize_public_subscribe_outcome,
};
pub use rss::{
    DEFAULT_RSS_MAX_BYTES, DEFAULT_RSS_TIMEOUT, DEFAULT_RSS_USER_AGENT, OutboundRssChannel,
    OutboundRssLang, OutboundRssNewsItem, RssFeedItem, RssFetcher, RssFetcherConfig,
    RssFieldMapping, build_outbound_rss_xml, compute_failed_backoff_minutes,
    escape_xml_text, is_valid_map_field, parse_feed_xml, rss_guid_hash, rss_is_public_ip,
    rss_resolve_safe_url, rss_sanitize_item_url,
};
pub use safe_url::{
    DnsResolver, ResolvedSafeUrl, SystemDnsResolver, is_disallowed_hostname, is_public_ip,
    resolve_public_host_ips, resolve_safe_url,
};
pub use translate::{
    DEFAULT_TRANSLATE_TIMEOUT, LibreTranslateClient, LibreTranslateConfig, MAX_TRANSLATE_BYTES,
    TranslateFormat, TranslateRequest,
};
