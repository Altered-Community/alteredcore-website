use std::future::Future;
use std::net::{IpAddr, SocketAddr};
use std::pin::Pin;
use std::time::Duration;

use safe_http::{SafeHttpError, SafeHttpPolicy, SafeResolvedUrl};
use url::Url;

use crate::error::{Result, StackToolsError};

pub use safe_http::{is_disallowed_hostname, is_public_ip};

/// SSRF validation policy for outbound mirror requests.
#[derive(Debug, Clone)]
pub struct SsrfPolicy {
    pub allowed_schemes: Vec<String>,
    /// Allowed TCP ports; empty allows any port.
    pub allowed_ports: Vec<u16>,
    /// Strictly `false` by default! Set `true` only in unit tests targeting local loopback mocks.
    pub allow_private_hosts: bool,
}

impl Default for SsrfPolicy {
    fn default() -> Self {
        Self {
            allowed_schemes: vec!["http".to_string(), "https".to_string()],
            allowed_ports: vec![80, 443],
            allow_private_hosts: false,
        }
    }
}

impl SsrfPolicy {
    /// Permissive policy strictly for local loopback mock HTTP servers in tests.
    pub fn allow_loopback_for_tests() -> Self {
        Self {
            allowed_schemes: vec!["http".to_string(), "https".to_string()],
            allowed_ports: Vec::new(),
            allow_private_hosts: true,
        }
    }

    fn to_safe_policy(&self) -> SafeHttpPolicy {
        SafeHttpPolicy {
            allowed_schemes: self.allowed_schemes.clone(),
            allowed_ports: self.allowed_ports.clone(),
            forbid_query_or_fragment: false,
            allow_private_hosts: self.allow_private_hosts,
            allowed_hosts: Vec::new(),
        }
    }
}

/// Async DNS resolver abstraction so SSRF validation can be tested deterministically without network DNS.
pub trait DnsResolver: Send + Sync {
    fn resolve<'a>(
        &'a self,
        host: &'a str,
        port: u16,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<IpAddr>>> + Send + 'a>>;
}

/// Default DNS resolver delegating to `safe_http::SystemDnsResolver`.
#[derive(Debug, Default, Clone, Copy)]
pub struct SystemDnsResolver;

impl DnsResolver for SystemDnsResolver {
    fn resolve<'a>(
        &'a self,
        host: &'a str,
        port: u16,
    ) -> Pin<Box<dyn Future<Output = Result<Vec<IpAddr>>> + Send + 'a>> {
        Box::pin(async move {
            safe_http::DnsResolver::resolve(&safe_http::SystemDnsResolver, host, port)
                .await
                .map_err(|err| StackToolsError::SsrfBlocked {
                    url: format!("{host}:{port}"),
                    reason: format!("DNS resolution failed: {err}"),
                })
        })
    }
}

struct ResolverBridge<'a>(&'a dyn DnsResolver);

impl safe_http::DnsResolver for ResolverBridge<'_> {
    fn resolve<'a>(&'a self, host: &'a str, port: u16) -> safe_http::BoxDnsFuture<'a> {
        Box::pin(async move { self.0.resolve(host, port).await.map_err(|e| e.to_string()) })
    }
}

/// Validated URL together with fail-closed resolved socket addresses for DNS pinning.
#[derive(Debug, Clone)]
pub struct ResolvedSafeUrl {
    pub url: Url,
    pub host: String,
    pub port: u16,
    pub addrs: Vec<SocketAddr>,
}

/// Validate a URL against SSRF rules and resolve its A/AAAA addresses fail-closed via `safe-http`.
pub async fn resolve_safe_url(
    raw_url: &str,
    policy: &SsrfPolicy,
    resolver: &dyn DnsResolver,
) -> Result<ResolvedSafeUrl> {
    let resolved =
        safe_http::resolve_safe_url(raw_url, &policy.to_safe_policy(), &ResolverBridge(resolver))
            .await
            .map_err(|err| match err {
                SafeHttpError::Blocked { url, reason } => StackToolsError::SsrfBlocked { url, reason },
                SafeHttpError::DnsFailure { host, reason } => StackToolsError::SsrfBlocked {
                    url: host,
                    reason: format!("DNS resolution failed: {reason}"),
                },
                other => StackToolsError::SsrfBlocked {
                    url: raw_url.to_string(),
                    reason: other.to_string(),
                },
            })?;

    Ok(ResolvedSafeUrl {
        addrs: resolved.socket_addrs(),
        url: resolved.url,
        host: resolved.host,
        port: resolved.port,
    })
}

/// Build a `reqwest::Client` pinned to the exact validated IP addresses of `resolved`,
/// with HTTP redirects disabled (`Policy::none()`) to prevent redirect-based SSRF and DNS rebinding.
pub fn build_pinned_http_client(
    resolved: &ResolvedSafeUrl,
    timeout_secs: u64,
    user_agent: &str,
    extra_ca_cert_pem: Option<&[u8]>,
) -> Result<reqwest::Client> {
    let timeout = Duration::from_secs(timeout_secs);
    let safe_resolved = SafeResolvedUrl {
        raw_url: resolved.url.to_string(),
        url: resolved.url.clone(),
        host: resolved.host.clone(),
        port: resolved.port,
        ips: resolved.addrs.iter().map(SocketAddr::ip).collect(),
    };
    safe_http::build_pinned_client(
        &safe_resolved,
        timeout,
        Duration::from_secs(5).min(timeout),
        Some(user_agent),
        extra_ca_cert_pem,
    )
    .map_err(|err| match err {
        SafeHttpError::ClientInit(source) => StackToolsError::HttpClient(source),
        SafeHttpError::Transport(source) => StackToolsError::HttpClient(source),
        other => StackToolsError::InvalidConfig(other.to_string()),
    })
}
