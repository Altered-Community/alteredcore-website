//! Shared SSRF URL validation and fail-closed DNS resolution.
//!
//! Backwards-compatible wrapper delegating to [`safe_http`].

use std::future::Future;
use std::net::{IpAddr, SocketAddr};
use std::pin::Pin;

use safe_http::{SafeHttpPolicy, resolve_public_host_ips as core_resolve_public_host_ips};

pub use safe_http::{is_disallowed_hostname, is_public_ip, is_public_ip_str};

/// Boxed future helper for async DNS resolution traits.
pub type BoxDnsFuture<'a> = Pin<Box<dyn Future<Output = Vec<IpAddr>> + Send + 'a>>;

/// Injectable DNS resolver so unit tests can verify SSRF/rebinding logic without live DNS.
pub trait DnsResolver: Send + Sync {
    fn resolve<'a>(&'a self, host: &'a str, port: u16) -> BoxDnsFuture<'a>;
}

/// Default DNS resolver delegating to `safe_http::SystemDnsResolver`.
#[derive(Debug, Default, Clone, Copy)]
pub struct SystemDnsResolver;

impl DnsResolver for SystemDnsResolver {
    fn resolve<'a>(&'a self, host: &'a str, port: u16) -> BoxDnsFuture<'a> {
        Box::pin(async move {
            safe_http::DnsResolver::resolve(&safe_http::SystemDnsResolver, host, port)
                .await
                .unwrap_or_default()
        })
    }
}

struct ResolverBridge<'a>(&'a dyn DnsResolver);

impl safe_http::DnsResolver for ResolverBridge<'_> {
    fn resolve<'a>(&'a self, host: &'a str, port: u16) -> safe_http::BoxDnsFuture<'a> {
        Box::pin(async move { Ok(self.0.resolve(host, port).await) })
    }
}

/// Validated URL together with its fail-closed resolved public IP addresses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedSafeUrl {
    pub url: String,
    pub host: String,
    pub port: u16,
    pub ips: Vec<IpAddr>,
}

impl ResolvedSafeUrl {
    /// Socket addresses ordered IPv4-first for `reqwest::ClientBuilder::resolve_to_addrs`.
    #[must_use]
    pub fn pinned_socket_addrs(&self) -> Vec<SocketAddr> {
        let mut v4 = Vec::new();
        let mut v6 = Vec::new();
        for &ip in &self.ips {
            match ip {
                IpAddr::V4(_) => v4.push(SocketAddr::new(ip, self.port)),
                IpAddr::V6(_) => v6.push(SocketAddr::new(ip, self.port)),
            }
        }
        v4.extend(v6);
        v4
    }
}

/// Resolve `host` fail-closed: returns `None` if unresolvable or if ANY resolved address is non-public.
pub async fn resolve_public_host_ips(
    host: &str,
    port: u16,
    resolver: &dyn DnsResolver,
) -> Option<Vec<IpAddr>> {
    core_resolve_public_host_ips(host, port, &ResolverBridge(resolver))
        .await
        .ok()
}

/// Validate a URL against SSRF rules and resolve its A+AAAA records fail-closed.
pub async fn resolve_safe_url(
    raw_url: &str,
    allowed_schemes: &[&str],
    allowed_ports: &[u16],
    forbid_query_or_fragment: bool,
    resolver: &dyn DnsResolver,
) -> Option<ResolvedSafeUrl> {
    let policy = SafeHttpPolicy {
        allowed_schemes: allowed_schemes.iter().map(|s| (*s).to_string()).collect(),
        allowed_ports: allowed_ports.to_vec(),
        forbid_query_or_fragment,
        allow_private_hosts: false,
        allowed_hosts: Vec::new(),
    };
    let resolved =
        safe_http::resolve_safe_url(raw_url, &policy, &ResolverBridge(resolver))
            .await
            .ok()?;

    Some(ResolvedSafeUrl {
        url: resolved.raw_url,
        host: resolved.host,
        port: resolved.port,
        ips: resolved.ips,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct StaticResolver(Vec<IpAddr>);

    impl DnsResolver for StaticResolver {
        fn resolve<'a>(&'a self, _host: &'a str, _port: u16) -> BoxDnsFuture<'a> {
            let ips = self.0.clone();
            Box::pin(async move { ips })
        }
    }

    #[test]
    fn public_ip_rules_match_safe_http_superset() {
        assert!(is_public_ip_str("93.184.216.34"));
        assert!(is_public_ip_str("2606:2800:220:1:248:1893:25c8:1946"));
        assert!(is_public_ip_str("::ffff:93.184.216.34"));

        for blocked in [
            "0.0.0.0",
            "10.0.0.1",
            "100.64.0.1",
            "100.127.255.254",
            "127.0.0.1",
            "169.254.169.254",
            "172.16.0.1",
            "192.0.0.1",
            "192.168.1.1",
            "198.18.0.1",
            "224.0.0.1",
            "::",
            "::1",
            "::ffff:127.0.0.1",
            "::ffff:100.64.0.1",
            "64:ff9b::10.0.0.1",
            "100::1",
            "2001:db8::1",
            "2001:2::1",
            "4000::1",
            "fc00::1",
            "fe80::1",
            "fec0::1",
            "ff02::1",
        ] {
            assert!(!is_public_ip_str(blocked), "expected {blocked} to be blocked");
        }
    }

    #[tokio::test]
    async fn resolve_safe_url_blocks_ssrf_and_mixed_rebinding() {
        let public = StaticResolver(vec!["93.184.216.34".parse().unwrap()]);
        let empty = StaticResolver(vec![]);
        let mixed = StaticResolver(vec![
            "93.184.216.34".parse().unwrap(),
            "10.0.0.5".parse().unwrap(),
        ]);

        assert!(resolve_safe_url("file:///etc/passwd", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("ftp://example.com/feed.xml", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("https://user:pass@example.com/feed.xml", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("https://example.com:8080/feed.xml", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("http://localhost/feed.xml", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("http://service.internal/feed.xml", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("http://decks-api/feed.xml", &["http", "https"], &[80, 443], false, &public).await.is_none());
        assert!(resolve_safe_url("https://empty.example.com/feed.xml", &["http", "https"], &[80, 443], false, &empty).await.is_none());
        assert!(resolve_safe_url("https://rebind.example.com/feed.xml", &["http", "https"], &[80, 443], false, &mixed).await.is_none());

        let ok = resolve_safe_url("https://feeds.example.com/rss.xml", &["http", "https"], &[80, 443], false, &public)
            .await
            .expect("valid public URL should resolve");
        assert_eq!(ok.host, "feeds.example.com");
        assert_eq!(ok.port, 443);
        assert_eq!(ok.ips, vec!["93.184.216.34".parse::<IpAddr>().unwrap()]);
    }
}
