//! Shared SSRF validation, fail-closed async DNS resolution, reusable DNS-pinning
//! `reqwest` client construction, and streaming byte-capped HTTP body reading.
//!
//! Combines the strictest superset of all AlteredCore SSRF guards:
//! - IPv4 blocked ranges: `0/8`, `10/8`, `100.64/10` (CGNAT), `127/8`, `169.254/16`,
//!   `172.16/12`, `192.0.0/24`, `192.0.2/24`, `192.168/16`, `198.18/15`, `198.51.100/24`,
//!   `203.0.113/24`, `>= 224.0.0.0`.
//! - IPv6: only global unicast `2000::/3` (excluding `2001:db8::/32` and `2001:2::/48`)
//!   plus embedded IPv4 validation for `::ffff:0:0/96`, legacy `::a.b.c.d`, and NAT64
//!   `64:ff9b::/96`. Blocks `::`, `::1`, `100::/64`, `fc00::/7`, `fe80::/10`, `fec0::/10`,
//!   and `ff00::/8`.

use std::collections::HashSet;
use std::error::Error as StdError;
use std::future::Future;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::redirect::Policy;
use thiserror::Error;
use url::Url;

/// Errors returned by SSRF checks, DNS-pinned client builders, and capped body readers.
#[derive(Debug, Error)]
pub enum SafeHttpError {
    #[error("SSRF guard blocked URL {url:?}: {reason}")]
    Blocked { url: String, reason: String },

    #[error("DNS resolution failed for {host:?}: {reason}")]
    DnsFailure { host: String, reason: String },

    #[error("HTTP client initialization failed: {0}")]
    ClientInit(#[source] reqwest::Error),

    #[error("HTTP transport error: {0}")]
    Transport(#[source] reqwest::Error),

    #[error("response body exceeded maximum allowed size of {max_bytes} bytes")]
    ResponseTooLarge { max_bytes: usize },
}

/// Boxed `Send` future returned by [`DnsResolver::resolve`].
pub type BoxDnsFuture<'a> =
    Pin<Box<dyn Future<Output = std::result::Result<Vec<IpAddr>, String>> + Send + 'a>>;

/// Async DNS resolver abstraction enabling deterministic SSRF and DNS-rebinding tests.
pub trait DnsResolver: Send + Sync {
    fn resolve<'a>(&'a self, host: &'a str, port: u16) -> BoxDnsFuture<'a>;
}

/// Default DNS resolver backed by `tokio::net::lookup_host`.
#[derive(Debug, Default, Clone, Copy)]
pub struct SystemDnsResolver;

impl DnsResolver for SystemDnsResolver {
    fn resolve<'a>(&'a self, host: &'a str, port: u16) -> BoxDnsFuture<'a> {
        Box::pin(async move {
            let addrs = tokio::net::lookup_host((host, port))
                .await
                .map_err(|err| err.to_string())?;
            let mut seen = HashSet::new();
            let mut ips = Vec::new();
            for addr in addrs {
                let ip = addr.ip();
                if seen.insert(ip) {
                    ips.push(ip);
                }
            }
            Ok(ips)
        })
    }
}

/// Static DNS resolver returning fixed IP addresses for a single host (or any host).
/// Useful for pinning pre-validated URLs and for deterministic unit tests.
#[derive(Debug, Clone)]
pub struct StaticDnsResolver {
    ips: Vec<IpAddr>,
}

impl StaticDnsResolver {
    #[must_use]
    pub fn new(ips: Vec<IpAddr>) -> Self {
        Self { ips }
    }
}

impl DnsResolver for StaticDnsResolver {
    fn resolve<'a>(&'a self, _host: &'a str, _port: u16) -> BoxDnsFuture<'a> {
        let ips = self.ips.clone();
        Box::pin(async move { Ok(ips) })
    }
}

/// SSRF validation policy shared across outbound HTTP callers.
#[derive(Debug, Clone)]
pub struct SafeHttpPolicy {
    pub allowed_schemes: Vec<String>,
    /// Allowed TCP ports; empty allows any port. Allowlisted hosts bypass port restrictions.
    pub allowed_ports: Vec<u16>,
    pub forbid_query_or_fragment: bool,
    /// Strictly `false` by default. Set `true` only for tests or explicitly non-SSRF callers.
    pub allow_private_hosts: bool,
    /// Normalized or raw hostnames/IPs explicitly permitted even when `allow_private_hosts` is `false`.
    pub allowed_hosts: Vec<String>,
}

impl Default for SafeHttpPolicy {
    fn default() -> Self {
        Self {
            allowed_schemes: vec!["http".to_string(), "https".to_string()],
            allowed_ports: vec![80, 443],
            forbid_query_or_fragment: false,
            allow_private_hosts: false,
            allowed_hosts: Vec::new(),
        }
    }
}

impl SafeHttpPolicy {
    /// Strict default policy allowing `http`/`https` on ports `80`/`443` and public IPs only.
    #[must_use]
    pub fn strict() -> Self {
        Self::default()
    }

    /// Permissive policy strictly for local loopback mock HTTP servers in tests.
    #[must_use]
    pub fn allow_loopback_for_tests() -> Self {
        Self {
            allowed_schemes: vec!["http".to_string(), "https".to_string()],
            allowed_ports: Vec::new(),
            forbid_query_or_fragment: false,
            allow_private_hosts: true,
            allowed_hosts: Vec::new(),
        }
    }

    /// True when `normalized_host` matches an entry in `allowed_hosts` (case-insensitive).
    #[must_use]
    pub fn is_host_allowlisted(&self, normalized_host: &str) -> bool {
        self.allowed_hosts
            .iter()
            .any(|h| normalize_host(h) == normalized_host)
    }
}

/// Validated URL together with fail-closed resolved IP addresses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SafeResolvedUrl {
    pub url: Url,
    pub raw_url: String,
    pub host: String,
    pub port: u16,
    pub ips: Vec<IpAddr>,
}

impl SafeResolvedUrl {
    /// Socket addresses ordered IPv4-first for predictable connect behavior.
    #[must_use]
    pub fn socket_addrs(&self) -> Vec<SocketAddr> {
        order_socket_addrs(&self.ips, self.port)
    }
}

/// Configuration for building a reusable DNS-pinning `reqwest::Client`.
#[derive(Debug, Clone)]
pub struct SafeClientConfig {
    pub timeout: Duration,
    pub connect_timeout: Duration,
    pub user_agent: Option<String>,
    pub extra_ca_cert_pem: Option<Vec<u8>>,
    pub policy: SafeHttpPolicy,
}

impl Default for SafeClientConfig {
    fn default() -> Self {
        Self {
            timeout: Duration::from_secs(10),
            connect_timeout: Duration::from_secs(5),
            user_agent: None,
            extra_ca_cert_pem: None,
            policy: SafeHttpPolicy::default(),
        }
    }
}

/// Reusable `reqwest::dns::Resolve` adapter that enforces [`SafeHttpPolicy`] and
/// fail-closed IP validation on every outbound DNS lookup without rebuilding `reqwest::Client`.
///
/// NOTE: `reqwest`/`hyper` bypasses `Resolve::resolve` for literal IP hosts (e.g.
/// `http://127.0.0.1/`), so callers MUST also validate each target URL with
/// [`validate_url_syntax`] or [`resolve_safe_url`] before sending.
#[derive(Clone)]
pub struct SafeDnsResolver {
    policy: SafeHttpPolicy,
    resolver: Arc<dyn DnsResolver>,
}

impl SafeDnsResolver {
    #[must_use]
    pub fn new(policy: SafeHttpPolicy, resolver: Arc<dyn DnsResolver>) -> Self {
        Self { policy, resolver }
    }

    #[must_use]
    pub fn system(policy: SafeHttpPolicy) -> Self {
        Self::new(policy, Arc::new(SystemDnsResolver))
    }
}

impl Resolve for SafeDnsResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let host = normalize_host(name.as_str());
        let policy = self.policy.clone();
        let resolver = Arc::clone(&self.resolver);

        Box::pin(async move {
            let ips = resolve_host_ips_for_policy(&host, 0, &policy, resolver.as_ref())
                .await
                .map_err(|err| -> Box<dyn StdError + Send + Sync> { Box::new(err) })?;
            let addrs = order_socket_addrs(&ips, 0);
            let iter: Addrs = Box::new(addrs.into_iter());
            Ok(iter)
        })
    }
}

/// Normalize a hostname or bracketed IP literal (`lowercase`, strip `[...]`, trim trailing `.`).
#[must_use]
pub fn normalize_host(raw: &str) -> String {
    raw.trim()
        .trim_start_matches('[')
        .trim_end_matches(']')
        .trim_end_matches('.')
        .to_ascii_lowercase()
}

/// True only when `ip` is a globally routable public IPv4 or IPv6 address.
#[must_use]
pub fn is_public_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_public_ipv4(v4),
        IpAddr::V6(v6) => is_public_ipv6(v6),
    }
}

/// Parse an IP string (stripping optional `[...]` brackets) and check [`is_public_ip`].
#[must_use]
pub fn is_public_ip_str(raw: &str) -> bool {
    let trimmed = raw.trim().trim_start_matches('[').trim_end_matches(']');
    trimmed.parse::<IpAddr>().is_ok_and(is_public_ip)
}

fn is_public_ipv4(v4: Ipv4Addr) -> bool {
    let [b0, b1, b2, _b3] = v4.octets();
    // 0.0.0.0/8 (this network), 10.0.0.0/8 (RFC 1918), 127.0.0.0/8 (loopback)
    if b0 == 0 || b0 == 10 || b0 == 127 {
        return false;
    }
    // RFC 6598 Carrier-Grade NAT 100.64.0.0/10
    if b0 == 100 && (64..=127).contains(&b1) {
        return false;
    }
    // Link-local / cloud metadata 169.254.0.0/16
    if b0 == 169 && b1 == 254 {
        return false;
    }
    // RFC 1918 172.16.0.0/12 and 192.168.0.0/16
    if (b0 == 172 && (16..=31).contains(&b1)) || (b0 == 192 && b1 == 168) {
        return false;
    }
    // IETF protocol assignments 192.0.0.0/24 and TEST-NET-1 192.0.2.0/24
    if b0 == 192 && b1 == 0 && (b2 == 0 || b2 == 2) {
        return false;
    }
    // RFC 2544 benchmarking 198.18.0.0/15
    if b0 == 198 && (b1 == 18 || b1 == 19) {
        return false;
    }
    // TEST-NET-2 198.51.100.0/24 and TEST-NET-3 203.0.113.0/24
    if (b0 == 198 && b1 == 51 && b2 == 100) || (b0 == 203 && b1 == 0 && b2 == 113) {
        return false;
    }
    // Multicast, reserved, broadcast >= 224.0.0.0
    if b0 >= 224 {
        return false;
    }
    true
}

fn is_public_ipv6(v6: Ipv6Addr) -> bool {
    // Unspecified (::) and loopback (::1)
    if v6.is_unspecified() || v6.is_loopback() {
        return false;
    }
    let octets = v6.octets();
    let segs = v6.segments();

    // IPv4-mapped IPv6 (::ffff:0:0/96) — validate embedded IPv4
    if segs[0..6] == [0, 0, 0, 0, 0, 0xffff] {
        return is_public_ipv4(Ipv4Addr::new(
            octets[12], octets[13], octets[14], octets[15],
        ));
    }
    // Legacy IPv4-compatible IPv6 (::a.b.c.d) — validate embedded IPv4
    if segs[0..6] == [0, 0, 0, 0, 0, 0] {
        return is_public_ipv4(Ipv4Addr::new(
            octets[12], octets[13], octets[14], octets[15],
        ));
    }
    // NAT64 well-known prefix (64:ff9b::/96) — validate embedded IPv4
    if segs[0..6] == [0x0064, 0xff9b, 0, 0, 0, 0] {
        return is_public_ipv4(Ipv4Addr::new(
            octets[12], octets[13], octets[14], octets[15],
        ));
    }
    // Discard-only 100::/64
    if segs[0..4] == [0x0100, 0, 0, 0] {
        return false;
    }
    // Documentation 2001:db8::/32
    if segs[0] == 0x2001 && segs[1] == 0x0db8 {
        return false;
    }
    // Benchmarking 2001:2::/48
    if segs[0] == 0x2001 && segs[1] == 0x0002 && segs[2] == 0x0000 {
        return false;
    }
    // Unique local address (ULA) fc00::/7
    if (octets[0] & 0xfe) == 0xfc {
        return false;
    }
    // Link-local fe80::/10 and deprecated site-local fec0::/10
    if octets[0] == 0xfe && ((octets[1] & 0xc0) == 0x80 || (octets[1] & 0xc0) == 0xc0) {
        return false;
    }
    // Multicast ff00::/8
    if octets[0] == 0xff {
        return false;
    }
    // Only globally routable IPv6 unicast space (2000::/3) is public.
    (octets[0] & 0xe0) == 0x20
}

/// True for obviously local/internal hostnames that must never be fetched under strict SSRF rules.
#[must_use]
pub fn is_disallowed_hostname(raw_host: &str) -> bool {
    let host = normalize_host(raw_host);
    if host.is_empty() {
        return true;
    }
    if host.parse::<IpAddr>().is_ok() {
        return false;
    }
    host == "localhost"
        || host.ends_with(".localhost")
        || host.ends_with(".local")
        || host.ends_with(".internal")
        || host.ends_with(".home.arpa")
        || !host.contains('.')
}

/// Validate URL syntax, scheme, absence of whitespace/control chars and credentials,
/// optional query/fragment prohibition, port allowlist, and literal-IP/hostname checks
/// without performing DNS resolution.
///
/// Returns `(parsed_url, trimmed_raw_url, normalized_host, port)`.
pub fn validate_url_syntax(
    raw_url: &str,
    policy: &SafeHttpPolicy,
) -> Result<(Url, String, String, u16), SafeHttpError> {
    let trimmed = raw_url.trim();
    if trimmed.is_empty()
        || trimmed
            .bytes()
            .any(|b| b <= 0x1f || b == 0x7f || b.is_ascii_whitespace())
    {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: "URL is empty or contains whitespace/control characters".to_string(),
        });
    }

    let parsed = Url::parse(trimmed).map_err(|err| SafeHttpError::Blocked {
        url: raw_url.to_string(),
        reason: format!("malformed URL: {err}"),
    })?;

    let scheme = parsed.scheme().to_ascii_lowercase();
    if !policy
        .allowed_schemes
        .iter()
        .any(|s| s.eq_ignore_ascii_case(&scheme))
    {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: format!("disallowed scheme {scheme:?}"),
        });
    }

    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: "URL must not contain embedded credentials".to_string(),
        });
    }

    if policy.forbid_query_or_fragment && (parsed.query().is_some() || parsed.fragment().is_some()) {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: "URL must not contain query or fragment".to_string(),
        });
    }

    let Some(raw_host) = parsed.host_str() else {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: "missing hostname".to_string(),
        });
    };
    let host = normalize_host(raw_host);
    if host.is_empty() {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: "empty hostname".to_string(),
        });
    }

    let port = parsed
        .port_or_known_default()
        .ok_or_else(|| SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: "could not determine port".to_string(),
        })?;

    let bypass_ssrf = policy.allow_private_hosts || policy.is_host_allowlisted(&host);
    if !bypass_ssrf && !policy.allowed_ports.is_empty() && !policy.allowed_ports.contains(&port) {
        return Err(SafeHttpError::Blocked {
            url: raw_url.to_string(),
            reason: format!("disallowed TCP port {port}"),
        });
    }

    if !bypass_ssrf {
        if let Ok(ip) = host.parse::<IpAddr>() {
            if !is_public_ip(ip) {
                return Err(SafeHttpError::Blocked {
                    url: raw_url.to_string(),
                    reason: format!("IP address {ip} is non-public"),
                });
            }
        } else if is_disallowed_hostname(&host) {
            return Err(SafeHttpError::Blocked {
                url: raw_url.to_string(),
                reason: format!("disallowed internal hostname {host:?}"),
            });
        }
    }

    Ok((parsed, trimmed.to_string(), host, port))
}

/// Resolve `host` fail-closed under strict public-IP rules.
pub async fn resolve_public_host_ips(
    host: &str,
    port: u16,
    resolver: &dyn DnsResolver,
) -> Result<Vec<IpAddr>, SafeHttpError> {
    resolve_host_ips_for_policy(host, port, &SafeHttpPolicy::strict(), resolver).await
}

/// Resolve `host` honoring `policy.allow_private_hosts` and `policy.allowed_hosts`.
pub async fn resolve_host_ips_for_policy(
    host: &str,
    port: u16,
    policy: &SafeHttpPolicy,
    resolver: &dyn DnsResolver,
) -> Result<Vec<IpAddr>, SafeHttpError> {
    let normalized = normalize_host(host);
    if normalized.is_empty() {
        return Err(SafeHttpError::Blocked {
            url: host.to_string(),
            reason: "empty hostname".to_string(),
        });
    }

    let bypass_ssrf = policy.allow_private_hosts || policy.is_host_allowlisted(&normalized);

    if let Ok(ip) = normalized.parse::<IpAddr>() {
        if !bypass_ssrf && !is_public_ip(ip) {
            return Err(SafeHttpError::Blocked {
                url: format!("{normalized}:{port}"),
                reason: format!("IP address {ip} is non-public"),
            });
        }
        return Ok(vec![ip]);
    }

    if !bypass_ssrf && is_disallowed_hostname(&normalized) {
        return Err(SafeHttpError::Blocked {
            url: format!("{normalized}:{port}"),
            reason: format!("disallowed internal hostname {normalized:?}"),
        });
    }

    let raw_ips = resolver
        .resolve(&normalized, port)
        .await
        .map_err(|reason| SafeHttpError::DnsFailure {
            host: normalized.clone(),
            reason,
        })?;

    let mut seen = HashSet::new();
    let mut ips = Vec::new();
    for ip in raw_ips {
        if seen.insert(ip) {
            ips.push(ip);
        }
    }

    if ips.is_empty() {
        return Err(SafeHttpError::Blocked {
            url: format!("{normalized}:{port}"),
            reason: format!("DNS resolution returned no addresses for {normalized:?}"),
        });
    }

    if !bypass_ssrf {
        for &ip in &ips {
            if !is_public_ip(ip) {
                return Err(SafeHttpError::Blocked {
                    url: format!("{normalized}:{port}"),
                    reason: format!("host {normalized:?} resolved to non-public IP {ip}"),
                });
            }
        }
    }

    Ok(ips)
}

/// Validate a URL against `policy` and resolve its A/AAAA addresses fail-closed.
pub async fn resolve_safe_url(
    raw_url: &str,
    policy: &SafeHttpPolicy,
    resolver: &dyn DnsResolver,
) -> Result<SafeResolvedUrl, SafeHttpError> {
    let (url, clean_raw, host, port) = validate_url_syntax(raw_url, policy)?;
    let ips = resolve_host_ips_for_policy(&host, port, policy, resolver).await?;
    Ok(SafeResolvedUrl {
        url,
        raw_url: clean_raw,
        host,
        port,
        ips,
    })
}

/// Build a reusable `reqwest::Client` that disables automatic redirects (`Policy::none()`)
/// and validates + pins DNS on every connect via [`SafeDnsResolver`].
///
/// Callers MUST also invoke [`validate_url_syntax`] (or [`resolve_safe_url`]) for each
/// URL before sending because `reqwest` skips `Resolve::resolve` for IP literals.
pub fn build_safe_client(
    config: &SafeClientConfig,
    resolver: Arc<dyn DnsResolver>,
) -> Result<reqwest::Client, SafeHttpError> {
    let dns = Arc::new(SafeDnsResolver::new(config.policy.clone(), resolver));
    let mut builder = reqwest::Client::builder()
        .timeout(config.timeout.max(Duration::from_secs(1)))
        .connect_timeout(config.connect_timeout.min(config.timeout.max(Duration::from_secs(1))))
        .redirect(Policy::none())
        .dns_resolver(dns);

    if let Some(ref ua) = config.user_agent {
        builder = builder.user_agent(ua.clone());
    }
    if let Some(ref pem) = config.extra_ca_cert_pem {
        let cert = reqwest::Certificate::from_pem(pem).map_err(SafeHttpError::ClientInit)?;
        builder = builder.add_root_certificate(cert);
    }

    builder.build().map_err(SafeHttpError::ClientInit)
}

/// Build a `reqwest::Client` pinned strictly to the pre-resolved addresses in `resolved`,
/// with automatic redirects disabled (`Policy::none()`).
pub fn build_pinned_client(
    resolved: &SafeResolvedUrl,
    timeout: Duration,
    connect_timeout: Duration,
    user_agent: Option<&str>,
    extra_ca_cert_pem: Option<&[u8]>,
) -> Result<reqwest::Client, SafeHttpError> {
    let timeout = timeout.max(Duration::from_secs(1));
    let mut builder = reqwest::Client::builder()
        .timeout(timeout)
        .connect_timeout(connect_timeout.min(timeout))
        .redirect(Policy::none());

    let addrs = resolved.socket_addrs();
    if resolved.host.parse::<IpAddr>().is_err() && !addrs.is_empty() {
        builder = builder.resolve_to_addrs(&resolved.host, &addrs);
    }
    if let Some(ua) = user_agent {
        builder = builder.user_agent(ua);
    }
    if let Some(pem) = extra_ca_cert_pem {
        let cert = reqwest::Certificate::from_pem(pem).map_err(SafeHttpError::ClientInit)?;
        builder = builder.add_root_certificate(cert);
    }

    builder.build().map_err(SafeHttpError::ClientInit)
}

/// Stream a `reqwest::Response` body into memory enforcing a hard `max_bytes` limit.
///
/// Rejects responses whose `Content-Length` header already exceeds `max_bytes` as well as
/// chunked/unbounded responses that cross `max_bytes` while streaming.
pub async fn read_capped_bytes(
    mut resp: reqwest::Response,
    max_bytes: usize,
) -> Result<Vec<u8>, SafeHttpError> {
    if let Some(len) = resp.content_length()
        && len > max_bytes as u64
    {
        return Err(SafeHttpError::ResponseTooLarge { max_bytes });
    }

    let mut buf = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(SafeHttpError::Transport)? {
        if buf.len().saturating_add(chunk.len()) > max_bytes {
            return Err(SafeHttpError::ResponseTooLarge { max_bytes });
        }
        buf.extend_from_slice(&chunk);
    }
    Ok(buf)
}

fn order_socket_addrs(ips: &[IpAddr], port: u16) -> Vec<SocketAddr> {
    let mut v4 = Vec::new();
    let mut v6 = Vec::new();
    for &ip in ips {
        let addr = SocketAddr::new(ip, port);
        match ip {
            IpAddr::V4(_) => v4.push(addr),
            IpAddr::V6(_) => v6.push(addr),
        }
    }
    v4.extend(v6);
    v4
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn public_ip_enforces_strictest_superset() {
        for good in [
            "1.1.1.1",
            "8.8.8.8",
            "93.184.216.34",
            "2001:4860:4860::8888",
            "2606:2800:220:1:248:1893:25c8:1946",
            "2606:4700:4700::1111",
            "::ffff:93.184.216.34",
            "[2606:4700:4700::1111]",
        ] {
            assert!(is_public_ip_str(good), "expected {good} to be public");
        }

        for blocked in [
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "100.127.255.254",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "172.31.255.254",
            "192.0.0.1",
            "192.0.2.1",
            "192.168.1.1",
            "198.18.0.1",
            "198.51.100.1",
            "203.0.113.1",
            "224.0.0.1",
            "255.255.255.255",
            "::",
            "::1",
            "::0.0.0.1",
            "::127.0.0.1",
            "::ffff:127.0.0.1",
            "::ffff:100.64.0.1",
            "::ffff:169.254.169.254",
            "64:ff9b::10.0.0.1",
            "64:ff9b::127.0.0.1",
            "100::1",
            "2001:db8::1",
            "2001:2::1", // RFC 5180 benchmarking
            "4000::1",   // Outside global unicast 2000::/3
            "fc00::1",
            "fd12::1",
            "fe80::1",
            "fec0::1",
            "ff02::1",
        ] {
            assert!(!is_public_ip_str(blocked), "expected {blocked} to be blocked");
        }
    }

    #[test]
    fn disallowed_hostnames_and_syntax_checks() {
        for bad in [
            "",
            "localhost",
            "sub.localhost",
            "db.local",
            "service.internal",
            "router.home.arpa",
            "mysql",
        ] {
            assert!(is_disallowed_hostname(bad), "expected {bad:?} disallowed");
        }
        assert!(!is_disallowed_hostname("altered.re"));
        assert!(!is_disallowed_hostname("127.0.0.1"));

        let strict = SafeHttpPolicy::strict();
        for bad_url in [
            "",
            " https://example.com\r\nX: 1",
            "file:///etc/passwd",
            "ftp://example.com/a",
            "https://user:pass@example.com/",
            "https://example.com:8443/",
            "http://127.0.0.1/",
            "http://localhost/",
            "http://decks-api/",
        ] {
            assert!(
                validate_url_syntax(bad_url, &strict).is_err(),
                "expected {bad_url:?} to fail strict validation"
            );
        }

        let no_qf = SafeHttpPolicy {
            forbid_query_or_fragment: true,
            ..SafeHttpPolicy::strict()
        };
        assert!(validate_url_syntax("https://example.com/a?x=1", &no_qf).is_err());
        assert!(validate_url_syntax("https://example.com/a#frag", &no_qf).is_err());
        assert!(validate_url_syntax("https://example.com/a", &no_qf).is_ok());

        let allowlisted = SafeHttpPolicy {
            allowed_hosts: vec!["cdn.altered.local.gd".to_string(), "127.0.0.1".to_string()],
            ..SafeHttpPolicy::strict()
        };
        assert!(validate_url_syntax("https://cdn.altered.local.gd:18333/x.png", &allowlisted).is_ok());
        assert!(validate_url_syntax("http://127.0.0.1:8333/x.png", &allowlisted).is_ok());
    }

    #[tokio::test]
    async fn resolve_safe_url_blocks_rebinding_and_empty_dns() {
        let strict = SafeHttpPolicy::strict();
        let pub_dns = StaticDnsResolver::new(vec![
            "2606:2800:220:1:248:1893:25c8:1946".parse().unwrap(),
            "93.184.216.34".parse().unwrap(),
        ]);
        let ok = resolve_safe_url("https://example.com/feed.xml", &strict, &pub_dns)
            .await
            .unwrap();
        assert_eq!(ok.host, "example.com");
        assert_eq!(ok.port, 443);
        let addrs = ok.socket_addrs();
        assert!(addrs[0].is_ipv4());
        assert!(addrs[1].is_ipv6());

        let mixed_dns = StaticDnsResolver::new(vec![
            "93.184.216.34".parse().unwrap(),
            "10.0.0.5".parse().unwrap(),
        ]);
        assert!(matches!(
            resolve_safe_url("https://rebind.example.com/", &strict, &mixed_dns).await,
            Err(SafeHttpError::Blocked { .. })
        ));

        let empty_dns = StaticDnsResolver::new(vec![]);
        assert!(matches!(
            resolve_safe_url("https://empty.example.com/", &strict, &empty_dns).await,
            Err(SafeHttpError::Blocked { .. })
        ));
    }

    #[tokio::test]
    async fn safe_dns_client_blocks_private_dns_and_caps_chunked_bodies() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let server = tokio::spawn(async move {
            loop {
                let Ok((mut socket, _)) = listener.accept().await else {
                    break;
                };
                tokio::spawn(async move {
                    let mut req_buf = [0u8; 1024];
                    let n = socket.read(&mut req_buf).await.unwrap_or(0);
                    let req = String::from_utf8_lossy(&req_buf[..n]);
                    let first = req.lines().next().unwrap_or("");
                    if first.contains("GET /chunked-big ") {
                        let chunk = "a".repeat(256);
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n\
                             {:x}\r\n{chunk}\r\n{:x}\r\n{chunk}\r\n0\r\n\r\n",
                            chunk.len(),
                            chunk.len()
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                    } else if first.contains("GET /cl-big ") {
                        let body = "b".repeat(512);
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                    } else {
                        let body = "hello";
                        let resp = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                            body.len()
                        );
                        let _ = socket.write_all(resp.as_bytes()).await;
                    }
                });
            }
        });

        // Strict reusable client must block a public-looking hostname that resolves to 127.0.0.1.
        let strict_client = build_safe_client(
            &SafeClientConfig::default(),
            Arc::new(StaticDnsResolver::new(vec!["127.0.0.1".parse().unwrap()])),
        )
        .unwrap();
        let blocked_url = format!("http://sneaky.example.com:{}/ok", addr.port());
        let err = strict_client.get(&blocked_url).send().await.unwrap_err();
        assert!(err.is_connect(), "expected connect/DNS SSRF failure, got {err}");

        // Allowlisted loopback client reuses connections and enforces streaming byte cap.
        let local_client = build_safe_client(
            &SafeClientConfig {
                policy: SafeHttpPolicy::allow_loopback_for_tests(),
                ..SafeClientConfig::default()
            },
            Arc::new(SystemDnsResolver),
        )
        .unwrap();

        let ok_resp = local_client
            .get(format!("http://{addr}/ok"))
            .send()
            .await
            .unwrap();
        assert_eq!(read_capped_bytes(ok_resp, 16).await.unwrap(), b"hello");

        let cl_resp = local_client
            .get(format!("http://{addr}/cl-big"))
            .send()
            .await
            .unwrap();
        assert!(matches!(
            read_capped_bytes(cl_resp, 128).await,
            Err(SafeHttpError::ResponseTooLarge { max_bytes: 128 })
        ));

        let chunked_resp = local_client
            .get(format!("http://{addr}/chunked-big"))
            .send()
            .await
            .unwrap();
        assert!(matches!(
            read_capped_bytes(chunked_resp, 300).await,
            Err(SafeHttpError::ResponseTooLarge { max_bytes: 300 })
        ));

        server.abort();
    }
}
