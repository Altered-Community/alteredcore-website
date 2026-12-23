//! Design-system color/font palette for newsletter emails and CSS custom-property (`tokens.css`)
//! resolver mirroring `dsToken()` in `design-system/php/ui.php` and `newsletterPalette()` in
//! `includes/newsletter_email.php`.

use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

use crate::error::ContentHtmlError;

static CSS_COMMENT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?s)/\*.*?\*/").expect("valid regex"));
static ROOT_LIGHT_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?ms)^:root\s*\{(.*?)^\}").expect("valid regex"));
static ROOT_DARK_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?ms)^:root\[data-theme=(['"])dark['"]\]\s*\{(.*?)^\}"#).expect("valid regex")
});
static TOKEN_NAME_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^--[\w-]+$").expect("valid regex"));
static VAR_REF_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^var\(\s*(--[\w-]+)\s*\)$").expect("valid regex"));

/// Raw color & font values used in the inline-styled newsletter email.
///
/// Defaults to AlteredCore's light-theme tokens from `design-system/tokens/tokens.css`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NewsletterPalette {
    pub bg: String,
    pub surface: String,
    pub subtle: String,
    pub border: String,
    pub dot: String,
    pub text: String,
    pub text_2: String,
    pub muted: String,
    pub primary: String,
    pub primary_border: String,
    pub primary_soft: String,
    pub on_primary: String,
    pub font: String,
}

impl Default for NewsletterPalette {
    fn default() -> Self {
        Self {
            bg: "#f0f6ff".to_string(),
            surface: "#fafcff".to_string(),
            subtle: "#eaf2fd".to_string(),
            border: "#d6e8f8".to_string(),
            dot: "#a4bed6".to_string(),
            text: "#0c1a32".to_string(),
            text_2: "#2c4a72".to_string(),
            muted: "#3f5f94".to_string(),
            primary: "#1868d0".to_string(),
            primary_border: "#b8d0ee".to_string(),
            primary_soft: "#e0ecfc".to_string(),
            on_primary: "#ffffff".to_string(),
            font: "'Figtree', system-ui, -apple-system, 'Segoe UI', sans-serif".to_string(),
        }
    }
}

impl NewsletterPalette {
    /// Parse the light-theme newsletter palette directly from `design-system/tokens/tokens.css`.
    /// Missing tokens fall back to `"inherit"` (matching PHP `dsToken($token) ?? 'inherit'`).
    pub fn from_tokens_css(css: &str) -> Self {
        let resolve = |tok: &str| {
            ds_token(css, tok, "light").unwrap_or_else(|| "inherit".to_string())
        };
        Self {
            bg: resolve("--ac-color-bg-app"),
            surface: resolve("--ac-color-surface"),
            subtle: resolve("--ac-color-bg-subtle"),
            border: resolve("--ac-color-border"),
            dot: resolve("--ac-color-border-dashed"),
            text: resolve("--ac-color-text"),
            text_2: resolve("--ac-color-text-2"),
            muted: resolve("--ac-color-text-muted"),
            primary: resolve("--ac-color-primary"),
            primary_border: resolve("--ac-color-primary-border"),
            primary_soft: resolve("--ac-color-primary-soft"),
            on_primary: resolve("--ac-color-on-primary"),
            font: resolve("--ac-font-family"),
        }
    }

    /// Load and parse the newsletter palette from a `tokens.css` file on disk.
    pub fn from_tokens_file(path: impl AsRef<Path>) -> Result<Self, ContentHtmlError> {
        let css = fs::read_to_string(path)?;
        Ok(Self::from_tokens_css(&css))
    }

    /// Replace `{c:<name>}` placeholders in a style or template fragment with concrete token values.
    pub fn apply(&self, input: &str) -> String {
        let mut out = input.to_string();
        for (placeholder, value) in [
            ("{c:bg}", self.bg.as_str()),
            ("{c:surface}", self.surface.as_str()),
            ("{c:subtle}", self.subtle.as_str()),
            ("{c:border}", self.border.as_str()),
            ("{c:dot}", self.dot.as_str()),
            ("{c:text}", self.text.as_str()),
            ("{c:text-2}", self.text_2.as_str()),
            ("{c:muted}", self.muted.as_str()),
            ("{c:primary}", self.primary.as_str()),
            ("{c:primary-border}", self.primary_border.as_str()),
            ("{c:primary-soft}", self.primary_soft.as_str()),
            ("{c:on-primary}", self.on_primary.as_str()),
            ("{c:font}", self.font.as_str()),
        ] {
            if out.contains(placeholder) {
                out = out.replace(placeholder, value);
            }
        }
        out
    }
}

/// Resolve a CSS custom property value from `design-system/tokens/tokens.css`, supporting
/// `'light'` (`:root`) and `'dark'` (`:root[data-theme='dark']` with fallback to `:root`) and
/// recursive `var(--ac-...)` resolution up to depth 16.
///
/// Mirrors `dsToken()` in `design-system/php/ui.php`.
pub fn ds_token(css: &str, name: &str, theme: &str) -> Option<String> {
    let stripped = CSS_COMMENT_RE.replace_all(css, "");
    let light_block = ROOT_LIGHT_RE
        .captures(&stripped)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str())
        .unwrap_or("");
    let dark_block = ROOT_DARK_RE
        .captures(&stripped)
        .and_then(|c| c.get(2))
        .map(|m| m.as_str())
        .unwrap_or("");

    let mut visited = HashSet::new();
    resolve_token_recursive(light_block, dark_block, name, theme, &mut visited)
}

fn resolve_token_recursive(
    light_block: &str,
    dark_block: &str,
    name: &str,
    theme: &str,
    visited: &mut HashSet<String>,
) -> Option<String> {
    if !TOKEN_NAME_RE.is_match(name) || visited.contains(name) || visited.len() >= 16 {
        return None;
    }
    visited.insert(name.to_string());

    let pattern = format!(r"(?m)(?:^|[;\s]){}\s*:\s*([^;]+);", regex::escape(name));
    let re = Regex::new(&pattern).ok()?;

    let blocks: &[&str] = if theme == "dark" {
        &[dark_block, light_block]
    } else {
        &[light_block]
    };

    let mut value: Option<String> = None;
    for block in blocks {
        if let Some(caps) = re.captures(block) {
            value = Some(caps[1].trim().to_string());
            break;
        }
    }

    if let Some(ref val) = value
        && let Some(var_caps) = VAR_REF_RE.captures(val)
    {
        return resolve_token_recursive(light_block, dark_block, &var_caps[1], theme, visited);
    }

    value
}
