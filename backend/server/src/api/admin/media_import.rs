use std::collections::HashMap;
use std::sync::OnceLock;

use axum::http::header;
use base64::Engine as _;
use regex::Regex;
use safe_http::{SafeHttpPolicy, SystemDnsResolver, read_capped_bytes, resolve_safe_url};
use url::Url;

use crate::state::HostState;

use super::{UPLOAD_MAX_SIZE, asset_url, random_upload_basename, validate_and_save_raster_webp};

/// Import external `http(s)` and `data:image/...` `<img>` sources inside news HTML into
/// `uploads/editor/` with SSRF protection (max 25 images per save, max 3 redirect hops).
/// Exact port of `admin/includes/import-images.php`.
pub async fn import_external_images(
    state: &HostState,
    own_host: &str,
    html_en: &str,
    html_fr: &str,
) -> (String, String, usize) {
    let mut cache: HashMap<String, Option<String>> = HashMap::new();
    let mut attempted: usize = 0;
    let mut failed: usize = 0;

    let out_en = rewrite_html_external_images(
        state,
        own_host,
        html_en,
        &mut cache,
        &mut attempted,
        &mut failed,
    )
    .await;
    let out_fr = rewrite_html_external_images(
        state,
        own_host,
        html_fr,
        &mut cache,
        &mut attempted,
        &mut failed,
    )
    .await;
    (out_en, out_fr, failed)
}

async fn rewrite_html_external_images(
    state: &HostState,
    own_host: &str,
    html: &str,
    cache: &mut HashMap<String, Option<String>>,
    attempted: &mut usize,
    failed: &mut usize,
) -> String {
    const MAX_PER_REQUEST: usize = 25;
    static IMG_SRC_RE: OnceLock<Regex> = OnceLock::new();
    let re = IMG_SRC_RE.get_or_init(|| {
        Regex::new(r#"(?is)(<img\b[^>]*?)(?:\s+src\s*=\s*)(?:"([^"]*)"|'([^']*)')"#).unwrap()
    });

    if !html.to_ascii_lowercase().contains("<img") {
        return html.to_string();
    }

    let mut out = String::with_capacity(html.len());
    let mut last = 0usize;
    for caps in re.captures_iter(html) {
        let whole = caps.get(0).unwrap();
        out.push_str(&html[last..whole.start()]);
        let prefix = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let (quote, raw_src) = if let Some(m) = caps.get(2) {
            ('"', m.as_str())
        } else {
            ('\'', caps.get(3).map(|m| m.as_str()).unwrap_or(""))
        };
        let decoded = content_html::decode_html_entities(raw_src);
        if !is_external_img_src(&decoded, own_host, &state.config.services.newsletter_site_url) {
            out.push_str(whole.as_str());
        } else {
            if !cache.contains_key(&decoded) {
                let saved = if *attempted >= MAX_PER_REQUEST {
                    None
                } else {
                    *attempted += 1;
                    save_imported_image(state, &decoded).await
                };
                cache.insert(decoded.clone(), saved);
            }
            if let Some(Some(new_url)) = cache.get(&decoded) {
                out.push_str(prefix);
                out.push_str(" src=");
                out.push(quote);
                out.push_str(&content_html::escape_html(new_url));
                out.push(quote);
            } else {
                *failed += 1;
                out.push_str(whole.as_str());
            }
        }
        last = whole.end();
    }
    out.push_str(&html[last..]);
    out
}

fn is_external_img_src(src: &str, own_host: &str, newsletter_site_url: &str) -> bool {
    let lower = src.to_ascii_lowercase();
    if lower.starts_with("data:image/") {
        return true;
    }
    if !(lower.starts_with("http://") || lower.starts_with("https://") || src.starts_with("//")) {
        return false;
    }
    let normalized = if src.starts_with("//") {
        format!("https:{src}")
    } else {
        src.to_string()
    };
    let Ok(parsed) = Url::parse(&normalized) else {
        return false;
    };
    let Some(host) = parsed.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };
    let own_clean = own_host
        .split(':')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let nl_host = Url::parse(newsletter_site_url)
        .ok()
        .and_then(|u| u.host_str().map(|h| h.to_ascii_lowercase()))
        .unwrap_or_default();
    !host.is_empty() && host != own_clean && host != nl_host
}

async fn save_imported_image(state: &HostState, src: &str) -> Option<String> {
    let bytes = if let Some(rest) = src
        .strip_prefix("data:")
        .or_else(|| src.strip_prefix("DATA:"))
    {
        let (_, b64_part) = rest.split_once(";base64,")?;
        let cleaned: String = b64_part
            .chars()
            .filter(|c| !c.is_ascii_whitespace())
            .collect();
        if cleaned.len() > (UPLOAD_MAX_SIZE * 4 / 3) + 4 {
            return None;
        }
        let decoded = base64::engine::general_purpose::STANDARD
            .decode(cleaned.as_bytes())
            .ok()?;
        if decoded.len() > UPLOAD_MAX_SIZE {
            return None;
        }
        decoded
    } else {
        let mut current = if src.starts_with("//") {
            format!("https:{src}")
        } else {
            src.to_string()
        };
        let policy = SafeHttpPolicy::strict();
        let mut downloaded = None;
        for _hop in 0..=3 {
            // Re-validate syntax + literal IP + DNS upfront on every redirect hop;
            // `state.safe_http` re-enforces SafeDnsResolver at connect time with Policy::none().
            let resolved = resolve_safe_url(&current, &policy, &SystemDnsResolver)
                .await
                .ok()?;
            let resp = state
                .safe_http
                .get(resolved.url.clone())
                .send()
                .await
                .ok()?;
            let status = resp.status();
            if status.is_redirection() {
                let loc = resp.headers().get(header::LOCATION)?.to_str().ok()?;
                current = resolved.url.join(loc).ok()?.to_string();
                continue;
            }
            if !status.is_success() {
                return None;
            }
            downloaded = Some(read_capped_bytes(resp, UPLOAD_MAX_SIZE).await.ok()?);
            break;
        }
        downloaded?
    };

    let dest_dir = state.config.uploads_dir.join("editor");
    let basename = random_upload_basename();
    let (filename, _) = validate_and_save_raster_webp(bytes, dest_dir, basename)
        .await
        .ok()?;
    Some(asset_url(
        &state.config.base_url,
        &format!("uploads/editor/{filename}"),
    ))
}
