use std::net::IpAddr;
use std::sync::OnceLock;

use regex::Regex;
use url::Url;

/// Same-site post-login return URL validator preventing open redirects.
/// Exact port of `includes/url.php::safeReturnUrl()`.
pub fn safe_return_url(url: Option<&str>, base_url: &str) -> String {
    let base = base_url.trim_end_matches('/');
    let fallback = format!("{base}/");
    let Some(u) = url else {
        return fallback;
    };
    if u.is_empty() {
        return fallback;
    }
    if !u.starts_with(&fallback) {
        return fallback;
    }
    if u.starts_with("//") || u.contains('\\') {
        return fallback;
    }
    if u.bytes().any(|b| b <= 0x1f || b == 0x7f) {
        return fallback;
    }
    // Reject anything with a scheme or authority when parsed against a dummy origin
    let dummy = Url::parse("http://dummy.local").expect("valid dummy URL");
    match dummy.join(u) {
        Ok(resolved) if resolved.host_str() == Some("dummy.local") => u.to_string(),
        _ => fallback,
    }
}

/// Exact port of `includes/functions.php::acIpMatchesAllowlist()`.
pub fn ip_matches_allowlist(ip_str: &str, allowlist: &[String]) -> bool {
    let Ok(ip) = ip_str.trim().parse::<IpAddr>() else {
        return false;
    };
    for raw_entry in allowlist {
        let entry = raw_entry.trim();
        if entry.is_empty() {
            continue;
        }
        if let Some((net_str, bits_str)) = entry.split_once('/') {
            let Ok(bits) = bits_str.parse::<u8>() else {
                continue;
            };
            let Ok(net) = net_str.trim().parse::<IpAddr>() else {
                continue;
            };
            match (ip, net) {
                (IpAddr::V4(ip4), IpAddr::V4(net4)) if bits <= 32 => {
                    if prefix_match(&ip4.octets(), &net4.octets(), bits) {
                        return true;
                    }
                }
                (IpAddr::V6(ip6), IpAddr::V6(net6)) if bits <= 128 => {
                    if prefix_match(&ip6.octets(), &net6.octets(), bits) {
                        return true;
                    }
                }
                _ => continue,
            }
        } else if let Ok(exact) = entry.parse::<IpAddr>()
            && exact == ip
        {
            return true;
        }
    }
    false
}

fn prefix_match(a: &[u8], b: &[u8], bits: u8) -> bool {
    let full_bytes = (bits / 8) as usize;
    let rem_bits = bits % 8;
    if full_bytes > 0 && a[..full_bytes] != b[..full_bytes] {
        return false;
    }
    if rem_bits > 0 {
        let mask = 0xffu8 << (8 - rem_bits);
        if (a[full_bytes] & mask) != (b[full_bytes] & mask) {
            return false;
        }
    }
    true
}

/// Canonical origin (`scheme://host[:port]`) safe against Host header injection.
/// Exact port of `includes/functions.php::acCanonicalOrigin()`.
pub fn canonical_origin(
    site_url: Option<&str>,
    is_https: bool,
    raw_host: Option<&str>,
    trusted_hosts: &[String],
) -> String {
    if let Some(cfg) = site_url {
        let trimmed = cfg.trim();
        if !trimmed.is_empty()
            && let Ok(parsed) = Url::parse(trimmed)
        {
            let scheme = parsed.scheme().to_ascii_lowercase();
            if (scheme == "http" || scheme == "https")
                && let Some(host) = parsed.host_str()
            {
                return match parsed.port() {
                    Some(p) => format!("{scheme}://{host}:{p}"),
                    None => format!("{scheme}://{host}"),
                };
            }
        }
    }

    let scheme = if is_https { "https" } else { "http" };
    let host_candidate = raw_host.unwrap_or("").trim();
    static HOST_RE: OnceLock<Regex> = OnceLock::new();
    let re = HOST_RE.get_or_init(|| {
        Regex::new(r"(?i)^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*|\[[0-9a-f:]+\])(?::(\d{1,5}))?$")
            .expect("valid host regex")
    });

    let mut host_ok = false;
    if !host_candidate.is_empty()
        && let Some(caps) = re.captures(host_candidate)
    {
        let port_ok = match caps.get(1) {
            Some(m) => m
                .as_str()
                .parse::<u32>()
                .is_ok_and(|p| (1..=65535).contains(&p)),
            None => true,
        };
        host_ok = port_ok;
    }

    if host_ok && !trusted_hosts.is_empty() {
        let lower_full = host_candidate.to_ascii_lowercase();
        let host_only = strip_port(&lower_full);
        host_ok = trusted_hosts.iter().any(|t| {
            let tl = t.trim().to_ascii_lowercase();
            !tl.is_empty() && (tl == lower_full || tl == host_only)
        });
    }

    format!(
        "{scheme}://{}",
        if host_ok { host_candidate } else { "localhost" }
    )
}

fn strip_port(host: &str) -> &str {
    if host.starts_with('[') {
        if let Some(end) = host.find(']') {
            return &host[..=end];
        }
        return host;
    }
    host.rsplit_once(':').map(|(h, _)| h).unwrap_or(host)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safe_return_url_matches_php_test_suite() {
        for base in ["", "/altered"] {
            let fallback = format!("{base}/");
            for ok in [
                format!("{base}/"),
                format!("{base}/pages/decks"),
                format!("{base}/pages/decks?id=3&x=a%2Fb#top"),
                format!("{base}/admin/"),
            ] {
                assert_eq!(safe_return_url(Some(&ok), base), ok);
            }

            for bad in [
                "",
                "//evil.example/path",
                "/\\evil.example",
                "/\\/evil.example",
                &format!("{base}/\\evil.example"),
                &format!("{base}/foo\\bar"),
                "https://evil.example/",
                "http:/evil.example",
                "javascript:alert(1)",
                "/\t/evil.example",
                &format!("{base}/\n/evil.example"),
                &format!("{base}/x\r\nSet-Cookie: a=b"),
                &format!("{base}/x\0"),
                "pages/decks",
                "evil.example",
            ] {
                assert_eq!(
                    safe_return_url(Some(bad), base),
                    fallback,
                    "expected {bad:?} under base {base:?} to fall back"
                );
            }
        }
        assert_eq!(safe_return_url(Some("/other/page"), "/altered"), "/altered/");
        assert_eq!(
            safe_return_url(Some("/altered-evil/page"), "/altered"),
            "/altered/"
        );
    }

    #[test]
    fn canonical_origin_and_trusted_proxies() {
        assert_eq!(
            canonical_origin(
                Some("https://canonical.example.org/sub/"),
                false,
                Some("evil.example"),
                &[]
            ),
            "https://canonical.example.org"
        );
        assert_eq!(
            canonical_origin(None, false, Some("evil.com\r\nX-Injected: 1"), &[]),
            "http://localhost"
        );
        assert_eq!(
            canonical_origin(None, false, Some("bad.example:99999"), &[]),
            "http://localhost"
        );
        assert_eq!(
            canonical_origin(
                None,
                false,
                Some("evil.example.org"),
                &["app.example.org".to_string()]
            ),
            "http://localhost"
        );
        assert_eq!(
            canonical_origin(
                None,
                false,
                Some("app.example.org:8080"),
                &["app.example.org".to_string()]
            ),
            "http://app.example.org:8080"
        );
        assert!(ip_matches_allowlist("10.2.3.4", &["10.0.0.0/8".into()]));
        assert!(!ip_matches_allowlist("198.51.100.1", &["10.0.0.0/8".into()]));
    }
}
