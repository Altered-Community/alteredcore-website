use std::collections::BTreeMap;
use std::sync::LazyLock;

use regex::{Captures, Regex};

use crate::error::ContentHtmlError;

/// Default inline CSS property/value strip rules mirroring `$INLINE_STYLE_STRIP` in
/// `admin/includes/content-sanitize.php`.
///
/// Strips black text colors injected by copy-paste from Google Docs / Word that break dark themes.
pub const DEFAULT_BLACK_COLOR_RULE: &str = r"#000(?:000)?|black|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\)";

static RULE_DELIMITERS_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)^/(.+)/[imsuxADSUXJ]*$").expect("valid regex"));
static CSS_HEX_ESCAPE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\([0-9a-fA-F]{1,6})\s?").expect("valid regex"));
static CSS_CHAR_ESCAPE_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\\([^\r\n\f0-9a-fA-F])").expect("valid regex"));
static CSS_COMMENT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)/\*.*?\*/").expect("valid regex"));
static CSS_PROP_NAME_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:--[a-z0-9-]+|[a-z][a-z0-9-]*)$").expect("valid regex"));
static CTRL_CHARS_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"[\x00-\x1F\x7F]").expect("valid regex"));
static DANGEROUS_CSS_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)(?:expression\s*\(|javascript\s*:|vbscript\s*:|-moz-binding|@import|behavior\s*:)")
        .expect("valid regex")
});
static CSS_URL_CALL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)url\s*\(([^)]*)\)").expect("valid regex"));
static CSS_UNCLOSED_URL_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\burl\s*\(").expect("valid regex"));

const BLOCKED_CSS_PROPS: &[&str] = &[
    "behavior",
    "-moz-binding",
    "binding",
    "-o-link",
    "-o-link-source",
    "position",
    "z-index",
];

/// Precompiled set of CSS property/value strip rules.
#[derive(Debug, Clone)]
pub struct CompiledStyleStripRules {
    rules: BTreeMap<String, Regex>,
}

impl Default for CompiledStyleStripRules {
    fn default() -> Self {
        let mut raw = BTreeMap::new();
        raw.insert("color".to_string(), DEFAULT_BLACK_COLOR_RULE.to_string());
        Self::compile(&raw).expect("default inline style strip rule must compile")
    }
}

impl CompiledStyleStripRules {
    /// Compile a map of `css-property => regex-fragment` rules.
    pub fn compile(raw: &BTreeMap<String, String>) -> Result<Self, ContentHtmlError> {
        let mut rules = BTreeMap::new();
        for (prop, pat) in raw {
            let prop_lower = prop.trim().to_ascii_lowercase();
            if prop_lower.is_empty() {
                continue;
            }
            let frag = normalize_style_rule_pattern(pat);
            let full = format!(r"(?i)^(?:{frag})(?:\s*!important)?$");
            let re = Regex::new(&full).map_err(|e| ContentHtmlError::InvalidStyleRule {
                property: prop_lower.clone(),
                pattern: pat.clone(),
                message: e.to_string(),
            })?;
            rules.insert(prop_lower, re);
        }
        Ok(Self { rules })
    }

    /// Returns `true` if the property/value pair should be stripped.
    pub fn should_strip(&self, prop: &str, val: &str) -> bool {
        self.rules
            .get(prop)
            .is_some_and(|re| re.is_match(val))
    }
}

/// Normalize a rule pattern (tolerates accidental PCRE `/.../i` delimiters).
///
/// Mirrors `_acNormalizeStyleRulePattern()` in `admin/includes/content-sanitize.php`.
pub fn normalize_style_rule_pattern(pattern: &str) -> &str {
    if let Some(caps) = RULE_DELIMITERS_RE.captures(pattern)
        && let Some(m) = caps.get(1)
    {
        return m.as_str();
    }
    pattern
}

/// Decode CSS backslash escapes (e.g. `\6a ` -> `j`) for dangerous-keyword detection.
///
/// Mirrors `_acDecodeCssEscapes()` in `admin/includes/content-sanitize.php`.
pub fn decode_css_escapes(css: &str) -> String {
    let hex_decoded = CSS_HEX_ESCAPE_RE.replace_all(css, |caps: &Captures<'_>| {
        let Ok(cp) = u32::from_str_radix(&caps[1], 16) else {
            return String::new();
        };
        if cp == 0 || cp > 0x10_FFFF {
            return String::new();
        }
        char::from_u32(cp)
            .map(|c| c.to_string())
            .unwrap_or_default()
    });
    CSS_CHAR_ESCAPE_RE
        .replace_all(&hex_decoded, "$1")
        .into_owned()
}

/// Validate a CSS `url(...)` inner target: only `http://`, `https://`, or single-slash `/`
/// (rejecting `//` and `/\`).
fn is_safe_css_url(raw: &str) -> bool {
    let u = raw.trim_matches(|c: char| matches!(c, ' ' | '\t' | '\r' | '\n' | '"' | '\''));
    if u.is_empty() {
        return false;
    }
    let lower = u.to_ascii_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return true;
    }
    u.starts_with('/') && !u.starts_with("//") && !u.starts_with("/\\")
}

/// Sanitize an inline CSS `style` attribute value.
///
/// Removes dangerous constructs (`expression()`, `url(javascript:)`, `-moz-binding`, `@import`,
/// `behavior`, non-safe `url()`) and applies configured strip rules (`$INLINE_STYLE_STRIP`).
///
/// Mirrors `_acSanitizeInlineStyle()` in `admin/includes/content-sanitize.php`.
pub fn sanitize_inline_style(raw_style: &str, rules: &CompiledStyleStripRules) -> String {
    let no_nul = raw_style.replace('\0', "");
    let clean = CSS_COMMENT_RE.replace_all(&no_nul, "");

    let mut kept = Vec::new();
    for decl in clean.split(';') {
        let decl = decl.trim();
        let Some((prop_raw, val_raw)) = decl.split_once(':') else {
            continue;
        };
        let prop = prop_raw.trim().to_ascii_lowercase();
        let val = val_raw.trim();
        if prop.is_empty() || val.is_empty() {
            continue;
        }
        if !CSS_PROP_NAME_RE.is_match(&prop) {
            continue;
        }
        if BLOCKED_CSS_PROPS.contains(&prop.as_str()) {
            continue;
        }

        // Decode CSS escapes on a copy to detect obfuscated dangerous expressions.
        let decoded = decode_css_escapes(val).to_ascii_lowercase();
        let check = CTRL_CHARS_RE.replace_all(&decoded, "");
        if DANGEROUS_CSS_RE.is_match(&check) {
            continue;
        }

        // Validate any url(...) references strictly (only http://, https://, or single-slash /).
        let mut saw_url = false;
        let mut bad_url = false;
        for caps in CSS_URL_CALL_RE.captures_iter(&check) {
            saw_url = true;
            if !is_safe_css_url(&caps[1]) {
                bad_url = true;
                break;
            }
        }
        if bad_url {
            continue;
        }
        if !saw_url && (check.contains("url(") || CSS_UNCLOSED_URL_RE.is_match(&check)) {
            // Unclosed url(
            continue;
        }

        // Apply configured $INLINE_STYLE_STRIP property/value removals.
        if rules.should_strip(&prop, val) {
            continue;
        }

        kept.push(format!("{prop}: {val}"));
    }

    kept.join("; ")
}
