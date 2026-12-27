use std::sync::LazyLock;

use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use regex::Regex;

/// RFC 3986 unreserved characters (kept unencoded by PHP's `rawurlencode`).
const RAW_URL_ENCODE_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'.')
    .remove(b'_')
    .remove(b'~');

static YT_WATCH_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[?&]v=([a-zA-Z0-9_-]{11})").expect("valid regex"));
static YT_SHORT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"youtu\.be/([a-zA-Z0-9_-]{11})").expect("valid regex"));
static YT_EMBED_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"youtube(?:-nocookie)?\.com/embed/([a-zA-Z0-9_-]{11})").expect("valid regex")
});

/// Escape HTML special characters without double-encoding existing valid entities.
///
/// Mirrors PHP's `h(string $str)`:
/// `htmlspecialchars($str, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8', false)`.
pub fn escape_html(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len());
    let mut i = 0;

    while i < bytes.len() {
        match bytes[i] {
            b'<' => {
                out.push_str("&lt;");
                i += 1;
            }
            b'>' => {
                out.push_str("&gt;");
                i += 1;
            }
            b'"' => {
                out.push_str("&quot;");
                i += 1;
            }
            b'\'' => {
                out.push_str("&#039;");
                i += 1;
            }
            b'&' => {
                if looks_like_html_entity(&bytes[i..]) {
                    out.push('&');
                } else {
                    out.push_str("&amp;");
                }
                i += 1;
            }
            _ => {
                let ch = input[i..].chars().next().expect("valid utf-8 boundary");
                out.push(ch);
                i += ch.len_utf8();
            }
        }
    }

    out
}

/// Strictly escape all HTML special characters including `&`, even if it starts an entity.
///
/// Mirrors PHP's `htmlspecialchars($str, ENT_QUOTES, 'UTF-8')` (`$double_encode = true`).
pub fn escape_html_strict(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#039;"),
            other => out.push(other),
        }
    }
    out
}

/// Strictly escape HTML special characters and neutralize shortcode delimiters (`[` / `]`) so
/// values emitted inside shortcode HTML attributes or text nodes can never trigger another
/// shortcode expansion pass.
pub(crate) fn escape_shortcode_html(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#039;"),
            '[' => out.push_str("&#91;"),
            ']' => out.push_str("&#93;"),
            other => out.push(other),
        }
    }
    out
}

/// Returns true if `slice` (starting with `b'&'`) begins with a syntactically valid HTML entity
/// (`&#123;`, `&#x1F;`, or `&name;`), matching PHP's `double_encode = false` preservation.
fn looks_like_html_entity(slice: &[u8]) -> bool {
    if slice.len() < 3 || slice[0] != b'&' {
        return false;
    }
    let Some(semi) = slice[1..slice.len().min(34)].iter().position(|&b| b == b';') else {
        return false;
    };
    let body = &slice[1..1 + semi];
    if body.is_empty() {
        return false;
    }
    if body[0] == b'#' {
        if body.len() < 2 {
            return false;
        }
        if body[1] == b'x' || body[1] == b'X' {
            body.len() >= 3 && body[2..].iter().all(|b| b.is_ascii_hexdigit())
        } else {
            body[1..].iter().all(|b| b.is_ascii_digit())
        }
    } else {
        body[0].is_ascii_alphabetic() && body.iter().all(|b| b.is_ascii_alphanumeric())
    }
}

/// Decode HTML5 named and numeric entities (`ENT_QUOTES | ENT_HTML5`).
pub fn decode_html_entities(input: &str) -> String {
    html_escape::decode_html_entities(input).into_owned()
}

/// Percent-encode a string per RFC 3986 (matching PHP's `rawurlencode`).
pub fn raw_url_encode(input: &str) -> String {
    utf8_percent_encode(input, RAW_URL_ENCODE_SET).to_string()
}

/// Extract an 11-character YouTube video ID from a `watch?v=`, `youtu.be/`, or `/embed/` URL.
///
/// Mirrors `youtubeVideoId()` in `includes/functions.php`.
pub fn youtube_video_id(url: &str) -> Option<String> {
    let url = url.trim();
    if let Some(cap) = YT_WATCH_RE.captures(url) {
        return Some(cap[1].to_string());
    }
    if let Some(cap) = YT_SHORT_RE.captures(url) {
        return Some(cap[1].to_string());
    }
    if let Some(cap) = YT_EMBED_RE.captures(url) {
        return Some(cap[1].to_string());
    }
    None
}

/// Escape literal `{{` so Listmonk's Go `html/template` engine never evaluates user text.
///
/// Mirrors `newsletterEscapeGoTemplate()` in `includes/newsletter_email.php`.
pub fn escape_go_template(text: &str) -> String {
    text.replace("{{", "{{ \"{{\" }}")
}

/// HTML-escape and neutralize Go template delimiters (`escape_html` first so `{{ "{{" }}` keeps
/// literal double quotes).
///
/// Mirrors `newsletterH()` in `includes/newsletter_email.php`.
pub fn newsletter_h(text: &str) -> String {
    escape_go_template(&escape_html(text))
}

/// Parse an integer attribute using PHP `(int)` semantics when present, or fall back to `default`.
pub(crate) fn parse_php_int(raw: Option<&str>, default: i32) -> i32 {
    let Some(raw) = raw else {
        return default;
    };
    let s = raw.trim_start();
    if s.is_empty() {
        return 0;
    }
    let bytes = s.as_bytes();
    let mut idx = 0;
    if bytes[0] == b'+' || bytes[0] == b'-' {
        idx = 1;
    }
    let start_digits = idx;
    while idx < bytes.len() && bytes[idx].is_ascii_digit() {
        idx += 1;
    }
    if idx == start_digits {
        return 0;
    }
    match s[..idx].parse::<i32>() {
        Ok(n) => n,
        Err(e) => match e.kind() {
            std::num::IntErrorKind::PosOverflow => i32::MAX,
            std::num::IntErrorKind::NegOverflow => i32::MIN,
            _ => 0,
        },
    }
}
