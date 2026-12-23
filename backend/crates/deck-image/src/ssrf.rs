use safe_http::{SafeHttpPolicy, validate_url_syntax};
use url::Url;

pub use safe_http::{is_disallowed_hostname, is_public_ip};

/// Build a [`SafeHttpPolicy`] matching `HttpImageLoader`'s SSRF configuration.
pub(crate) fn policy_for(allowed_hosts: &[String], enforce_ssrf: bool) -> SafeHttpPolicy {
    SafeHttpPolicy {
        allowed_schemes: vec!["http".to_string(), "https".to_string()],
        allowed_ports: if enforce_ssrf {
            vec![80, 443]
        } else {
            Vec::new()
        },
        forbid_query_or_fragment: false,
        allow_private_hosts: !enforce_ssrf,
        allowed_hosts: allowed_hosts.to_vec(),
    }
}

/// Validates that a URL uses `http`/`https` and passes SSRF host/port/IP checks
/// (unless explicitly allowed via `allowed_hosts`).
pub fn validate_fetch_url(
    raw_url: &str,
    allowed_hosts: &[String],
    enforce_ssrf: bool,
) -> Option<Url> {
    let policy = policy_for(allowed_hosts, enforce_ssrf);
    validate_url_syntax(raw_url, &policy)
        .ok()
        .map(|(url, _, _, _)| url)
}
