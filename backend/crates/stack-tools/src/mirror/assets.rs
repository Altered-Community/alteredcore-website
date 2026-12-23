use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use regex::Regex;

/// Cap on queued mirrored `/plugins/...` assets (matches `MIRROR_MAX_PLUGIN_QUEUE = 500`).
pub const MIRROR_MAX_PLUGIN_QUEUE: usize = 500;

/// Strict extension allowlist for mirrored static assets (matches `MIRROR_ALLOWED_EXTENSIONS`).
pub const MIRROR_ALLOWED_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "gif", "svg", "avif", "ico", "css", "woff", "woff2", "ttf",
    "otf", "eot", "mp4", "webm", "pdf", "json",
];

const PATH_SEGMENT_ENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

/// Validate and normalize a mirrored relative asset path under `required_prefix`
/// (e.g. `"uploads/"` or `"plugins/"`), matching `mirrorSafeRelativePath()` in `mirror-prod.php`.
///
/// Rejects `..`, backslashes, null/control bytes (including single- and double-percent-encoded forms),
/// dotfiles/dotdirs (e.g. `.htaccess`, `.env`), and extensions outside [`MIRROR_ALLOWED_EXTENSIONS`].
pub fn safe_relative_asset_path(raw: &str, required_prefix: &str) -> Option<String> {
    if raw.is_empty() || contains_forbidden_path_chars(raw) {
        return None;
    }

    let decoded_once = percent_decode_str(raw).decode_utf8().ok()?.into_owned();
    let decoded_twice = percent_decode_str(&decoded_once)
        .decode_utf8()
        .ok()?
        .into_owned();

    if contains_forbidden_path_chars(&decoded_once) || contains_forbidden_path_chars(&decoded_twice) {
        return None;
    }

    let rel = decoded_once.trim_start_matches('/');
    if !rel.starts_with(required_prefix) {
        return None;
    }

    let segments: Vec<&str> = rel.split('/').collect();
    if segments.is_empty() {
        return None;
    }
    for seg in &segments {
        if seg.is_empty() || *seg == "." || *seg == ".." || seg.starts_with('.') {
            return None;
        }
    }

    let file_name = *segments.last()?;
    let ext = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_ascii_lowercase)?;

    if ext.is_empty() || !MIRROR_ALLOWED_EXTENSIONS.contains(&ext.as_str()) {
        return None;
    }

    Some(rel.to_string())
}

fn contains_forbidden_path_chars(s: &str) -> bool {
    s.contains('\0')
        || s.contains('\\')
        || s.contains("..")
        || s.bytes().any(|b| b <= 0x1f || b == 0x7f)
}

/// Resolve a validated relative destination strictly inside `base_dir` (and `root`) via canonical paths.
/// Rejects symlinks at every path component and optionally creates missing subdirectories safely
/// one segment at a time (exact parity with `mirrorResolveDest()` in `mirror-prod.php`).
pub fn resolve_safe_dest(
    root: &Path,
    base_dir: &Path,
    rel_under_base: &str,
    create_dirs: bool,
) -> Option<PathBuf> {
    let root_real = std::fs::canonicalize(root).ok()?;

    if !base_dir.is_dir() {
        if !create_dirs {
            return None;
        }
        std::fs::create_dir_all(base_dir).ok()?;
    }

    let base_real = std::fs::canonicalize(base_dir).ok()?;
    if base_real != root_real && !base_real.starts_with(&root_real) {
        return None;
    }

    let trimmed = rel_under_base.trim_start_matches('/');
    if trimmed.is_empty() || contains_forbidden_path_chars(trimmed) {
        return None;
    }

    let mut segments: Vec<&str> = trimmed.split('/').collect();
    let file_name = segments.pop()?;
    if !is_safe_segment(file_name) {
        return None;
    }

    let mut cursor = base_real.clone();
    for seg in segments {
        if !is_safe_segment(seg) {
            return None;
        }
        let next = cursor.join(seg);
        if let Ok(meta) = std::fs::symlink_metadata(&next) {
            if meta.file_type().is_symlink() || !meta.is_dir() {
                return None;
            }
        } else {
            if !create_dirs {
                return None;
            }
            std::fs::create_dir(&next).ok()?;
        }

        let next_real = std::fs::canonicalize(&next).ok()?;
        if !next_real.starts_with(&base_real) || !next_real.starts_with(&root_real) {
            return None;
        }
        cursor = next_real;
    }

    let dest = cursor.join(file_name);
    if let Ok(meta) = std::fs::symlink_metadata(&dest)
        && meta.file_type().is_symlink()
    {
        return None;
    }

    Some(dest)
}

fn is_safe_segment(seg: &str) -> bool {
    !seg.is_empty()
        && seg != "."
        && seg != ".."
        && !seg.starts_with('.')
        && !seg.contains('\\')
        && !seg.contains('\0')
        && !seg.contains(':')
}

/// Extract a validated `"uploads/..."` relative path from a source site URL or relative path
/// (matches `uploadPath()` in `mirror-prod.php`).
pub fn extract_upload_path(raw_url: &str, source_base: &str) -> Option<String> {
    let decoded = decode_minimal_html_entities(raw_url);
    let source_trimmed = source_base.trim_end_matches('/');
    let stripped = if !source_trimmed.is_empty() && decoded.starts_with(source_trimmed) {
        &decoded[source_trimmed.len()..]
    } else {
        decoded.as_str()
    };

    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| {
        Regex::new(r#"^/?(uploads/[^"'\s)?#]+)"#).expect("valid upload path regex")
    });
    let caps = re.captures(stripped)?;
    safe_relative_asset_path(&caps[1], "uploads/")
}

/// Extract all unique, safe `"uploads/..."` relative asset paths from a serialized JSON/HTML blob,
/// excluding mirrored plugin assets (`uploads/_mirror/...`).
pub fn extract_upload_paths_from_blob(blob: &str, source_base: &str) -> Vec<String> {
    let source_pat = regex::escape(source_base.trim_end_matches('/'));
    let pattern = format!(
        r"(?i)(?:{source_pat})?/(uploads/[A-Za-z0-9_./%-]+\.(?:png|jpe?g|webp|gif|svg|avif|ico|pdf|mp4|webm|css|woff2?|ttf|otf|eot|json))"
    );
    let Ok(re) = Regex::new(&pattern) else {
        return Vec::new();
    };

    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in re.captures_iter(blob) {
        if let Some(rel) = safe_relative_asset_path(&caps[1], "uploads/")
            && !rel.starts_with("uploads/_mirror/")
            && seen.insert(rel.clone())
        {
            out.push(rel);
        }
    }
    out
}

/// Extract all unique, safe `"plugins/..."` relative asset paths from a serialized JSON/HTML blob.
pub fn extract_plugin_paths_from_blob(blob: &str, source_base: &str) -> Vec<String> {
    let source_pat = regex::escape(source_base.trim_end_matches('/'));
    let pattern = format!(
        r"(?i)(?:{source_pat})?/(plugins/[A-Za-z0-9_./%-]+\.(?:css|png|jpe?g|webp|gif|svg|avif|ico|pdf|woff2?|ttf|otf|eot|mp4|webm|json))"
    );
    let Ok(re) = Regex::new(&pattern) else {
        return Vec::new();
    };

    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in re.captures_iter(blob) {
        if let Some(rel) = safe_relative_asset_path(&caps[1], "plugins/")
            && seen.insert(rel.clone())
        {
            out.push(rel);
        }
    }
    out
}

/// Extract relative or `/plugins/...` asset paths referenced by `url(...)` inside a mirrored CSS file.
pub fn extract_css_plugin_refs(css: &str, current_rel: &str) -> Vec<String> {
    static URL_RE: OnceLock<Regex> = OnceLock::new();
    let re = URL_RE.get_or_init(|| {
        Regex::new(r#"(?i)url\(\s*(?:"([^"]+)"|'([^']+)'|([^)"'\s]+))\s*\)"#)
            .expect("valid CSS url() regex")
    });

    let dir = match current_rel.rfind('/') {
        Some(pos) => &current_rel[..pos],
        None => "",
    };

    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for caps in re.captures_iter(css) {
        let raw_ref = caps
            .get(1)
            .or_else(|| caps.get(2))
            .or_else(|| caps.get(3))
            .map(|m| m.as_str())
            .unwrap_or("");
        let without_query = raw_ref
            .split(['?', '#'])
            .next()
            .unwrap_or("")
            .trim();
        if without_query.is_empty() {
            continue;
        }
        let lower = without_query.to_ascii_lowercase();
        if lower.starts_with("data:")
            || lower.starts_with("http://")
            || lower.starts_with("https://")
        {
            continue;
        }

        let candidate = if without_query.starts_with("/plugins/") {
            without_query.trim_start_matches('/').to_string()
        } else if !without_query.starts_with('/') {
            if dir.is_empty() {
                without_query.to_string()
            } else {
                format!("{dir}/{without_query}")
            }
        } else {
            continue;
        };

        if let Some(safe) = safe_relative_asset_path(&candidate, "plugins/")
            && seen.insert(safe.clone())
        {
            out.push(safe);
        }
    }
    out
}

/// Rewrite `(?:<source_base>)?/plugins/` references inside page HTML to `/uploads/_mirror/plugins/`.
pub fn rewrite_plugin_urls_in_html(html: &str, source_base: &str) -> String {
    let source_pat = regex::escape(source_base.trim_end_matches('/'));
    let pattern = format!(r"(?i)(?:{source_pat})?/plugins/");
    match Regex::new(&pattern) {
        Ok(re) => re.replace_all(html, "/uploads/_mirror/plugins/").into_owned(),
        Err(_) => html.replace("/plugins/", "/uploads/_mirror/plugins/"),
    }
}

/// Percent-encode each segment of a slash-delimited relative path while keeping `/` intact
/// (matches `str_replace('%2F', '/', rawurlencode($rel))`).
pub fn encode_url_path_segments(rel_path: &str) -> String {
    rel_path
        .trim_start_matches('/')
        .split('/')
        .map(|seg| utf8_percent_encode(seg, PATH_SEGMENT_ENCODE_SET).to_string())
        .collect::<Vec<_>>()
        .join("/")
}

pub(crate) fn decode_minimal_html_entities(input: &str) -> String {
    input
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&#039;", "'")
        .replace("&apos;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
}
